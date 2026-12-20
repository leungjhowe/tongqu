/**
 * GenericNode 图标查表回归测试。
 *
 * 回归背景：WorkflowCanvas 早期用 `GENERIC_ICONS[props.data.title]` 查表，
 * 但 GENERIC_ICONS 的 key 是 NodeType（'sensor'），而 data.title 是用户可改的
 * 中文标题（如"传感器"）—— 导致所有 GenericNode 永远落到 ⚙️ 兜底。
 * 修复后按 data.type 查表。
 */
import { describe, it, expect } from 'vitest';
import type { WorkflowNode } from '@tongqu/workflow-core';
import {
  getGenericNodeMeta,
  GENERIC_ICON_FALLBACK,
  GENERIC_ICON_TYPES,
} from '@tongqu/workflow-ui';

describe('getGenericNodeMeta', () => {
  it('type=sensor 拿到 📡 / 传感器 而非 ⚙️ 兜底', () => {
    const meta = getGenericNodeMeta('sensor');
    expect(meta.icon).toBe('📡');
    expect(meta.label).toBe('传感器');
    expect(meta.color).toBe('#ef4444');
    // 关键回归断言：不能是兜底
    expect(meta.icon).not.toBe(GENERIC_ICON_FALLBACK.icon);
  });

  it('18 种已配置类型全部拿到各自图标（非兜底）', () => {
    expect(GENERIC_ICON_TYPES).toHaveLength(18);
    for (const type of GENERIC_ICON_TYPES) {
      const meta = getGenericNodeMeta(type as WorkflowNode['type']);
      expect(meta.icon).not.toBe(GENERIC_ICON_FALLBACK.icon);
      expect(meta.icon.length).toBeGreaterThan(0);
      expect(meta.label).toMatch(/[\u4e00-\u9fa5]/);
      expect(meta.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('回归核心：按 type 查得到，按中文 title 查不到', () => {
    // 修复前用 title 查表会命中兜底
    const byType = getGenericNodeMeta('filter');
    expect(byType.icon).toBe('🔍');
    expect(byType.label).toBe('过滤');

    // title 是中文，不是合法 NodeType → 必须兜底
    const byTitle = getGenericNodeMeta('数据过滤' as unknown as WorkflowNode['type']);
    expect(byTitle.icon).toBe(GENERIC_ICON_FALLBACK.icon);
    expect(byTitle.icon).toBe('⚙️');
  });

  it('各类型图标互不相同（视觉可区分）', () => {
    const icons = GENERIC_ICON_TYPES.map(
      (t) => getGenericNodeMeta(t as WorkflowNode['type']).icon,
    );
    // template 与 table 都用 📋，允许重复；其余应可区分
    const unique = new Set(icons);
    expect(unique.size).toBeGreaterThanOrEqual(17);
  });

  it('未知类型 / undefined 走兜底且不抛错', () => {
    expect(getGenericNodeMeta(undefined).icon).toBe('⚙️');
    expect(getGenericNodeMeta('future-type' as unknown as WorkflowNode['type']).icon).toBe('⚙️');
    expect(getGenericNodeMeta(undefined).label).toBe('节点');
  });

  it('抽样校验具体类型', () => {
    expect(getGenericNodeMeta('chart')).toEqual({
      icon: '📉',
      color: '#8b5cf6',
      label: '图表',
    });
    expect(getGenericNodeMeta('statistics')).toEqual({
      icon: '📈',
      color: '#f97316',
      label: '统计',
    });
    expect(getGenericNodeMeta('3d-viewer')).toEqual({
      icon: '🌍',
      color: '#10b981',
      label: '3D视图',
    });
    expect(getGenericNodeMeta('export-ppt')).toEqual({
      icon: '📑',
      color: '#22c55e',
      label: 'PPT导出',
    });
  });

  it('兜底常量形状稳定', () => {
    expect(GENERIC_ICON_FALLBACK).toEqual({
      icon: '⚙️',
      color: '#64748b',
      label: '节点',
    });
  });
});
