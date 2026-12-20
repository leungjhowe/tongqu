import NodeHeading from '../NodeHeading';
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import type { NodeExecutionStatus } from '@tongqu/workflow-core';
import { NodeStatusBadge, getNodeBorderClass } from '../NodeStatusBadge';
import {
  extractRows,
  resolveChartFields,
  resolveChartKind,
  buildSeriesData,
  emptyText,
} from '../viewData';
import { resolveLifecycleAction } from '../chartLifecycle';

interface ChartNodeProps {
  title: string;
  params: Record<string, unknown>;
  active: boolean;
  /** 节点执行产出 — view.ts 的 `{type:'view', viewType, data}` */
  output?: unknown;
  pending?: boolean;
  status?: NodeExecutionStatus;
  onWidthChange: (w: number) => void;
}

const MIN_SIZE = 200;
const MAX_SIZE = 800;

/** 图表主色 — 取自现有交通青主题色；ECharts 不直接解析 HSL CSS 变量。 */
const SERIES_COLOR = '#40b8c6';

/**
 * ECharts 实例按需懒加载。
 *
 * 不在模块顶层 import：ECharts 完整包约 1MB+，且它依赖 canvas，
 * 在无 canvas 的测试环境（happy-dom）里顶层 import 可能直接炸。
 * 用动态 import 既能 code-split，又能保证测试环境不加载。
 */
type EChartsInstance = {
  setOption: (option: unknown, notMerge?: boolean) => void;
  resize: () => void;
  dispose: () => void;
};

function ChartNodeImpl(props: ChartNodeProps) {
  const { params, active, pending, status, onWidthChange, output } = props;
  const nodeWidth = (params.width as number) ?? 325;

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<EChartsInstance | null>(null);
  const echartsModRef = useRef<typeof import('echarts') | null>(null);

  const handleResize = useCallback(
    (_e: unknown, p: { width: number; height: number }) => {
      const size = Math.round(
        Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(p.width, p.height))),
      );
      onWidthChange?.(size);
    },
    [onWidthChange],
  );

  // 数据提取与字段解析（纯函数，useMemo 缓存）
  const extracted = useMemo(() => extractRows(output), [output]);
  const fields = useMemo(
    () => (extracted.ok ? resolveChartFields(extracted.rows, params) : null),
    [extracted, params],
  );
  const kind = useMemo(() => resolveChartKind(params), [params]);
  const seriesData = useMemo(
    () =>
      extracted.ok && fields
        ? buildSeriesData(extracted.rows, fields, kind)
        : [],
    [extracted, fields, kind],
  );

  // 是否可以真正渲染图表：需要数据 + 推断出的数值列 + 非空 series
  const canRender =
    extracted.ok &&
    fields !== null &&
    fields.numeric !== null &&
    seriesData.length > 0;

  /**
   * 最新的 option 构造器。
   *
   * ResizeObserver 回调是长生命周期闭包，若直接捕获 buildOption 会拿到
   * 旧渲染批次的 seriesData / kind（stale closure）。用 ref 每次渲染刷新。
   */
  const optionRef = useRef<(() => Record<string, unknown>) | null>(null);
  optionRef.current = buildOption;

  /**
   * 清理代数 — 每次 dispose 递增。
   *
   * init 需要 await 动态 import，期间组件可能已卸载或 canRender 已翻转。
   * await 返回后比对代数，避免在已清理的容器上建出孤儿实例。
   */
  const generationRef = useRef(0);

  /** 进行中的 init（单飞）— 挂载 effect 与 ResizeObserver 可能并发触发 */
  const inFlightRef = useRef<Promise<EChartsInstance | null> | null>(null);

  /**
   * 确保实例存在并保持最新 — 挂载 effect 与 ResizeObserver 共用。
   *
   * 关键：**不因容器尺寸 0 而放弃 init**。旧实现在 clientWidth === 0 时
   * 直接 return，而 ResizeObserver 回调只做 `chartRef.current?.resize()` ——
   * 对不存在的实例 resize() 是 no-op，于是实例永远为 null、图表永久空白且不报错。
   *
   * ECharts 支持 0×0 初始化，之后 resize() 能正确恢复到真实尺寸。
   */
  const ensureInstance = useCallback(async () => {
    const el = containerRef.current;
    const action = resolveLifecycleAction({
      canRender,
      hasInstance: chartRef.current !== null,
      hasContainer: el !== null,
      width: el?.clientWidth ?? 0,
      height: el?.clientHeight ?? 0,
    });

    if (action === 'none') return;
    if (action === 'resize') {
      chartRef.current?.resize();
      return;
    }

    // action === 'init' — 尺寸 0 也照常 init
    const generation = generationRef.current;

    try {
      // 单飞：已有 init 在途就复用它，避免同一容器被 init 两次
      const pending =
        inFlightRef.current ??
        (inFlightRef.current = (async (): Promise<EChartsInstance | null> => {
          const mod = echartsModRef.current ?? (await import('echarts'));
          echartsModRef.current = mod;
          const target = containerRef.current;
          // await 期间组件可能已卸载（React 会把 ref 置 null）
          if (!target) return null;
          return mod.init(target) as unknown as EChartsInstance;
        })());

      const inst = await pending;
      if (inFlightRef.current === pending) inFlightRef.current = null;

      // 期间已被清理（卸载 / canRender 翻转）→ 丢弃本次实例，不写回 ref
      if (generation !== generationRef.current) {
        inst?.dispose();
        return;
      }
      if (!inst || !containerRef.current) return;

      chartRef.current = inst;
      inst.setOption(optionRef.current?.() ?? {}, true);
      // 首帧布局可能尚未完成（init 时仍是 0 宽），有尺寸时立刻补一次 resize
      if (containerRef.current.clientWidth > 0) inst.resize();
    } catch (err) {
      inFlightRef.current = null;
      // ECharts 加载/初始化失败（如 WebView 不支持 canvas）— 降级为空态文字
      console.error('[ChartNode] ECharts 初始化失败', err);
    }
  }, [canRender]);

  /** 初始化 ECharts 实例（动态 import，失败时静默降级为文字提示） */
  useEffect(() => {
    // 只有可渲染时才初始化，避免空态也创建 canvas
    if (!canRender) return;

    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await ensureInstance();
    })();

    return () => {
      cancelled = true;
      // 递增代数：让在途 init 完成后自行丢弃，避免孤儿实例
      generationRef.current += 1;
      inFlightRef.current = null;
      chartRef.current?.dispose();
      chartRef.current = null;
    };
    // canRender 变化时重建实例（空态 ↔ 有数据切换）
  }, [canRender, ensureInstance]);

  /** 数据/配置变化时更新 option */
  useEffect(() => {
    const inst = chartRef.current;
    if (!inst || !canRender) return;
    try {
      inst.setOption(buildOption(), true);
    } catch (err) {
      console.error('[ChartNode] setOption 失败', err);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRender, seriesData, kind, fields, nodeWidth]);

  /** 容器尺寸变化时 resize（节点可被拖拽缩放） */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // ResizeObserver 是首选；老 WebView 没有则退回 window resize 兜底
    if (typeof ResizeObserver === 'undefined') {
      const onWinResize = () => {
        void ensureInstance();
      };
      window.addEventListener('resize', onWinResize);
      return () => window.removeEventListener('resize', onWinResize);
    }

    const ro = new ResizeObserver(() => {
      // 实例缺失时**补做 init**，而不是 no-op 跳过 —— 旧 bug 的核心修复点
      void ensureInstance();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [canRender, ensureInstance]);

  /** 构造 ECharts option — 深色主题适配（透明背景 + 主题变量色） */
  function buildOption(): Record<string, unknown> {
    const axisLabel = { color: 'hsl(var(--muted-foreground))', fontSize: 10 };
    // 网格/轴线用 --border-soft 而非 --border：图表辅助线必须弱于数据本身，
    // 用 --border（CR 2.40）在新 surface 栈上会抢眼。
    const splitLine = { lineStyle: { color: 'hsl(var(--border-soft))' } };
    const catField = fields?.category ?? '';
    const numField = fields?.numeric ?? '';

    if (kind === 'pie') {
      return {
        backgroundColor: 'transparent',
        tooltip: { trigger: 'item' },
        series: [
          {
            type: 'pie',
            radius: ['35%', '65%'],
            center: ['50%', '52%'],
            avoidLabelOverlap: true,
            label: { color: 'hsl(var(--muted-foreground))', fontSize: 10 },
            labelLine: { lineStyle: { color: 'hsl(var(--border-soft))' } },
            data: seriesData,
          },
        ],
      };
    }

    if (kind === 'scatter') {
      return {
        backgroundColor: 'transparent',
        tooltip: { trigger: 'item' },
        grid: { left: 8, right: 8, top: 8, bottom: 8, containLabel: true },
        xAxis: {
          type: 'value',
          name: catField,
          nameTextStyle: { color: 'hsl(var(--muted-foreground))', fontSize: 9 },
          axisLabel,
          splitLine,
        },
        yAxis: {
          type: 'value',
          name: numField,
          nameTextStyle: { color: 'hsl(var(--muted-foreground))', fontSize: 9 },
          axisLabel,
          splitLine,
        },
        series: [
          {
            type: 'scatter',
            data: seriesData,
            symbolSize: 8,
            itemStyle: { color: SERIES_COLOR },
          },
        ],
      };
    }

    // bar / line
    return {
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      grid: { left: 8, right: 8, top: 10, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: (seriesData as Array<{ name: string }>).map((d) => d.name),
        axisLabel: { ...axisLabel, hideOverlap: true },
        axisLine: { lineStyle: { color: 'hsl(var(--border-soft))' } },
      },
      yAxis: {
        type: 'value',
        name: numField,
        nameTextStyle: { color: 'hsl(var(--muted-foreground))', fontSize: 9 },
        axisLabel,
        splitLine,
      },
      series: [
        {
          type: kind,
          data: (seriesData as Array<{ value: number | null }>).map((d) => d.value),
          itemStyle: { color: SERIES_COLOR },
          lineStyle: { color: SERIES_COLOR, width: 2 },
          smooth: kind === 'line',
        },
      ],
    };
  }

  return (
    <div
      className={`workflow-node group relative aspect-square bg-card text-card-foreground rounded-xl border transition-all duration-base ${getNodeBorderClass(status, active, pending)}`}
      style={{ width: `${nodeWidth}px` }}
    >
      {pending && <div className="workflow-node__pending" role="status" aria-label="正在处理节点" />}
      <NodeStatusBadge status={status} />
      <NodeResizeControl position="top-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tl" /></NodeResizeControl>
      <NodeResizeControl position="top-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tr" /></NodeResizeControl>
      <NodeResizeControl position="bottom-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="bl" /></NodeResizeControl>
      <NodeResizeControl position="bottom-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="br" /></NodeResizeControl>
      <Handle type="source" position={Position.Right} id="r" className="node-handle-area node-handle-area-right"><div className="node-handle-plus node-handle-plus-right"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="target" position={Position.Left} id="l" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />

      {/* 图表内容区 */}
      <div className="absolute inset-0 flex flex-col overflow-hidden rounded-[11px] z-10">
        <NodeHeading title={props.title} type="chart" detail={canRender && fields?.numeric ? fields.numeric : undefined} />

        {/* 图表 / 空态 */}
        <div className="relative flex-1 min-h-0">
          {/*
            图表容器要带 nodrag / nowheel / nopan —— 与 MapNode 的地图容器同理。
            ECharts 自己有 tooltip / dataZoom 等鼠标交互；容器不带 nodrag 的话，
            在图表上按下就变成拖节点，滚轮变成缩放画布。
          */}
          <div ref={containerRef} className="absolute inset-0 nodrag nowheel nopan" />
          {!canRender && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-card text-muted-foreground">
              <span className="text-xs">
                {extracted.ok ? '无法确定数值列' : emptyText(extracted.reason)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default memo(ChartNodeImpl);
