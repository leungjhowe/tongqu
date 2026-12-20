/**
 * 飞线样式解析测试 —— 用户在参数面板里改「粗细 / 颜色 / 弧度 / 标签」必须生效。
 *
 * 重点：非法值**静默回落默认**，不能让用户填错一个数就整张地图空白。
 */
import { describe, it, expect } from 'vitest';
import {
  resolveFlowStyle,
  withAlpha,
  DEFAULT_FLOW_STYLE,
  WIDTH_BOUNDS,
  CURVATURE_BOUNDS,
  SEGMENTS_BOUNDS,
  LABEL_SIZE_BOUNDS,
} from '@tongqu/gis-core';

describe('resolveFlowStyle 默认行为', () => {
  it('空对象 → 全部默认值', () => {
    expect(resolveFlowStyle({})).toEqual(DEFAULT_FLOW_STYLE);
  });

  it('null / undefined / 非对象 → 全部默认值（不抛错）', () => {
    expect(resolveFlowStyle(null)).toEqual(DEFAULT_FLOW_STYLE);
    expect(resolveFlowStyle(undefined)).toEqual(DEFAULT_FLOW_STYLE);
    expect(resolveFlowStyle('x')).toEqual(DEFAULT_FLOW_STYLE);
    expect(resolveFlowStyle(42)).toEqual(DEFAULT_FLOW_STYLE);
    expect(resolveFlowStyle([])).toEqual(DEFAULT_FLOW_STYLE);
  });

  it('默认值与最初写死的值一致（老数据渲染不变）', () => {
    const s = resolveFlowStyle({});
    expect(s.minWidth).toBe(1.5);
    expect(s.maxWidth).toBe(9);
    expect(s.curvature).toBe(0.22);
    expect(s.segments).toBe(48);
    expect(s.lowColor).toBe('#60a5fa');
    expect(s.highColor).toBe('#ef4444');
    expect(s.showLabels).toBe(true);
  });
});

describe('线宽', () => {
  it('maxWidth / minWidth 生效', () => {
    const s = resolveFlowStyle({ maxWidth: 20, minWidth: 4 });
    expect(s.maxWidth).toBe(20);
    expect(s.minWidth).toBe(4);
  });

  it('中文参数名生效', () => {
    const s = resolveFlowStyle({ 线宽最大: 16, 线宽最小: 3 });
    expect(s.maxWidth).toBe(16);
    expect(s.minWidth).toBe(3);
  });

  it('snake_case 生效', () => {
    const s = resolveFlowStyle({ max_width: 15, min_width: 2 });
    expect(s.maxWidth).toBe(15);
    expect(s.minWidth).toBe(2);
  });

  it('lineWidth 一次设定等宽（不做流量映射）', () => {
    const s = resolveFlowStyle({ lineWidth: 6 });
    expect(s.minWidth).toBe(6);
    expect(s.maxWidth).toBe(6);
  });

  it('lineWidth + maxWidth 同时存在 → maxWidth 覆盖', () => {
    const s = resolveFlowStyle({ lineWidth: 6, maxWidth: 20 });
    expect(s.minWidth).toBe(6);
    expect(s.maxWidth).toBe(20);
  });

  it('带 px 单位也能解析', () => {
    expect(resolveFlowStyle({ maxWidth: '18px' }).maxWidth).toBe(18);
    expect(resolveFlowStyle({ maxWidth: '18 px' }).maxWidth).toBe(18);
  });

  it('数字字符串能解析', () => {
    expect(resolveFlowStyle({ maxWidth: '12' }).maxWidth).toBe(12);
  });

  it('越界值夹到合法范围', () => {
    expect(resolveFlowStyle({ maxWidth: 9999 }).maxWidth).toBe(WIDTH_BOUNDS.max);
    expect(resolveFlowStyle({ minWidth: -5 }).minWidth).toBe(WIDTH_BOUNDS.min);
  });

  it('非法值回落默认', () => {
    expect(resolveFlowStyle({ maxWidth: 'abc' }).maxWidth).toBe(DEFAULT_FLOW_STYLE.maxWidth);
    expect(resolveFlowStyle({ maxWidth: NaN }).maxWidth).toBe(DEFAULT_FLOW_STYLE.maxWidth);
    expect(resolveFlowStyle({ minWidth: {} }).minWidth).toBe(DEFAULT_FLOW_STYLE.minWidth);
  });

  it('min > max → 纠正为相等（避免映射反相）', () => {
    const s = resolveFlowStyle({ minWidth: 20, maxWidth: 5 });
    expect(s.minWidth).toBe(5);
    expect(s.maxWidth).toBe(5);
  });
});

describe('颜色', () => {
  it('color 固定色生效', () => {
    expect(resolveFlowStyle({ color: '#00ff00' }).fixedColor).toBe('#00ff00');
  });

  it('#rgb 短写展开成 #rrggbb', () => {
    expect(resolveFlowStyle({ color: '#0f0' }).fixedColor).toBe('#00ff00');
  });

  it('大写十六进制归一化为小写', () => {
    expect(resolveFlowStyle({ color: '#AABBCC' }).fixedColor).toBe('#aabbcc');
  });

  it('rgb() / rgba() 原样接受', () => {
    expect(resolveFlowStyle({ color: 'rgb(255, 0, 0)' }).fixedColor).toBe('rgb(255, 0, 0)');
    expect(resolveFlowStyle({ color: 'rgba(255,0,0,0.5)' }).fixedColor).toBe('rgba(255,0,0,0.5)');
  });

  it('英文颜色名', () => {
    expect(resolveFlowStyle({ color: 'blue' }).fixedColor).toBe('#3b82f6');
    expect(resolveFlowStyle({ color: 'RED' }).fixedColor).toBe('#ef4444');
  });

  it('中文颜色名', () => {
    expect(resolveFlowStyle({ 颜色: '蓝' }).fixedColor).toBe('#3b82f6');
    expect(resolveFlowStyle({ color: '红' }).fixedColor).toBe('#ef4444');
  });

  it('lowColor / highColor 渐变两端', () => {
    const s = resolveFlowStyle({ lowColor: '#00ff00', highColor: '#0000ff' });
    expect(s.lowColor).toBe('#00ff00');
    expect(s.highColor).toBe('#0000ff');
    expect(s.fixedColor).toBeNull();
  });

  it('中文渐变参数名', () => {
    const s = resolveFlowStyle({ 低流量色: '#111111', 高流量色: '#222222' });
    expect(s.lowColor).toBe('#111111');
    expect(s.highColor).toBe('#222222');
  });

  it('无法识别的颜色 → 回落默认（不抛错）', () => {
    expect(resolveFlowStyle({ color: 'not-a-color' }).fixedColor).toBeNull();
    expect(resolveFlowStyle({ lowColor: 'xxx' }).lowColor).toBe(DEFAULT_FLOW_STYLE.lowColor);
    expect(resolveFlowStyle({ color: 123 }).fixedColor).toBeNull();
  });

  it('color 与 lowColor/highColor 共存 → fixedColor 优先（渲染层处理）', () => {
    const s = resolveFlowStyle({ color: '#ff0000', lowColor: '#00ff00' });
    expect(s.fixedColor).toBe('#ff0000');
    expect(s.lowColor).toBe('#00ff00');
  });
});

describe('弧度 / 采样', () => {
  it('curvature 生效（0 = 直线）', () => {
    expect(resolveFlowStyle({ curvature: 0 }).curvature).toBe(0);
    expect(resolveFlowStyle({ curvature: 0.5 }).curvature).toBe(0.5);
  });

  it('中文弧度参数名', () => {
    expect(resolveFlowStyle({ 弧度: 0.4 }).curvature).toBe(0.4);
    expect(resolveFlowStyle({ 弯曲度: 0.1 }).curvature).toBe(0.1);
    expect(resolveFlowStyle({ bend: 0.3 }).curvature).toBe(0.3);
  });

  it('越界夹取', () => {
    expect(resolveFlowStyle({ curvature: 5 }).curvature).toBe(CURVATURE_BOUNDS.max);
    expect(resolveFlowStyle({ curvature: -1 }).curvature).toBe(CURVATURE_BOUNDS.min);
  });

  it('segments 生效并取整', () => {
    expect(resolveFlowStyle({ segments: 96 }).segments).toBe(96);
    expect(resolveFlowStyle({ segments: 20.7 }).segments).toBe(21);
  });

  it('segments 越界夹取', () => {
    expect(resolveFlowStyle({ segments: 9999 }).segments).toBe(SEGMENTS_BOUNDS.max);
    expect(resolveFlowStyle({ segments: 0 }).segments).toBe(SEGMENTS_BOUNDS.min);
  });

  it('非法值回落默认', () => {
    expect(resolveFlowStyle({ curvature: 'x' }).curvature).toBe(DEFAULT_FLOW_STYLE.curvature);
    expect(resolveFlowStyle({ segments: NaN }).segments).toBe(DEFAULT_FLOW_STYLE.segments);
  });
});

describe('开关与尺寸', () => {
  it('showLabels 布尔', () => {
    expect(resolveFlowStyle({ showLabels: false }).showLabels).toBe(false);
    expect(resolveFlowStyle({ showLabels: true }).showLabels).toBe(true);
  });

  it('showLabels 字符串布尔', () => {
    expect(resolveFlowStyle({ showLabels: 'false' }).showLabels).toBe(false);
    expect(resolveFlowStyle({ showLabels: 'off' }).showLabels).toBe(false);
    expect(resolveFlowStyle({ showLabels: 'no' }).showLabels).toBe(false);
    expect(resolveFlowStyle({ showLabels: '0' }).showLabels).toBe(false);
    expect(resolveFlowStyle({ showLabels: 'true' }).showLabels).toBe(true);
  });

  it('showLabels 数字', () => {
    expect(resolveFlowStyle({ showLabels: 0 }).showLabels).toBe(false);
    expect(resolveFlowStyle({ showLabels: 1 }).showLabels).toBe(true);
  });

  it('中文开关参数名', () => {
    expect(resolveFlowStyle({ 显示标签: false }).showLabels).toBe(false);
    expect(resolveFlowStyle({ 显示圆点: false }).showDots).toBe(false);
    expect(resolveFlowStyle({ 描边: false }).showOutline).toBe(false);
  });

  it('无法识别的布尔 → 回落默认 true', () => {
    expect(resolveFlowStyle({ showLabels: 'maybe' }).showLabels).toBe(true);
    expect(resolveFlowStyle({ showDots: {} }).showDots).toBe(true);
  });

  it('labelSize 生效并夹取', () => {
    expect(resolveFlowStyle({ labelSize: 18 }).labelSize).toBe(18);
    expect(resolveFlowStyle({ labelSize: 999 }).labelSize).toBe(LABEL_SIZE_BOUNDS.max);
    expect(resolveFlowStyle({ labelSize: 1 }).labelSize).toBe(LABEL_SIZE_BOUNDS.min);
    expect(resolveFlowStyle({ 标签字号: 20 }).labelSize).toBe(20);
    expect(resolveFlowStyle({ fontSize: 14 }).labelSize).toBe(14);
  });

  it('opacity 夹在 0~1', () => {
    expect(resolveFlowStyle({ opacity: 0.5 }).opacity).toBe(0.5);
    expect(resolveFlowStyle({ opacity: 0 }).opacity).toBe(0);
    expect(resolveFlowStyle({ opacity: 5 }).opacity).toBe(1);
    expect(resolveFlowStyle({ opacity: -1 }).opacity).toBe(0);
    expect(resolveFlowStyle({ 不透明度: 0.3 }).opacity).toBe(0.3);
  });

  it('showDots / outline 生效', () => {
    expect(resolveFlowStyle({ showDots: false }).showDots).toBe(false);
    expect(resolveFlowStyle({ outline: false }).showOutline).toBe(false);
    expect(resolveFlowStyle({ showOutline: false }).showOutline).toBe(false);
  });
});

describe('组合与优先级', () => {
  it('多个参数同时生效', () => {
    const s = resolveFlowStyle({
      maxWidth: 20, minWidth: 3, curvature: 0.5, color: '#00ff00',
      showLabels: false, labelSize: 16, opacity: 0.5, showDots: false,
    });
    expect(s.maxWidth).toBe(20);
    expect(s.minWidth).toBe(3);
    expect(s.curvature).toBe(0.5);
    expect(s.fixedColor).toBe('#00ff00');
    expect(s.showLabels).toBe(false);
    expect(s.labelSize).toBe(16);
    expect(s.opacity).toBe(0.5);
    expect(s.showDots).toBe(false);
  });

  it('顶层字段优先于 style 子对象', () => {
    const s = resolveFlowStyle({
      style: { maxWidth: 10 },
      maxWidth: 30,
    });
    expect(s.maxWidth).toBe(30);
  });

  it('style 子对象单独生效', () => {
    const s = resolveFlowStyle({ style: { maxWidth: 10, color: '#ff0000' } });
    expect(s.maxWidth).toBe(10);
    expect(s.fixedColor).toBe('#ff0000');
  });

  it('style 为 null / 非对象 → 忽略不抛错', () => {
    expect(() => resolveFlowStyle({ style: null })).not.toThrow();
    expect(() => resolveFlowStyle({ style: 'x' })).not.toThrow();
    expect(resolveFlowStyle({ style: null }).maxWidth).toBe(DEFAULT_FLOW_STYLE.maxWidth);
  });

  it('未知参数被忽略（不报错）', () => {
    const s = resolveFlowStyle({ 随便什么: 123, foo: 'bar' });
    expect(s).toEqual(DEFAULT_FLOW_STYLE);
  });

  it('同名别名按声明顺序取第一个可解析的', () => {
    // maxWidth 在前、线宽最大在后 → 取 maxWidth
    expect(resolveFlowStyle({ maxWidth: 12, 线宽最大: 30 }).maxWidth).toBe(12);
    // maxWidth 非法 → 落到线宽最大
    expect(resolveFlowStyle({ maxWidth: 'x', 线宽最大: 30 }).maxWidth).toBe(30);
  });
});

describe('withAlpha', () => {
  it('#rrggbb → rgba()', () => {
    expect(withAlpha('#ff0000', 0.5)).toBe('rgba(255,0,0,0.5)');
    expect(withAlpha('#00ff00', 1)).toBe('rgba(0,255,0,1)');
    expect(withAlpha('#000000', 0)).toBe('rgba(0,0,0,0)');
  });

  it('alpha 夹在 0~1', () => {
    expect(withAlpha('#ffffff', 5)).toBe('rgba(255,255,255,1)');
    expect(withAlpha('#ffffff', -1)).toBe('rgba(255,255,255,0)');
  });

  it('非 #rrggbb 格式原样返回', () => {
    expect(withAlpha('rgb(1,2,3)', 0.5)).toBe('rgb(1,2,3)');
    expect(withAlpha('blue', 0.5)).toBe('blue');
  });
});
