import type { WorkflowNode } from '../types';

/**
 * 执行 text 节点。
 * text 节点就是 data 节点的语义化别名（强调承载文本内容），
 * 行为完全一致：优先返回 params.content，否则透传 inputs.input。
 */
export async function executeTextNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const content = node.params.content;
  if (content !== undefined && content !== null) return content;
  if (inputs.input !== undefined) return inputs.input;
  return null;
}