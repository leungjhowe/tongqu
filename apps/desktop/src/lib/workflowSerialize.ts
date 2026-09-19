import type { WorkflowGraph } from '@tongqu/workflow-core';

/** 空工作流图（初始状态）。 */
export const EMPTY_GRAPH: WorkflowGraph = {
  id: 'graph',
  name: '',
  nodes: [],
  edges: [],
};

/** 把 graph 序列化为 JSON 字符串。 */
export function serializeGraph(graph: WorkflowGraph): string {
  return JSON.stringify(graph);
}

/** 解析 graph_data，失败时回退到空图。 */
export function parseGraphData(
  raw: string | null | undefined,
  fallback: WorkflowGraph,
): WorkflowGraph {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray(parsed.nodes) &&
      Array.isArray(parsed.edges)
    ) {
      return parsed as WorkflowGraph;
    }
  } catch {
    // fallthrough
  }
  return fallback;
}

/** 生成节点 ID（递增 + 时间戳确保唯一性）。 */
let nodeCounter = 0;
export function nextNodeId(): string {
  return `node-${Date.now()}-${++nodeCounter}`;
}

/** 生成历史条目 ID。 */
let historyCounter = 0;
export function nextHistoryId(): string {
  return `hist-${Date.now()}-${++historyCounter}`;
}