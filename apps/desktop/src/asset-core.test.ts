import { describe, it, expect } from 'vitest';
import { createAsset } from '@tongqu/asset-core';

describe('@tongqu/asset-core/createAsset', () => {
  it('基本字段全部透传', () => {
    const asset = createAsset({
      kind: 'layer-style',
      name: '红蓝渐变',
      payload: { colors: ['red', 'blue'] },
    });
    expect(asset.kind).toBe('layer-style');
    expect(asset.name).toBe('红蓝渐变');
    expect(asset.payload).toEqual({ colors: ['red', 'blue'] });
    expect(asset.description).toBeUndefined();
    expect(asset.tags).toBeUndefined();
  });

  it('description / tags 可选透传', () => {
    const asset = createAsset({
      kind: 'chart-template',
      name: '折线图',
      payload: {},
      description: '通用折线图模板',
      tags: ['chart', 'line'],
    });
    expect(asset.description).toBe('通用折线图模板');
    expect(asset.tags).toEqual(['chart', 'line']);
  });

  it('生成唯一 id（id_ 前缀 + 时间戳 + 随机）', () => {
    const a1 = createAsset({ kind: 'config', name: 'x', payload: 1 });
    const a2 = createAsset({ kind: 'config', name: 'x', payload: 1 });
    expect(a1.id).toMatch(/^a-/);
    expect(a1.id).not.toBe(a2.id);
  });

  it('不含 createdAt / updatedAt（让 store 在写入时填）', () => {
    const asset = createAsset({ kind: 'workflow-template', name: 'x', payload: {} });
    expect('createdAt' in asset).toBe(false);
    expect('updatedAt' in asset).toBe(false);
  });

  it('4 种 AssetKind 都能构造', () => {
    const kinds: Array<'layer-style' | 'chart-template' | 'workflow-template' | 'config'> = [
      'layer-style',
      'chart-template',
      'workflow-template',
      'config',
    ];
    for (const k of kinds) {
      const a = createAsset({ kind: k, name: k, payload: null });
      expect(a.kind).toBe(k);
    }
  });
});