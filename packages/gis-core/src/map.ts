import 'ol/ol.css';
import OlMap from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import XYZ from 'ol/source/XYZ';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { fromLonLat, toLonLat } from 'ol/proj';
import { Style, Circle as CircleStyle, Fill, Stroke } from 'ol/style';
import type { MapLayerSpec, MapCapabilities } from './types';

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
  const { target, center = DEFAULT_CENTER, zoom = DEFAULT_ZOOM, baseSource = 'gaode' } = options;

  const view = new View({
    center: fromLonLat(center),
    zoom,
  });

  // 初始底图（OSM）。如果 OSM 不可达，tile load error 监听会在运行时自动回退高德。
  let currentBase: { id: 'osm' | 'gaode'; layer: TileLayer } = {
    id: baseSource,
    layer: baseSource === 'gaode' ? makeGaodeTile() : makeOsmTile(),
  };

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
export type { MapLayerSpec, MapCapabilities };