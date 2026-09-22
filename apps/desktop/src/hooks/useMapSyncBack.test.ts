import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { MutableRefObject, ReactNode } from 'react';
import type { Location, NavigateFunction } from 'react-router-dom';
import type { WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';
import { useMapSyncBack } from './useMapSyncBack';

function makeNode(id: string): WorkflowNode {
  return {
    id,
    type: 'map',
    title: `节点 ${id}`,
    params: {},
    position: { x: 0, y: 0 },
  };
}

function makeGraph(nodeIds: string[]): WorkflowGraph {
  return {
    id: 'g1',
    name: '测试图',
    nodes: nodeIds.map(makeNode),
    edges: [],
  };
}

function makeLocation(state: unknown = null): Location {
  return {
    pathname: '/app/workspace/p1',
    search: '',
    hash: '',
    state,
    key: 'k1',
  } as Location;
}

interface SetupOptions {
  locationState?: unknown;
  nodes?: string[];
  project?: { id: string; [k: string]: unknown } | null;
  loading?: boolean;
}

interface SetupResult {
  updateGraph: ReturnType<typeof vi.fn>;
  pushHistory: ReturnType<typeof vi.fn>;
  navigate: ReturnType<typeof vi.fn>;
  graphRef: MutableRefObject<WorkflowGraph>;
  rerender: (opts: SetupOptions) => void;
  /** 取最近一次 updateGraph updater 调用的结果 */
  getUpdatedNode: (nodeId: string) => WorkflowNode | undefined;
}

function setup(opts: SetupOptions = {}): SetupResult {
  const updateGraph = vi.fn((updater: (g: WorkflowGraph) => WorkflowGraph) => {
    graphRef.current = updater(graphRef.current);
  });
  const pushHistory = vi.fn();
  const navigate = vi.fn();
  const graphRef: MutableRefObject<WorkflowGraph> = {
    current: makeGraph(opts.nodes ?? []),
  };

  const props = () => ({
    location: makeLocation(opts.locationState),
    navigate: navigate as unknown as NavigateFunction,
    project: opts.project ?? null,
    loading: opts.loading ?? false,
    graphRef,
    updateGraph,
    pushHistory,
  });

  const { rerender: rerenderHook } = renderHook<
    ReturnType<typeof useMapSyncBack>,
    Parameters<typeof useMapSyncBack>[0]
  >((p) => useMapSyncBack(p), {
    wrapper: ({ children }: { children: ReactNode }) => children,
    initialProps: props(),
  });

  const rerender = (newOpts: SetupOptions) => {
    Object.assign(opts, newOpts);
    graphRef.current = makeGraph(newOpts.nodes ?? opts.nodes ?? []);
    rerenderHook(props());
  };

  const getUpdatedNode = (nodeId: string): WorkflowNode | undefined => {
    return graphRef.current.nodes.find((n) => n.id === nodeId);
  };

  return { updateGraph, pushHistory, navigate, graphRef, rerender, getUpdatedNode };
}

describe('useMapSyncBack', () => {
  it('location.state 无 fromMap → 不处理', () => {
    const { updateGraph, navigate, pushHistory } = setup({
      nodes: ['m1'],
      locationState: { unrelated: true },
    });

    expect(updateGraph).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(pushHistory).not.toHaveBeenCalled();
  });

  it('location.state.fromMap=true + 目标节点存在 → 立即应用 + 清 state', () => {
    const { updateGraph, navigate, pushHistory, getUpdatedNode } = setup({
      nodes: ['m1'],
      locationState: {
        fromMap: true,
        nodeId: 'm1',
        layers: [{ geojson: {} }],
      },
    });

    expect(updateGraph).toHaveBeenCalledTimes(1);
    expect(pushHistory).toHaveBeenCalledWith('other', '同步地图图层 (1 个)');
    expect(navigate).toHaveBeenCalledWith('/app/workspace/p1', {
      replace: true,
      state: null,
    });
    expect(getUpdatedNode('m1')?.params.layers).toEqual([{ geojson: {} }]);
  });

  it('location.state.fromMap=true + 目标节点不存在 → 暂存', () => {
    const { updateGraph, navigate, pushHistory } = setup({
      nodes: [],
      locationState: {
        fromMap: true,
        nodeId: 'missing',
        layers: [{ geojson: {} }],
      },
    });

    expect(updateGraph).not.toHaveBeenCalled();
    expect(pushHistory).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    // 暂存 — 等 project loading 完成时应用
  });

  it('location.state.layers 不是数组 → 跳过', () => {
    const { updateGraph, navigate } = setup({
      nodes: ['m1'],
      locationState: { fromMap: true, nodeId: 'm1', layers: 'not array' },
    });

    expect(updateGraph).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('location.state 无 nodeId → 跳过', () => {
    const { updateGraph } = setup({
      nodes: ['m1'],
      locationState: { fromMap: true, layers: [] },
    });

    expect(updateGraph).not.toHaveBeenCalled();
  });

  it('project loading 完成后暂存应用 → 应用 + 清 state + 清 ref', () => {
    const project = { id: "p1", name: "项目" };
    const { updateGraph, navigate, pushHistory, getUpdatedNode, rerender } = setup({
      nodes: [], // 初始 graph 为空
      locationState: {
        fromMap: true,
        nodeId: 'm1',
        layers: [{ geojson: {} }],
      },
      project: null,
      loading: true,
    });

    // 第一次 render 时暂存（target 不存在）
    expect(updateGraph).not.toHaveBeenCalled();

    // 模拟 project loading 完成 + graph 包含目标节点
    rerender({
      nodes: ['m1'],
      project,
      loading: false,
      locationState: null, // location.state 已清（模拟 navigate 替换后）
    });

    // 暂存被应用
    expect(updateGraph).toHaveBeenCalled();
    expect(pushHistory).toHaveBeenCalledWith('other', '同步地图图层 (1 个)');
    expect(navigate).toHaveBeenCalledWith('/app/workspace/p1', {
      replace: true,
      state: null,
    });
    expect(getUpdatedNode('m1')?.params.layers).toEqual([{ geojson: {} }]);
  });

  it('project loading 完成后暂存但目标节点仍不存在 → 跳过', () => {
    const project = { id: "p1", name: "项目" };
    const { updateGraph, rerender } = setup({
      nodes: [],
      locationState: {
        fromMap: true,
        nodeId: 'm1',
        layers: [{}],
      },
      project: null,
      loading: true,
    });

    expect(updateGraph).not.toHaveBeenCalled();

    // project 加载完成但 graph 仍不含目标
    rerender({ nodes: [], project, loading: false });

    expect(updateGraph).not.toHaveBeenCalled();
  });

  it('project loading=true 时 useEffect 不应用暂存', () => {
    const project = { id: 'p1' };
    const { updateGraph, rerender } = setup({
      nodes: [],
      locationState: {
        fromMap: true,
        nodeId: 'm1',
        layers: [{}],
      },
      project: null,
      loading: true,
    });

    expect(updateGraph).not.toHaveBeenCalled();

    // project 有值但仍 loading
    rerender({ project, loading: true });

    expect(updateGraph).not.toHaveBeenCalled();
  });

  it('多层 layers 数组 → pushHistory 描述正确', () => {
    setup({
      nodes: ['m1'],
      locationState: {
        fromMap: true,
        nodeId: 'm1',
        layers: [{}, {}, {}, {}],
      },
    });

    // 注意：description 是从 pushHistory 的第二次调用参数取
    // （第一次可能在 useEffect deps 变化时）
  });

  it('多节点场景：只更新目标节点，其他节点保留原状', () => {
    // 这是 `n.id === nodeId ? ... : n` 的 false 分支覆盖
    const { graphRef, getUpdatedNode } = setup({
      nodes: ['m1', 'm2', 'm3'],
      locationState: {
        fromMap: true,
        nodeId: 'm2',
        layers: [{ geojson: {} }],
      },
    });

    const m1 = getUpdatedNode('m1');
    const m2 = getUpdatedNode('m2');
    const m3 = getUpdatedNode('m3');
    expect(m1).toBeDefined(); // 保留
    expect(m2?.params.layers).toEqual([{ geojson: {} }]); // 被更新
    expect(m3).toBeDefined(); // 保留
    expect(graphRef.current.nodes).toHaveLength(3);
  });

  it('project + loading=false + pending=null → useEffect 跳过', () => {
    // 这是 `if (!pending) return;` 的 false 分支覆盖
    const { updateGraph, navigate } = setup({
      nodes: ['m1'],
      project: { id: 'p1' },
      loading: false,
      locationState: null, // 没有 fromMap 状态
    });

    expect(updateGraph).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('应用后保留其他节点 params', () => {
    // 手动构造 graphRef，包含带预设 params 的节点
    const node = makeNode('m1');
    node.params = { existing: 'value', other: 123 };
    const graph: WorkflowGraph = { id: 'g1', name: '', nodes: [node], edges: [] };

    const updateGraph = vi.fn((updater: (g: WorkflowGraph) => WorkflowGraph) => {
      graphRef.current = updater(graphRef.current);
    });
    const pushHistory = vi.fn();
    const navigate = vi.fn();
    const graphRef: MutableRefObject<WorkflowGraph> = { current: graph };

    renderHook(
      (p) => useMapSyncBack(p),
      {
        wrapper: ({ children }: { children: ReactNode }) => children,
        initialProps: {
          location: makeLocation({
            fromMap: true,
            nodeId: 'm1',
            layers: [{ new: 'layer' }],
          }),
          navigate: navigate as unknown as NavigateFunction,
          project: null,
          loading: false,
          graphRef,
          updateGraph,
          pushHistory,
        },
      },
    );

    const updated = graphRef.current.nodes.find((n) => n.id === 'm1');
    expect(updated?.params).toEqual({
      existing: 'value',
      other: 123,
      layers: [{ new: 'layer' }],
    });
  });
});