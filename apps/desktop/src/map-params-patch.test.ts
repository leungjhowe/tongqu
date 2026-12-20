/**
 * 节点对话里 map 节点的参数补丁解析 —— 纯函数测试。
 *
 * ## 为什么重要
 *
 * map 节点的对话原本无条件把 AI 回复写进 `params.content`。
 * 改完之后的语义：
 * - AI 回 JSON → **合并**进 params（`layers` 等结构参数保住）
 * - AI 回非 JSON → 当普通对话，**完全不碰 params**
 *
 * 第二条尤其重要 —— 绝不能让用户的 map 节点被 AI 的废话污染。
 */
import { describe, it, expect } from 'vitest';
import {
  parseParamsPatch,
  mergeParamsPatch,
  formatPatchSummary,
} from '@/lib/mapParamsPatch';

describe('parseParamsPatch — 解析 AI 的参数补丁', () => {
  it('纯 JSON 带 params 外层', () => {
    const patch = parseParamsPatch('{"params": {"maxWidth": 14, "color": "蓝"}}');
    expect(patch).toEqual({ maxWidth: 14, color: '蓝' });
  });

  it('纯 JSON 没有 params 外层 → 整对象就是补丁', () => {
    const patch = parseParamsPatch('{"maxWidth": 14}');
    expect(patch).toEqual({ maxWidth: 14 });
  });

  it('```json 代码块包裹', () => {
    const patch = parseParamsPatch('```json\n{"params": {"curvature": 0.5}}\n```');
    expect(patch).toEqual({ curvature: 0.5 });
  });

  it('``` 无语言标记的代码块', () => {
    const patch = parseParamsPatch('```\n{"params": {"curvature": 0.5}}\n```');
    expect(patch).toEqual({ curvature: 0.5 });
  });

  it('JSON 前后有说明文字', () => {
    const patch = parseParamsPatch(
      '好的，我已经帮你调整了：\n{"params": {"maxWidth": 20}}\n还需要别的吗？',
    );
    expect(patch).toEqual({ maxWidth: 20 });
  });

  it('字符串里的花括号不会破坏解析', () => {
    const patch = parseParamsPatch('{"params": {"color": "rgb(1, 2, 3)"}}');
    expect(patch).toEqual({ color: 'rgb(1, 2, 3)' });
  });

  it('转义引号不会破坏解析', () => {
    const patch = parseParamsPatch('{"params": {"label": "他说\\"你好\\""}}');
    expect(patch).toEqual({ label: '他说"你好"' });
  });

  it('普通中文回复 → null（不当成补丁）', () => {
    expect(parseParamsPatch('好的，我把飞线调粗一点。')).toBeNull();
    expect(parseParamsPatch('已帮你换成蓝色')).toBeNull();
  });

  it('空字符串 → null', () => {
    expect(parseParamsPatch('')).toBeNull();
    expect(parseParamsPatch('   ')).toBeNull();
  });

  it('非对象 JSON（数组/数字）→ null', () => {
    expect(parseParamsPatch('[1,2,3]')).toBeNull();
    expect(parseParamsPatch('42')).toBeNull();
  });

  it('花括号不闭合 → null（不抛错）', () => {
    expect(parseParamsPatch('{"params": {"maxWidth": 14')).toBeNull();
  });

  it('params 是数组 → 当成整对象（不崩）', () => {
    const patch = parseParamsPatch('{"params": [1,2]}');
    expect(patch).toEqual({ params: [1, 2] });
  });
});

describe('mergeParamsPatch — 合并而不是替换', () => {
  const current: Record<string, unknown> = {
    layers: [],
    width: 520,
    height: 520,
    sourceCrs: 'wgs84',
    content: '用户自己写的内容',
  };

  it('只写入补丁里的键，原有键全保住', () => {
    const merged = mergeParamsPatch(current, { maxWidth: 14, color: '蓝' });
    expect(merged.maxWidth).toBe(14);
    expect(merged.color).toBe('蓝');
    // 结构参数必须还在
    expect(merged.layers).toEqual([]);
    expect(merged.width).toBe(520);
    expect(merged.height).toBe(520);
    expect(merged.sourceCrs).toBe('wgs84');
    expect(merged.content).toBe('用户自己写的内容');
  });

  it('不删原有键（即使补丁里没有）', () => {
    const merged = mergeParamsPatch(current, {});
    expect(Object.keys(merged).sort()).toEqual(Object.keys(current).sort());
  });

  it('补丁里有的键会被覆盖', () => {
    const merged = mergeParamsPatch(current, { width: 300 });
    expect(merged.width).toBe(300);
    expect(merged.height).toBe(520);
  });

  it('返回的是新对象（不改原对象）', () => {
    const merged = mergeParamsPatch(current, { maxWidth: 1 });
    expect(merged).not.toBe(current);
    expect(current.maxWidth).toBeUndefined();
  });
});

describe('formatPatchSummary — 变更提示', () => {
  it('列出改动的键值', () => {
    const s = formatPatchSummary({ maxWidth: 14, color: '蓝' });
    expect(s).toContain('maxWidth=14');
    expect(s).toContain('color=蓝');
    expect(s).toContain('已更新');
  });

  it('布尔值展示为 true/false', () => {
    expect(formatPatchSummary({ showLabels: false })).toContain('showLabels=false');
  });

  it('空补丁 → 「未检测到」', () => {
    expect(formatPatchSummary({})).toContain('未检测到');
  });
});
