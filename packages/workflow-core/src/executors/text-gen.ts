import type { ExecutionContext, WorkflowNode } from '../types';

/**
 * 执行 text-gen 节点。
 * 调 ctx.lm.complete() 让 LLM 生成文本。
 *
 * 参数：
 * - systemPrompt（可选）：system message
 * - model（可选）：模型标识（透传给 lm）
 * - temperature（可选，0-1）
 * - maxTokens（可选）
 */
export async function executeTextGenNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
  ctx: Pick<ExecutionContext, 'lm' | 'signal'>,
): Promise<string> {
  if (!ctx.lm) {
    throw new Error(
      `text-gen 节点 "${node.title}" 需要 LLM 注入，但 ctx.lm 未提供。请在 Settings 配置 API key。`,
    );
  }

  const prompt = String(inputs.input ?? '');
  if (!prompt.trim()) {
    throw new Error(`text-gen 节点 "${node.title}" 上游未提供 prompt`);
  }

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  const systemPrompt = node.params.systemPrompt as string | undefined;
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: prompt });

  // model 必须传空串而不是字面量 'default'：
  // ai-core 的 provider 用 `req.model || this.config.model` 决定模型，
  // 传 'default' 会把这个非法模型名原样发给 API（MiniMax 直接 400 unknown model）。
  // 留空串让 provider 回落到 Settings 里全局选中的模型。
  const model = (node.params.model as string | undefined)?.trim() ?? '';
  const req = {
    model,
    messages,
    temperature: node.params.temperature as number | undefined,
    maxTokens: node.params.maxTokens as number | undefined,
    signal: ctx.signal,
  };
  const res = await ctx.lm.complete(req);
  // 推理模型（MiniMax M3 / DeepSeek-R1 等）会把思考过程以 <think>…</think>
  // 内联进 content，直接回写节点会把思考过程当正文显示。剥离掉。
  return stripThinkTags(res.content);
}

/**
 * 剥离开头的 `<think>…</think>` 推理段。
 *
 * 只处理「以 <think> 开头」的情况，避免误伤正文里恰好提到标签的内容。
 * 标签未闭合（被 max_tokens 截断）时整体丢弃——那说明没产出正文。
 */
function stripThinkTags(content: string): string {
  const trimmed = content.trimStart();
  if (!trimmed.startsWith('<think>')) return content;
  const close = trimmed.indexOf('</think>');
  if (close === -1) return '';
  return trimmed.slice(close + '</think>'.length).trimStart();
}