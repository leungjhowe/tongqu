import type { WorkflowNode } from '../types';

/**
 * 执行 output 节点。
 * 格式化输出，附加节点元数据（id、title、时间戳）。
 */
export async function executeOutputNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  return {
    nodeId: node.id,
    title: node.title,
    result: inputs.input ?? null,
    timestamp: Date.now(),
  };
}
