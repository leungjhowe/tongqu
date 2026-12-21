import NodeHeading from '../NodeHeading';
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import { Maximize2, Map as MapIcon } from 'lucide-react';
import type { NodeExecutionStatus, NodeDataVersion } from '@tongqu/workflow-core';
import { NodeStatusBadge, getNodeBorderClass } from '../NodeStatusBadge';
import {
  resolveMapContent,
  resolveMapLifecycle,
  isSameMapContent,
  type ResolvedMapContent,
} from '../mapLifecycle';
import NodeParamsInline from '../NodeParamsInline';
import type { InlineHints } from '../nodeFieldHints';

/**
 * gis-core 的最小结构化类型 —— 只声明 MapNode 用得到的部分。
 *
 * **为什么不用 `import type { ManagedMap } from '@tongqu/gis-core'`**：
 * workflow-ui 的 `node_modules/@tongqu/` 下没有 gis-core 链接（pnpm 严格依赖），
 * 静态类型导入会让 `tsc` 找不到模块；而 MapNode 只需要动态 import 运行时的
 * `createMap`，类型层面自己声明一份即可，运行时无影响。
 */
interface ManagedMapLike {
  raw: { updateSize: () => void };
  addLayer(spec: Record<string, unknown>): void;
  removeLayer(id: string): void;
  destroy(): void;
}

type GisModule = {
  createMap: (opts: {
    target: HTMLElement;
    center?: [number, number];
    zoom?: number;
  }) => ManagedMapLike;
};

interface MapNodeProps {
  title: string;
  params: Record<string, unknown>;
  active: boolean;
  /** 节点执行产出 — executeMapNode 的 `{ layers, center, zoom }` */
  output?: unknown;
  pending?: boolean;
  status?: NodeExecutionStatus;
  onWidthChange: (w: number) => void;
  onContentChange?: (v: string) => void;
  /** 双击节点触发（跳转到全屏地图） */
  onMaximize?: () => void;
  /** 节点内联参数编辑（ComfyUI 风格）— 参数常驻显示在节点顶部 */
  onParamsChange?: (params: Record<string, unknown>) => void;
  fieldHints?: InlineHints | null;
  crsWarning?: string | null;
  versions?: NodeDataVersion[];
  onRestoreVersion?: (version: NodeDataVersion) => void;
}

const MIN_SIZE = 200;
const MAX_SIZE = 800;

/** 容器零尺寸时的初始中心 —— 与 gis-core 的 DEFAULT_CENTER 一致（东莞） */
const FALLBACK_CENTER: [number, number] = [113.74, 22.81];
const FALLBACK_ZOOM = 12;

function MapNodeImpl(props: MapNodeProps) {
  const {
    params,
    active,
    pending,
    status,
    onWidthChange,
    onMaximize,
    output,
    onParamsChange,
    fieldHints,
    crsWarning,
  } = props;
  const nodeWidth = (params.width as number) ?? 325;

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<ManagedMapLike | null>(null);
  const gisModRef = useRef<GisModule | null>(null);
  /** 已渲染到地图上的图层 id —— 重建前先清掉 */
  const mountedIdsRef = useRef<string[]>([]);
  /** 已渲染内容的指纹 —— 内容没变就不重建 */
  const renderedRef = useRef<ResolvedMapContent | null>(null);
  /** 清理代数 —— await 动态 import 期间组件可能已卸载 */
  const generationRef = useRef(0);
  /** 进行中的 init（单飞） */
  const inFlightRef = useRef<Promise<ManagedMapLike | null> | null>(null);

  const handleResize = useCallback(
    (_e: unknown, p: { width: number; height: number }) => {
      const size = Math.round(
        Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(p.width, p.height))),
      );
      onWidthChange?.(size);
    },
    [onWidthChange],
  );

  /** 节点产出 → 可渲染内容（null = 空态） */
  const content = useMemo(() => resolveMapContent(output), [output]);
  const canRender = content !== null;

  /** 最新内容引用 —— ResizeObserver 是长生命周期闭包，用 ref 避免 stale closure */
  const contentRef = useRef<ResolvedMapContent | null>(content);
  contentRef.current = content;

  /**
   * 把内容渲染到地图上（实例已存在时调用）。
   *
   * 重建策略：先按 id 移除上一批图层，再挂新的。只在内容真的变了时才重建 ——
   * 每次 resize 都重建图层会让瓦片与矢量要素反复闪烁。
   */
  const applyContent = useCallback((next: ResolvedMapContent) => {
    const map = mapRef.current;
    if (!map) return;
    if (isSameMapContent(renderedRef.current, next)) {
      map.raw.updateSize();
      return;
    }

    // 清旧层：走 gis-core 的 removeLayer（它同时维护 businessLayers 注册表，
    // 直接动 OL 的 layer collection 会让注册表与实际图层脱节）。
    for (const id of mountedIdsRef.current) {
      if (!id) continue;
      try {
        map.removeLayer(id);
      } catch (err) {
        console.warn('[MapNode] 移除旧图层失败：', err);
      }
    }
    mountedIdsRef.current = [];

    for (const layer of next.layers) {
      try {
        map.addLayer(layer);
        mountedIdsRef.current.push(String(layer['id'] ?? ''));
      } catch (err) {
        console.warn('[MapNode] 图层渲染失败：', err);
      }
    }
    renderedRef.current = next;
    map.raw.updateSize();
  }, []);

  /**
   * 确保地图实例存在并保持最新 — 挂载 effect 与 ResizeObserver 共用。
   *
   * **不因容器尺寸 0 而放弃 init** —— 见 `mapLifecycle.ts` 记录的必现 bug。
   */
  const ensureMap = useCallback(async () => {
    const el = containerRef.current;
    const action = resolveMapLifecycle({
      canRender,
      hasInstance: mapRef.current !== null,
      hasContainer: el !== null,
      width: el?.clientWidth ?? 0,
      height: el?.clientHeight ?? 0,
    });

    if (action === 'none') return;
    if (action === 'resize') {
      mapRef.current?.raw.updateSize();
      return;
    }

    // action === 'init' — 尺寸 0 也照常 init
    const generation = generationRef.current;
    try {
      const pendingInit =
        inFlightRef.current ??
        (inFlightRef.current = (async (): Promise<ManagedMapLike | null> => {
          const mod =
            gisModRef.current ??
            ((await import('@tongqu/gis-core')) as unknown as GisModule);
          gisModRef.current = mod;
          const target = containerRef.current;
          if (!target) return null;
          const latest = contentRef.current;
          return mod.createMap({
            target,
            center: latest?.center ?? FALLBACK_CENTER,
            zoom: latest?.zoom ?? FALLBACK_ZOOM,
          });
        })());

      const map = await pendingInit;
      if (inFlightRef.current === pendingInit) inFlightRef.current = null;

      // 期间已被清理（卸载 / canRender 翻转）→ 丢弃本次实例，不写回 ref
      if (generation !== generationRef.current) {
        map?.destroy();
        return;
      }
      if (!map || !containerRef.current) return;

      mapRef.current = map;
      const latest = contentRef.current;
      if (latest) applyContent(latest);
    } catch (err) {
      inFlightRef.current = null;
      // gis-core / OpenLayers 加载失败 → 保持空态文字，不让整张卡片崩掉
      console.error('[MapNode] 地图初始化失败', err);
    }
  }, [canRender, applyContent]);

  /** 创建 / 销毁地图实例 */
  useEffect(() => {
    if (!canRender) return;

    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await ensureMap();
    })();

    return () => {
      cancelled = true;
      // 递增代数：让在途 init 完成后自行丢弃，避免孤儿实例
      generationRef.current += 1;
      inFlightRef.current = null;
      mapRef.current?.destroy();
      mapRef.current = null;
      renderedRef.current = null;
      mountedIdsRef.current = [];
    };
  }, [canRender, ensureMap]);

  /** 内容变化 → 重建图层（数据或视野变了） */
  useEffect(() => {
    if (!canRender || !content) return;
    if (!mapRef.current) return; // 实例还没建好，init 完成时会套用最新内容
    applyContent(content);
  }, [content, canRender, applyContent]);

  /** 容器尺寸变化 → 校正（节点可被拖拽缩放） */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (typeof ResizeObserver === 'undefined') {
      const onWinResize = () => {
        void ensureMap();
      };
      window.addEventListener('resize', onWinResize);
      return () => window.removeEventListener('resize', onWinResize);
    }

    const ro = new ResizeObserver(() => {
      // 实例缺失时**补做 init**，而不是 no-op 跳过 —— 旧 bug 的核心修复点
      void ensureMap();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ensureMap]);

  return (
    <div
      className={`workflow-node group relative aspect-square bg-card text-card-foreground rounded-xl border transition-all duration-base ${getNodeBorderClass(status, active, pending)}`}
      style={{ width: `${nodeWidth}px` }}
    >
      {pending && <div className="workflow-node__pending" role="status" aria-label="正在处理节点" />}
      <NodeHeading title={props.title} type="map" versions={props.versions} onRestoreVersion={props.onRestoreVersion} />
      <NodeStatusBadge status={status} />
      <NodeResizeControl position="top-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tl" /></NodeResizeControl>
      <NodeResizeControl position="top-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tr" /></NodeResizeControl>
      <NodeResizeControl position="bottom-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="bl" /></NodeResizeControl>
      <NodeResizeControl position="bottom-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="br" /></NodeResizeControl>
      {/* map is a terminal display node; it accepts input but does not expose output */}
      <Handle type="target" position={Position.Left} id="l" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />
      {/* 放大按钮 — hover/active 时浮现，点击触发 onMaximize */}
      {onMaximize && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onMaximize();
          }}
          aria-label="放大到全屏地图"
          title="放大到全屏地图"
          data-testid="map-node-maximize"
          // nodrag 才是真正管用的那道闸。React 的 onMouseDown stopPropagation
          // 拦不住 React Flow —— d3-drag 的监听器挂在节点根 div 上（原生捕获），
          // React 合成事件挂在 root container 上，等 React 收到时 d3 已经启动拖拽了。
          className={`nodrag workflow-node__maximize absolute top-2 right-2 z-30 p-1.5 rounded-md bg-background/90 hover:bg-background text-foreground border border-border shadow-elevation-1 transition-opacity duration-base ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      )}
      {/* 地图内容区 */}
      <div
        className="workflow-node__map absolute inset-0 overflow-hidden rounded-[11px] z-10"
        onDoubleClick={(e) => {
          if (onMaximize) {
            e.stopPropagation();
            onMaximize();
          }
        }}
      >
        {/*
          地图容器必须带 nodrag / nowheel / nopan —— 否则在地图上拖动是在**拖节点**，
          OpenLayers 的平移完全收不到手势，滚轮也变成了缩放画布。
          实测：不加的话在地图上拖 120px，节点跟着走 120.7px，OL viewport 纹丝不动。

          React Flow 的拖拽 filter 用 hasSelector(target, '.nodrag', nodeRoot)，
          从事件 target 往上找祖先 —— 挂在容器上就覆盖了 OL 内部所有 canvas / 控件。
        */}
        <div ref={containerRef} className="absolute inset-0 nodrag nowheel nopan" />
        {!canRender && (
          <div
            className="workflow-node__empty absolute inset-0 flex flex-col items-center justify-center gap-2 bg-secondary text-muted-foreground"
          >
            <MapIcon size={28} strokeWidth={1.25} aria-hidden />
            <span className="text-[10px]" data-testid="map-node-empty">
              {output === undefined || output === null ? '尚未运行' : '无图层数据'}
            </span>
          </div>
        )}

      </div>
      {/* 浮层必须在地图容器外，否则会被地图的 overflow-hidden 裁掉。 */}
      {active && onParamsChange && (
        <div
          className="workflow-node__params-popover nodrag absolute bottom-[calc(100%+10px)] left-1/2 z-[80] flex w-[min(360px,calc(100vw-32px))] max-h-[min(420px,70vh)] -translate-x-1/2 flex-col overflow-visible rounded-xl border border-border/80 bg-card/98 p-3 shadow-elevation-2 backdrop-blur-xl"
          data-testid="map-node-params"
        >
          <NodeParamsInline
            node={{ id: '', type: 'map', title: '', params }}
            onChange={onParamsChange}
            hints={fieldHints}
            crsWarning={crsWarning}
          />
        </div>
      )}
    </div>
  );
}

export default memo(MapNodeImpl);
