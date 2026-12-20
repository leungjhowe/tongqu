import { describe, it, expect, vi } from 'vitest';
import {
  executePredictNode,
  executeReportNode,
  executeTextGenNode,
  executeTemplateNode,
} from '@tongqu/workflow-core';
import type { WorkflowNode } from '@tongqu/workflow-core';

function makeNode(overrides: Partial<WorkflowNode>): WorkflowNode {
  return {
    id: 'n1',
    type: 'predict',
    title: '测试',
    params: {},
    position: { x: 0, y: 0 },
    ...overrides,
  };
}

describe('executePredictNode', () => {
  it('数组输入 + mean → 返回 [mean]', async () => {
    const node = makeNode({ type: 'predict', params: { method: 'mean' } });
    const result = await executePredictNode(node, { input: [1, 2, 3, 4, 5] });
    expect(result).toEqual([3]);
  });

  it('linear-extrapolate + 2 点 → 计算斜率 + 预测 N 点', async () => {
    const node = makeNode({
      type: 'predict',
      params: { method: 'linear-extrapolate', steps: 3 },
    });
    // last=5, prev=3 → slope=2 → 预测 [7, 9, 11]
    const result = await executePredictNode(node, { input: [1, 3, 5] });
    expect(result).toEqual([7, 9, 11]);
  });

  it('linear-extrapolate + 1 点 → 返回原数组', async () => {
    const node = makeNode({ type: 'predict', params: { method: 'linear-extrapolate' } });
    const result = await executePredictNode(node, { input: [10] });
    expect(result).toEqual([10]);
  });

  it('moving-average + window=3 → 滑窗均值', async () => {
    const node = makeNode({
      type: 'predict',
      params: { method: 'moving-average', window: 3 },
    });
    const result = await executePredictNode(node, { input: [1, 3, 5, 7, 9] });
    // 滑窗 [1,3,5]=[3]、[3,5,7]=[5]、[5,7,9]=[7]
    expect(result).toEqual([3, 5, 7]);
  });

  it('series 对象 → 提取 v 字段', async () => {
    const node = makeNode({ type: 'predict', params: { method: 'mean' } });
    const result = await executePredictNode(node, {
      input: { series: [{ t: 1, v: 10 }, { t: 2, v: 20 }] },
    });
    expect(result).toEqual([15]);
  });

  it('非数组非 series 输入 → 抛错', async () => {
    const node = makeNode({ type: 'predict' });
    await expect(executePredictNode(node, { input: 'oops' })).rejects.toThrow(
      /predict/,
    );
  });

  it('空数组 → 抛错', async () => {
    const node = makeNode({ type: 'predict' });
    await expect(executePredictNode(node, { input: [] })).rejects.toThrow(/可用数值/);
  });

  it('未知 method → 返回原数组', async () => {
    const node = makeNode({ type: 'predict', params: { method: 'unknown-method' } });
    const result = await executePredictNode(node, { input: [1, 2, 3] });
    expect(result).toEqual([1, 2, 3]);
  });

  it('NaN 被过滤', async () => {
    const node = makeNode({ type: 'predict', params: { method: 'mean' } });
    // Number('abc') = NaN，被 filter 掉
    const result = await executePredictNode(node, { input: [1, 'abc' as unknown as number, 3] });
    expect(result).toEqual([2]);
  });

  it('steps 默认 5 + steps 边界（min 1, max 100）', async () => {
    // 显式 steps=0 → 走 min(0, 1) = 1
    const node = makeNode({
      type: 'predict',
      params: { method: 'linear-extrapolate', steps: 0 },
    });
    const result = await executePredictNode(node, { input: [1, 3] });
    expect(result).toHaveLength(1);

    // steps=99999 → 走 max(99999, 1) & min(., 100) = 100
    const node2 = makeNode({
      type: 'predict',
      params: { method: 'linear-extrapolate', steps: 99999 },
    });
    const result2 = await executePredictNode(node2, { input: [1, 3] });
    expect(result2).toHaveLength(100);
  });
});

describe('executeReportNode', () => {
  it('无输入 → 仅 # 标题 + Summary', async () => {
    const node = makeNode({ type: 'report', title: '空报告', params: { title: '我的报告' } });
    const result = await executeReportNode(node, {});
    expect(result).toContain('# 我的报告');
    expect(result).toContain('## Summary');
    expect(result).toContain('输入源: 0');
  });

  it('null/undefined 输入被跳过', async () => {
    const node = makeNode({ type: 'report' });
    const result = await executeReportNode(node, {
      a: null,
      b: undefined,
      c: '真实文本',
    });
    expect(result).toContain('输入源: 1');
    expect(result).toContain('### c');
    expect(result).toContain('真实文本');
    expect(result).not.toContain('### a');
    expect(result).not.toContain('### b');
  });

  it('字符串输入 → 直接嵌入', async () => {
    const node = makeNode({ type: 'report' });
    const result = await executeReportNode(node, { input: 'summary text' });
    expect(result).toContain('summary text');
    expect(result).not.toContain('```json');
  });

  it('对象输入 → JSON code block', async () => {
    const node = makeNode({ type: 'report' });
    const result = await executeReportNode(node, { input: { x: 1, y: 2 } });
    expect(result).toContain('```json');
    expect(result).toContain('"x": 1');
    expect(result).toContain('"y": 2');
  });

  it('多输入 → 每个 input 一个 section', async () => {
    const node = makeNode({ type: 'report' });
    const result = await executeReportNode(node, {
      summary: 'summary',
      data: { rows: 3 },
    });
    expect(result).toContain('### summary');
    expect(result).toContain('### data');
    expect(result).toContain('输入源: 2');
  });

  it('循环引用对象 → fallback String(v)', async () => {
    const node = makeNode({ type: 'report' });
    const obj: Record<string, unknown> = { name: 'x' };
    obj['self'] = obj; // 循环引用 → JSON.stringify 抛错 → catch → String(v)
    const result = await executeReportNode(node, { input: obj });
    expect(result).toContain('### input');
    // String(obj) 给 '[object Object]'，但至少不抛错
    expect(result).toBeTruthy();
  });
});

describe('executeTextGenNode', () => {
  it('ctx.lm 缺失 → 抛错', async () => {
    const node = makeNode({ type: 'text-gen' });
    await expect(
      executeTextGenNode(node, { input: 'hello' }, {}),
    ).rejects.toThrow(/LLM 注入|ctx.lm/);
  });

  it('上游无 input → 抛错', async () => {
    const node = makeNode({ type: 'text-gen' });
    const lm = { complete: vi.fn() };
    await expect(
      executeTextGenNode(node, {}, { lm: lm as never }),
    ).rejects.toThrow(/未提供 prompt/);
  });

  it('空 prompt 抛错', async () => {
    const node = makeNode({ type: 'text-gen' });
    const lm = { complete: vi.fn() };
    await expect(
      executeTextGenNode(node, { input: '   ' }, { lm: lm as never }),
    ).rejects.toThrow(/未提供 prompt/);
  });

  it('正常调用 lm.complete → 返回 content', async () => {
    const node = makeNode({ type: 'text-gen' });
    const lm = { complete: vi.fn().mockResolvedValue({ content: 'AI 回复' }) };
    const result = await executeTextGenNode(
      node,
      { input: 'user prompt' },
      { lm: lm as never, signal: undefined },
    );
    expect(result).toBe('AI 回复');
    expect(lm.complete).toHaveBeenCalledTimes(1);
    const args = lm.complete.mock.calls[0]?.[0];
    // 必须是空串而非字面量 'default'：provider 用 `req.model || config.model`
    // 选模型，传 'default' 会把非法模型名发给 API（MiniMax 直接 400）
    expect(args?.model).toBe('');
    expect(args?.messages).toHaveLength(1);
    expect(args?.messages[0]?.content).toBe('user prompt');
  });

  it('params.model 为纯空格 → 归一化为空串（回落全局模型）', async () => {
    const node = makeNode({ type: 'text-gen', params: { model: '   ' } });
    const lm = { complete: vi.fn().mockResolvedValue({ content: 'ok' }) };
    await executeTextGenNode(node, { input: 'q' }, { lm: lm as never });
    expect(lm.complete.mock.calls[0]?.[0]?.model).toBe('');
  });

  it('剥离开头的 <think> 推理段（MiniMax M3 / DeepSeek-R1 等）', async () => {
    const node = makeNode({ type: 'text-gen' });
    const lm = {
      complete: vi.fn().mockResolvedValue({
        content: '<think>We need answer in Chinese, 3 bullets.</think>\n\n1. 结论一\n2. 结论二',
      }),
    };
    const result = await executeTextGenNode(node, { input: 'q' }, { lm: lm as never });
    expect(result).toBe('1. 结论一\n2. 结论二');
    expect(result).not.toContain('<think>');
  });

  it('<think> 未闭合（被 max_tokens 截断）→ 返回空串', async () => {
    const node = makeNode({ type: 'text-gen' });
    const lm = {
      complete: vi.fn().mockResolvedValue({ content: '<think>We need answer in Chinese, 3 bul' }),
    };
    const result = await executeTextGenNode(node, { input: 'q' }, { lm: lm as never });
    expect(result).toBe('');
  });

  it('正文里提到 <think> 但不在开头 → 原样保留（不误伤）', async () => {
    const node = makeNode({ type: 'text-gen' });
    const lm = {
      complete: vi.fn().mockResolvedValue({ content: '这段代码会输出 <think> 标签' }),
    };
    const result = await executeTextGenNode(node, { input: 'q' }, { lm: lm as never });
    expect(result).toBe('这段代码会输出 <think> 标签');
  });

  it('systemPrompt 注入 → messages[0] 是 system', async () => {
    const node = makeNode({
      type: 'text-gen',
      params: { systemPrompt: '你是助手', model: 'gpt-4', temperature: 0.7, maxTokens: 100 },
    });
    const lm = { complete: vi.fn().mockResolvedValue({ content: 'ok' }) };
    await executeTextGenNode(node, { input: 'q' }, { lm: lm as never });
    const args = lm.complete.mock.calls[0]?.[0];
    expect(args?.model).toBe('gpt-4');
    expect(args?.temperature).toBe(0.7);
    expect(args?.maxTokens).toBe(100);
    expect(args?.messages).toHaveLength(2);
    expect(args?.messages[0]?.role).toBe('system');
    expect(args?.messages[0]?.content).toBe('你是助手');
    expect(args?.messages[1]?.role).toBe('user');
  });

  it('lm.complete 抛错 → 透传', async () => {
    const node = makeNode({ type: 'text-gen' });
    const lm = { complete: vi.fn().mockRejectedValue(new Error('LLM 故障')) };
    await expect(
      executeTextGenNode(node, { input: 'q' }, { lm: lm as never }),
    ).rejects.toThrow(/LLM 故障/);
  });
});

describe('executeTemplateNode', () => {
  it('基本 {{input}} 替换', async () => {
    const node = makeNode({
      type: 'template',
      params: { template: '你好 {{input}}' },
    });
    const result = await executeTemplateNode(node, { input: '世界' });
    expect(result).toBe('你好 世界');
  });

  it('{{var.x}} 替换', async () => {
    const node = makeNode({
      type: 'template',
      params: { template: '{{var.city}}你好', variables: { city: '东莞' } },
    });
    const result = await executeTemplateNode(node, {});
    expect(result).toBe('东莞你好');
  });

  it('多个占位符混合', async () => {
    const node = makeNode({
      type: 'template',
      params: {
        template: '报告：{{var.title}} — {{input}}',
        variables: { title: '周报' },
      },
    });
    const result = await executeTemplateNode(node, { input: '完成' });
    expect(result).toBe('报告：周报 — 完成');
  });

  it('未知占位符保留原样', async () => {
    const node = makeNode({
      type: 'template',
      params: { template: '你好 {{unknown}}' },
    });
    const result = await executeTemplateNode(node, {});
    expect(result).toBe('你好 {{unknown}}');
  });

  it('var 不存在 → 空字符串', async () => {
    const node = makeNode({
      type: 'template',
      params: { template: 'X={{var.missing}}', variables: {} },
    });
    const result = await executeTemplateNode(node, {});
    expect(result).toBe('X=');
  });

  it('空 template + 空 input → 空字符串', async () => {
    const node = makeNode({ type: 'template', params: {} });
    const result = await executeTemplateNode(node, {});
    expect(result).toBe('');
  });

  it('占位符有空格 + 大小写', async () => {
    const node = makeNode({
      type: 'template',
      params: { template: 'A={{  input  }}' },
    });
    const result = await executeTemplateNode(node, { input: 'x' });
    expect(result).toBe('A=x');
  });

  it('无 input 字段 → 视为空字符串', async () => {
    const node = makeNode({
      type: 'template',
      params: { template: '[{{input}}]' },
    });
    const result = await executeTemplateNode(node, {});
    expect(result).toBe('[]');
  });
});