import 'ol/ol.css';
import OlMap from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import XYZ from 'ol/source/XYZ';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import { fromLonLat, toLonLat } from 'ol/proj';
import { Style, Circle as CircleStyle, Fill, Stroke, Text as TextStyle } from 'ol/style';
import { parseCrs, transformPoint, DEFAULT_CRS, type CrsCode } from '@tongqu/shared';
import type { MapLayerSpec, MapCapabilities, FlowLayerOptions } from './types';
import { resolveFlowStyle, withAlpha } from './flowStyle';
import {
  buildArcCoords,
  flowToWidth,
  flowRange,
  flowColor,
  normalizeFlowLines,
} from './arc';

/** 默认中心点：东莞市政府 */
export const DEFAULT_CENTER: [number, number] = [113.74, 22.81];
export const DEFAULT_ZOOM = 12;

export interface ManagedMap extends MapCapabilities {
  /** 原始 OL Map 实例（用于 View.fit / extent 等低层操作） */
  raw: OlMap;
  /** 销毁 — 在 React unmount 时调用 */
  destroy(): void;
  /**
   * 演示用：往地图上加一个点（仅用于开发/演示阶段）。
   * 后续会改成更通用的 addLayer 接口。
   */
  addDemoPoint(lon: number, lat: number, label?: string): void;
  /** 当前底图源 id（OSM / Gaode） */
  baseSourceId(): 'osm' | 'gaode';
  /** 切换底图源 */
  setBaseSource(id: 'osm' | 'gaode'): void;
  /**
   * 把视口缩放到所有业务 layer 的整体边界。无 layer 则 noop。
   */
  fitToLayers(padding?: number): void;
}

export interface CreateMapOptions {
  target: HTMLElement;
  center?: [number, number];
  zoom?: number;
  /** 初始底图源，默认 gaode（中国大陆可访问），可选 osm */
  baseSource?: 'osm' | 'gaode';
  /**
   * `center` 所属的坐标系（默认 wgs84）。
   *
   * 视口中心来自上游数据推导（`computeFlowView`），用的是**数据坐标系**；
   * 而底图有自己的一套（高德 = GCJ-02，OSM = WGS84）。
   * 不对齐的话，地图会「对准」一个偏移了几百米的位置 —— 线条飘在路中间。
   */
  centerCrs?: CrsCode;
}

/** OSM 公共瓦片 */
function makeOsmTile(): TileLayer {
  return new TileLayer({
    source: new XYZ({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      crossOrigin: 'anonymous',
      attributions: '© OpenStreetMap contributors',
    }),
  });
}

/** 高德瓦片（中国大陆可达，中文标签） */
function makeGaodeTile(): TileLayer {
  return new TileLayer({
    source: new XYZ({
      url: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
      crossOrigin: 'anonymous',
      attributions: '© AutoNavi',
      urls: [
        'https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
        'https://webrd02.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
        'https://webrd03.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
        'https://webrd04.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
      ],
    }),
  });
}

export function createMap(options: CreateMapOptions): ManagedMap {
  const {
    target,
    center = DEFAULT_CENTER,
    zoom = DEFAULT_ZOOM,
    baseSource = 'gaode',
    centerCrs = DEFAULT_CRS,
  } = options;

  // 初始底图（OSM）。如果 OSM 不可达，tile load error 监听会在运行时自动回退高德。
  let currentBase: { id: 'osm' | 'gaode'; layer: TileLayer } = {
    id: baseSource,
    layer: baseSource === 'gaode' ? makeGaodeTile() : makeOsmTile(),
  };

  // 底图坐标系：高德 = GCJ-02，OSM = WGS84
  const baseCrs = (id: 'osm' | 'gaode'): CrsCode => (id === 'gaode' ? 'gcj02' : 'wgs84');

  // 视口中心按底图坐标系对齐 —— 中心来自数据推导（数据坐标系），
  // 直接当底图坐标用会偏约 600 米
  const alignedCenter = transformPoint(center[0], center[1], centerCrs, baseCrs(currentBase.id));

  const view = new View({
    center: fromLonLat(alignedCenter),
    zoom,
  });

  const map = new OlMap({
    target,
    layers: [currentBase.layer],
    view,
    controls: [],
  });

  // Debug 监听
  currentBase.layer.getSource()?.on('tileloadstart', () => {
    // console.log('[gis-core] tile load start');
  });
  currentBase.layer.getSource()?.on('tileloadend', () => {
    // console.log('[gis-core] tile load end');
  });
  currentBase.layer.getSource()?.on('tileloaderror', (e) => {
    console.warn('[gis-core] tile load error', e);
  });

  // 强制尺寸更新（容器可能在 OL 初始化时尚未 layout）
  setTimeout(() => map.updateSize(), 100);
  setTimeout(() => map.updateSize(), 500);

  // 业务层注册的 layers（不含 base）
  const businessLayers = new Map<string, { layer: VectorLayer; spec: MapLayerSpec }>();
  const geojson = new GeoJSON();

  function addLayerImpl(spec: MapLayerSpec) {
    // ── 飞线图层：走独立分支，不复用 GeoJSON 读入路径 ──
    // 飞线是代码算出来的弧线（LineString + 端点圆点 + 标签），
    // 没有对应的 GeoJSON 文本，readFeatures 读不出来。
    const flowLayer = tryBuildFlowLayer(spec);
    if (flowLayer) {
      businessLayers.set(spec.id, { layer: flowLayer, spec });
      map.addLayer(flowLayer);
      return;
    }

    let source: VectorSource | null = null;
    if (spec.source === 'inline' && spec.options?.['geojson']) {
      source = new VectorSource({
        features: geojson.readFeatures(spec.options['geojson'] as object, {
          featureProjection: 'EPSG:3857',
        }),
      });
    } else if (spec.source === 'geojson') {
      const text = (spec.options?.['text'] as string) ?? '';
      source = new VectorSource({
        features: geojson.readFeatures(text, { featureProjection: 'EPSG:3857' }),
      });
    } else {
      source = new VectorSource();
    }
    const layer = new VectorLayer({
      source,
      visible: spec.visible,
      // 默认高亮样式：半透明红填充 + 白边，深色背景下也清晰可见
      style: new Style({
        stroke: new Stroke({ color: '#ffffff', width: 2 }),
        fill: new Fill({ color: 'rgba(239, 68, 68, 0.25)' }),
        image: new CircleStyle({
          radius: 6,
          fill: new Fill({ color: '#ef4444' }),
          stroke: new Stroke({ color: '#ffffff', width: 2 }),
        }),
      }),
    });
    businessLayers.set(spec.id, { layer, spec });
    map.addLayer(layer);
  }

  /**
   * 构造飞线图层。
   *
   * 返回 null 表示「这不是飞线图层」，调用方回落到原有 GeoJSON 路径 ——
   * 这样既支持新增的 `kind: 'line'`，也保持 `'flow'`（MapPage 上传 GeoJSON
   * 时用的 kind）原有行为不变，不会让现有功能回归。
   */
  function tryBuildFlowLayer(spec: MapLayerSpec): VectorLayer | null {
    if (spec.kind !== 'line') return null;

    const opts = (spec.options ?? {}) as Partial<FlowLayerOptions> & Record<string, unknown>;
    const lines = normalizeFlowLines(opts['lines']);
    const { min, max } = flowRange(lines);

    // 样式来源优先级：图层 options > 节点 params 透传的 options.style > 默认值。
    // （map 执行器会把节点上的样式参数复制进 options.style）
    const style = resolveFlowStyle({
      ...(opts['style'] as Record<string, unknown> | undefined),
      ...opts,
    });

    const features: Feature[] = [];
    // ── 坐标系对齐 ──
    // 业务数据（GPS 采集）通常是 WGS84，高德底图是 GCJ-02 —— 直接画会偏约 600 米。
    // 数据坐标系由图层 options.sourceCrs 声明（默认 wgs84），
    // 目标坐标系由当前底图决定（高德 → gcj02，OSM → wgs84）。
    const sourceCrs = parseCrs(opts['sourceCrs']) ?? DEFAULT_CRS;
    const targetCrs = currentBase.id === 'gaode' ? 'gcj02' : 'wgs84';
    const needsTransform = sourceCrs !== targetCrs;

    for (const line of lines) {
      const from = needsTransform ? transformPoint(line.from[0], line.from[1], sourceCrs, targetCrs) : line.from;
      const to = needsTransform ? transformPoint(line.to[0], line.to[1], sourceCrs, targetCrs) : line.to;

      // 弧线采样在经纬度空间做，再逐点投影到 EPSG:3857。
      // （先投影再采样会因墨卡托拉伸导致弧线形状走样）
      const arc = buildArcCoords(from, to, style.segments, style.curvature).map(
        ([lon, lat]) => fromLonLat([lon, lat]),
      );
      const width = flowToWidth(line.value, min, max, style.minWidth, style.maxWidth);
      const color =
        style.fixedColor ?? flowColor(line.value, min, max, style.lowColor, style.highColor);

      const arcFeature = new Feature({
        geometry: new LineString(arc),
      });
      arcFeature.set('flow-width', width);
      arcFeature.set('flow-color', color);
      features.push(arcFeature);

      if (!style.showDots) continue;

      // 终点圆点 —— 弧线本身看不出方向，圆点标记「目的地」
      const endFeature = new Feature({
        geometry: new Point(fromLonLat(to)),
      });
      endFeature.set('flow-width', width);
      endFeature.set('flow-color', color);
      endFeature.set('flow-label', style.showLabels ? line.toName : '');
      endFeature.set('flow-value', line.value);
      features.push(endFeature);
    }

    const source = new VectorSource({ features });
    return new VectorLayer({
      source,
      visible: spec.visible,
      style: (feature) => {
        const width = (feature.get('flow-width') as number) ?? 2;
        const color = (feature.get('flow-color') as string) ?? '#ef4444';
        const label = (feature.get('flow-label') as string) ?? '';
        const geomType = feature.getGeometry()?.getType();

        if (geomType === 'Point') {
          return new Style({
            image: new CircleStyle({
              radius: Math.max(3, Math.min(8, width * 0.9)),
              fill: new Fill({ color: withAlpha(color, style.opacity) }),
              stroke: new Stroke({ color: '#ffffff', width: 1.5 }),
            }),
            text: label
              ? new TextStyle({
                  text: label,
                  offsetY: -14,
                  font: `600 ${style.labelSize}px system-ui, sans-serif`,
                  fill: new Fill({ color: '#ffffff' }),
                  stroke: new Stroke({ color: 'rgba(0,0,0,0.75)', width: 3 }),
                })
              : undefined,
          });
        }

        // 弧线：外层白色描边 + 内层彩色，保证在深浅底图上都看得清
        const main = new Style({
          stroke: new Stroke({ color: withAlpha(color, style.opacity), width, lineCap: 'round' }),
        });
        if (!style.showOutline) return main;
        return [
          new Style({
            stroke: new Stroke({
              color: `rgba(255,255,255,${0.65 * style.opacity})`,
              width: width + 2,
            }),
          }),
          main,
        ];
      },
    });
  }

  function removeLayerImpl(id: string) {
    const entry = businessLayers.get(id);
    if (!entry) return;
    map.removeLayer(entry.layer);
    businessLayers.delete(id);
  }

  function updateLayerImpl(id: string, patch: Partial<MapLayerSpec>) {
    const entry = businessLayers.get(id);
    if (!entry) return;
    const next: MapLayerSpec = { ...entry.spec, ...patch };
    entry.spec = next;
    entry.layer.setVisible(next.visible);
  }

  function setVisibilityImpl(id: string, visible: boolean) {
    const entry = businessLayers.get(id);
    if (!entry) return;
    entry.layer.setVisible(visible);
    entry.spec = { ...entry.spec, visible };
  }

  function getLayersImpl(): readonly MapLayerSpec[] {
    return Array.from(businessLayers.values()).map((entry) => entry.spec);
  }

  function addDemoPointImpl(lon: number, lat: number, label = '') {
    const fmt = new GeoJSON();
    const features = fmt.readFeatures(
      {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [lon, lat] },
            properties: { label },
          },
        ],
      },
      { featureProjection: 'EPSG:3857' },
    );
    const source = new VectorSource({ features });
    const layer = new VectorLayer({
      source,
      style: new Style({
        image: new CircleStyle({
          radius: 7,
          fill: new Fill({ color: '#ef4444' }),
          stroke: new Stroke({ color: '#ffffff', width: 2 }),
        }),
      }),
    });
    map.addLayer(layer);
  }

  function baseSourceIdImpl(): 'osm' | 'gaode' {
    return currentBase.id;
  }

  function setBaseSourceImpl(id: 'osm' | 'gaode') {
    if (id === currentBase.id) return;
    const next = id === 'gaode' ? makeGaodeTile() : makeOsmTile();
    // 重建瓦片错误监听
    next.getSource()?.on('tileloaderror', () => {
      if (currentBase.id === 'gaode') {
        console.warn('[gis-core] 高德瓦片也加载失败');
      }
    });
    map.getLayers().setAt(0, next);
    currentBase = { id, layer: next };

    // 底图坐标系变了（高德 GCJ-02 ↔ OSM WGS84），
    // 已挂载的矢量图层要按新目标坐标系重建要素 —— 否则线条会偏 600 米。
    // 数据本身的坐标不变（sourceCrs 声明的），只是投影目标变了。
    for (const [layerId, entry] of businessLayers) {
      const rebuilt = tryBuildFlowLayer(entry.spec);
      if (!rebuilt) continue;
      map.removeLayer(entry.layer);
      map.addLayer(rebuilt);
      businessLayers.set(layerId, { layer: rebuilt, spec: entry.spec });
    }
  }

  return {
    raw: map,
    addLayer: addLayerImpl,
    removeLayer: removeLayerImpl,
    updateLayer: updateLayerImpl,
    setVisibility: setVisibilityImpl,
    getLayers: getLayersImpl,
    addDemoPoint: addDemoPointImpl,
    baseSourceId: baseSourceIdImpl,
    setBaseSource: setBaseSourceImpl,
    fitToLayers(padding = 32) {
      const vectorLayers = Array.from(businessLayers.values()).map((e) => e.layer);
      if (vectorLayers.length === 0) return;
      const extent = vectorLayers.reduce(
        (acc, layer) => {
          const ext = layer.getSource()?.getExtent();
          if (!ext) return acc;
          return [
            Math.min(acc[0], ext[0]),
            Math.min(acc[1], ext[1]),
            Math.max(acc[2], ext[2]),
            Math.max(acc[3], ext[3]),
          ] as [number, number, number, number];
        },
        [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number],
      );
      if (extent[0] === Infinity) return;
      view.fit(extent, { padding: [padding, padding, padding, padding], maxZoom: 18, duration: 600 });
    },
    destroy() {
      map.setTarget(undefined);
    },
  };
}

export { fromLonLat, toLonLat };
export type { MapLayerSpec, MapCapabilities, FlowLayerOptions };