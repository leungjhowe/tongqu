/**
 * 飞线图层在真实 OpenLayers 上的渲染测试。
 *
 * ## 为什么需要这条测试
 *
 * 「27 种节点展示」那次交付的教训：节点卡片画了渐变 + 图标 + 「N 个图层」文字，
 * 看起来有东西，其实是纯占位 —— 画布上根本没挂地图。
 *
 * 纯函数测试（`gis-arc.test.ts` / `flow-lines.test.ts`）只能证明「算出来的坐标对」，
 * 证明不了「OpenLayers 真的把它画成要素了」。这里用真实的 `createMap` +
 * `addLayer`，断言图层里确实存在 10 条 LineString + 10 个 Point，
 * 且线宽/颜色与流量映射一致。
 *
 * happy-dom 没有 canvas 布局，但 OpenLayers 的 `VectorSource` / `VectorLayer`
 * 是纯数据对象，不依赖 canvas —— 要素构建与样式解析都能正常跑。
 */
import { describe, it, expect } from 'vitest';
import { createMap, flowToWidth, flowColor, flowRange, toLonLat, type FlowLine } from '@tongqu/gis-core';

const GZ: [number, number] = [113.2644, 23.1291];
const CITIES: Array<[string, number, number, number]> = [
  ['深圳', 114.0579, 22.5431, 82000],
  ['东莞', 113.7518, 23.0207, 71000],
  ['佛山', 113.1214, 23.0215, 64000],
  ['中山', 113.3926, 22.517, 38000],
  ['珠海', 113.5767, 22.2707, 31000],
  ['惠州', 114.4162, 23.1115, 27000],
  ['江门', 113.0819, 22.5787, 19000],
  ['肇庆', 112.4653, 23.0472, 15000],
  ['清远', 113.0562, 23.6817, 12000],
  ['韶关', 113.5975, 24.8104, 9000],
];

const lines: FlowLine[] = CITIES.map(([city, lon, lat, value]) => ({
  fromName: '广州',
  toName: city,
  from: GZ,
  to: [lon, lat],
  value,
}));

const flowSpec = {
  id: 'flow-verify',
  kind: 'line' as const,
  name: '车辆出入飞线',
  visible: true,
  source: 'inline' as const,
  options: { lines, showLabels: true },
};

function makeMap() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return createMap({ target: el, center: [113.5, 23.1], zoom: 9 });
}

/**
 * 取出第 index 个业务图层（跳过索引 0 的底图）。
 *
 * `getLayers().getArray()` 声明为 `BaseLayer[]`，拿不到 `getSource` / `getStyle`；
 * 这里按实际运行时形状收窄，避免测试里到处写 `as any`。
 */
interface VectorLayerLike {
  getSource(): { getFeatures(): Array<FeatureLike> };
  getStyle(): unknown;
  getVisible(): boolean;
}

interface FeatureLike {
  getGeometry(): { getType(): string; getCoordinates(): unknown[] };
  get(key: string): unknown;
}

function businessLayer(map: ReturnType<typeof makeMap>, index = 0): VectorLayerLike {
  return map.raw.getLayers().getArray()[index + 1] as unknown as VectorLayerLike;
}

describe('飞线图层在 OpenLayers 上的渲染', () => {
  it('addLayer 后地图上多出一个业务图层', () => {
    const map = makeMap();
    const before = map.raw.getLayers().getLength();
    map.addLayer(flowSpec);
    expect(map.raw.getLayers().getLength()).toBe(before + 1);
    expect(map.getLayers()).toHaveLength(1);
    expect(map.getLayers()[0].kind).toBe('line');
    map.destroy();
  });

  it('渲染出 10 条弧线 + 10 个终点圆点', () => {
    const map = makeMap();
    map.addLayer(flowSpec);
    const layer = businessLayer(map);
    const feats = layer.getSource().getFeatures();
    expect(feats).toHaveLength(20);
    const lineStrings = feats.filter((f: FeatureLike) => f.getGeometry().getType() === 'LineString');
    const points = feats.filter((f: FeatureLike) => f.getGeometry().getType() === 'Point');
    expect(lineStrings).toHaveLength(10);
    expect(points).toHaveLength(10);
    map.destroy();
  });

  it('每条弧线是 49 个采样点（48 段）的平滑曲线', () => {
    const map = makeMap();
    map.addLayer(flowSpec);
    const layer = businessLayer(map);
    for (const f of layer.getSource().getFeatures() as FeatureLike[]) {
      if (f.getGeometry().getType() !== 'LineString') continue;
      expect(f.getGeometry().getCoordinates()).toHaveLength(49);
    }
    map.destroy();
  });

  it('线宽与流量映射一致（深圳最粗、韶关最细）', () => {
    const map = makeMap();
    map.addLayer(flowSpec);
    const layer = businessLayer(map);
    const { min, max } = flowRange(lines);

    const widths = new Map<string, number>();
    for (const f of layer.getSource().getFeatures() as FeatureLike[]) {
      if (f.getGeometry().getType() !== 'Point') continue;
      widths.set(String(f.get('flow-label')), Number(f.get('flow-width')));
    }

    expect(widths.get('深圳')).toBeCloseTo(flowToWidth(82000, min, max), 6);
    expect(widths.get('韶关')).toBeCloseTo(flowToWidth(9000, min, max), 6);
    // 深圳 82000 > 韶关 9000，线更粗
    expect(widths.get('深圳')!).toBeGreaterThan(widths.get('韶关')!);
    map.destroy();
  });

  it('颜色随流量从冷蓝到暖红', () => {
    const map = makeMap();
    map.addLayer(flowSpec);
    const layer = businessLayer(map);
    const { min, max } = flowRange(lines);

    const colors = new Map<string, string>();
    for (const f of layer.getSource().getFeatures() as FeatureLike[]) {
      if (f.getGeometry().getType() !== 'Point') continue;
      colors.set(String(f.get('flow-label')), String(f.get('flow-color')));
    }

    expect(colors.get('深圳') as string).toBe(flowColor(82000, min, max)); // 最高流量 → 暖红
    expect(colors.get('韶关') as string).toBe(flowColor(9000, min, max)); // 最低流量 → 冷蓝
    map.destroy();
  });

  it('终点圆点带城市名标签', () => {
    const map = makeMap();
    map.addLayer(flowSpec);
    const layer = businessLayer(map);
    const labels = layer
      .getSource()
      .getFeatures()
      .filter((f: FeatureLike) => f.getGeometry().getType() === 'Point')
      .map((f: FeatureLike) => f.get('flow-label'))
      .sort();
    expect(labels).toEqual(CITIES.map((c) => c[0]).sort());
    map.destroy();
  });

  it('showLabels: false → 不写标签', () => {
    const map = makeMap();
    map.addLayer({ ...flowSpec, options: { lines, showLabels: false } });
    const layer = businessLayer(map);
    for (const f of layer.getSource().getFeatures() as FeatureLike[]) {
      if (f.getGeometry().getType() !== 'Point') continue;
      expect(f.get('flow-label')).toBe('');
    }
    map.destroy();
  });

  it('样式函数能解析出 stroke（不抛错）', () => {
    const map = makeMap();
    map.addLayer(flowSpec);
    const layer = businessLayer(map);
    const styleFn = layer.getStyle() as unknown as (
      f: FeatureLike,
      resolution: number,
    ) => { getImage(): unknown; getText(): { getText(): string } } | Array<unknown>;
    expect(typeof styleFn).toBe('function');
    const feats = layer.getSource().getFeatures();
    const lineFeat = feats.find((f) => f.getGeometry().getType() === 'LineString')!;
    const pointFeat = feats.find((f) => f.getGeometry().getType() === 'Point')!;
    // 弧线 → 两条 stroke（白色描边 + 彩色主体）
    const lineStyle = styleFn(lineFeat, 1);
    expect(Array.isArray(lineStyle)).toBe(true);
    expect(lineStyle).toHaveLength(2);
    // 圆点 → 带 image + text
    const pointStyle = styleFn(pointFeat, 1) as {
      getImage(): unknown;
      getText(): { getText(): string };
    };
    expect(pointStyle.getImage()).toBeTruthy();
    expect(pointStyle.getText().getText()).toBeTruthy();
    map.destroy();
  });

  it('固定 color 参数 → 全部同色（覆盖流量渐变）', () => {
    const map = makeMap();
    map.addLayer({ ...flowSpec, options: { lines, showLabels: true, color: '#00ff00' } });
    const layer = businessLayer(map);
    for (const f of layer.getSource().getFeatures() as FeatureLike[]) {
      expect(f.get('flow-color')).toBe('#00ff00');
    }
    map.destroy();
  });

  it('空 lines → 图层存在但无要素（不抛错）', () => {
    const map = makeMap();
    expect(() =>
      map.addLayer({ ...flowSpec, options: { lines: [] } }),
    ).not.toThrow();
    const layer = businessLayer(map);
    expect(layer.getSource().getFeatures()).toHaveLength(0);
    map.destroy();
  });

  it('非法 lines（坐标越界 / 缺字段）→ 跳过坏条目，保留好的', () => {
    const map = makeMap();
    map.addLayer({
      ...flowSpec,
      options: {
        lines: [
          lines[0],
          { fromName: '坏', toName: '坏', from: [999, 23], to: [114, 22], value: 1 },
          { fromName: '缺', toName: '缺', value: 1 },
          lines[1],
        ],
      },
    });
    const layer = businessLayer(map);
    expect(layer.getSource().getFeatures()).toHaveLength(4); // 2 条线 × 2 要素
    map.destroy();
  });

  it('kind 非 line（如 flow）→ 走原有 GeoJSON 路径，不进飞线分支', () => {
    const map = makeMap();
    map.addLayer({
      id: 'geo-1',
      kind: 'flow',
      name: 'GeoJSON',
      visible: true,
      source: 'geojson',
      options: {
        text: JSON.stringify({
          type: 'FeatureCollection',
          features: [
            { type: 'Feature', geometry: { type: 'Point', coordinates: [113.5, 23.1] }, properties: {} },
          ],
        }),
      },
    });
    const layer = businessLayer(map);
    expect(layer.getSource().getFeatures()).toHaveLength(1);
    map.destroy();
  });

  it('removeLayer 后要素从地图移除', () => {
    const map = makeMap();
    map.addLayer(flowSpec);
    const before = map.raw.getLayers().getLength();
    map.removeLayer('flow-verify');
    expect(map.raw.getLayers().getLength()).toBe(before - 1);
    expect(map.getLayers()).toHaveLength(0);
    map.destroy();
  });

  it('fitToLayers 不抛错（飞线图层有范围）', () => {
    const map = makeMap();
    map.addLayer(flowSpec);
    expect(() => map.fitToLayers(40)).not.toThrow();
    map.destroy();
  });

  it('setVisibility(false) → 图层隐藏', () => {
    const map = makeMap();
    map.addLayer(flowSpec);
    map.setVisibility('flow-verify', false);
    const layer = businessLayer(map);
    expect(layer.getVisible()).toBe(false);
    expect(map.getLayers()[0].visible).toBe(false);
    map.destroy();
  });
});

describe('飞线样式参数在真实渲染层生效', () => {
  const styleSpec = (styleParams: Record<string, unknown>) => ({
    ...flowSpec,
    // 注意：不带顶层 showLabels —— 顶层优先级高于 style 子对象，会盖住用户设置
    options: { lines, style: styleParams },
  });

  it('maxWidth/minWidth 改变实际线宽', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ maxWidth: 30, minWidth: 10 }));
    const layer = businessLayer(map);
    const widths = layer
      .getSource()
      .getFeatures()
      .filter((f: FeatureLike) => f.getGeometry().getType() === 'Point')
      .map((f: FeatureLike) => Number(f.get('flow-width')));
    expect(Math.min(...widths)).toBeCloseTo(10, 6);
    expect(Math.max(...widths)).toBeCloseTo(30, 6);
    map.destroy();
  });

  it('lineWidth → 所有线等宽（不做流量映射）', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ lineWidth: 7 }));
    const layer = businessLayer(map);
    const widths = layer
      .getSource()
      .getFeatures()
      .filter((f: FeatureLike) => f.getGeometry().getType() === 'Point')
      .map((f: FeatureLike) => Number(f.get('flow-width')));
    expect(new Set(widths).size).toBe(1);
    expect(widths[0]).toBeCloseTo(7, 6);
    map.destroy();
  });

  it('color 固定色覆盖流量渐变', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ color: '#00ff00' }));
    const layer = businessLayer(map);
    for (const f of layer.getSource().getFeatures() as FeatureLike[]) {
      expect(f.get('flow-color')).toBe('#00ff00');
    }
    map.destroy();
  });

  it('中文颜色名生效', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ 颜色: '蓝' }));
    const layer = businessLayer(map);
    expect(layer.getSource().getFeatures()[0].get('flow-color')).toBe('#3b82f6');
    map.destroy();
  });

  it('lowColor / highColor 改变渐变两端', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ lowColor: '#00ff00', highColor: '#0000ff' }));
    const layer = businessLayer(map);
    const colors = layer
      .getSource()
      .getFeatures()
      .filter((f: FeatureLike) => f.getGeometry().getType() === 'Point')
      .map((f: FeatureLike) => String(f.get('flow-color')));
    expect(colors).toContain('#00ff00'); // 最低流量
    expect(colors).toContain('#0000ff'); // 最高流量
    map.destroy();
  });

  it('curvature: 0 → 弧线退化成直线（采样点落在连线上）', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ curvature: 0 }));
    const layer = businessLayer(map);
    const lineFeats = layer
      .getSource()
      .getFeatures()
      .filter((f: FeatureLike) => f.getGeometry().getType() === 'LineString');
    expect(lineFeats).toHaveLength(10);

    // ★ 必须在**经纬度空间**判共线。
    // buildArcCoords 是先在经纬度里采样、再逐点 fromLonLat 投影的，
    // 所以 curvature=0 时在经纬度空间严格共线（往返误差 ~1e-14）。
    // 若在墨卡托空间判共线会误报：墨卡托投影本身非线性，
    // 「经纬度直线的中点」投影后本就不在「墨卡托连线的正中点」上
    // —— 肇庆这条线的偏差是 8.4e-6（投影几何），不是浮点误差。
    for (const f of lineFeats as FeatureLike[]) {
      const coords = (f.getGeometry().getCoordinates() as number[][]).map(([x, y]) =>
        toLonLat([x, y]),
      );
      const first = coords[0];
      const last = coords[coords.length - 1];
      const span = Math.hypot(last[0] - first[0], last[1] - first[1]);
      for (const p of coords) {
        // 点到线段的距离（经纬度空间，span 归一化）
        const t =
          ((p[0] - first[0]) * (last[0] - first[0]) + (p[1] - first[1]) * (last[1] - first[1])) /
          (span * span);
        const px = first[0] + t * (last[0] - first[0]);
        const py = first[1] + t * (last[1] - first[1]);
        expect(Math.hypot(p[0] - px, p[1] - py) / span).toBeLessThan(1e-9);
      }
    }
    map.destroy();
  });

  it('curvature: 0 与默认 0.22 的偏离量差 4 个数量级以上', () => {
    // 防止「阈值放宽到怎么都过」：直线与默认弧线必须明显可区分
    const dev = (curvature: number) => {
      const map = makeMap();
      map.addLayer(styleSpec({ curvature }));
      const layer = businessLayer(map);
      const f = layer
        .getSource()
        .getFeatures()
        .find((x: FeatureLike) => x.getGeometry().getType() === 'LineString')!;
      const coords = (f.getGeometry().getCoordinates() as number[][]).map(([x, y]) =>
        toLonLat([x, y]),
      );
      const first = coords[0];
      const last = coords[coords.length - 1];
      const mid = coords[Math.floor(coords.length / 2)];
      const d = Math.hypot(
        mid[0] - (first[0] + last[0]) / 2,
        mid[1] - (first[1] + last[1]) / 2,
      );
      map.destroy();
      return d;
    };
    const straight = dev(0);
    const curved = dev(0.22);
    expect(straight).toBeLessThan(1e-9);
    expect(curved / Math.max(straight, 1e-15)).toBeGreaterThan(1e4);
  });

  it('curvature 变大 → 弧线偏离直线更远', () => {
    const dev = (curvature: number) => {
      const map = makeMap();
      map.addLayer(styleSpec({ curvature }));
      const layer = businessLayer(map);
      const f = layer
        .getSource()
        .getFeatures()
        .find((x: FeatureLike) => x.getGeometry().getType() === 'LineString')!;
      const coords = f.getGeometry().getCoordinates() as number[][];
      const first = coords[0];
      const last = coords[coords.length - 1];
      const mid = coords[Math.floor(coords.length / 2)];
      const d = Math.hypot(
        mid[0] - (first[0] + last[0]) / 2,
        mid[1] - (first[1] + last[1]) / 2,
      );
      map.destroy();
      return d;
    };
    expect(dev(0.6)).toBeGreaterThan(dev(0.1));
  });

  it('segments 改变采样点数', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ segments: 12 }));
    const layer = businessLayer(map);
    const f = layer
      .getSource()
      .getFeatures()
      .find((x: FeatureLike) => x.getGeometry().getType() === 'LineString')!;
    expect(f.getGeometry().getCoordinates()).toHaveLength(13);
    map.destroy();
  });

  it('showDots: false → 只有弧线，没有圆点', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ showDots: false }));
    const layer = businessLayer(map);
    const feats = layer.getSource().getFeatures();
    expect(feats).toHaveLength(10);
    expect(feats.every((f: FeatureLike) => f.getGeometry().getType() === 'LineString')).toBe(true);
    map.destroy();
  });

  it('showLabels: false → 圆点仍在但无标签', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ showLabels: false }));
    const layer = businessLayer(map);
    const points = layer
      .getSource()
      .getFeatures()
      .filter((f: FeatureLike) => f.getGeometry().getType() === 'Point');
    expect(points).toHaveLength(10);
    for (const p of points) expect(p.get('flow-label')).toBe('');
    map.destroy();
  });

  it('labelSize 生效', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ labelSize: 20 }));
    const layer = businessLayer(map);
    const styleFn = layer.getStyle() as unknown as (f: FeatureLike, r: number) => {
      getText(): { getFont(): string };
    };
    const pt = layer
      .getSource()
      .getFeatures()
      .find((f: FeatureLike) => f.getGeometry().getType() === 'Point')!;
    expect(styleFn(pt, 1).getText().getFont()).toContain('20px');
    map.destroy();
  });

  it('outline: false → 弧线只返回一条样式', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ outline: false }));
    const layer = businessLayer(map);
    const styleFn = layer.getStyle() as unknown as (f: FeatureLike, r: number) => unknown;
    const lineFeat = layer
      .getSource()
      .getFeatures()
      .find((f: FeatureLike) => f.getGeometry().getType() === 'LineString')!;
    expect(Array.isArray(styleFn(lineFeat, 1))).toBe(false);
    map.destroy();
  });

  it('opacity 生效（弧线颜色带 alpha）', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ opacity: 0.3 }));
    const layer = businessLayer(map);
    const styleFn = layer.getStyle() as unknown as (
      f: FeatureLike,
      r: number,
    ) => Array<{ getStroke(): { getColor(): string } }>;
    const lineFeat = layer
      .getSource()
      .getFeatures()
      .find((f: FeatureLike) => f.getGeometry().getType() === 'LineString')!;
    const styles = styleFn(lineFeat, 1);
    // 第二条是主色线
    expect(styles[1].getStroke().getColor()).toContain('0.3');
    map.destroy();
  });

  it('非法样式参数 → 回落默认，图层仍正常渲染（不空白）', () => {
    const map = makeMap();
    map.addLayer(styleSpec({ maxWidth: 'abc', curvature: NaN, color: 'not-a-color' }));
    const layer = businessLayer(map);
    expect(layer.getSource().getFeatures()).toHaveLength(20);
    const { min, max } = flowRange(lines);
    const pt = layer
      .getSource()
      .getFeatures()
      .find((f: FeatureLike) => f.getGeometry().getType() === 'Point' && f.get('flow-label') === '深圳')!;
    expect(Number(pt.get('flow-width'))).toBeCloseTo(flowToWidth(82000, min, max), 6);
    map.destroy();
  });
});
