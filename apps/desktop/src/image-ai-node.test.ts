/**
 * image-ai 节点测试。
 *
 * ## 为什么这组测试重要
 *
 * 这个执行器原本直接抛「暂未实现」，理由是「ai-core 只有文本能力」。
 * 但**图片生成能力早就在 ai-core 里了**（`LLMService.generateImage` 走
 * `/images/generations`）—— 只是没人接。
 *
 * 接上之后要保证：
 * - 真的调到了 `ctx.image.generate`
 * - prompt 取值正确（params.prompt 优先于上游）
 * - 产出结构与 `ImageNodeOutput` 一致（UI 层要能直接渲染）
 * - 没注入能力时给出**可操作**的中文错误（不是「暂未实现」）
 */
import { describe, it, expect } from 'vitest';
import { executeImageAiNode } from '@tongqu/workflow-core';
import type { WorkflowNode, ImageGenerator } from '@tongqu/workflow-core';

function makeNode(params: Record<string, unknown>): WorkflowNode {
  return {
    id: 'n1',
    type: 'image-ai',
    title: 'AI 图像',
    params,
    position: { x: 0, y: 0 },
  } as unknown as WorkflowNode;
}

/** 造一个 mock 图片生成器 */
function makeGen(
  result: { imageDataUrl?: string | null; imageUrl?: string | null },
): { gen: ImageGenerator; calls: unknown[] } {
  const calls: unknown[] = [];
  const gen: ImageGenerator = {
    async generate(req) {
      calls.push(req);
      return result;
    },
  };
  return { gen, calls };
}

const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('executeImageAiNode — 图片生成', () => {
  it('调用 ctx.image.generate 并返回图片结构', async () => {
    const { gen, calls } = makeGen({ imageDataUrl: PNG_1PX });
    const node = makeNode({ prompt: '东莞 CBD 航拍' });
    const out = (await executeImageAiNode(node, {}, { image: gen })) as Record<string, unknown>;

    expect(calls).toHaveLength(1);
    expect((calls[0] as { prompt: string }).prompt).toBe('东莞 CBD 航拍');
    expect(out.src).toBe(PNG_1PX);
    expect(out.mimeType).toBe('image/png');
    expect(out.width).toBe(1024);
    expect(out.height).toBe(1024);
  });

  it('params.prompt 优先于上游输入', async () => {
    const { gen, calls } = makeGen({ imageDataUrl: PNG_1PX });
    const node = makeNode({ prompt: '参数里的提示词' });
    await executeImageAiNode(node, { input: '上游的提示词' }, { image: gen });
    expect((calls[0] as { prompt: string }).prompt).toBe('参数里的提示词');
  });

  it('没有 params.prompt 时用上游输入', async () => {
    const { gen, calls } = makeGen({ imageDataUrl: PNG_1PX });
    const node = makeNode({});
    await executeImageAiNode(node, { input: '上游的提示词' }, { image: gen });
    expect((calls[0] as { prompt: string }).prompt).toBe('上游的提示词');
  });

  it('size 参数透传', async () => {
    const { gen, calls } = makeGen({ imageDataUrl: PNG_1PX });
    const node = makeNode({ prompt: 'x', size: '512x512' });
    const out = (await executeImageAiNode(node, {}, { image: gen })) as Record<string, unknown>;
    expect((calls[0] as { size: string }).size).toBe('512x512');
    expect(out.width).toBe(512);
    expect(out.height).toBe(512);
  });

  it('图生图：上游图片作为参考图', async () => {
    const { gen, calls } = makeGen({ imageDataUrl: PNG_1PX });
    const node = makeNode({ prompt: '把它变成夜景' });
    await executeImageAiNode(node, { image: 'https://example.com/a.png' }, { image: gen });
    expect((calls[0] as { image?: string }).image).toBe('https://example.com/a.png');
  });

  it('没有注入能力 → 给出可操作的中文错误（不是「暂未实现」）', async () => {
    const node = makeNode({ prompt: 'x' });
    await expect(executeImageAiNode(node, {}, {})).rejects.toThrow(/图片生成能力/);
    await expect(executeImageAiNode(node, {}, {})).rejects.not.toThrow(/暂未实现/);
  });

  it('没有提示词 → 明确报错', async () => {
    const { gen } = makeGen({ imageDataUrl: PNG_1PX });
    const node = makeNode({});
    await expect(executeImageAiNode(node, {}, { image: gen })).rejects.toThrow(/提示词/);
  });

  it('接口没返回图片 → 报错', async () => {
    const { gen } = makeGen({ imageDataUrl: null, imageUrl: null });
    const node = makeNode({ prompt: 'x' });
    await expect(executeImageAiNode(node, {}, { image: gen })).rejects.toThrow(/图片生成失败/);
  });

  it('返回远程 URL 时也能工作', async () => {
    const { gen } = makeGen({ imageUrl: 'https://example.com/out.png' });
    const node = makeNode({ prompt: 'x' });
    const out = (await executeImageAiNode(node, {}, { image: gen })) as Record<string, unknown>;
    expect(out.src).toBe('https://example.com/out.png');
    expect(out.mimeType).toBe('image/png');
  });

  it('model 传空串（让 provider 回落到全局选中模型）', async () => {
    const { gen, calls } = makeGen({ imageDataUrl: PNG_1PX });
    const node = makeNode({ prompt: 'x' });
    await executeImageAiNode(node, {}, { image: gen });
    expect((calls[0] as { model: string }).model).toBe('');
  });

  it('生成失败时把底层错误透传出来', async () => {
    const gen: ImageGenerator = {
      async generate() {
        throw new Error('图片生成 API error 401: invalid key');
      },
    };
    const node = makeNode({ prompt: 'x' });
    await expect(executeImageAiNode(node, {}, { image: gen })).rejects.toThrow(/401/);
  });
});
