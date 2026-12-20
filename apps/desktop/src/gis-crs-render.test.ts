/**
 * 坐标系对齐在真实 OpenLayers 渲染层的验证。
 *
 * ## 为什么这组测试重要
 *
 * CRS 转换写对了纯函数还不够 —— 要确认**真的画在了正确的位置**。
 * 这里直接读 OpenLayers 要素的投影坐标，验证：
 *
 * - 数据是 WGS84、底图是高德（GCJ-02）→ 要素坐标被加密（偏移约 600 米）
 * - 数据是 GCJ-02、底图是高德 → 恒等，不动
 * - 底图切到 OSM（WGS84）→ 数据是 WGS84 时恒等，不动
 *
 * 「不动」这点很关键：转换逻辑不能给同坐标系的路径带来任何精度损失。
 */
import { describe, it, expect } from 'vitest';
import { createMap, toLonLat, type FlowLine } from '@tongqu/gis-core';
import { wgs84ToGcj02, gcj02ToWgs84 } from '@tongqu/shared';

const GZ: [number, number] = [113.2644, 23.1291];
const SZ: [number, number] = [114.0579, 22.5431];

const lines: FlowLine[] = [
  { fromName: '广州', toName: '深圳', from: GZ, to: SZ, value: 82000 },
];

interface VectorLayerLike {
  getSource(): { getFeatures(): Array<FeatureLike> };
}

interface FeatureLike {
  getGeometry(): { getType(): string; getCoordinates(): unknown[] };
  get(key: string): unknown;
}

function makeMap(baseSource: 'osm' | 'gaode' = 'gaode') {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return createMap({ target: el, center: [113.5, 23.1], zoom: 9, baseSource });
}

function businessLayer(map: ReturnType<typeof makeMap>): VectorLayerLike {
  return map.raw.getLayers().getArray()[1] as unknown as VectorLayerLike;
}

/** 取弧线的终点投影坐标（转回经纬度） */
function arcEndLonLat(map: ReturnType<typeof makeMap>): [number, number] {
  const layer = businessLayer(map);
  const f = layer
    .getSource()
    .getFeatures()
    .find((x: FeatureLike) => x.getGeometry().getType() === 'LineString')!;
  const coords = f.getGeometry().getCoordinates() as number[][];
  const last = coords[coords.length - 1];
  const [lon, lat] = toLonLat([last[0], last[1]]) as [number, number];
  return [lon, lat];
}

describe('gis-core — 坐标系对齐', () => {
  it('数据 WGS84 + 高德底图 → 要素坐标被加密到 GCJ-02', () => {
    const map = makeMap('gaode');
    map.addLayer({
      id: 'flow-crs-1',
      kind: 'line',
      name: '飞线',
      visible: true,
      source: 'inline',
      options: { lines, sourceCrs: 'wgs84' },
    });
    const [lon, lat] = arcEndLonLat(map);
    const [expLon, expLat] = wgs84ToGcj02(SZ[0], SZ[1]);
    expect(lon).toBeCloseTo(expLon, 6);
    expect(lat).toBeCloseTo(expLat, 6);
    // 确实偏了（不是恒等）
    expect(Math.abs(lon - SZ[0])).toBeGreaterThan(0.003);
    map.destroy();
  });

  it('数据 GCJ-02 + 高德底图 → 恒等（不再二次加密）', () => {
    const map = makeMap('gaode');
    map.addLayer({
      id: 'flow-crs-2',
      kind: 'line',
      name: '飞线',
      visible: true,
      source: 'inline',
      options: { lines, sourceCrs: 'gcj02' },
    });
    const [lon, lat] = arcEndLonLat(map);
    expect(lon).toBeCloseTo(SZ[0], 6);
    expect(lat).toBeCloseTo(SZ[1], 6);
    map.destroy();
  });

  it('数据 WGS84 + OSM 底图 → 恒等（OSM 是 WGS84）', () => {
    const map = makeMap('osm');
    map.addLayer({
      id: 'flow-crs-3',
      kind: 'line',
      name: '飞线',
      visible: true,
      source: 'inline',
      options: { lines, sourceCrs: 'wgs84' },
    });
    const [lon, lat] = arcEndLonLat(map);
    expect(lon).toBeCloseTo(SZ[0], 6);
    expect(lat).toBeCloseTo(SZ[1], 6);
    map.destroy();
  });

  it('数据 GCJ-02 + OSM 底图 → 被反算回 WGS84', () => {
    const map = makeMap('osm');
    // 注意：lines 里的坐标值是 WGS84 的原值，但要声明成 GCJ-02，
    // 所以期望结果不是原值，而是「把这个值当 GCJ-02 反算回 WGS84」的结果。
    const gcjLines: FlowLine[] = [
      { fromName: '广州', toName: '深圳', from: GZ, to: SZ, value: 82000 },
    ];
    map.addLayer({
      id: 'flow-crs-4',
      kind: 'line',
      name: '飞线',
      visible: true,
      source: 'inline',
      options: { lines: gcjLines, sourceCrs: 'gcj02' },
    });
    const [lon, lat] = arcEndLonLat(map);
    const [expLon, expLat] = gcj02ToWgs84(SZ[0], SZ[1]);
    expect(lon).toBeCloseTo(expLon, 5);
    expect(lat).toBeCloseTo(expLat, 5);
    // 反算确实动了（不是恒等）
    expect(Math.abs(lon - SZ[0])).toBeGreaterThan(0.003);
    map.destroy();
  });

  it('未声明 sourceCrs → 默认 WGS84（等价于显式写 wgs84）', () => {
    const withDefault = makeMap('gaode');
    withDefault.addLayer({
      id: 'flow-crs-5',
      kind: 'line',
      name: '飞线',
      visible: true,
      source: 'inline',
      options: { lines },
    });
    const [lon] = arcEndLonLat(withDefault);
    const [expLon] = wgs84ToGcj02(SZ[0], SZ[1]);
    expect(lon).toBeCloseTo(expLon, 6);
    withDefault.destroy();
  });

  it('切换底图（高德 → OSM）→ 已挂载图层按新 CRS 重建', () => {
    const map = makeMap('gaode');
    map.addLayer({
      id: 'flow-crs-6',
      kind: 'line',
      name: '飞线',
      visible: true,
      source: 'inline',
      options: { lines, sourceCrs: 'wgs84' },
    });
    const [lonBefore] = arcEndLonLat(map);
    // 高德底图下应该是 GCJ-02（偏移过）
    expect(Math.abs(lonBefore - SZ[0])).toBeGreaterThan(0.003);

    map.setBaseSource('osm');
    const [lonAfter] = arcEndLonLat(map);
    // 切到 OSM 后应该还原成 WGS84 原始坐标
    expect(lonAfter).toBeCloseTo(SZ[0], 4);
    map.destroy();
  });

  it('视口中心也按底图坐标系对齐', () => {
    // centerCrs=wgs84 + 高德底图 → 视口中心被加密
    const el = document.createElement('div');
    document.body.appendChild(el);
    const map = createMap({
      target: el,
      center: GZ,
      zoom: 9,
      baseSource: 'gaode',
      centerCrs: 'wgs84',
    });
    const viewCenter = map.raw.getView().getCenter()!;
    const [lon, lat] = toLonLat([viewCenter[0], viewCenter[1]]) as [number, number];
    const [expLon, expLat] = wgs84ToGcj02(GZ[0], GZ[1]);
    expect(lon).toBeCloseTo(expLon, 6);
    expect(lat).toBeCloseTo(expLat, 6);
    map.destroy();
  });

  it('centerCrs=gcj02 + 高德底图 → 视口中心恒等', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const map = createMap({
      target: el,
      center: GZ,
      zoom: 9,
      baseSource: 'gaode',
      centerCrs: 'gcj02',
    });
    const viewCenter = map.raw.getView().getCenter()!;
    const [lon, lat] = toLonLat([viewCenter[0], viewCenter[1]]) as [number, number];
    expect(lon).toBeCloseTo(GZ[0], 6);
    expect(lat).toBeCloseTo(GZ[1], 6);
    map.destroy();
  });
});
