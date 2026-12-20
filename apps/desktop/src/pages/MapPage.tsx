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
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  AlertCircle,
  LocateFixed,
  GripVertical,
  CircleHelp,
  X,
} from "lucide-react";
import { MapPanel } from "@tongqu/ui";
import { createMap, DEFAULT_CENTER, fromLonLat, toLonLat, resolveFlowStyle, type ManagedMap, type MapLayerSpec } from "@tongqu/gis-core";

import "@/styles/resources.scss";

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

function layerSwatch(layer: MapLayerSpec) {
  if (layer.kind !== 'line') return { background: '#ef4444' };
  const options = layer.options ?? {};
  const style = resolveFlowStyle({ ...(options['style'] as Record<string, unknown> | undefined), ...options });
  return {
    background: style.fixedColor ?? `linear-gradient(90deg, ${style.lowColor}, ${style.highColor})`,
    opacity: style.opacity,
  };
}

/**
 * 地图预览页：使用 gis-core + OpenLayers 浏览与管理空间数据。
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
  const [panelOpen, setPanelOpen] = useState(true);
  const [panelWidth, setPanelWidth] = useState(300);
  const [viewCenter, setViewCenter] = useState<number[] | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapAttempt, setMapAttempt] = useState(0);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const resizeRef = useRef<{ x: number; width: number } | null>(null);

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
    let map: ManagedMap;
    try {
      map = createMap({ target: el, center: initialCenter, zoom: initialZoom });
      setMapError(null);
    } catch (e) {
      console.warn('[MapPage] 地图初始化失败：', e);
      setMapError('地图引擎未能启动。请重试，已有图层数据不会被修改。');
      return;
    }

    if (isFromWorkspace && initialLayersRef.current.length > 0) {
      for (const layer of initialLayersRef.current) {
        try {
          renderLayerToMap(layer, map);
        } catch (e) {
          console.warn('[MapPage] 重渲 layer 失败：', e);
          setUploadError('部分图层未能渲染，请返回工作流检查图层数据。');
        }
      }
    }

    const frame = requestAnimationFrame(() => {
      map.raw.updateSize();
    });
    const updateView = () => {
      const view = map.raw.getView();
      setZoom(Math.round(view.getZoom() ?? 12));
      const center = view.getCenter();
      if (center) setViewCenter(toLonLat(center));
    };
    map.raw.on("moveend", updateView);
    updateView();
    const resizeObserver = new ResizeObserver(() => map.raw.updateSize());
    resizeObserver.observe(el);
    const id = window.setInterval(() => {
      const cur = map.baseSourceId();
      setBaseId((prev) => (prev !== cur ? cur : prev));
    }, 500);
    mapRef.current = map;
    setReady(true);

    // strict mode 下 effect cleanup 是 dev-only 假 unmount：
    // 必须重设 mapRef 让二次 mount 能重新创建。
    return () => {
      resizeObserver.disconnect();
      cancelAnimationFrame(frame);
      setReady(false);
      clearInterval(id);
      map.destroy();
      mapRef.current = null;
    };
  }, [initialCenter, initialZoom, isFromWorkspace, mapAttempt, renderLayerToMap]);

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
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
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

  const visibleLayers = layers.filter(layer => layer.visible);
  const clampPanel = (width: number) => Math.min(440, Math.max(240, Math.min(width, (workspaceRef.current?.clientWidth ?? 1000) - 320)));

  return (
    <main className="resource-map" onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
      <header className="resource-map__commandbar">
        <div className="resource-map__context">
          {isFromWorkspace && ctx?.projectId && <><Link to={`/app/workspace/${ctx.projectId}`} className="ui-icon-button" aria-label="返回工作流" title="返回工作流" data-testid="map-back-to-workspace"><ArrowLeft size={17} aria-hidden /></Link><ChevronRight size={14} aria-hidden className="resource-map__crumb" /></>}
          <div className="resource-map__title-block"><h1>{isFromWorkspace && ctx?.nodeTitle ? ctx.nodeTitle : '地图'}</h1><p>{isFromWorkspace ? `工作流节点 · ${ctx?.nodeType ?? 'map'}` : '导入和管理空间数据'}</p></div>
        </div>
        <div className="resource-map__commands">
          <button type="button" className="ui-button ui-button--secondary" onClick={() => fileInputRef.current?.click()} disabled={!ready}><Upload size={16} aria-hidden />导入 GeoJSON</button>
          {isFromWorkspace && <button type="button" onClick={handleSyncToCanvas} disabled={!ctx?.projectId || !ready} className="ui-button ui-button--primary" data-testid="map-sync-to-canvas"><Send size={15} aria-hidden />同步到画布<span className="resource-map__button-count">{layers.length}</span></button>}
        </div>
      </header>

      <div className="resource-map__workspace" ref={workspaceRef}>
        <aside id="map-layer-panel" className={`resource-map__sidebar ${panelOpen ? '' : 'is-collapsed'}`} style={{ width: panelWidth }} aria-label="地图图层面板" inert={!panelOpen}>
          <div className="resource-map__sidebar-heading"><h2>图层 <span>{layers.length}</span></h2><button type="button" className="ui-icon-button" onClick={() => setPanelOpen(false)} aria-label="收起图层面板" title="收起图层面板"><PanelLeftClose size={16} aria-hidden /></button></div>
          <div className="resource-map__sidebar-body">
            <div className={`resource-map__upload ${isDragging ? 'is-dragging' : ''}`} data-testid="map-upload-zone"><div><Upload size={16} strokeWidth={1.6} aria-hidden /><strong>导入空间文件</strong></div><p>GeoJSON · Feature / FeatureCollection</p><button type="button" disabled={!ready} className="ui-button ui-button--secondary ui-button--sm" onClick={() => fileInputRef.current?.click()} data-testid="map-upload-btn">浏览本地文件</button></div>
            <div className="resource-map__section-heading"><h3>数据图层</h3><button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={!ready || layers.length === 0} onClick={handleFit} data-testid="map-fit-layers"><Maximize2 size={13} aria-hidden />缩放至全图</button></div>
            {layers.length === 0 ? <div className="resource-map__empty" data-testid="map-no-layers"><LayersIcon size={25} strokeWidth={1.2} aria-hidden /><strong>{isFromWorkspace ? '节点暂未挂载图层' : '图层目录为空'}</strong><p>导入 GeoJSON 后，这里会列出实际数据与要素数量。</p></div> : <ul className="resource-map__layers">{layers.map(layer => <li key={layer.id} className={layer.visible ? '' : 'is-hidden'} data-testid={`map-layer-${layer.id}`}><span className={`resource-map__layer-symbol ${layer.kind === 'line' ? 'is-line' : ''}`} style={layer.visible ? layerSwatch(layer) : undefined} aria-hidden /><div className="resource-map__layer-info"><strong title={layer.name}>{layer.name}</strong><span>{layer.source.toUpperCase()}{typeof layer.options?.['featureCount'] === 'number' ? ` · ${layer.options['featureCount']} 个要素` : ''}{!layer.visible ? ' · 已隐藏' : ''}</span></div><div className="resource-map__layer-actions"><button type="button" onClick={() => handleToggleLayerVisibility(layer.id)} className="ui-icon-button" aria-label={`${layer.visible ? '隐藏' : '显示'}图层：${layer.name}`} title={layer.visible ? '隐藏图层' : '显示图层'} aria-pressed={layer.visible}>{layer.visible ? <Eye size={15} aria-hidden /> : <EyeOff size={15} aria-hidden />}</button><button type="button" onClick={() => handleRemoveLayer(layer.id)} className="ui-icon-button resource-danger" aria-label={`删除图层：${layer.name}`} title="删除图层" data-testid={`map-layer-remove-${layer.id}`}><Trash2 size={14} aria-hidden /></button></div></li>)}</ul>}
            <div className="resource-map__section-heading"><h3>底图</h3><span className="ui-badge">{baseId === 'osm' ? 'WGS 84' : 'GCJ-02'}</span></div>
            <div className="resource-map__basemap"><span className="resource-map__basemap-icon"><MapIcon size={21} strokeWidth={1.3} aria-hidden /></span><div><strong>{baseId === 'osm' ? 'OpenStreetMap' : '高德瓦片'}</strong><span>{baseId === 'osm' ? 'OSM 标准地图' : 'AutoNavi 标准地图'}</span></div><Eye size={15} aria-label="底图可见" /></div>
            <button type="button" className="ui-button ui-button--secondary resource-map__base-switch" disabled={!ready} onClick={handleToggleBase}>切换为{baseId === 'osm' ? '高德底图' : 'OpenStreetMap'}</button>
          </div>
          <div className="resource-map__sidebar-note"><CircleHelp size={15} aria-hidden /><p>{isFromWorkspace ? '编辑完成后同步到画布，图层数据将回传当前工作流节点。' : '导入文件仅在当前地图会话中使用。可通过工作流保存图层。'}</p></div>
        </aside>
        <div className={`resource-map__resizer ${panelOpen ? '' : 'is-collapsed'}`} role="separator" aria-label="调整图层面板宽度" aria-orientation="vertical" aria-valuenow={panelWidth} aria-valuemin={240} aria-valuemax={440} tabIndex={panelOpen ? 0 : -1}
          onPointerDown={event => { resizeRef.current = { x: event.clientX, width: panelWidth }; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerMove={event => { if (resizeRef.current) setPanelWidth(clampPanel(resizeRef.current.width + event.clientX - resizeRef.current.x)); }}
          onPointerUp={event => { resizeRef.current = null; event.currentTarget.releasePointerCapture(event.pointerId); }}
          onPointerCancel={() => { resizeRef.current = null; }}
          onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setPanelWidth(width => clampPanel(width + (event.key === 'ArrowRight' ? 16 : -16))); } }}><GripVertical size={12} aria-hidden /></div>

        <section className="resource-map__canvas" aria-label="交互地图">
          <MapPanel onMapContainer={onMapContainer} className="resource-map__panel" />
          {(!ready || mapError) && <div className="resource-map__engine-status" role={mapError ? 'alert' : 'status'}><MapIcon size={27} strokeWidth={1.3} aria-hidden /><strong>{mapError ? '地图暂时无法打开' : '正在初始化地图…'}</strong><p>{mapError ?? '地图就绪后，即可导入空间数据并开始浏览。'}</p>{mapError && <button type="button" className="ui-button ui-button--secondary" onClick={() => { setMapError(null); setMapAttempt(value => value + 1); }}>重新加载地图</button>}</div>}
          <div className="resource-map__canvas-topline">
            {!panelOpen && <button type="button" className="ui-button ui-button--secondary resource-map__panel-toggle" aria-controls="map-layer-panel" aria-expanded={false} onClick={() => setPanelOpen(true)}><PanelLeftOpen size={16} aria-hidden />图层<span>{layers.length}</span></button>}
            <div className="resource-map__view-label"><span className={ready ? 'is-ready' : ''} />{ready ? '实时视图' : '初始化中'}<span className="resource-map__view-divider" />{baseId === 'osm' ? 'OSM' : 'AMap'}</div>
          </div>
          {uploadError && <div className="resource-map__error resource-notice resource-notice--error" role="alert" data-testid="map-upload-error"><AlertCircle size={16} aria-hidden /><span>{uploadError}</span><button type="button" className="ui-icon-button" onClick={() => setUploadError(null)} aria-label="关闭地图错误提示"><X size={15} aria-hidden /></button></div>}
          <div className="resource-map__zoom-controls" role="group" aria-label="地图视图控制">
            <button type="button" onClick={handleZoomIn} disabled={!ready} aria-label="放大地图" title="放大地图"><ZoomIn size={18} aria-hidden /></button><button type="button" onClick={handleZoomOut} disabled={!ready} aria-label="缩小地图" title="缩小地图"><ZoomOut size={18} aria-hidden /></button><span /><button type="button" onClick={handleReset} disabled={!ready} aria-label="回到东莞中心" title="回到东莞中心"><Crosshair size={18} aria-hidden /></button><button type="button" onClick={handleFit} disabled={!ready || layers.length === 0} aria-label="适应所有图层" title="适应所有图层"><Maximize2 size={17} aria-hidden /></button>
          </div>
          {visibleLayers.length > 0 && <details className="resource-map__legend" open>
            <summary><LayersIcon size={13} aria-hidden />图例<span>{visibleLayers.length}</span></summary>
            <ul>{visibleLayers.map(layer => <li key={layer.id}><span className={layer.kind === 'line' ? 'is-line' : ''} style={layerSwatch(layer)} aria-hidden /><div><strong title={layer.name}>{layer.name}</strong><small>{layer.kind === 'line' ? '飞线 · 样式来自图层配置' : '空间要素'}</small></div></li>)}</ul>
          </details>}
          <div className="resource-map__attribution">{baseId === 'osm' ? '© OpenStreetMap contributors' : '© AutoNavi'}</div>
          {isDragging && <div className="resource-map__drop-overlay"><Upload size={32} strokeWidth={1.4} aria-hidden /><strong>松开以导入 GeoJSON</strong><p>数据将作为新图层添加到当前地图</p></div>}
        </section>
      </div>
      <footer className="resource-map__statusbar"><span><LocateFixed size={13} aria-hidden />中心 {viewCenter ? `${viewCenter[0].toFixed(5)}, ${viewCenter[1].toFixed(5)}` : '—'}<small>{baseId === 'osm' ? 'WGS 84' : 'GCJ-02'}</small></span><span>缩放 {zoom}<i />{visibleLayers.length} / {layers.length} 图层可见<i /><span className="resource-map__projection">EPSG:3857</span></span></footer>
      <input ref={fileInputRef} type="file" accept=".geojson,.json,application/geo+json,application/json" hidden aria-label="选择 GeoJSON 文件" onChange={event => { const file = event.target.files?.[0]; if (file) void handleFileUpload(file); event.target.value = ''; }} />
    </main>
  );
}
