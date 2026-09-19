import type { WorkflowNode } from '../types';

/**
 * 执行 image-ai 节点。
 *
 * 当前状态：graceful 失败 + 清晰错误信息。
 *
 * 未来扩展点：
 * - 接入 ai-core 的 generateImage（图片生成 provider）
 * - params.prompt + params.model + params.size
 *
 * 现阶段 ai-core 的 LLMService.complete 只生成文本，图片生成 API 需要
 * 单独接（OpenAI DALL-E / Stability / Replicate）。在没有真实后端实现前，
 * 不假装能跑，避免给用户误导。
 */
export async function executeImageAiNode(
  node: WorkflowNode,
  _inputs: Record<string, unknown>,
): Promise<unknown> {
  throw new Error(
    `image-ai 节点 "${node.title}" 暂未实现（需要图片生成 API：OpenAI DALL-E / Stability / Replicate）。当前 AI 能力仅支持 text-gen。`,
  );
}