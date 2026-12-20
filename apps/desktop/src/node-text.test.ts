/**
 * NodeEditor 卡片文本解析测试（nodeText.ts 纯函数）。
 *
 * 覆盖的核心问题：Run 之后 text-gen 等节点的执行产出必须显示在画布卡片上，
 * 而不是继续显示 params.content 里的静态占位文案。
 */
import { describe, it, expect } from 'vitest';
import {
  resolveNodeText,
  toDisplayText,
  unwrapOutput,
  fitFontRatio,
  fitNodeTextPadding,
  MAX_OUTPUT_TEXT_CHARS,
  BASE_FONT_RATIO,
  MIN_FONT_RATIO,
} from '@tongqu/workflow-ui';

describe('toDisplayText', () => {
  it('null / undefined → null', () => {
    expect(toDisplayText(null)).toBeNull();
    expect(toDisplayText(undefined)).toBeNull();
  });

  it('纯空白字符串 → null（避免空产出顶掉静态内容）', () => {
    expect(toDisplayText('')).toBeNull();
    expect(toDisplayText('   \n\t ')).toBeNull();
  });

  it('有内容的字符串原样返回（保留首尾空白）', () => {
    expect(toDisplayText('  hello  ')).toBe('  hello  ');
  });

  it('数字 / 布尔 / bigint → String()', () => {
    expect(toDisplayText(0)).toBe('0');
    expect(toDisplayText(-1.5)).toBe('-1.5');
    expect(toDisplayText(false)).toBe('false');
    expect(toDisplayText(10n)).toBe('10');
  });

  it('对象 / 数组 → 缩进 JSON', () => {
    expect(toDisplayText({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(toDisplayText([1, 2])).toBe('[\n  1,\n  2\n]');
  });

  it('循环引用 → null（不抛错）', () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(toDisplayText(a)).toBeNull();
  });

  it('超长 JSON → null（避免把几十万字符塞进 DOM）', () => {
    const huge = { blob: 'x'.repeat(MAX_OUTPUT_TEXT_CHARS) };
    expect(toDisplayText(huge)).toBeNull();
  });

  it('function / symbol → null', () => {
    expect(toDisplayText(() => 1)).toBeNull();
    expect(toDisplayText(Symbol('s'))).toBeNull();
  });
});

describe('unwrapOutput', () => {
  it('output 节点：剥掉 {nodeId, title, result, timestamp} 信封', () => {
    const wrapped = {
      nodeId: 'n1',
      title: '输出',
      result: '真正的结果',
      timestamp: 1733800000000,
    };
    expect(unwrapOutput(wrapped, 'output')).toBe('真正的结果');
  });

  it('output 节点信封里的 result 是对象也照样剥', () => {
    const wrapped = { nodeId: 'n1', title: '输出', result: { a: 1 }, timestamp: 1 };
    expect(unwrapOutput(wrapped, 'output')).toEqual({ a: 1 });
  });

  it('非 output 节点：原样返回，不做任何猜测', () => {
    const wrapped = { nodeId: 'n1', title: '输出', result: 'x', timestamp: 1 };
    expect(unwrapOutput(wrapped, 'text-gen')).toBe(wrapped);
    expect(unwrapOutput(wrapped, undefined)).toBe(wrapped);
  });

  it('形状对不上（缺 result / 缺 nodeId）→ 原样返回', () => {
    const noResult = { nodeId: 'n1', title: '输出', timestamp: 1 };
    expect(unwrapOutput(noResult, 'output')).toBe(noResult);
    const noNodeId = { title: '输出', result: 'x' };
    expect(unwrapOutput(noNodeId, 'output')).toBe(noNodeId);
  });

  it('数组 / null / 原始值 → 原样返回', () => {
    expect(unwrapOutput([1, 2], 'output')).toEqual([1, 2]);
    expect(unwrapOutput(null, 'output')).toBeNull();
    expect(unwrapOutput('str', 'output')).toBe('str');
  });
});

describe('resolveNodeText', () => {
  const AI_OUTPUT = '### 东莞路口早高峰分析\n\n**提交人：TPS 演示**';

  it('Bug 5 回归：AI 产出优先于静态占位文案', () => {
    const r = resolveNodeText({
      output: AI_OUTPUT,
      paramsContent: '**AI 文本生成**\n\n需在「设置」配置 API key 后运行。',
      title: 'AI 文本生成',
      type: 'text-gen',
    });
    expect(r.source).toBe('output');
    expect(r.text).toBe(AI_OUTPUT);
  });

  it('未运行时（output undefined）→ 显示 params.content', () => {
    const r = resolveNodeText({
      output: undefined,
      paramsContent: '静态内容',
      title: '文本',
    });
    expect(r.source).toBe('params');
    expect(r.text).toBe('静态内容');
  });

  it('output 与 params.content 完全一致 → 仍按 params（保持可编辑）', () => {
    const r = resolveNodeText({
      output: '同样的文本',
      paramsContent: '同样的文本',
      title: '文本',
      type: 'text',
    });
    expect(r.source).toBe('params');
  });

  it('无 params.content → 回落 title', () => {
    const r = resolveNodeText({ output: undefined, title: '标题兜底' });
    expect(r.source).toBe('title');
    expect(r.text).toBe('标题兜底');
  });

  it('params.content 是空串时不算有效内容 → 回落 title', () => {
    const r = resolveNodeText({ paramsContent: '   ', title: '标题兜底' });
    expect(r.source).toBe('title');
  });

  it('什么都没有 → empty + 空串', () => {
    const r = resolveNodeText({});
    expect(r.source).toBe('empty');
    expect(r.text).toBe('');
  });

  it('执行失败（output 为 null）→ 回落静态内容，不显示空白', () => {
    const r = resolveNodeText({
      output: null,
      paramsContent: '静态内容',
      title: 'AI 文本生成',
    });
    expect(r.source).toBe('params');
    expect(r.text).toBe('静态内容');
  });

  it('outputDismissed → 用户编辑结果优先于产出', () => {
    const r = resolveNodeText({
      output: AI_OUTPUT,
      paramsContent: '用户改过的内容',
      title: 'AI 文本生成',
      outputDismissed: true,
    });
    expect(r.source).toBe('params');
    expect(r.text).toBe('用户改过的内容');
  });

  it('outputDismissed 且无 params.content → 回落 title', () => {
    const r = resolveNodeText({
      output: AI_OUTPUT,
      title: 'AI 文本生成',
      outputDismissed: true,
    });
    expect(r.source).toBe('title');
  });

  it('output 节点：显示剥掉信封后的 result', () => {
    const r = resolveNodeText({
      output: { nodeId: 'o1', title: '输出', result: '最终结果', timestamp: 1 },
      paramsContent: '占位',
      title: '输出',
      type: 'output',
    });
    expect(r.source).toBe('output');
    expect(r.text).toBe('最终结果');
  });

  it('transform 节点 json-parse 产出对象 → 缩进 JSON', () => {
    const r = resolveNodeText({
      output: { type: 'FeatureCollection', features: [] },
      paramsContent: '{"type":"FeatureCollection","features":[]}',
      title: 'JSON 解析',
      type: 'transform',
    });
    expect(r.source).toBe('output');
    expect(r.text).toContain('"FeatureCollection"');
  });

  it('output 是数字 0 也算有效产出（不能被 falsy 判断吃掉）', () => {
    const r = resolveNodeText({ output: 0, paramsContent: '占位', type: 'text-gen' });
    expect(r.source).toBe('output');
    expect(r.text).toBe('0');
  });
});

describe('fitFontRatio', () => {
  it('短文本用基准字号', () => {
    expect(fitFontRatio(0)).toBe(BASE_FONT_RATIO);
    expect(fitFontRatio(80)).toBe(BASE_FONT_RATIO);
  });

  it('长文本压缩字号，但不低于下限', () => {
    const r = fitFontRatio(2000);
    expect(r).toBeLessThan(BASE_FONT_RATIO);
    expect(r).toBeGreaterThanOrEqual(MIN_FONT_RATIO);
  });

  it('极长文本被夹到下限', () => {
    expect(fitFontRatio(1_000_000)).toBe(MIN_FONT_RATIO);
  });

  it('容量与字号平方成反比：字数翻 4 倍 → 字号约减半', () => {
    // CAPACITY_AT_BASE = 80
    expect(fitFontRatio(320)).toBeCloseTo(BASE_FONT_RATIO / 2, 5);
  });

  it('异常输入不抛错，按短文本处理', () => {
    expect(fitFontRatio(Number.NaN)).toBe(BASE_FONT_RATIO);
    expect(fitFontRatio(-5)).toBe(BASE_FONT_RATIO);
  });
});

describe('fitNodeTextPadding', () => {
  it('短文本使用紧凑留白，不再按节点宽度的 15% 留边', () => {
    expect(fitNodeTextPadding(325, 40)).toBe(20);
    expect(fitNodeTextPadding(325, 40)).toBeLessThan(325 * 0.15);
  });

  it('内容越长，内边距越小，为正文保留更多可视面积', () => {
    expect(fitNodeTextPadding(325, 320)).toBeLessThan(fitNodeTextPadding(325, 80));
    expect(fitNodeTextPadding(325, 320)).toBeGreaterThanOrEqual(8);
  });

  it('对异常尺寸做安全兜底，并限制大节点边距上限', () => {
    expect(fitNodeTextPadding(325, 100_000)).toBe(8);
    expect(fitNodeTextPadding(800, 20)).toBe(24);
    expect(fitNodeTextPadding(Number.NaN, 20)).toBe(8);
  });
});
