import type { WorkflowNode } from '../types';

/**
 * 执行 data 节点。
 * data 节点是数据源，直接输出 params.content 或 inputs（如果有上游输入的话）。
 */
export async function executeDataNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  // data 节点没有上游时，输出自身 content；有上游时，把上游输出合并到 inputs
  const content = node.params.content;
  if (content !== undefined && content !== null) {
    return content;
  }
  // 如果没有 content 但有 input，透传
  if (inputs.input !== undefined) {
    return inputs.input;
  }
  return null;
}
