import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, Link, useNavigate } from "react-router-dom";
import {
  Map as MapIcon,
  Layers as LayersIcon,
  ZoomIn,
  ZoomOut,
  Crosshair,
  Maximize2,
  ArrowLeft,
  Upload,
  Trash2,
  Eye,
  EyeOff,
  Send,
} from "lucide-react";
import { MapPanel } from "@tongqu/ui";
import { createMap, DEFAULT_CENTER, fromLonLat, type ManagedMap, type MapLayerSpec } from "@tongqu/gis-core";

/** WorkspaceProject 跳转过来时携带的节点上下文 */
interface MapNodeContext {
  source: 'workspace';
  projectId?: string;
  nodeId?: string;
  nodeTitle?: string;
  nodeType?: string;
  layers?: MapLayerSpec[];
  center?: [number, number];
  zoom?: number;
}

/**
 * 地图预览页：演示 gis-core + OpenLayers 真实渲染能力。
 *
 * - 默认底图：高德（中国大陆可访问）。
 * - 上传 GeoJSON 文件 → 解析 → 加为 Vector Layer。
 * - 来自工作流的节点：把已挂载的 layers 重渲到地图。
 * - "同步到画布" 把当前所有 layers 序列化后 navigate 回工作流。
 */
export default function MapPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const ctx = (location.state ?? null) as MapNodeContext | null;
  const isFromWorkspace = ctx?.source === 'workspace';

  const initialCenter: [number, number] = ctx?.center ?? DEFAULT_CENTER;
  const initialZoom: number = ctx?.zoom ?? 12;
  const initialLayers: MapLayerSpec[] = isFromWorkspace && Array.isArray(ctx?.layers)
    ? ctx!.layers!
    : [];

  // 稳定引用：initialLayers 每次 render 都新数组字面量，
  // 必须用 ref 保存，否则下游 useCallback 会不断重建、ref callback 重设、OL map 被 destroy + 重建
  const initialLayersRef = useRef<MapLayerSpec[]>(initialLayers);
  initialLayersRef.current = initialLayers;

  const mapRef = useRef<ManagedMap | null>(null);
  const mapContainerElRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [layers, setLayers] = useState<MapLayerSpec[]>(initialLayers);
  const [zoom, setZoom] = useState(initialZoom);
  const [ready, setReady] = useState(false);
  const [baseId, setBaseId] = useState<'osm' | 'gaode'>('gaode');
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  /** 把 layer 渲染到 OL Map — 注意要在 map 已 ready 后才调。 */
  const renderLayerToMap = useCallback((layer: MapLayerSpec, map: ManagedMap) => {
    map.addLayer(layer);
  }, []);

  /** 上传 GeoJSON 文件 → 解析 → 加为 layer。 */
  const handleFileUpload = useCallback(
    async (file: File) => {
      if (!mapRef.current) return;
      setUploadError(null);
      try {
        const text = await file.text();
        // 基础校验：必须是合法 JSON
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error("文件不是合法 JSON");
        }
        // 至少是 FeatureCollection 或 Feature
        if (typeof parsed !== 'object' || parsed === null) {
          throw new Error("JSON 顶层必须是对象");
        }
        const obj = parsed as Record<string, unknown>;
        if (obj['type'] !== 'FeatureCollection' && obj['type'] !== 'Feature') {
          throw new Error("GeoJSON 必须以 FeatureCollection 或 Feature 开头");
        }
        // feature 数量统计
        const featureCount =
          obj['type'] === 'FeatureCollection' && Array.isArray(obj['features'])
            ? obj['features'].length
            : 1;
        const layer: MapLayerSpec = {
          id: `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'flow',
          name: file.name.replace(/\.[^.]+$/, ''),
          visible: true,
          source: 'geojson',
          options: { text, featureCount },
        };
        try {
          mapRef.current.addLayer(layer);
          setLayers((prev) => [...prev, layer]);
          // 自动缩放到数据范围
          setTimeout(() => mapRef.current?.fitToLayers(40), 100);
        } catch (e) {
          throw new Error(`解析失败：${e instanceof Error ? e.message : String(e)}`);
        }
      } catch (e) {
        setUploadError(e instanceof Error ? e.message : '上传失败');
        console.warn('[MapPage] 上传失败：', e);
      }
    },
    [],
  );

  const onMapContainer = useCallback((el: HTMLDivElement | null) => {
    mapContainerElRef.current = el;
  }, []);

  // 同步 ref callback + 独立 useEffect 创建地图。避开 React strict mode 下 ref callback
  // 不会被重调 导致 OL map 被 destroy 后无法重建的问题。
  useEffect(() => {
    const el = mapContainerElRef.current;
    if (!el || mapRef.current) return;
    const map = createMap({ target: el, center: initialCenter, zoom: initialZoom });

    if (!isFromWorkspace) {
      // 独立预览页默认 demo 点（不算 layer）
      map.addDemoPoint(113.74, 22.81, "东莞市政府");
      map.addDemoPoint(113.7565, 22.5429, "深圳");
      map.addDemoPoint(113.2644, 23.1291, "广州");
    } else if (initialLayersRef.current.length > 0) {
      // 重渲已有 layers
      for (const l of initialLayersRef.current) {
        try {
          renderLayerToMap(l, map);
        } catch (e) {
          console.warn('[MapPage] 重渲 layer 失败：', e);
        }
      }
    }

    requestAnimationFrame(() => {
      map.raw.updateSize();
      const placeholder = el.querySelector(':scope > div');
      if (placeholder) (placeholder as HTMLElement).style.display = 'none';
    });
    map.raw.on("moveend", () => {
      const v = map.raw.getView();
      setZoom(Math.round(v.getZoom() ?? 12));
    });
    const id = window.setInterval(() => {
      const cur = map.baseSourceId();
      setBaseId((prev) => (prev !== cur ? cur : prev));
    }, 500);
    mapRef.current = map;
    (mapRef.current as ManagedMap & { _basePoll?: number })._basePoll = id;
    setReady(true);

    // strict mode 下 effect cleanup 是 dev-only 假 unmount：
    // 必须重设 mapRef 让二次 mount 能重新创建。
    return () => {
      if ((mapRef.current as ManagedMap & { _basePoll?: number })._basePoll) {
        clearInterval((mapRef.current as ManagedMap & { _basePoll?: number })._basePoll!);
      }
      mapRef.current?.destroy();
      mapRef.current = null;
    };
  }, [initialCenter, initialZoom, isFromWorkspace]);

  // 上层 useEffect 是主路径。下面这个空 deps 的 cleanup 在 component 真正卸载时
  // 保证清理（effect cleanup 已是幂等）。

  // ---- 控制条 ----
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
  const handleFit = () => mapRef.current?.fitToLayers(40);
  const handleToggleBase = () => {
    const next = baseId === 'osm' ? 'gaode' : 'osm';
    mapRef.current?.setBaseSource(next);
    setBaseId(next);
  };

  // ---- 图层操作 ----
  const handleRemoveLayer = (id: string) => {
    mapRef.current?.removeLayer(id);
    setLayers((prev) => prev.filter((l) => l.id !== id));
  };
  const handleToggleLayerVisibility = (id: string) => {
    const layer = layers.find((l) => l.id === id);
    if (!layer) return;
    const nextVisible = !layer.visible;
    mapRef.current?.setVisibility(id, nextVisible);
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, visible: nextVisible } : l)));
  };

  // ---- 同步回画布 ----
  const handleSyncToCanvas = () => {
    if (!isFromWorkspace || !ctx?.projectId) return;
    // 把当前 layers 通过 navigate state 传回工作流
    // （保留 options.text：二次进入 MapPage 时需要重新创建 OL VectorLayer，必须有原始 GeoJSON 文本）
    navigate(`/app/workspace/${ctx.projectId}`, {
      state: {
        fromMap: true,
        // 回流必须带 projectId —— 标签栏 keep-alive 后多个 WorkspaceProject
        // 实例同时挂在 DOM 上，不带 id 的话所有实例都会看到这份 state，
        // 后台实例会抢先把图层写进自己的 graph。
        projectId: ctx.projectId,
        nodeId: ctx.nodeId,
        layers: layers.map((l) => ({ ...l })),
      },
    });
  };

  // ---- 拖拽上传 ----
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    const geoJsonFile = files.find((f) => /\.geojson$|\.json$/i.test(f.name) && f.size > 0);
    if (geoJsonFile) void handleFileUpload(geoJsonFile);
    else setUploadError("请拖入 .geojson 或 .json 文件");
  };

  return (
    <div
      className="absolute inset-0 pt-20 flex"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <aside className="w-80 border-r border-border bg-card/40 backdrop-blur flex flex-col gap-3 p-4 overflow-y-auto">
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
            ? `来自工作流节点 ${ctx?.nodeType ?? 'map'}。上传 GeoJSON 后点击 同步到画布 即可挂回节点。`
            : '基于 OpenLayers 10 + gis-core。OSM 不可达时自动回退到高德瓦片。'}
        </p>

        {/* 上传区 */}
        <div
          className={`relative rounded-md border-2 border-dashed p-3 transition-colors ${
            isDragging
              ? 'border-primary bg-primary/10'
              : 'border-border bg-background hover:border-primary/50'
          }`}
          data-testid="map-upload-zone"
        >
          <div className="flex items-center gap-2 text-caption text-muted-foreground mb-1">
            <Upload className="w-3.5 h-3.5" />
            拖入 .geojson / .json 文件，或
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="text-body text-primary hover:text-primary-hover transition-colors underline underline-offset-2"
            data-testid="map-upload-btn"
          >
            点击选择文件
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileUpload(f);
              e.target.value = '';
            }}
          />
          {uploadError && (
            <div className="mt-2 text-caption text-red-500" data-testid="map-upload-error">
              {uploadError}
            </div>
          )}
        </div>

        <div className="rounded-md border border-border bg-background p-3">
          <div className="flex items-center justify-between text-caption text-muted-foreground mb-2">
            <div className="flex items-center gap-2">
              <LayersIcon className="w-3.5 h-3.5" />
              图层 ({layers.length})
            </div>
            {layers.length > 0 && (
              <button
                type="button"
                onClick={handleFit}
                className="text-micro text-primary hover:text-primary-hover"
                data-testid="map-fit-layers"
              >
                适应
              </button>
            )}
          </div>
          <ul className="space-y-1.5">
            <li className="flex items-center gap-2 text-body">
              <span className={`w-2 h-2 rounded-full ${baseId === 'osm' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {baseId === 'osm' ? 'OpenStreetMap' : '高德瓦片 (AutoNavi)'}
            </li>
            {layers.length === 0 ? (
              <li className="text-body text-muted-foreground italic" data-testid="map-no-layers">
                {isFromWorkspace ? '节点暂未挂载图层' : '尚未上传 GeoJSON'}
              </li>
            ) : (
              layers.map((layer) => (
                <li
                  key={layer.id}
                  className="flex items-center gap-2 text-body group"
                  data-testid={`map-layer-${layer.id}`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      layer.visible ? 'bg-primary' : 'bg-muted-foreground/30'
                    }`}
                  />
                  <span className={`flex-1 truncate ${layer.visible ? '' : 'line-through opacity-60'}`}>
                    {layer.name}
                  </span>
                  {typeof layer.options?.['featureCount'] === 'number' && (
                    <span className="text-micro text-muted-foreground">
                      {layer.options['featureCount']} features
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleToggleLayerVisibility(layer.id)}
                    className="opacity-0 group-hover:opacity-100 w-5 h-5 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary"
                    title={layer.visible ? '隐藏' : '显示'}
                  >
                    {layer.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveLayer(layer.id)}
                    className="opacity-0 group-hover:opacity-100 w-5 h-5 rounded flex items-center justify-center text-muted-foreground hover:text-red-500 hover:bg-secondary"
                    title="删除"
                    data-testid={`map-layer-remove-${layer.id}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </li>
              ))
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

        {isFromWorkspace && (
          <button
            type="button"
            onClick={handleSyncToCanvas}
            disabled={!ctx?.projectId}
            className="rounded-md bg-primary text-primary-foreground hover:bg-primary-hover disabled:opacity-40 px-3 py-2 text-body transition-colors inline-flex items-center justify-center gap-1.5"
            data-testid="map-sync-to-canvas"
          >
            <Send className="w-3.5 h-3.5" />
            同步到画布 ({layers.length})
          </button>
        )}

        <div className="rounded-md border border-border bg-background p-3 text-caption text-muted-foreground">
          <div>中心经纬度：{initialCenter[0].toFixed(2)}, {initialCenter[1].toFixed(2)}</div>
          <div>缩放级别：{zoom}</div>
          <div>状态：{ready ? '就绪' : '加载中…'}</div>
        </div>

        <div className="mt-auto text-caption text-muted-foreground">
          {isFromWorkspace
            ? '✅ GeoJSON 上传 + 数据回流已联通'
            : '后续：GeoJSON / WMS / WFS / 节点连入图层。'}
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
          <button type="button" onClick={handleFit} className="w-9 h-9 rounded-md border border-border bg-card/90 backdrop-blur hover:bg-card flex items-center justify-center" title="适应所有图层">
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        {isDragging && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-primary/10 border-2 border-dashed border-primary rounded-lg pointer-events-none">
            <div className="text-primary text-h2 font-medium">松开鼠标上传 GeoJSON</div>
          </div>
        )}
      </main>
    </div>
  );
}