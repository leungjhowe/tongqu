import type { WorkflowNode, FileNodeOutput } from '../types';

/** 文件节点：解析文件元数据 */
export async function executeFileNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<FileNodeOutput | null> {
  const name = node.params.name as string | undefined;
  const size = node.params.size as number | undefined;
  const mimeType = node.params.mimeType as string | undefined;

  if (!name) {
    // 尝试从上游获取
    if (inputs.input && typeof inputs.input === 'object') {
      return inputs.input as FileNodeOutput;
    }
    return null;
  }

  return {
    name,
    size: size ?? 0,
    mimeType: mimeType ?? 'application/octet-stream',
  };
}
