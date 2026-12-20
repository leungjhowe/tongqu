/**
 * litegraph 原型适配层 —— 把 TPS 的 `WorkflowGraph` 映射成 litegraph 的节点/连线规格。
 *
 * ## 为什么放在 workflow-ui 而不是 apps/desktop
 *
 * `@comfyorg/litegraph` 只装在 `packages/workflow-ui` 的 node_modules 里
 * （apps/desktop 的 node_modules 没有它）。本文件**只做纯数据转换**，
 * 对 litegraph 仅用类型/结构定义，不做顶层 runtime import ——
 * 这样页面可以动态 import litegraph，而本文件能被单测直接引用。
 *
 * ## 尺寸取舍
 *
 * 主画布节点统一 325×325。原型按 ComfyUI 观感用紧凑尺寸（来源节点略高、
 * 视图节点最大），因为 canvas 里 325×325 的空卡片信息密度太低，
 * 也不利于对比 pan 帧率（可视节点数会少很多）。
 */
import type { ID } from '@tongqu/shared/types';
import type { NodeType, WorkflowEdge, WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';

/** 节点在 canvas 里的分组（决定标题栏配色）。 */
export type LiteNodeGroup = 'source' | 'process' | 'ai' | 'output' | 'view';

/** 单个节点类型的 canvas 外观规格。 */
export interface LiteNodeTheme {
  /** 中文短标签（ComfyUI 的节点名） */
  label: string;
  /** 标题栏 emoji 图标 */
  icon: string;
  /** 分组 */
  group: LiteNodeGroup;
  /** 标题栏底色 */
  color: string;
  /** 卡片尺寸 [宽, 高] */
  size: [number, number];
  /** 输入端口数 / 输出端口数 */
  slots: { in: number; out: number };
  /**
   * 是否**必须** DOM 才能呈现真实内容。
   * true 的节点在 canvas 里只能画成占位卡片（或降级成静态图）。
   */
  needsDom: boolean;
}

/**
 * 27 种 `NodeType` 的 canvas 外观表。
 *
 * `needsDom` 的判断依据：
 * - 地图（OpenLayers canvas + 瓦片网络请求 + 手势）无法嵌进 litegraph 的单一 canvas
 * - 图表（ECharts 自带 canvas/交互）、表格（可横向滚动、可选中复制文本）依赖 DOM
 * - 图片/文件（`<img>`、上传拖放）依赖 DOM
 * - 3d-viewer 需要 WebGL 独立上下文
 * 其余纯参数型 / 纯数据型节点都能直接在 canvas 里画。
 */
export const LITEGRAPH_THEME: Record<NodeType, LiteNodeTheme> = {
  // ---- 数据源 ----
  data: { label: '文本数据', icon: '📝', group: 'source', color: '#2f6f4f', size: [230, 150], slots: { in: 0, out: 1 }, needsDom: false },
  text: { label: '文本', icon: '📄', group: 'source', color: '#2f6f4f', size: [230, 150], slots: { in: 0, out: 1 }, needsDom: false },
  image: { label: '图片', icon: '🖼️', group: 'source', color: '#2f6f4f', size: [230, 170], slots: { in: 0, out: 1 }, needsDom: true },
  file: { label: '文件', icon: '📎', group: 'source', color: '#2f6f4f', size: [230, 120], slots: { in: 0, out: 1 }, needsDom: true },
  'map-data': { label: '地图数据', icon: '🗺️', group: 'source', color: '#2f6f4f', size: [230, 130], slots: { in: 0, out: 1 }, needsDom: false },
  sensor: { label: '传感器', icon: '📡', group: 'source', color: '#2f6f4f', size: [230, 130], slots: { in: 0, out: 1 }, needsDom: false },
  template: { label: '模板渲染', icon: '📋', group: 'source', color: '#2f6f4f', size: [230, 130], slots: { in: 0, out: 1 }, needsDom: false },

  // ---- 处理 ----
  convert: { label: '格式转换', icon: '🔄', group: 'process', color: '#1f5f6b', size: [230, 130], slots: { in: 1, out: 1 }, needsDom: false },
  transform: { label: '数据变换', icon: '✨', group: 'process', color: '#1f5f6b', size: [230, 130], slots: { in: 1, out: 1 }, needsDom: false },
  filter: { label: '数据过滤', icon: '🔍', group: 'process', color: '#1f5f6b', size: [230, 130], slots: { in: 1, out: 1 }, needsDom: false },
  aggregate: { label: '数据聚合', icon: '📊', group: 'process', color: '#1f5f6b', size: [230, 130], slots: { in: 1, out: 1 }, needsDom: false },
  statistics: { label: '描述统计', icon: '📈', group: 'process', color: '#1f5f6b', size: [230, 130], slots: { in: 1, out: 1 }, needsDom: false },
  spatial: { label: '空间运算', icon: '🧭', group: 'process', color: '#1f5f6b', size: [230, 130], slots: { in: 1, out: 1 }, needsDom: false },
  merge: { label: '数据合并', icon: '🔗', group: 'process', color: '#1f5f6b', size: [230, 130], slots: { in: 2, out: 1 }, needsDom: false },

  // ---- AI ----
  'text-gen': { label: 'AI 文本', icon: '💬', group: 'ai', color: '#5b3f8f', size: [230, 150], slots: { in: 1, out: 1 }, needsDom: false },
  'image-ai': { label: 'AI 图像', icon: '👁️', group: 'ai', color: '#5b3f8f', size: [230, 150], slots: { in: 1, out: 1 }, needsDom: true },
  'spatial-ai': { label: 'AI 空间', icon: '🧠', group: 'ai', color: '#5b3f8f', size: [230, 150], slots: { in: 1, out: 1 }, needsDom: false },
  predict: { label: '趋势预测', icon: '🔮', group: 'ai', color: '#5b3f8f', size: [230, 150], slots: { in: 1, out: 1 }, needsDom: false },

  // ---- 输出 ----
  output: { label: '结果输出', icon: '📤', group: 'output', color: '#7a4a1f', size: [230, 130], slots: { in: 1, out: 0 }, needsDom: false },
  report: { label: '报告生成', icon: '📑', group: 'output', color: '#7a4a1f', size: [230, 130], slots: { in: 2, out: 0 }, needsDom: false },
  'export-file': { label: '文件导出', icon: '💾', group: 'output', color: '#7a4a1f', size: [230, 110], slots: { in: 1, out: 0 }, needsDom: false },
  'export-ppt': { label: 'PPT 导出', icon: '📽️', group: 'output', color: '#7a4a1f', size: [230, 110], slots: { in: 1, out: 0 }, needsDom: false },
  'export-json': { label: 'JSON 导出', icon: '🧾', group: 'output', color: '#7a4a1f', size: [230, 110], slots: { in: 1, out: 0 }, needsDom: false },

  // ---- 视图 ----
  map: { label: '地图视图', icon: '🌍', group: 'view', color: '#8a6a1f', size: [300, 240], slots: { in: 1, out: 0 }, needsDom: true },
  chart: { label: '图表视图', icon: '📉', group: 'view', color: '#8a6a1f', size: [300, 240], slots: { in: 1, out: 0 }, needsDom: true },
  table: { label: '表格视图', icon: '🧮', group: 'view', color: '#8a6a1f', size: [300, 240], slots: { in: 1, out: 0 }, needsDom: true },
  '3d-viewer': { label: '3D 视图', icon: '🧊', group: 'view', color: '#8a6a1f', size: [300, 240], slots: { in: 1, out: 0 }, needsDom: true },
};

/** 一个节点在 canvas 上要画的东西（纯数据）。 */
export interface LiteNodeSpec {
  id: ID;
  type: NodeType;
  /** 用户标题（可能为空 → 回落到主题标签） */
  title: string;
  theme: LiteNodeTheme;
  /** 节点左上角坐标 */
  pos: [number, number];
  /** 卡片内展示的摘要（params 的一行概括） */
  summary: string;
  /** 卡片内次级说明（坐标/图层数量等） */
  detail: string;
  /** 原始 params（原型只用来展示，不执行） */
  params: Record<string, unknown>;
}

/** 一条连线（纯数据）。 */
export interface LiteLinkSpec {
  id: ID;
  from: ID;
  to: ID;
}

/** `buildLiteGraphSpec` 的返回。 */
export interface LiteGraphSpec {
  nodes: LiteNodeSpec[];
  links: LiteLinkSpec[];
  /** 被丢弃的连线（端点节点不存在）—— 原型要显式暴露而不是静默吞掉 */
  droppedLinks: LiteLinkSpec[];
}

/** 把任意值压成一行文本，超长截断。 */
function oneLine(value: unknown, maxChars = 46): string {
  if (value === null || value === undefined) return '';
  const raw = typeof value === 'string' ? value : JSON.stringify(value);
  const flat = raw.replace(/\s+/g, ' ').trim();
  if (flat.length <= maxChars) return flat;
  return `${flat.slice(0, maxChars)}…`;
}

/**
 * 从一个节点的 params 里挑一行最有信息量的摘要。
 *
 * 优先 `content`（文本/数据节点的实际内容），其次模板、来源、图层数，
 * 都没有就退回「参数 N 项」。
 */
export function summarizeParams(type: NodeType, params: Record<string, unknown>): string {
  const theme = LITEGRAPH_THEME[type];
  if (typeof params.content === 'string' && params.content.trim()) {
    return oneLine(params.content);
  }
  if (typeof params.template === 'string' && params.template.trim()) return oneLine(params.template);
  if (typeof params.fileName === 'string' && params.fileName.trim()) return oneLine(params.fileName);
  if (typeof params.title === 'string' && params.title.trim()) return oneLine(params.title);
  if (Array.isArray(params.layers)) return `${params.layers.length} 个图层`;
  const keys = Object.keys(params).filter((k) => k !== 'width' && k !== 'height');
  if (keys.length === 0) return theme.needsDom ? '需 DOM 渲染' : '无参数';
  return `参数 ${keys.length} 项`;
}

/** 次级说明：视图类节点给出尺寸，其余给出坐标系/宽度等关键配置。 */
export function detailOf(type: NodeType, params: Record<string, unknown>): string {
  const theme = LITEGRAPH_THEME[type];
  const parts: string[] = [];
  if (theme.needsDom) parts.push('canvas 无法内嵌真实内容');
  if (typeof params.sourceCrs === 'string') parts.push(`坐标 ${params.sourceCrs.toUpperCase()}`);
  if (typeof params.targetCrs === 'string' && params.targetCrs !== params.sourceCrs) {
    parts.push(`→ ${params.targetCrs.toUpperCase()}`);
  }
  if (typeof params.width === 'number' && typeof params.height === 'number') {
    parts.push(`${params.width}×${params.height}`);
  }
  return parts.join(' · ');
}

/**
 * `WorkflowGraph` → litegraph 绘制规格。
 *
 * 位置直接沿用 `node.position`（缺省时按网格自动排布，避免全部堆在原点）。
 * 连线按 source/target 的 id 配对；端点缺失的连线记入 `droppedLinks`。
 */
export function buildLiteGraphSpec(graph: WorkflowGraph): LiteGraphSpec {
  const nodes: LiteNodeSpec[] = [];
  let fallbackIndex = 0;

  for (const node of graph.nodes as WorkflowNode[]) {
    const theme = LITEGRAPH_THEME[node.type];
    // 未知 type 理论上不会出现（NodeType 是封闭联合），但运行时数据可能脏
    if (!theme) continue;
    const pos: [number, number] = node.position
      ? [node.position.x, node.position.y]
      : [80 + (fallbackIndex % 4) * 380, 80 + Math.floor(fallbackIndex / 4) * 320];
    fallbackIndex += 1;
    nodes.push({
      id: node.id,
      type: node.type,
      title: node.title || theme.label,
      theme,
      pos,
      summary: summarizeParams(node.type, node.params ?? {}),
      detail: detailOf(node.type, node.params ?? {}),
      params: node.params ?? {},
    });
  }

  const known = new Set(nodes.map((n) => n.id));
  const links: LiteLinkSpec[] = [];
  const droppedLinks: LiteLinkSpec[] = [];
  for (const edge of graph.edges as WorkflowEdge[]) {
    const spec: LiteLinkSpec = { id: edge.id, from: edge.source, to: edge.target };
    if (!known.has(edge.source) || !known.has(edge.target) || edge.source === edge.target) {
      droppedLinks.push(spec);
      continue;
    }
    links.push(spec);
  }

  return { nodes, links, droppedLinks };
}

// ---------------------------------------------------------------------------
// litegraph 运行时注册（页面动态 import 后调用）
// ---------------------------------------------------------------------------

/** 尽量少的 litegraph 节点接口（避免把 litegraph 的 d.ts 拖进类型图）。 */
export interface LiteNodeLike {
  pos: number[];
  size: number[];
  title: string;
  type?: string;
  color?: string;
  bgcolor?: string;
  boxcolor?: string;
  shape?: string;
  addInput(name: string, type: string): unknown;
  addOutput(name: string, type: string): unknown;
  connect(slot: number, target: LiteNodeLike, targetSlot: number): unknown;
}

/** `registerNodeType` / `createNode` 所需的最小 LiteGraph 接口。 */
export interface LiteGraphLike {
  registerNodeType(type: string, ctor: new (title?: string, type?: string) => LiteNodeLike): void;
  createNode(type: string): LiteNodeLike | null;
}

/**
 * 注册用的基类构造签名。
 *
 * ⚠️ **必须传 litegraph 真实的 `LGraphNode`**，不能自造一个实现 `LiteNodeLike` 的类：
 * `LGraphCanvas.computeVisibleNodes()` 每帧都会调 `node.updateArea(ctx)`，
 * 再由 `measure()` 算包围盒。自造类没有这些方法 → 首帧就抛
 * `node2.updateArea is not a function`，整页白屏。
 *
 * 所以这里把基类作为参数注入：既能复用真实实现，又让本模块的
 * 测试可以传一个假基类（不依赖 litegraph / canvas）。
 */
export type LiteNodeBaseCtor = new (title?: string, type?: string) => LiteNodeLike;

/** 卡片正文的配色（ComfyUI 深色系）。 */
const CARD_BG = '#1b1b1f';
const CARD_BOX = 'rgba(255,255,255,0.14)';
const TEXT_MAIN = '#e8e8ea';
const TEXT_DIM = '#9a9aa2';
const TEXT_WARN = '#d9a441';

/**
 * 给每一种 NodeType 注册一个 litegraph 节点类。
 *
 * 节点类只负责「画」：标题栏由 litegraph 画，正文（图标 / 摘要 / 提示）
 * 由 `onDrawForeground` 手绘 —— 全程 canvas，没有任何 DOM。
 *
 * @param LiteGraph       运行时传入的 LiteGraph 全局对象
 * @param NodeBase        运行时传入的 litegraph `LGraphNode`（必须是真实类，见 `LiteNodeBaseCtor` 注释）
 */
export function registerTpsNodeTypes(
  LiteGraph: LiteGraphLike,
  NodeBase: LiteNodeBaseCtor,
): void {
  for (const [type, theme] of Object.entries(LITEGRAPH_THEME)) {
    const NodeClass = class extends NodeBase {
      constructor(title?: string, nodeType?: string) {
        super(title ?? theme.label, nodeType ?? type);
        decorateTpsNode(this as unknown as TpsDrawable, theme);
      }
    };
    // 静态属性让 litegraph 的菜单/序列化能认出这个类
    (NodeClass as unknown as { title: string }).title = theme.label;
    LiteGraph.registerNodeType(type, NodeClass as unknown as new (
      title?: string,
      type?: string,
    ) => LiteNodeLike);
  }
}

/** 能画 TPS 卡片正文的最小节点形状（真实 LGraphNode 满足它）。 */
interface TpsDrawable {
  size: number[];
  title?: string;
  type?: string;
  color?: string;
  bgcolor?: string;
  boxcolor?: string;
  shape?: string;
  onDrawForeground?(ctx: CanvasRenderingContext2D): void;
}

/**
 * 给节点实例套上 TPS 的外观：配色、尺寸、正文绘制。
 *
 * 单独抽出来是因为 `LGraphNode` 的 `size` / `color` 等是带 setter 的访问器，
 * 在子类构造器里直接赋值即可生效；而 `onDrawForeground` 直接挂在实例上，
 * 不会污染 litegraph 的类原型。
 */
export function decorateTpsNode(node: TpsDrawable, theme: LiteNodeTheme): void {
  node.color = theme.color;
  node.bgcolor = CARD_BG;
  node.boxcolor = CARD_BOX;
  node.shape = 'round';
  node.size = [theme.size[0], theme.size[1]];

  node.onDrawForeground = function drawTpsCard(this: TpsDrawable, ctx: CanvasRenderingContext2D) {
    const [w, h] = this.size;
    // 尺寸为 0（尚未布局 / 被折叠）时跳过绘制，但**不**跳过初始化 ——
    // 参考 ChartNode 的教训：尺寸 0 就放弃 init 会导致永久空白。
    if (!w || !h) return;
    const pad = 12;
    const titleH = 26;
    const label = theme.label;

    ctx.save();
    ctx.textBaseline = 'top';

    // 图标 + 中文标签
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillStyle = TEXT_MAIN;
    ctx.fillText(theme.icon, pad, titleH + 8);

    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(label, pad + 28, titleH + 12);

    // 用户标题（与类型标签不同时才画，避免重复）
    const customTitle = this.title && this.title !== label ? this.title : '';
    if (customTitle) {
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillStyle = TEXT_DIM;
      ctx.fillText(clip(ctx, customTitle, w - pad * 2), pad, titleH + 34);
    }

    // 摘要 / 次级说明由 createNode 写入实例字段
    const summary = (this as unknown as { __summary?: string }).__summary ?? '';
    const detail = (this as unknown as { __detail?: string }).__detail ?? '';
    let y = titleH + (customTitle ? 54 : 38);
    if (summary) {
      ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = TEXT_MAIN;
      for (const line of wrap(ctx, summary, w - pad * 2, 2)) {
        ctx.fillText(line, pad, y);
        y += 16;
      }
    }
    if (detail) {
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = theme.needsDom ? TEXT_WARN : TEXT_DIM;
      ctx.fillText(clip(ctx, detail, w - pad * 2), pad, Math.min(y + 2, h - 18));
    }
    ctx.restore();
  };
}

/** 按最大宽度裁剪文本，超出加省略号。 */
function clip(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/** 按宽度换行，最多 `maxLines` 行，最后一行溢出加省略号。 */
function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let rest = text;
  while (rest.length > 0 && lines.length < maxLines) {
    if (ctx.measureText(rest).width <= maxWidth) {
      lines.push(rest);
      return lines;
    }
    let cut = rest.length;
    while (cut > 1 && ctx.measureText(rest.slice(0, cut)).width > maxWidth) cut -= 1;
    // 优先在空格处断行，中文没有空格就按字符断
    const space = rest.lastIndexOf(' ', cut);
    const at = space > cut * 0.6 ? space : cut;
    lines.push(rest.slice(0, at));
    rest = rest.slice(at).trimStart();
  }
  if (rest.length > 0 && lines.length === maxLines) {
    lines[maxLines - 1] = clip(ctx, `${lines[maxLines - 1]}…`.replace('……', '…'), maxWidth);
  }
  return lines;
}
