import type { ExecutionContext, WorkflowNode } from '../types';

/**
 * 执行 image-ai 节点 —— 真正调图片生成 API。
 *
 * ## 历史
 *
 * 这个执行器原本直接抛「暂未实现」：
 *
 * ```
 * image-ai 节点 "..." 暂未实现（需要图片生成 API：OpenAI DALL-E / Stability / Replicate）
 * ```
 *
 * 理由是当时 `ai-core` 只有 `LLMService.complete`（文本）。
 * 但**图片生成能力其实早就在 ai-core 里了** —— `LLMService.generateImage`
 * 走 `/images/generations` 接口，OpenAI-compatible provider（豆包 Seedream、
 * OpenAI 等）都能用。只是没人把它接到执行器上。
 *
 * 现在接上了：workflow-core 通过 `ctx.image` 拿注入的能力
 * （与 `ctx.lm` 同样的依赖注入模式，workflow-core 不直接依赖 ai-core）。
 *
 * ## 产出
 *
 * 返回 `{ src, mimeType, width, height }` —— 与 `ImageNodeOutput` 结构一致，
 * image 节点的渲染层能直接显示。
 */
export async function executeImageAiNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
  ctx: Pick<ExecutionContext, 'image' | 'lm' | 'signal'> = {},
): Promise<unknown> {
  if (!ctx.image) {
    throw new Error(
      `image-ai 节点 "${node.title}" 需要图片生成能力（ctx.image），但未注入。` +
        '请在「设置」配置支持图片生成的模型（如豆包 Seedream / OpenAI 图像模型）并检查 API key。',
    );
  }

  // ── prompt：节点参数优先，其次上游输入 ──
  const paramPrompt = typeof node.params.prompt === 'string' ? node.params.prompt.trim() : '';
  const upstreamText = typeof inputs.input === 'string' ? inputs.input.trim() : '';
  const prompt = paramPrompt || upstreamText;

  if (!prompt) {
    throw new Error(
      `image-ai 节点 "${node.title}" 没有生成提示词 —— 请填写 params.prompt 或连接上游文本节点。`,
    );
  }

  const size = typeof node.params.size === 'string' && node.params.size.trim() !== ''
    ? node.params.size.trim()
    : '1024x1024';

  // ── 参考图（图生图）──
  // 上游若是图片节点，取它的 src；也允许 params.image 显式指定
  const paramImage = typeof node.params.image === 'string' ? node.params.image.trim() : '';
  const upstreamImage = typeof inputs.image === 'string' ? inputs.image.trim() : '';
  const reference = paramImage || upstreamImage || undefined;

  const model = typeof node.params.model === 'string' ? node.params.model.trim() : '';

  const res = await ctx.image.generate({
    // model 必须传空串而不是 'default'：provider 用 `req.model || this.config.model`
    // 决定模型，传 'default' 会把非法模型名原样发给 API
    model,
    prompt,
    size,
    image: reference,
    signal: ctx.signal,
  });

  const src = res.imageDataUrl ?? res.imageUrl;
  if (!src) {
    throw new Error(`image-ai 节点 "${node.title}" 图片生成失败：接口没有返回图片数据。`);
  }

  // 解析尺寸（拿不到就用默认值 —— 渲染层只需要知道大致尺寸）
  const [w, h] = parseSize(size);

  return {
    src,
    mimeType: inferMimeType(src),
    width: w,
    height: h,
    /** 保留 prompt，方便 UI 展示「这张图是用什么生成的」 */
    prompt,
    /** 是否图生图 */
    reference,
  };
}

/** 从 "1024x1024" 解析宽高 */
function parseSize(size: string): [number, number] {
  const m = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(size.trim());
  if (!m) return [1024, 1024];
  return [Number(m[1]), Number(m[2])];
}

/** 从 data URL / URL 推断 MIME 类型 */
function inferMimeType(src: string): string {
  if (src.startsWith('data:image/')) {
    const m = /^data:(image\/[a-z+]+);/i.exec(src);
    if (m) return m[1].toLowerCase();
  }
  if (/\.png(\?|$)/i.test(src)) return 'image/png';
  if (/\.jpe?g(\?|$)/i.test(src)) return 'image/jpeg';
  if (/\.webp(\?|$)/i.test(src)) return 'image/webp';
  if (/\.gif(\?|$)/i.test(src)) return 'image/gif';
  return 'image/png';
}
