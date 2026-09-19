import type { WorkflowGraph, WorkflowNode, NodeType } from '@tongqu/workflow-core';
import type { LLMRequest, LLMResponse } from './providers';
import {
  getActiveModel,
  getProviderApiKey,
  getRelayApiKey,
  getRelays,
} from './providers';
import { getProviderConfigs } from './config';

/** LLM 可能输出的所有 type 字符串（含合理扩展），运行时收敛到合法 NodeType */
const VALID_NODE_TYPES: ReadonlySet<string> = new Set<NodeType>([
  'data', 'transform', 'output',
  'text', 'image', 'file', 'map-data', 'sensor', 'template',
  'filter', 'aggregate', 'spatial', 'convert', 'statistics', 'merge',
  'text-gen', 'image-ai', 'spatial-ai', 'predict',
  'export-file', 'export-ppt', 'export-json', 'report',
  'map', 'chart', 'table', '3d-viewer',
]);

/** LLM 输出的非标类型 → 合法 NodeType 的别名映射 */
const TYPE_ALIASES: Record<string, NodeType> = {
  'image-gen': 'image-ai',
  'image-generation': 'image-ai',
  'image_generation': 'image-ai',
  'ppt-export': 'export-ppt',
  'json-export': 'export-json',
};

function resolveNodeType(raw: string | undefined): NodeType {
  if (!raw) return 'text';
  const aliased = TYPE_ALIASES[raw] ?? raw;
  if (VALID_NODE_TYPES.has(aliased)) return aliased as NodeType;
  return 'text';
}

export interface LLMProvider {
  complete(req: LLMRequest): Promise<LLMResponse>;
}

export interface CompileRequest {
  naturalLanguage: string;
  /** 已存在的工作流上下文（已有节点类型列表 + 中心经纬度用于地图节点） */
  context?: {
    availableNodeTypes?: string[];
    mapCenter?: [number, number];
    mapZoom?: number;
  };
}

export interface CompileResult {
  graph: WorkflowGraph;
  explanation: string;
  confidence?: number;
  /** 编译是否成功（fallback 时为 false） */
  fromLLM: boolean;
}

export interface WorkflowCompiler {
  compile(req: CompileRequest): Promise<CompileResult>;
}

/* ─────────────────────────────────────────────────────────── */
/*  System prompt — 让 LLM 输出结构化 JSON                    */
/* ─────────────────────────────────────────────────────────── */

const SYSTEM_PROMPT = `你是 TPS 交通规划 AI 工作流系统的「Workflow Compiler」。把用户的自然语言需求翻译成结构化工作流图（WorkflowGraph JSON）。

## 可用节点类型
- data: 文本输入 (params.content = 用户原话/数据源描述)
- text-gen: AI 文本生成 (params.prompt = 提示词, params.instructions)
- text: 纯文本节点 (params.content)
- transform: 数据变换 (params.operation ∈ filter|sort|map|reduce, params.expr)
- filter: 数据过滤 (params.conditions = [{field,op,value}], params.logic = and|or)
- aggregate: 数据聚合 (params.groupBy, params.aggregations = [{field,fn,alias}])
- convert: 格式转换 (params.from, params.to ∈ csv|json|xlsx|geojson)
- statistics: 统计 (params.metric ∈ mean|sum|count|min|max|median, params.field)
- image: 图片节点 (params.src, params.caption)
- image-gen: AI 图片生成 (params.prompt, params.size, params.reference)
- file: 文件节点 (params.name, params.mimeType, params.size)
- map-data: 地图数据源 (params.layers = [{id,name,geojson}], params.center, params.zoom)
- map: 地图视图 (params.layers, params.center = [lon,lat], params.zoom)
- chart: 图表 (params.type ∈ bar|line|pie|scatter, params.x, params.y)
- table: 表格 (params.columns, params.pageSize)
- export-json: JSON 导出 (params.fileName)
- export-file: 文件导出 (params.format, params.fileName)

## 输出格式
严格 JSON，无 markdown 代码块包裹，无任何额外文字：
{
  "name": "工作流名称",
  "nodes": [
    {"id": "n1", "type": "data", "title": "数据源", "params": {"content": "..."}, "position": {"x": 0, "y": 0}}
  ],
  "edges": [
    {"id": "e1", "source": "n1", "target": "n2"}
  ]
}

## 规则
1. 节点 ID 用 n1, n2, n3... 顺序递增
2. 节点位置从 (0,0) 开始，相邻节点 x 错开 360px（节点宽 325 + gap 35）
3. 边的 id 用 e1, e2... 顺序递增
4. 经纬度默认 [113.74, 22.81]（东莞），zoom 默认 12
5. 优先用最少节点解决问题（不要堆砌）
6. 中文 title
`;

/* ─────────────────────────────────────────────────────────── */
/*  节点位置工具                                                */
/* ─────────────────────────────────────────────────────────── */

const NODE_WIDTH = 325;
const NODE_GAP = 35;

function layoutNodes(nodes: WorkflowNode[]): WorkflowNode[] {
  // 简单水平布局：从 (0,0) 起，x 递增 NODE_WIDTH + NODE_GAP
  return nodes.map((n, i) => ({
    ...n,
    position: { x: i * (NODE_WIDTH + NODE_GAP), y: 0 },
  }));
}

/* ─────────────────────────────────────────────────────────── */
/*  LLM 输出校验                                                */
/* ─────────────────────────────────────────────────────────── */

interface RawGraph {
  name?: string;
  nodes?: Array<{
    id?: string;
    type?: string;
    title?: string;
    params?: Record<string, unknown>;
    position?: { x?: number; y?: number };
  }>;
  edges?: Array<{
    id?: string;
    source?: string;
    target?: string;
    sourceHandle?: string;
    targetHandle?: string;
  }>;
}

function validateAndNormalize(raw: RawGraph, fallbackCenter?: [number, number]): WorkflowGraph | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!Array.isArray(raw.nodes) || raw.nodes.length === 0) return null;

  const nodes: WorkflowNode[] = raw.nodes.map((n, i) => {
    const id = typeof n.id === 'string' && n.id.length > 0 ? n.id : `n${i + 1}`;
    const type = resolveNodeType(typeof n.type === 'string' ? n.type : undefined);
    const title = typeof n.title === 'string' ? n.title : type;
    const params = n.params && typeof n.params === 'object' ? { ...n.params } : {};
    // 地图节点默认中心
    if ((type === 'map' || type === 'map-data') && fallbackCenter) {
      if (!Array.isArray(params.center)) {
        params.center = fallbackCenter;
      }
      if (typeof params.zoom !== 'number') {
        params.zoom = 12;
      }
    }
    return {
      id,
      type,
      title,
      params: params as Record<string, unknown>,
      position: {
        x: typeof n.position?.x === 'number' ? n.position.x : i * (NODE_WIDTH + NODE_GAP),
        y: typeof n.position?.y === 'number' ? n.position.y : 0,
      },
    };
  });

  // 校验边的 source/target 必须引用存在的节点
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = (raw.edges ?? [])
    .filter((e) => e && typeof e.source === 'string' && typeof e.target === 'string'
      && nodeIds.has(e.source) && nodeIds.has(e.target) && e.source !== e.target)
    .map((e, i) => ({
      id: typeof e.id === 'string' && e.id.length > 0 ? e.id : `e${i + 1}`,
      source: e.source!,
      target: e.target!,
      sourceHandle: e.sourceHandle,
      targetHandle: e.targetHandle,
    }));

  return {
    id: 'compiled',
    name: typeof raw.name === 'string' ? raw.name : 'AI 生成工作流',
    nodes,
    edges,
  };
}

/* ─────────────────────────────────────────────────────────── */
/*  从 LLM 文本中提取 JSON                                       */
/* ─────────────────────────────────────────────────────────── */

function extractJson(text: string): RawGraph | null {
  const trimmed = text.trim();
  // 1) 直接尝试整段 parse
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') return parsed as RawGraph;
  } catch {
    // continue
  }
  // 2) 从 markdown 代码块中提取
  const codeBlock = trimmed.match(/```(?:json)?\s*([\s\S]+?)```/);
  if (codeBlock) {
    try {
      const parsed = JSON.parse(codeBlock[1].trim());
      if (parsed && typeof parsed === 'object') return parsed as RawGraph;
    } catch {
      // continue
    }
  }
  // 3) 找第一个 { 到匹配的 }
  const start = trimmed.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let escape = false;
  for (let i = start; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (escape) { escape = false; continue; }
    if (inStr) {
      if (c === '\\') escape = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(trimmed.slice(start, i + 1)) as RawGraph;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/* ─────────────────────────────────────────────────────────── */
/*  本地 fallback — 没接 API 时也能让 demo 跑起来              */
/* ─────────────────────────────────────────────────────────── */

const FALLBACK_TEMPLATES: Array<{
  keywords: string[];
  graph: WorkflowGraph;
  explanation: string;
}> = [
  {
    keywords: ['统计', '平均', '求和', '分析', 'data'],
    graph: {
      id: 'compiled',
      name: '数据分析工作流',
      nodes: [
        { id: 'n1', type: 'data', title: '原始数据', params: { content: '请粘贴 CSV 数据或描述数据源', width: 325, height: 325 }, position: { x: 0, y: 0 } },
        { id: 'n2', type: 'convert', title: 'JSON 转换', params: { from: 'csv', to: 'json', width: 325, height: 325 }, position: { x: 360, y: 0 } },
        { id: 'n3', type: 'statistics', title: '统计分析', params: { metric: 'mean', field: 'value', width: 325, height: 325 }, position: { x: 720, y: 0 } },
        { id: 'n4', type: 'chart', title: '柱状图', params: { type: 'bar', x: 'category', y: 'value', width: 325, height: 325 }, position: { x: 1080, y: 0 } },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2' },
        { id: 'e2', source: 'n2', target: 'n3' },
        { id: 'e3', source: 'n3', target: 'n4' },
      ],
    },
    explanation: '已生成数据分析工作流：数据 → JSON → 统计 → 图表（本地 fallback 模板，因为未配置 AI 模型或 LLM 调用失败）',
  },
  {
    keywords: ['地图', 'map', '空间', '位置', 'gis'],
    graph: {
      id: 'compiled',
      name: '地图可视化',
      nodes: [
        { id: 'n1', type: 'map-data', title: '地图数据源', params: { layers: [], center: [113.74, 22.81], zoom: 12, width: 325, height: 325 }, position: { x: 0, y: 0 } },
        { id: 'n2', type: 'map', title: '地图视图', params: { layers: [], center: [113.74, 22.81], zoom: 12, width: 325, height: 325 }, position: { x: 360, y: 0 } },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
    },
    explanation: '已生成地图工作流：地图数据 → 地图视图（fallback 模板）',
  },
  {
    keywords: ['图片', '生图', '图像', 'image'],
    graph: {
      id: 'compiled',
      name: '图片生成',
      nodes: [
        { id: 'n1', type: 'text-gen', title: '提示词生成', params: { prompt: '请描述画面', instructions: '生成一段详细的图片描述提示词', width: 325, height: 325 }, position: { x: 0, y: 0 } },
        { id: 'n2', type: 'image-ai', title: '图片生成', params: { prompt: '一张东莞 CBD 的航拍照片', size: '1024x1024', width: 325, height: 325 }, position: { x: 360, y: 0 } },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
    },
    explanation: '已生成图片工作流：AI 文案 → 图片生成（fallback 模板）',
  },
];

function fallbackCompile(req: CompileRequest): CompileResult {
  const text = req.naturalLanguage.toLowerCase();
  for (const tpl of FALLBACK_TEMPLATES) {
    if (tpl.keywords.some((k) => text.includes(k.toLowerCase()))) {
      return {
        graph: tpl.graph,
        explanation: tpl.explanation,
        confidence: 0.6,
        fromLLM: false,
      };
    }
  }
  // 终极 fallback：单文本节点
  return {
    graph: {
      id: 'compiled',
      name: 'AI 理解失败',
      nodes: [
        {
          id: 'n1',
          type: 'text',
          title: '用户输入',
          params: { content: req.naturalLanguage, width: 325, height: 325 },
          position: { x: 0, y: 0 },
        },
      ],
      edges: [],
    },
    explanation: '无法编译为工作流，已保存为文本节点。请检查 AI 模型配置或输入更具体的需求。',
    confidence: 0,
    fromLLM: false,
  };
}

/* ─────────────────────────────────────────────────────────── */
/*  Compiler 工厂                                              */
/* ─────────────────────────────────────────────────────────── */

/**
 * 检查当前 LLMService 配置是否有可用 API key。
 * 没 key → 让 caller 直接走 fallback（避免 fetch 卡网络超时）。
 */
export function hasUsableApiKey(): boolean {
  const active = getActiveModel();
  if (active.relayId) {
    const relay = getRelays().find((r) => r.id === active.relayId);
    return !!relay && getRelayApiKey(relay.id).length > 0;
  }
  const provider = getProviderConfigs().find((p) => p.id === active.providerId);
  if (!provider) return false;
  return getProviderApiKey(provider.id).length > 0;
}

export function createLLMCompiler(provider: LLMProvider): WorkflowCompiler {
  return {
    async compile(req) {
      // 无 API key 直接走 fallback（避免 fetch 网络超时）
      if (!hasUsableApiKey()) {
        return {
          ...fallbackCompile(req),
          explanation: `未配置 API key，已使用本地 fallback 模板（建议：${suggestTemplate(req.naturalLanguage)}）`,
        };
      }

      const messages: Array<{ role: 'system' | 'user'; content: string }> = [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: req.naturalLanguage },
      ];

      let llmResponse: LLMResponse;
      try {
        llmResponse = await provider.complete({
          model: 'claude-sonnet-4-20250514',
          messages,
          temperature: 0.3, // 结构化输出 → 低温度
          maxTokens: 2048,
        });
      } catch (err) {
        return {
          ...fallbackCompile(req),
          explanation: `LLM 调用失败（${err instanceof Error ? err.message : '未知错误'}），已使用本地 fallback。`,
        };
      }

      const raw = extractJson(llmResponse.content);
      if (!raw) {
        return {
          ...fallbackCompile(req),
          explanation: `LLM 输出无法解析为 JSON，已使用本地 fallback。原始输出片段：${llmResponse.content.slice(0, 100)}…`,
        };
      }

      const normalized = validateAndNormalize(raw, req.context?.mapCenter);
      if (!normalized) {
        return {
          ...fallbackCompile(req),
          explanation: 'LLM 输出的工作流结构不合法（缺 nodes 或 nodes 为空），已使用本地 fallback。',
        };
      }

      return {
        graph: normalized,
        explanation: 'LLM 已成功编译工作流',
        confidence: 0.9,
        fromLLM: true,
      };
    },
  };
}

/** 给上层做关键词预判用 — 根据输入返回建议的模板名 */
export function suggestTemplate(naturalLanguage: string): string {
  const text = naturalLanguage.toLowerCase();
  for (const tpl of FALLBACK_TEMPLATES) {
    if (tpl.keywords.some((k) => text.includes(k.toLowerCase()))) {
      return tpl.graph.name ?? '未知模板';
    }
  }
  return '自定义工作流';
}

export { FALLBACK_TEMPLATES, layoutNodes, validateAndNormalize, extractJson };
