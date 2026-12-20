/**
 * litegraph 隔离原型页 —— 用 litegraph 重画同一个工作流，与现有 React Flow 画布**并存**。
 *
 * 路由：`/app/lite/:id`（独立路由，完全不影响 `/app/workspace/:id`）。
 *
 * ## 本轮目的
 *
 * 只做「隔离 spike」：验证 litegraph 能否在 React 19 + Vite + Tauri WebView 里跑起来、
 * pan 手感如何、27 种节点里哪些画得出来。**不改任何现有画布行为。**
 *
 * ## 为什么这个页面里几乎没有渲染逻辑
 *
 * 真正的 canvas 挂载逻辑在 `@tongqu/workflow-ui` 的 `mountLiteGraph` 里
 * （litegraph 只装在那个包，且要保证全仓只有一处 import）。
 * 本页只负责：读项目 → 解析 graph_data → 把 canvas 交给它 → 显示加载/错误态。
 */
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { getProjectById } from "@tongqu/data-core";
import type { WorkflowGraph } from "@tongqu/workflow-core";
import {
  buildLiteGraphSpec,
  mountLiteGraph,
  type LiteGraphHandle,
} from "@tongqu/workflow-ui";

/** 页面加载状态。 */
type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; graph: WorkflowGraph };

export default function LiteGraphPage() {
  const { id } = useParams<{ id: string }>();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  /** rAF 帧率读数（原型专属，用来粗略判断 pan 是否流畅） */
  const [fps, setFps] = useState<number | null>(null);

  // ---- 1. 读项目 + 解析 graphData ----
  useEffect(() => {
    if (!id) {
      setState({ kind: "error", message: "缺少项目 id" });
      return;
    }
    let cancelled = false;
    void getProjectById(id)
      .then((project) => {
        if (cancelled) return;
        if (!project) {
          setState({ kind: "error", message: `项目不存在：${id}` });
          return;
        }
        if (!project.graphData) {
          setState({ kind: "error", message: "该项目没有画布数据" });
          return;
        }
        try {
          const parsed = JSON.parse(project.graphData) as WorkflowGraph;
          setState({ kind: "ready", graph: parsed });
        } catch (err) {
          setState({
            kind: "error",
            message: `graph_data 解析失败：${err instanceof Error ? err.message : String(err)}`,
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          kind: "error",
          message: `读取项目失败：${err instanceof Error ? err.message : String(err)}`,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  // ---- 2. 挂载 litegraph ----
  useEffect(() => {
    if (state.kind !== "ready") return;
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;

    let handle: LiteGraphHandle | null = null;
    let disposed = false;

    void mountLiteGraph(canvas, host, buildLiteGraphSpec(state.graph), setFps)
      .then((mounted) => {
        if (disposed) {
          mounted.destroy();
          return;
        }
        handle = mounted;
      })
      .catch((err: unknown) => {
        if (disposed) return;
        setState({
          kind: "error",
          message: `litegraph 初始化失败：${err instanceof Error ? err.message : String(err)}`,
        });
      });

    return () => {
      disposed = true;
      handle?.destroy();
      handle = null;
    };
  }, [state]);

  const graph = state.kind === "ready" ? state.graph : null;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#17171b]">
      {/* 画布宿主：尺寸由它决定，canvas 绝对铺满（不设 width/height 属性，交给 litegraph） */}
      <div ref={hostRef} className="absolute inset-0">
        <canvas ref={canvasRef} className="block" />
      </div>

      {/* 顶部信息条 —— 原型专属 */}
      <div className="pointer-events-none absolute left-0 top-0 z-10 flex items-center gap-3 px-4 py-2 text-[12px] text-white/70">
        <span className="rounded bg-white/10 px-2 py-0.5 font-medium text-white/90">litegraph 原型</span>
        <span>{id}</span>
        {graph && (
          <span>
            节点 {graph.nodes.length} · 连线 {graph.edges.length}
          </span>
        )}
        {fps !== null && <span>rAF {fps} fps</span>}
      </div>

      {state.kind === "loading" && (
        <div className="absolute inset-0 z-20 flex items-center justify-center text-white/60">
          正在加载画布…
        </div>
      )}
      {state.kind === "error" && (
        <div className="absolute inset-0 z-20 flex items-center justify-center px-8 text-center text-white/70">
          {state.message}
        </div>
      )}
    </div>
  );
}
