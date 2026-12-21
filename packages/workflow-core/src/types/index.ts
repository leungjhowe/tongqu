import type { ID } from '@tongqu/shared/types';

/** 端口数据类型 */
export type PortType = 'text' | 'number' | 'table' | 'geojson' | 'image' | 'file' | 'any';

/** 端口规格 */
export interface PortSpec {
  name: string;
  type: PortType;
  required?: boolean;
  multiple?: boolean;
}

/** 所有节点类型 */
export type NodeType =
  | 'data' | 'transform' | 'output'
  | 'text' | 'image' | 'file' | 'map-data' | 'sensor' | 'template'
  | 'filter' | 'aggregate' | 'spatial' | 'convert' | 'statistics' | 'merge'
  | 'text-gen' | 'image-ai' | 'spatial-ai' | 'predict'
  | 'export-file' | 'export-ppt' | 'export-json' | 'report'
  | 'map' | 'chart' | 'table' | '3d-viewer';

export interface WorkflowNode {
  id: ID;
  type: NodeType;
  title: string;
  params: Record<string, unknown>;
  position?: { x: number; y: number };
  inputs?: PortSpec[];
  outputs?: PortSpec[];
  /** Persisted content/parameter snapshots. Display-only view nodes do not use this. */
  versions?: NodeDataVersion[];
}

/** A restorable node state, including the prompt and generated output when present. */
export interface NodeDataVersion {
  id: string;
  createdAt: number;
  title: string;
  params: Record<string, unknown>;
  prompt: string;
  output?: unknown;
}

export interface WorkflowEdge {
  id: ID;
  source: ID;
  target: ID;
  sourceHandle?: string;
  targetHandle?: string;
}

export interface WorkflowGraph {
  id: ID;
  name: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface ExecutionContext {
  graph: WorkflowGraph;
  inputs: Record<string, unknown>;
  signal?: AbortSignal;
  /**
   * 节点执行进度回调。每个节点 start / end 时调用，
   * UI 可以据此实时更新节点状态（成功/失败/进行中）。
   */
  onProgress?: (event: ExecutionProgressEvent) => void;
  /**
   * 可选的 LLM 调用依赖接口。text-gen / image-ai 等节点需要它。
   * workflow-core 不依赖 ai-core，由调用方（desktop）在 execute() 之前注入。
   */
  lm?: ChatCompleter;
  /**
   * 可选的图片生成能力。image-ai 节点需要它。
   *
   * 单独一个接口而不是塞进 `lm` —— 文本模型和图片模型是两类能力，
   * 混在一个接口里会让「只有文本能力的 provider」也被当成能生图。
   */
  image?: ImageGenerator;
  /** 可选的导出能力。export-ppt 等节点需要它。 */
  export?: ExportDriver;
}

/**
 * 抽象图片生成接口，与 ai-core 的 ImageGenRequest / ImageGenResponse 兼容。
 */
export interface ImageGenerator {
  generate(req: ImageRequest): Promise<ImageResponse>;
}

export interface ImageRequest {
  model?: string;
  prompt: string;
  size?: string;
  /** 参考图（data URL 或 http URL）—— 图生图 */
  image?: string;
  signal?: AbortSignal;
}

export interface ImageResponse {
  /** data URL（`data:image/png;base64,...`） */
  imageDataUrl?: string | null;
  /** 远程图片 URL */
  imageUrl?: string | null;
}

/**
 * 抽象 LLM 调用接口，与 ai-core 的 LLMRequest / LLMResponse 兼容。
 * workflow-core 不直接依赖 ai-core，避免循环依赖。
 */
export interface ChatCompleter {
  complete(req: ChatRequest): Promise<ChatResponse>;
}

export interface ChatRequest {
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface ChatResponse {
  content: string;
}

/**
 * 抽象导出接口。export-ppt / export-pdf / export-docx 都走这里。
 */
export interface ExportDriver {
  /** 导出工作流为 PPT（PowerPoint）。返回下载的文件名 + 大小 */
  exportPpt(input: ExportPptInput): Promise<{ fileName: string; size: number }>;
}

export interface ExportPptInput {
  graph: WorkflowGraph;
  /** 节点 ID → 产出（输出值）的映射 */
  nodeOutputs: Record<string, unknown>;
  /** PPT 标题 */
  title?: string;
  /** 用于在演示文稿中插入已生成的工作流缩略图。 */
  pngDataUrl?: string;
}

/** 执行过程中上报的状态事件 */
export type NodeExecutionStatus = 'idle' | 'running' | 'success' | 'error';

export interface ExecutionProgressEvent {
  nodeId: ID;
  status: NodeExecutionStatus;
  /** 产出结果（仅 end 时设置） */
  output?: unknown;
  /** 错误信息（仅 error 时设置） */
  error?: string;
  /** 自时间戳 */
  ts: number;
}

export interface ExecutionResult {
  outputs: Record<string, unknown>;
  logs: Array<{ nodeId: ID; level: 'info' | 'warn' | 'error'; message: string; ts: number }>;
  durationMs: number;
}

export interface ImageNodeOutput {
  src: string;
  mimeType: string;
  width: number;
  height: number;
  thumbnail?: string;
}

export interface FileNodeOutput {
  name: string;
  size: number;
  mimeType: string;
  parsed?: unknown;
}

/**
 * 地图图层规格。
 *
 * **字段名必须与 `@tongqu/gis-core` 的 `MapLayerSpec` 完全一致** ——
 * map 执行器产出的图层要交给 gis-core 的 `addLayer` 渲染，字段名对不上
 * 就会静默画不出来（历史遗留的 `type` / `style` / `opacity` 字段名
 * 与 gis-core 的 `kind` / `options` 不兼容，已统一）。
 *
 * - `kind: 'line'` + `options.lines` → 飞线图层（弧线 + 终点圆点 + 城市标签）
 * - 其余 kind → GeoJSON / 内联要素图层
 */
export interface MapLayerSpec {
  id: string;
  kind: 'heatmap' | 'flow' | 'choropleth' | 'base' | 'line';
  name: string;
  visible: boolean;
  source: 'csv' | 'geojson' | 'wms' | 'wfs' | 'inline';
  options?: Record<string, unknown>;
}
