import { useEffect, useRef, useState } from "react";
import { useLocation, Link } from "react-router-dom";
import { Map as MapIcon, Layers as LayersIcon, ZoomIn, ZoomOut, Crosshair, Maximize2, ArrowLeft } from "lucide-react";
import { MapPanel } from "@tongqu/ui";
import { createMap, DEFAULT_CENTER, fromLonLat, type ManagedMap } from "@tongqu/gis-core";

/** WorkspaceProject 跳转过来时携带的节点上下文 */
interface MapNodeContext {
  source: 'workspace';
  projectId?: string;
  nodeId?: string;
  nodeTitle?: string;
  nodeType?: string;
  layers?: unknown[];
  center?: [number, number];
  zoom?: number;
}

/**
 * 地图预览页：演示 gis-core + OpenLayers 真实渲染能力。
 *
 * - 默认底图：OSM（公开瓦片）。
 * - OSM 不可达时自动回退到高德瓦片（中国大陆可访问）。
 * - 侧栏可手动切换底图源。
 */
export default function MapPage() {
  const location = useLocation();
  const ctx = (location.state ?? null) as MapNodeContext | null;
  const isFromWorkspace = ctx?.source === 'workspace';

  const initialCenter: [number, number] = ctx?.center ?? DEFAULT_CENTER;
  const initialZoom: number = ctx?.zoom ?? 12;
  const layersFromCtx = Array.isArray(ctx?.layers) ? ctx!.layers! : [];

  const mapRef = useRef<ManagedMap | null>(null);
  const [layersCount, setLayersCount] = useState(isFromWorkspace ? layersFromCtx.length : 0);
  const [zoom, setZoom] = useState(initialZoom);
  const [ready, setReady] = useState(false);
  const [baseId, setBaseId] = useState<'osm' | 'gaode'>('gaode');

  const onMapContainer = (el: HTMLDivElement | null) => {
    if (!el) {
      mapRef.current?.destroy();
      mapRef.current = null;
      return;
    }
    if (mapRef.current) return;
    const map = createMap({ target: el, center: initialCenter, zoom: initialZoom });
    if (!isFromWorkspace) {
      // 独立预览页默认 demo 点
      map.addDemoPoint(113.74, 22.81, "东莞市政府");
      map.addDemoPoint(113.7565, 22.5429, "深圳");
      map.addDemoPoint(113.2644, 23.1291, "广州");
      setLayersCount(3);
    } else {
      setLayersCount(layersFromCtx.length);
    }
    // 等下一个 frame 确保容器已 layout
    requestAnimationFrame(() => {
      map.raw.updateSize();
      // OL mount 后 canvas 是第一子元素 — 隐藏占位文字
      const placeholder = el.querySelector(':scope > div');
      if (placeholder) (placeholder as HTMLElement).style.display = 'none';
    });
    map.raw.on("moveend", () => {
      const v = map.raw.getView();
      setZoom(Math.round(v.getZoom() ?? 12));
    });
    // 监听底图源切换
    const id = window.setInterval(() => {
      const cur = map.baseSourceId();
      setBaseId((prev) => (prev !== cur ? cur : prev));
    }, 500);
    mapRef.current = map;
    (mapRef.current as ManagedMap & { _basePoll?: number })._basePoll = id;
    setReady(true);
  };

  useEffect(() => {
    return () => {
      if (mapRef.current && (mapRef.current as ManagedMap & { _basePoll?: number })._basePoll) {
        clearInterval((mapRef.current as ManagedMap & { _basePoll?: number })._basePoll!);
      }
      mapRef.current?.destroy();
      mapRef.current = null;
    };
  }, []);

  const handleZoomIn = () =>
    mapRef.current?.raw.getView().setZoom((mapRef.current?.raw.getView().getZoom() ?? 12) + 1);
  const handleZoomOut = () =>
    mapRef.current?.raw.getView().setZoom((mapRef.current?.raw.getView().getZoom() ?? 12) - 1);
  const handleReset = () => {
    const v = mapRef.current?.raw.getView();
    if (!v) return;
    v.setCenter(fromLonLat(DEFAULT_CENTER));
    v.setZoom(12);
  };
  const handleFit = () => {
    const raw = mapRef.current?.raw;
    if (!raw) return;
    const view = raw.getView();
    const extent = view.calculateExtent(raw.getSize());
    view.fit(extent, { duration: 400 });
  };
  const handleToggleBase = () => {
    const next = baseId === 'osm' ? 'gaode' : 'osm';
    mapRef.current?.setBaseSource(next);
    setBaseId(next);
  };

  return (
    <div className="absolute inset-0 pt-20 flex">
      <aside className="w-72 border-r border-border bg-card/40 backdrop-blur flex flex-col gap-3 p-4">
        {isFromWorkspace && ctx?.projectId && (
          <Link
            to={`/app/workspace/${ctx.projectId}`}
            className="inline-flex items-center gap-1 text-caption text-muted-foreground hover:text-foreground transition-colors"
            data-testid="map-back-to-workspace"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回工作流
          </Link>
        )}
        <div className="flex items-center gap-2 text-h3">
          <MapIcon className="w-5 h-5 text-primary" />
          {isFromWorkspace && ctx?.nodeTitle ? ctx.nodeTitle : '地图视图'}
        </div>
        <p className="text-caption text-muted-foreground">
          {isFromWorkspace
            ? `来自工作流节点 ${ctx?.nodeType ?? 'map'}。地图与画布保持同步，后续会接入 GeoJSON 数据源。`
            : '基于 OpenLayers 10 + gis-core。OSM 不可达时自动回退到高德瓦片。'}
        </p>

        <div className="rounded-md border border-border bg-background p-3">
          <div className="flex items-center gap-2 text-caption text-muted-foreground mb-2">
            <LayersIcon className="w-3.5 h-3.5" />
            图层 ({layersCount})
          </div>
          <ul className="space-y-1.5">
            <li className="flex items-center gap-2 text-body">
              <span className={`w-2 h-2 rounded-full ${baseId === 'osm' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {baseId === 'osm' ? 'OpenStreetMap' : '高德瓦片 (AutoNavi)'}
            </li>
            {isFromWorkspace ? (
              layersFromCtx.length === 0 ? (
                <li className="flex items-center gap-2 text-body text-muted-foreground italic">
                  节点暂未挂载图层
                </li>
              ) : (
                layersFromCtx.map((layer, idx) => (
                  <li key={idx} className="flex items-center gap-2 text-body">
                    <span className="w-2 h-2 rounded-full bg-primary" />
                    图层 {idx + 1}
                    <span className="text-micro text-muted-foreground">
                      {typeof layer === 'object' && layer && 'name' in layer ? String((layer as { name: unknown }).name) : ''}
                    </span>
                  </li>
                ))
              )
            ) : (
              <li className="flex items-center gap-2 text-body">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                示例点位：东莞市政府
              </li>
            )}
          </ul>
        </div>

        <button
          type="button"
          onClick={handleToggleBase}
          className="rounded-md border border-border bg-background px-3 py-2 text-body hover:bg-card transition-colors"
        >
          切换底图：{baseId === 'osm' ? 'OSM' : '高德'} → {baseId === 'osm' ? '高德' : 'OSM'}
        </button>

        <div className="rounded-md border border-border bg-background p-3 text-caption text-muted-foreground">
          <div>中心经纬度：{initialCenter[0].toFixed(2)}, {initialCenter[1].toFixed(2)}</div>
          <div>缩放级别：{zoom}</div>
          <div>状态：{ready ? "就绪" : "加载中…"}</div>
        </div>

        <div className="mt-auto text-caption text-muted-foreground">
          {isFromWorkspace ? '后续：GeoJSON / WFS / 节点数据回流画布。' : '后续：GeoJSON / WMS / WFS / 节点连入图层。'}
        </div>
      </aside>

      <main className="flex-1 relative">
        <MapPanel title="东莞 · 地图视图" onMapContainer={onMapContainer} />

        <div className="absolute top-3 right-3 flex flex-col gap-1 z-20">
          <button type="button" onClick={handleZoomIn} className="w-9 h-9 rounded-md border border-border bg-card/90 backdrop-blur hover:bg-card flex items-center justify-center" title="放大">
            <ZoomIn className="w-4 h-4" />
          </button>
          <button type="button" onClick={handleZoomOut} className="w-9 h-9 rounded-md border border-border bg-card/90 backdrop-blur hover:bg-card flex items-center justify-center" title="缩小">
            <ZoomOut className="w-4 h-4" />
          </button>
          <button type="button" onClick={handleReset} className="w-9 h-9 rounded-md border border-border bg-card/90 backdrop-blur hover:bg-card flex items-center justify-center" title="回到东莞中心">
            <Crosshair className="w-4 h-4" />
          </button>
          <button type="button" onClick={handleFit} className="w-9 h-9 rounded-md border border-border bg-card/90 backdrop-blur hover:bg-card flex items-center justify-center" title="适应窗口">
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </main>
    </div>
  );
}