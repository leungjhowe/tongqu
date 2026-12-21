import { useCallback } from 'react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';
import { nextNodeId } from '@/lib/workflowSerialize';
import type { HistoryEntry } from '@/components/workflow/HistoryPanel';

const NODE_SIZE = 325;
const BASE_OFFSET = 50;
const RANDOM_RANGE = 30;

/**
 * 根据节点类型返回默认 title + params（统一 325px 尺寸）。
 *
 * params 的字段名必须与 `packages/workflow-core/src/executors/` 下对应执行器
 * 真正读取的字段一致，否则执行器会走 `?? 默认值` 分支导致行为不符合预期。
 * 每条 case 上方标注了该执行器读取的字段，便于后续核对。
 */
function getNodeDefaults(
  type: WorkflowNode['type'],
): { title: string; params: Record<string, unknown> } {
  const base = { width: NODE_SIZE, height: NODE_SIZE };
  switch (type) {
    // executors/data.ts + executors/text.ts：读 params.content
    case 'text':
    case 'data':
      return { title: '文本节点', params: { content: '', ...base } };

    // executors/text-gen.ts：读 systemPrompt / model / temperature / maxTokens
    // 注意：
    // 1. prompt 来自上游 inputs.input，不在 params 里
    // 2. 刻意不写 model —— 实际模型由 Settings 里全局选中的模型决定
    //    （ai-core 的 LLMService.complete 按 getActiveModel() 选 provider）。
    //    若在此写死 model:'default'，OpenAICompatibleProvider 会把字面量
    //    'default' 发给 API 导致 400；留空让执行器走 ?? 'default' 兜底，
    //    行为与改动前完全一致。
    // 3. content 保留 —— 执行器不读它，但 UI 层（NodeEditor 渲染 /
    //    upstream-context 采集 / useNodeChat 回写）都依赖 params.content，
    //    去掉会让 text-gen 画布卡片把 title 当正文显示。
    case 'text-gen':
      return {
        title: 'AI 文本',
        params: {
          content: '',
          systemPrompt: '',
          temperature: 0.7,
          maxTokens: 1024,
          ...base,
        },
      };

    // executors/image-ai.ts：执行器当前直接抛错（未实现），params 留空避免误导
    case 'image-ai':
      return { title: 'AI 图像', params: { ...base } };

    // executors/spatial-ai.ts：执行器当前直接抛错（未实现），params 留空避免误导
    case 'spatial-ai':
      return { title: 'AI 空间', params: { ...base } };

    // executors/image.ts：读 params.src
    case 'image':
      return { title: '图片节点', params: { src: '', ...base } };

    // executors/file.ts：读 params.name / size / mimeType
    case 'file':
      return {
        title: '文件节点',
        params: { name: '', size: 0, mimeType: '', ...base },
      };

    // executors/map.ts：读 params.layers / center / zoom
    case 'map-data':
      return {
        title: '地图数据',
        params: {
          layers: [],
          center: [116.4, 39.9],
          zoom: 10,
          prompt: '',
          ...base,
        },
      };

    // executors/sensor.ts：读 scenario / count / intervalMs
    // 注意 seed 在执行器里并未被读取（它用 node.id 做 hash），故不写入 params
    case 'sensor':
      return {
        title: '传感器',
        params: {
          scenario: 'temperature',
          count: 10,
          intervalMs: 1000,
          ...base,
        },
      };

    // executors/template.ts：读 params.template / params.variables
    case 'template':
      return {
        title: '模板渲染',
        params: { template: '{{input}}', variables: {}, ...base },
      };

    // executors/convert.ts：格式自动识别，只有坐标系需要用户声明
    case 'convert':
      return {
        title: '格式转换',
        params: { ...base },
      };

    // executors/transform.ts：读 operation / pattern / template
    case 'transform':
      return {
        title: '数据变换',
        params: { operation: 'uppercase', pattern: '', template: '', ...base },
      };

    // executors/filter.ts：读 params.conditions（数组）/ params.logic
    case 'filter':
      return {
        title: '数据过滤',
        params: { conditions: [], logic: 'and', ...base },
      };

    // executors/aggregate.ts：读 params.groupBy / params.aggregations
    case 'aggregate':
      return {
        title: '数据聚合',
        params: { groupBy: [], aggregations: [], ...base },
      };

    // executors/statistics.ts：读 params.field / params.metrics（数组）
    case 'statistics':
      return {
        title: '描述统计',
        params: {
          field: '',
          metrics: ['count', 'sum', 'avg', 'min', 'max', 'median', 'std'],
          ...base,
        },
      };

    // executors/spatial.ts：读 params.operation
    case 'spatial':
      return { title: '空间运算', params: { operation: 'bbox', ...base } };

    // executors/merge.ts：读 params.mode
    case 'merge':
      return { title: '数据合并', params: { mode: 'array', ...base } };

    // executors/predict.ts：读 method / steps / window
    case 'predict':
      return {
        title: '趋势预测',
        params: { method: 'linear-extrapolate', steps: 5, window: 3, ...base },
      };

    // executors/output.ts：不读任何 params（仅包一层节点元数据）
    case 'output':
      return { title: '结果输出', params: { ...base } };

    // executors/report.ts：读 params.title（缺省时回落到 node.title）
    case 'report':
      return { title: '报告生成', params: { title: '分析报告', ...base } };

    // executors/export-file.ts：读 params.format / params.fileName
    // export-json 与 export-file 共用同一执行器，格式固定为 json
    case 'export-file':
      return {
        title: '文件导出',
        params: { format: 'json', fileName: 'export', ...base },
      };
    case 'export-json':
      return {
        title: 'JSON 导出',
        params: { format: 'json', fileName: 'export', ...base },
      };

    // executors/export-ppt.ts：读 params.title（缺省时回落到 graph.name）
    case 'export-ppt':
      return { title: 'PPT 导出', params: { title: '工作流报告', ...base } };

    // executors/map.ts：读 params.layers / center / zoom
    case 'map':
      return {
        title: '地图视图',
        // sourceCrs：数据坐标系声明。业务数据（GPS 采集）绝大多数是 WGS84，
        // 底图（高德）是 GCJ-02 —— 不声明的话 gis-core 按默认 WGS84 处理，
        // 两者差约 600 米，高速路口这种精度下就是错的。
        params: { layers: [], center: [116.4, 39.9], zoom: 10, sourceCrs: 'wgs84', ...base },
      };

    // executors/view.ts：只透传 inputs.input，params 由 UI 层渲染组件消费
    case 'chart':
      return { title: '图表视图', params: { type: 'bar', x: '', y: '', ...base } };
    case 'table':
      return {
        title: '表格视图',
        params: { columns: [], pageSize: 10, ...base },
      };
    case '3d-viewer':
      return { title: '3D 视图', params: { ...base } };

    default:
      return { title: type, params: { ...base } };
  }
}

/**
 * 节点位置算法：空画布居中；后续节点逆时针 4 方位偏移 + 小幅随机扰动，
 * 避免叠在一起，便于看到。
 */
function calcPosition(
  viewportCenter: () => { x: number; y: number } | null,
  existingNodesCount: number,
): { x: number; y: number } {
  const center =
    viewportCenter?.() ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const cx = center.x - NODE_SIZE / 2;
  const cy = center.y - NODE_SIZE / 2;

  if (existingNodesCount === 0) {
    return { x: cx, y: cy };
  }

  const cycle = (existingNodesCount - 1) % 4;
  const randX = (Math.random() - 0.5) * 2 * RANDOM_RANGE;
  const randY = (Math.random() - 0.5) * 2 * RANDOM_RANGE;
  switch (cycle) {
    case 0:
      return { x: cx - BASE_OFFSET + randX, y: cy - BASE_OFFSET + randY };
    case 1:
      return { x: cx + BASE_OFFSET + randX, y: cy - BASE_OFFSET + randY };
    case 2:
      return { x: cx + BASE_OFFSET + randX, y: cy + BASE_OFFSET + randY };
    case 3:
    default:
      return { x: cx - BASE_OFFSET + randX, y: cy + BASE_OFFSET + randY };
  }
}

export interface UseNodeFactoryOptions {
  graphRef: MutableRefObject<WorkflowGraph>;
  updateGraph: (
    updater: WorkflowGraph | ((prev: WorkflowGraph) => WorkflowGraph),
  ) => void;
  pushHistory: (type: HistoryEntry['type'], description: string) => void;
  /** 视口中心（flow 坐标）— 由 WorkflowCanvas 内部更新。 */
  viewportCenterRef: MutableRefObject<(() => { x: number; y: number }) | null>;
  /** 新增后激活该节点 — 用于打开节点编辑器。 */
  onAdded?: (nodeId: string) => void;
}

/**
 * 节点创建工厂。
 *
 * 职责：
 * - 生成节点 ID + 标题 + 默认 params（按 type 走 getNodeDefaults 表）
 * - 计算节点位置（视口中心 + 4 方位偏移 + 随机扰动）
 * - 写入 graph + pushHistory
 * - 通知调用方 setActiveNodeId（开编辑器）
 *
 * 注意：viewportCenterRef 由 WorkflowCanvas 在 useReactFlow().screenToFlowPosition
 * 拿到，每次渲染都更新。fallback 到 window.innerWidth/2（粗略）。
 */
export function useNodeFactory({
  graphRef,
  updateGraph,
  pushHistory,
  viewportCenterRef,
  onAdded,
}: UseNodeFactoryOptions) {
  const addNode = useCallback(
    (type: WorkflowNode['type']) => {
      const nodeId = nextNodeId();
      const position = calcPosition(
        () => viewportCenterRef.current?.() ?? null,
        graphRef.current.nodes.length,
      );
      const defaults = getNodeDefaults(type);
      const newNode: WorkflowNode = {
        id: nodeId,
        type,
        title: defaults.title,
        params: defaults.params,
        position,
      };
      updateGraph((prev) => ({
        ...prev,
        nodes: [...prev.nodes, newNode],
      }));
      requestAnimationFrame(() => onAdded?.(nodeId));
      pushHistory('add-node', `新增${newNode.title} (${newNode.id})`);
    },
    [graphRef, updateGraph, pushHistory, viewportCenterRef, onAdded],
  );

  return { addNode };
}

/**
 * 内部：用于测试。导出默认参数表和位置算法。
 */
export const __test = { getNodeDefaults, calcPosition, NODE_SIZE };
