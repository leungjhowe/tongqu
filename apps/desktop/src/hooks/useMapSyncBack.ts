import { useCallback, useEffect, useRef } from 'react';
import type { Location, NavigateFunction } from 'react-router-dom';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph } from '@tongqu/workflow-core';

/** MapPage 回流数据 — navigate state.fromMap 携带 */
interface MapBackflow {
  fromMap?: boolean;
  /** 回流目标项目 id —— keep-alive 下靠它把回流派给正确的实例 */
  projectId?: string;
  nodeId?: string;
  layers?: unknown[];
}

interface UseMapSyncBackOptions {
  /** react-router useLocation() 返回 */
  location: Location;
  /** react-router useNavigate() 返回 */
  navigate: NavigateFunction;
  /** 当前项目（loading=false 后才有值） */
  project: { id: string; [k: string]: unknown } | null;
  /** 是否仍在加载项目 */
  loading: boolean;
  /** 指向当前 graph 的 ref — 用于判断目标节点是否存在 */
  graphRef: MutableRefObject<WorkflowGraph>;
  /** graph 更新回调 */
  updateGraph: (updater: (g: WorkflowGraph) => WorkflowGraph) => void;
  /** history 写入回调 */
  pushHistory: (type: 'other', description: string) => void;
  /**
   * 本实例的项目 id（keep-alive 必需）。
   *
   * 标签栏下多个 WorkspaceProject 实例同时在 DOM 里，`location` 是全局的，
   * 每个实例都会收到同一份回流 state。不传 id 做过滤的话，后台实例
   * 会抢先把图层写进自己的 graph。缺省不过滤（单实例行为不变）。
   */
  instanceProjectId?: string;
}

/**
 * 处理 MapPage → WorkspaceProject 的回流数据。
 *
 * 设计：
 * - 监听 `location.state.fromMap`
 * - graph 已加载且含目标节点 → 直接应用 + 清 state
 * - graph 未加载/无目标节点 → 暂存到 ref，等 project loading 完成后应用
 * - 必须保留暂存机制，否则 EMPTY_GRAPH 会用空 nodes 把 graph_data 覆盖成空
 *
 * 注意：本 hook 不返回任何值，所有副作用 internal。
 */
export function useMapSyncBack({
  location,
  navigate,
  project,
  loading,
  graphRef,
  updateGraph,
  pushHistory,
  instanceProjectId,
}: UseMapSyncBackOptions): void {
  const handleMapLayersChange = useCallback(
    (nodeId: string, layers: unknown[]) => {
      updateGraph((g) => ({
        ...g,
        nodes: g.nodes.map((n) =>
          n.id === nodeId
            ? { ...n, params: { ...n.params, layers: layers as never[] } }
            : n,
        ),
      }));
      pushHistory('other', `同步地图图层 (${layers.length} 个)`);
    },
    [updateGraph, pushHistory],
  );

  // 暂存 MapPage 回流数据，等待 graph 加载完成后应用
  const pendingMapSyncRef = useRef<{ nodeId: string; layers: unknown[] } | null>(null);

  // 监听 location.state.fromMap — graph 已加载则直接应用，否则暂存
  useEffect(() => {
    const state = location.state as MapBackflow | null;
    if (!state?.fromMap || !state.nodeId || !Array.isArray(state.layers)) return;

    // keep-alive 过滤：这份回流不是给本实例的 → 直接忽略，且**不能**清 state
    //（清 state 是全局副作用，会把数据从真正的目标实例手里抢走）
    if (instanceProjectId && state.projectId && state.projectId !== instanceProjectId) {
      return;
    }

    const targetExists = graphRef.current.nodes.some((n) => n.id === state.nodeId);
    if (targetExists) {
      handleMapLayersChange(state.nodeId, state.layers);
      navigate(location.pathname, { replace: true, state: null });
    } else {
      pendingMapSyncRef.current = { nodeId: state.nodeId, layers: state.layers };
    }
  }, [
    location.state,
    location.pathname,
    navigate,
    handleMapLayersChange,
    graphRef,
    instanceProjectId,
  ]);

  // project loading 完成后，检查暂存的回流
  useEffect(() => {
    if (!project || loading) return;
    const pending = pendingMapSyncRef.current;
    if (!pending) return;
    const targetExists = graphRef.current.nodes.some((n) => n.id === pending.nodeId);
    if (!targetExists) return;
    handleMapLayersChange(pending.nodeId, pending.layers);
    pendingMapSyncRef.current = null;
    navigate(location.pathname, { replace: true, state: null });
  }, [project, loading, navigate, location.pathname, handleMapLayersChange, graphRef]);
}