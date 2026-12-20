/**
 * MapNode 生命周期决策 + 产出解析测试（纯函数，不需要 OpenLayers / canvas）。
 *
 * 重点回归：`chartLifecycle.ts` 记录过的必现 bug ——
 * 容器尺寸 0 时放弃 init，而 ResizeObserver 对不存在的实例 resize() 是 no-op，
 * 于是永久空白且不报错。
 */
import { describe, it, expect } from 'vitest';
import {
  resolveMapLifecycle,
  hasUsableMapSize,
  resolveMapContent,
  isSameMapContent,
  FINGERPRINT_LIMIT,
} from '@tongqu/workflow-ui';

describe('resolveMapLifecycle', () => {
  const base = { canRender: true, hasInstance: false, hasContainer: true };

  it('有容器且无实例 → init', () => {
    expect(resolveMapLifecycle({ ...base, width: 300, height: 300 })).toBe('init');
  });

  /** 回归点：尺寸 0 也必须 init */
  it('容器尺寸 0×0 → 依然 init（不是 none）', () => {
    expect(resolveMapLifecycle({ ...base, width: 0, height: 0 })).toBe('init');
  });

  it('只有宽度为 0 → 依然 init', () => {
    expect(resolveMapLifecycle({ ...base, width: 0, height: 300 })).toBe('init');
  });

  it('只有高度为 0 → 依然 init', () => {
    expect(resolveMapLifecycle({ ...base, width: 300, height: 0 })).toBe('init');
  });

  it('实例已存在 → resize', () => {
    expect(
      resolveMapLifecycle({ ...base, hasInstance: true, width: 300, height: 300 }),
    ).toBe('resize');
  });

  it('实例已存在且尺寸 0 → resize（不是重新 init）', () => {
    expect(
      resolveMapLifecycle({ ...base, hasInstance: true, width: 0, height: 0 }),
    ).toBe('resize');
  });

  it('空态 → none（不创建地图，省掉瓦片请求）', () => {
    expect(resolveMapLifecycle({ ...base, canRender: false, width: 300, height: 300 })).toBe('none');
  });

  it('容器未挂载 → none', () => {
    expect(resolveMapLifecycle({ ...base, hasContainer: false, width: 300, height: 300 })).toBe('none');
  });

  it('空态 + 无容器 → none', () => {
    expect(
      resolveMapLifecycle({ canRender: false, hasInstance: false, hasContainer: false, width: 0, height: 0 }),
    ).toBe('none');
  });
});

describe('hasUsableMapSize', () => {
  it('正尺寸 → true', () => {
    expect(hasUsableMapSize(300, 300)).toBe(true);
  });

  it('任一为 0 → false', () => {
    expect(hasUsableMapSize(0, 300)).toBe(false);
    expect(hasUsableMapSize(300, 0)).toBe(false);
  });

  it('不参与 init 决策 —— 0 尺寸时生命周期仍要求 init', () => {
    const size = hasUsableMapSize(0, 0);
    const action = resolveMapLifecycle({
      canRender: true,
      hasInstance: false,
      hasContainer: true,
      width: 0,
      height: 0,
    });
    expect(size).toBe(false);
    expect(action).toBe('init');
  });
});

describe('resolveMapContent', () => {
  const flowLayer = (lines: unknown[]) => ({
    id: 'flow-1',
    kind: 'line',
    name: '飞线',
    visible: true,
    source: 'inline',
    options: { lines },
  });

  const sampleLines = [
    { fromName: '广州', toName: '深圳', from: [113.26, 23.13], to: [114.06, 22.54], value: 82000 },
  ];

  it('undefined / null → null（尚未运行）', () => {
    expect(resolveMapContent(undefined)).toBeNull();
    expect(resolveMapContent(null)).toBeNull();
  });

  it('非对象 → null', () => {
    expect(resolveMapContent('x')).toBeNull();
    expect(resolveMapContent(42)).toBeNull();
    expect(resolveMapContent([])).toBeNull();
  });

  it('layers 不是数组 → null', () => {
    expect(resolveMapContent({ layers: 'x' })).toBeNull();
  });

  it('空 layers → null（无图层数据）', () => {
    expect(resolveMapContent({ layers: [] })).toBeNull();
  });

  it('飞线层有数据 → 正常解析', () => {
    const out = resolveMapContent({
      layers: [flowLayer(sampleLines)],
      center: [113.5, 22.8],
      zoom: 9,
    });
    expect(out).not.toBeNull();
    expect(out!.layers).toHaveLength(1);
    expect(out!.center).toEqual([113.5, 22.8]);
    expect(out!.zoom).toBe(9);
  });

  it('飞线层 lines 为空 → 过滤掉（空层不渲染）', () => {
    expect(resolveMapContent({ layers: [flowLayer([])] })).toBeNull();
  });

  it('飞线层缺 options → 过滤掉', () => {
    expect(
      resolveMapContent({ layers: [{ id: 'x', kind: 'line' }] }),
    ).toBeNull();
  });

  it('GeoJSON 层有 text → 保留', () => {
    const out = resolveMapContent({
      layers: [
        { id: 'g1', kind: 'flow', options: { text: '{"type":"FeatureCollection"}' } },
      ],
    });
    expect(out!.layers).toHaveLength(1);
  });

  it('GeoJSON 层无 text/geojson → 过滤掉', () => {
    expect(
      resolveMapContent({ layers: [{ id: 'g1', kind: 'flow', options: {} }] }),
    ).toBeNull();
  });

  it('内联 geojson 层 → 保留', () => {
    const out = resolveMapContent({
      layers: [{ id: 'g2', kind: 'flow', source: 'inline', options: { geojson: {} } }],
    });
    expect(out!.layers).toHaveLength(1);
  });

  it('跳过非对象图层元素', () => {
    const out = resolveMapContent({
      layers: [null, 1, 'x', [], flowLayer(sampleLines)],
    });
    expect(out!.layers).toHaveLength(1);
  });

  it('center 非法 → 回落兜底', () => {
    const out = resolveMapContent({
      layers: [flowLayer(sampleLines)],
      center: [999, 999],
    });
    expect(out!.center).toEqual([113.74, 22.81]);
  });

  it('center 是字符串数组 → 回落兜底', () => {
    const out = resolveMapContent({
      layers: [flowLayer(sampleLines)],
      center: ['113', '23'],
    });
    expect(out!.center).toEqual([113.74, 22.81]);
  });

  it('zoom 非法 → 回落兜底', () => {
    const out = resolveMapContent({ layers: [flowLayer(sampleLines)], zoom: 'x' });
    expect(out!.zoom).toBe(12);
  });

  it('zoom 夹在 1-20', () => {
    expect(resolveMapContent({ layers: [flowLayer(sampleLines)], zoom: 999 })!.zoom).toBe(20);
    expect(resolveMapContent({ layers: [flowLayer(sampleLines)], zoom: -5 })!.zoom).toBe(1);
  });

  it('自定义兜底参数生效', () => {
    const out = resolveMapContent({ layers: [flowLayer(sampleLines)] }, [114, 23], 8);
    expect(out!.center).toEqual([114, 23]);
    expect(out!.zoom).toBe(8);
  });
});

describe('isSameMapContent', () => {
  const mk = (id: string, value = 1) => ({
    layers: [
      {
        id,
        kind: 'line',
        options: {
          lines: [
            { fromName: '广州', toName: '深圳', from: [113, 23], to: [114, 22], value },
          ],
        },
      },
    ],
    center: [113.5, 22.8] as [number, number],
    zoom: 9,
  });

  it('两个 null → 相同', () => {
    expect(isSameMapContent(null, null)).toBe(true);
  });

  it('null 与非 null → 不同', () => {
    expect(isSameMapContent(null, resolveMapContent(mk('a')))).toBe(false);
    expect(isSameMapContent(resolveMapContent(mk('a')), null)).toBe(false);
  });

  it('完全相同的内容 → 相同（不触发重建）', () => {
    const a = resolveMapContent(mk('a'));
    const b = resolveMapContent(mk('a'));
    expect(isSameMapContent(a, b)).toBe(true);
  });

  /** 关键：id 相同但数据变了，必须判定为「变了」 */
  it('id 相同但 lines 数据变了 → 不同（重跑后必须重画）', () => {
    const a = resolveMapContent(mk('flow-1', 82000));
    const b = resolveMapContent(mk('flow-1', 12000));
    expect(isSameMapContent(a, b)).toBe(false);
  });

  it('图层 id 不同 → 不同', () => {
    expect(isSameMapContent(resolveMapContent(mk('a')), resolveMapContent(mk('b')))).toBe(false);
  });

  it('视野 center 变了 → 不同', () => {
    const a = resolveMapContent({ ...mk('a'), center: [113, 23] });
    const b = resolveMapContent({ ...mk('a'), center: [114, 24] });
    expect(isSameMapContent(a, b)).toBe(false);
  });

  it('视野 zoom 变了 → 不同', () => {
    const a = resolveMapContent({ ...mk('a'), zoom: 9 });
    const b = resolveMapContent({ ...mk('a'), zoom: 12 });
    expect(isSameMapContent(a, b)).toBe(false);
  });

  it('图层数量变了 → 不同', () => {
    const a = resolveMapContent(mk('a'));
    const two = mk('a');
    two.layers.push({ ...two.layers[0], id: 'b' });
    const b = resolveMapContent(two);
    expect(isSameMapContent(a, b)).toBe(false);
  });

  it('超大数据集 → 指纹放弃，保守判定为「变了」（宁可多重建一次）', () => {
    const huge = {
      layers: [
        {
          id: 'huge',
          kind: 'line',
          options: {
            lines: Array.from({ length: 5000 }, (_, i) => ({
              fromName: `城市${i}`,
              toName: `城市${i + 1}`,
              from: [113 + i * 0.001, 23],
              to: [114 + i * 0.001, 22],
              value: i * 100,
            })),
          },
        },
      ],
      center: [113.5, 22.8] as [number, number],
      zoom: 9,
    };
    const a = resolveMapContent(huge);
    const b = resolveMapContent(huge);
    // 内容其实相同，但序列化超过 FINGERPRINT_LIMIT → 视为不同
    expect(JSON.stringify(huge).length).toBeGreaterThan(FINGERPRINT_LIMIT);
    expect(isSameMapContent(a, b)).toBe(false);
  });

  it('循环引用无法序列化 → 判定为「变了」，不抛错', () => {
    const cyclic: Record<string, unknown> = { id: 'c', kind: 'line', options: {} };
    (cyclic['options'] as Record<string, unknown>)['lines'] = [cyclic];
    const a = { layers: [cyclic], center: [113, 23] as [number, number], zoom: 9 };
    const content = { layers: [cyclic], center: [113, 23] as [number, number], zoom: 9 };
    expect(() => isSameMapContent(a as never, content as never)).not.toThrow();
  });
});
