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

  const req = {
    model: (node.params.model as string) ?? 'default',
    messages,
    temperature: node.params.temperature as number | undefined,
    maxTokens: node.params.maxTokens as number | undefined,
    signal: ctx.signal,
  };
  const res = await ctx.lm.complete(req);
  return res.content;
}