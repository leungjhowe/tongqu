/**
 * gis-core 飞线几何与流量映射测试（纯函数，不需要地图实例）。
 */
import { describe, it, expect } from 'vitest';
import {
  buildArcCoords,
  flowToWidth,
  flowColor,
  flowRange,
  normalizeFlowLines,
  DEFAULT_ARC_SEGMENTS,
  ARC_CURVATURE,
  MIN_FLOW_WIDTH,
  MAX_FLOW_WIDTH,
  FLOW_COLOR_LOW,
  FLOW_COLOR_HIGH,
  type FlowLine,
} from '@tongqu/gis-core';

describe('buildArcCoords', () => {
  const gz: [number, number] = [113.2644, 23.1291];
  const sz: [number, number] = [114.0579, 22.5431];

  it('默认返回 segments + 1 个点', () => {
    expect(buildArcCoords(gz, sz)).toHaveLength(DEFAULT_ARC_SEGMENTS + 1);
  });

  it('首尾两点精确等于起终点', () => {
    const arc = buildArcCoords(gz, sz);
    expect(arc[0]).toEqual(gz);
    expect(arc[arc.length - 1]).toEqual(sz);
  });

  it('指定 segments 生效', () => {
    expect(buildArcCoords(gz, sz, 8)).toHaveLength(9);
    expect(buildArcCoords(gz, sz, 2)).toHaveLength(3);
  });

  it('segments 非法（<2 / NaN / 小数）→ 回落默认值', () => {
    expect(buildArcCoords(gz, sz, 1)).toHaveLength(DEFAULT_ARC_SEGMENTS + 1);
    expect(buildArcCoords(gz, sz, -5)).toHaveLength(DEFAULT_ARC_SEGMENTS + 1);
    expect(buildArcCoords(gz, sz, NaN)).toHaveLength(DEFAULT_ARC_SEGMENTS + 1);
    // 小数向下取整
    expect(buildArcCoords(gz, sz, 10.7)).toHaveLength(11);
  });

  it('弧线确实偏离直线（不是直线的中点）', () => {
    const arc = buildArcCoords(gz, sz, 2);
    const mid = arc[1];
    const lineMid: [number, number] = [(gz[0] + sz[0]) / 2, (gz[1] + sz[1]) / 2];
    const deviation = Math.hypot(mid[0] - lineMid[0], mid[1] - lineMid[1]);
    expect(deviation).toBeGreaterThan(0.01);
  });

  it('偏移量 ≈ 距离 × ARC_CURVATURE × 0.5（二次贝塞尔中点衰减）', () => {
    // B(0.5) = 0.25·P0 + 0.5·P1 + 0.25·P2，中点相对直线中点的偏移是控制点偏移的一半
    const arc = buildArcCoords(gz, sz, 2);
    const lineMid: [number, number] = [(gz[0] + sz[0]) / 2, (gz[1] + sz[1]) / 2];
    const dist = Math.hypot(sz[0] - gz[0], sz[1] - gz[1]);
    const deviation = Math.hypot(arc[1][0] - lineMid[0], arc[1][1] - lineMid[1]);
    expect(deviation).toBeCloseTo(dist * ARC_CURVATURE * 0.5, 6);
  });

  it('所有采样点都是有限数（无 NaN）', () => {
    for (const p of buildArcCoords(gz, sz)) {
      expect(Number.isFinite(p[0])).toBe(true);
      expect(Number.isFinite(p[1])).toBe(true);
    }
  });

  it('起终点重合 → 退化返回单点，不产生 NaN', () => {
    const arc = buildArcCoords(gz, gz);
    expect(arc).toEqual([gz]);
  });

  it('同一条线往返方向弯曲方向相反（法线统一朝一侧）', () => {
    const a = buildArcCoords(gz, sz, 2)[1];
    const b = buildArcCoords(sz, gz, 2)[1];
    const lineMid: [number, number] = [(gz[0] + sz[0]) / 2, (gz[1] + sz[1]) / 2];
    // 往返的法线方向相反，所以偏移方向也相反
    const da = Math.sign(a[0] - lineMid[0]) || Math.sign(a[1] - lineMid[1]);
    const db = Math.sign(b[0] - lineMid[0]) || Math.sign(b[1] - lineMid[1]);
    expect(da).not.toBe(db);
  });
});

describe('flowToWidth', () => {
  it('最小流量 → MIN_FLOW_WIDTH', () => {
    expect(flowToWidth(100, 100, 1000)).toBe(MIN_FLOW_WIDTH);
  });

  it('最大流量 → MAX_FLOW_WIDTH', () => {
    expect(flowToWidth(1000, 100, 1000)).toBe(MAX_FLOW_WIDTH);
  });

  it('中间值线性插值', () => {
    const mid = flowToWidth(550, 100, 1000);
    expect(mid).toBeCloseTo((MIN_FLOW_WIDTH + MAX_FLOW_WIDTH) / 2, 6);
  });

  it('超出区间 → 夹取（不越界）', () => {
    expect(flowToWidth(-999, 100, 1000)).toBe(MIN_FLOW_WIDTH);
    expect(flowToWidth(99999, 100, 1000)).toBe(MAX_FLOW_WIDTH);
  });

  it('min === max（全部相等）→ 取中间值，不除零', () => {
    const mid = (MIN_FLOW_WIDTH + MAX_FLOW_WIDTH) / 2;
    expect(flowToWidth(500, 500, 500)).toBe(mid);
    expect(flowToWidth(500, 600, 400)).toBe(mid); // max < min
  });

  it('value 非有限数 → MIN_FLOW_WIDTH', () => {
    expect(flowToWidth(NaN, 100, 1000)).toBe(MIN_FLOW_WIDTH);
    expect(flowToWidth(Infinity, 100, 1000)).toBe(MIN_FLOW_WIDTH);
  });

  it('单调递增：流量越大线越粗', () => {
    let prev = 0;
    for (const v of [100, 300, 500, 700, 900]) {
      const w = flowToWidth(v, 100, 1000);
      expect(w).toBeGreaterThanOrEqual(prev);
      prev = w;
    }
  });
});

describe('flowColor', () => {
  it('最小流量 → 冷色端', () => {
    expect(flowColor(100, 100, 1000)).toBe(FLOW_COLOR_LOW);
  });

  it('最大流量 → 暖色端', () => {
    expect(flowColor(1000, 100, 1000)).toBe(FLOW_COLOR_HIGH);
  });

  it('中间值是合法 #rrggbb', () => {
    expect(flowColor(550, 100, 1000)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('区间非法 → 回落冷色端', () => {
    expect(flowColor(500, 500, 500)).toBe(FLOW_COLOR_LOW);
    expect(flowColor(NaN, 100, 1000)).toBe(FLOW_COLOR_LOW);
  });

  it('红通道随流量递增（越繁忙越红）', () => {
    const low = parseInt(flowColor(100, 100, 1000).slice(1, 3), 16);
    const high = parseInt(flowColor(1000, 100, 1000).slice(1, 3), 16);
    expect(high).toBeGreaterThan(low);
  });
});

describe('flowRange', () => {
  const mk = (value: number): FlowLine => ({
    fromName: 'A',
    toName: 'B',
    from: [113, 23],
    to: [114, 22],
    value,
  });

  it('空数组 → {0, 0}', () => {
    expect(flowRange([])).toEqual({ min: 0, max: 0 });
  });

  it('正确统计最小最大值', () => {
    expect(flowRange([mk(10), mk(90), mk(50)])).toEqual({ min: 10, max: 90 });
  });

  it('单个元素 → min === max', () => {
    expect(flowRange([mk(42)])).toEqual({ min: 42, max: 42 });
  });
});

describe('normalizeFlowLines', () => {
  const valid = {
    fromName: '广州',
    toName: '深圳',
    from: [113.2644, 23.1291],
    to: [114.0579, 22.5431],
    value: 82000,
  };

  it('非数组 → 空数组', () => {
    expect(normalizeFlowLines(null)).toEqual([]);
    expect(normalizeFlowLines(undefined)).toEqual([]);
    expect(normalizeFlowLines('x')).toEqual([]);
    expect(normalizeFlowLines({})).toEqual([]);
  });

  it('合法条目原样通过', () => {
    const out = normalizeFlowLines([valid]);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual(valid);
  });

  it('坐标是数字字符串 → Number 转换后可用', () => {
    const out = normalizeFlowLines([
      { ...valid, from: ['113.2644', '23.1291'], value: '82000' },
    ]);
    expect(out[0].from).toEqual([113.2644, 23.1291]);
    expect(out[0].value).toBe(82000);
  });

  it('跳过坐标缺失的条目，保留其余', () => {
    const out = normalizeFlowLines([valid, { toName: '坏数据' }, valid]);
    expect(out).toHaveLength(2);
  });

  it('跳过坐标越界的条目', () => {
    const out = normalizeFlowLines([
      { ...valid, from: [999, 23] },
      { ...valid, to: [114, -100] },
      valid,
    ]);
    expect(out).toHaveLength(1);
  });

  it('跳过起终点重合的条目', () => {
    const out = normalizeFlowLines([{ ...valid, to: valid.from }]);
    expect(out).toEqual([]);
  });

  it('跳过非对象条目', () => {
    expect(normalizeFlowLines([null, 1, 'x', [], valid])).toHaveLength(1);
  });

  it('value 缺失 → 0，不抛错', () => {
    const out = normalizeFlowLines([{ ...valid, value: undefined }]);
    expect(out[0].value).toBe(0);
  });

  it('名称缺失 → 空串', () => {
    const out = normalizeFlowLines([{ from: valid.from, to: valid.to, value: 1 }]);
    expect(out[0].fromName).toBe('');
    expect(out[0].toName).toBe('');
  });
});
