/**
 * 「哪些节点配 AI 对话框」的判定测试。
 *
 * ## 为什么重要
 *
 * 原来「选中任何节点都弹 AI 对话框」。用户反馈：
 * 「这种简单坐标转换的节点直接就显示参数就可以了，不需要点击再切换；
 * 而且他也不需要点击时显示 ai 对话输入框」。
 *
 * 纯参数节点（convert / filter / predict …）弹对话框是纯干扰 ——
 * 它的参数已经完全内联在节点里了，不需要对话框才能改。
 */
import { describe, it, expect } from 'vitest';
import {
  supportsNodeChat,
  shouldShowNodeChat,
  CHAT_ENABLED_NODE_TYPES,
} from '@tongqu/workflow-ui';
import type { WorkflowNode } from '@tongqu/workflow-core';

function makeNode(type: string): WorkflowNode {
  return {
    id: 'n1',
    type,
    title: '测试',
    params: {},
    position: { x: 0, y: 0 },
  } as unknown as WorkflowNode;
}

describe('supportsNodeChat — 按节点类型判定', () => {
  it('AI 节点需要对话框', () => {
    expect(supportsNodeChat('text-gen')).toBe(true);
    expect(supportsNodeChat('image-ai')).toBe(true);
    expect(supportsNodeChat('spatial-ai')).toBe(true);
  });

  it('内容型节点需要对话框', () => {
    expect(supportsNodeChat('text')).toBe(true);
    expect(supportsNodeChat('data')).toBe(true);
    expect(supportsNodeChat('transform')).toBe(true);
    expect(supportsNodeChat('output')).toBe(true);
  });

  it('★ 纯参数节点不需要对话框', () => {
    expect(supportsNodeChat('convert')).toBe(false);
    expect(supportsNodeChat('filter')).toBe(false);
    expect(supportsNodeChat('aggregate')).toBe(false);
    expect(supportsNodeChat('statistics')).toBe(false);
    expect(supportsNodeChat('predict')).toBe(false);
    expect(supportsNodeChat('spatial')).toBe(false);
    expect(supportsNodeChat('merge')).toBe(false);
    expect(supportsNodeChat('sensor')).toBe(false);
  });

  it('输出/导出类节点不需要对话框', () => {
    expect(supportsNodeChat('export-file')).toBe(false);
    expect(supportsNodeChat('export-json')).toBe(false);
    expect(supportsNodeChat('export-ppt')).toBe(false);
  });

  it('视图类节点不需要对话框', () => {
    expect(supportsNodeChat('map')).toBe(false);
    expect(supportsNodeChat('map-data')).toBe(false);
    expect(supportsNodeChat('chart')).toBe(false);
    expect(supportsNodeChat('table')).toBe(false);
  });

  it('未知类型默认不需要对话框（保守策略）', () => {
    expect(supportsNodeChat('some-unknown-type')).toBe(false);
    expect(supportsNodeChat('')).toBe(false);
  });
});

describe('shouldShowNodeChat — 按节点实例判定', () => {
  it('convert 节点 → 不显示', () => {
    expect(shouldShowNodeChat(makeNode('convert'))).toBe(false);
  });

  it('text 节点 → 显示', () => {
    expect(shouldShowNodeChat(makeNode('text'))).toBe(true);
  });

  it('空节点 → 不显示', () => {
    expect(shouldShowNodeChat(null)).toBe(false);
    expect(shouldShowNodeChat(undefined)).toBe(false);
  });
});

describe('CHAT_ENABLED_NODE_TYPES — 类型表自检', () => {
  it('是只读数组且非空', () => {
    expect(CHAT_ENABLED_NODE_TYPES.length).toBeGreaterThan(0);
    expect(Array.isArray(CHAT_ENABLED_NODE_TYPES)).toBe(true);
  });

  it('表里的类型都判定为「需要对话框」', () => {
    for (const t of CHAT_ENABLED_NODE_TYPES) {
      expect(supportsNodeChat(t)).toBe(true);
    }
  });

  it('convert 不在表里', () => {
    expect(CHAT_ENABLED_NODE_TYPES).not.toContain('convert');
  });
});
