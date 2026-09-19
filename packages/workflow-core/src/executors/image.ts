import type { WorkflowNode, ImageNodeOutput } from '../types';

/** 图片节点：输出图片数据（base64 URL 或 raw data） */
export async function executeImageNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<ImageNodeOutput | null> {
  const src = node.params.src as string | undefined;
  if (!src) return null;

  // 如果 src 是 data URL 或 http URL，直接返回
  if (src.startsWith('data:') || src.startsWith('http')) {
    const mimeType = src.startsWith('data:')
      ? src.split(';')[0].split(':')[1]
      : 'image/png';
    return {
      src,
      mimeType,
      width: (node.params.width as number) ?? 0,
      height: (node.params.height as number) ?? 0,
      thumbnail: src,
    };
  }

  // 如果有上游输入是图片数据，透传
  if (inputs.input && typeof inputs.input === 'object') {
    return inputs.input as ImageNodeOutput;
  }

  return null;
}
