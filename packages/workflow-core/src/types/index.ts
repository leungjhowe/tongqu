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

export interface MapLayerSpec {
  id: string;
  type: 'heatmap' | 'flow' | 'choropleth' | 'base' | 'marker' | 'line';
  source: string;
  visible?: boolean;
  opacity?: number;
  style?: Record<string, unknown>;
}
