import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';
import { useNodeCRUD } from './useNodeCRUD';

const emptyGraph: WorkflowGraph = { id: 'g1', name: '', nodes: [], edges: [] };

function makeNode(id: string, overrides?: Partial<WorkflowNode>): WorkflowNode {
  return {
    id,
    type: 'text',
    position: { x: 0, y: 0 },
    params: {},
    title: id,
    ...overrides,
  };
}

function setup(graph?: WorkflowGraph) {
  const graphRef = {
    current: graph ?? emptyGraph,
  } as MutableRefObject<WorkflowGraph>;
  const updateGraph = vi.fn();
  const pushHistory = vi.fn();
  const setActiveNodeId = vi.fn();
  const focusNodeRef = { current: vi.fn() } as unknown as MutableRefObject<((nodeId: string) => void) | null>;
  const { result } = renderHook(() =>
    useNodeCRUD({
      graphRef,
      updateGraph,
      pushHistory,
      setActiveNodeId,
      focusNodeRef,
    }),
  );
  return { graphRef, updateGraph, pushHistory, setActiveNodeId, focusNodeRef, result };
}

describe('useNodeCRUD', () => {
  describe('updateNode', () => {
    it('合并 patch 到对应节点', () => {
      const { updateGraph, result } = setup(
        makeGraphWithNodes([makeNode('n1'), makeNode('n2')]),
      );
      act(() => result.current.updateNode('n1', { title: '新标题' }));
      const updater = updateGraph.mock.calls[0]?.[0];
      const next = (updater as (g: WorkflowGraph) => WorkflowGraph)(
        makeGraphWithNodes([makeNode('n1'), makeNode('n2')]),
      );
      expect(next.nodes[0]?.title).toBe('新标题');
      expect(next.nodes[1]?.title).toBe('n2'); // 未改
    });

    it('patch 多个字段', () => {
      const { updateGraph, result } = setup();
      act(() => result.current.updateNode('n1', { position: { x: 10, y: 20 }, params: { a: 1 } }));
      const updater = updateGraph.mock.calls[0]?.[0];
      const next = (updater as (g: WorkflowGraph) => WorkflowGraph)(
        makeGraphWithNodes([makeNode('n1')]),
      );
      expect(next.nodes[0]?.position).toEqual({ x: 10, y: 20 });
      expect(next.nodes[0]?.params).toEqual({ a: 1 });
    });

    it('pushHistory 不被调（更新不记历史 — 避免拖动刷屏）', () => {
      const { pushHistory, result } = setup();
      act(() => result.current.updateNode('n1', { title: 'x' }));
      expect(pushHistory).not.toHaveBeenCalled();
    });
  });

  describe('deleteNode', () => {
    it('删除节点 + 清理引用它的连线 + 清空 active', () => {
      const graph: WorkflowGraph = {
        ...emptyGraph,
        nodes: [makeNode('n1'), makeNode('n2'), makeNode('n3')],
        edges: [
          { id: 'e1', source: 'n1', target: 'n2' },
          { id: 'e2', source: 'n2', target: 'n3' },
          { id: 'e3', source: 'n1', target: 'n3' },
        ],
      };
      const { updateGraph, pushHistory, setActiveNodeId, result } = setup(graph);
      act(() => result.current.deleteNode('n1'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const next = (updater as (g: WorkflowGraph) => WorkflowGraph)(graph);
      expect(next.nodes.map((n) => n.id)).toEqual(['n2', 'n3']);
      // e1 和 e3 被清理（source=n1），e2 保留
      expect(next.edges.map((e) => e.id)).toEqual(['e2']);
      expect(setActiveNodeId).toHaveBeenCalledWith(null);
      expect(pushHistory).toHaveBeenCalledWith('delete-node', expect.stringContaining('n1'));
    });

    it('空 nodeId 直接 return（no-op）', () => {
      const { updateGraph, setActiveNodeId, result } = setup();
      act(() => result.current.deleteNode(''));
      expect(updateGraph).not.toHaveBeenCalled();
      expect(setActiveNodeId).not.toHaveBeenCalled();
    });
  });

  describe('connect', () => {
    it('合法 source/target 创建连线 + pushHistory', () => {
      const { updateGraph, pushHistory, result } = setup();
      act(() =>
        result.current.connect({ source: 'n1', target: 'n2' }),
      );
      const updater = updateGraph.mock.calls[0]?.[0];
      const next = (updater as (g: WorkflowGraph) => WorkflowGraph)(
        makeGraphWithNodes([makeNode('n1'), makeNode('n2')]),
      );
      expect(next.edges).toHaveLength(1);
      const edge = next.edges[0];
      expect(edge?.source).toBe('n1');
      expect(edge?.target).toBe('n2');
      expect(typeof edge?.id).toBe('string');
      expect(edge?.id).toMatch(/^edge-/);
      expect(pushHistory).toHaveBeenCalledWith(
        'add-edge',
        expect.stringContaining('n1 → n2'),
      );
    });

    it('地图视图是终端展示节点，不能作为下游输出源', () => {
      const graph = makeGraphWithNodes([
        makeNode('map', { type: 'map' }),
        makeNode('report', { type: 'report' }),
      ]);
      const { updateGraph, pushHistory, result } = setup(graph);
      act(() => result.current.connect({ source: 'map', target: 'report' }));
      expect(updateGraph).not.toHaveBeenCalled();
      expect(pushHistory).not.toHaveBeenCalled();
    });

    it('带 sourceHandle / targetHandle', () => {
      const { updateGraph, result } = setup();
      act(() =>
        result.current.connect({
          source: 'n1',
          target: 'n2',
          sourceHandle: 'out',
          targetHandle: 'in',
        }),
      );
      const updater = updateGraph.mock.calls[0]?.[0];
      const next = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      expect(next.edges[0]?.sourceHandle).toBe('out');
      expect(next.edges[0]?.targetHandle).toBe('in');
    });

    it('source/target 缺一 → no-op', () => {
      const { updateGraph, result } = setup();
      act(() => result.current.connect({ source: null, target: 'n2' }));
      act(() => result.current.connect({ source: 'n1', target: null }));
      expect(updateGraph).not.toHaveBeenCalled();
    });

    it('source === target → no-op（自环）', () => {
      const { updateGraph, result } = setup();
      act(() => result.current.connect({ source: 'n1', target: 'n1' }));
      expect(updateGraph).not.toHaveBeenCalled();
    });
  });

  describe('deleteEdge', () => {
    it('按 id 移除连线 + pushHistory', () => {
      const graph: WorkflowGraph = {
        ...emptyGraph,
        edges: [
          { id: 'e1', source: 'n1', target: 'n2' },
          { id: 'e2', source: 'n2', target: 'n3' },
        ],
      };
      const { updateGraph, pushHistory, result } = setup(graph);
      act(() => result.current.deleteEdge('e1'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const next = (updater as (g: WorkflowGraph) => WorkflowGraph)(graph);
      expect(next.edges.map((e) => e.id)).toEqual(['e2']);
      expect(pushHistory).toHaveBeenCalledWith('delete-edge', expect.stringContaining('e1'));
    });
  });

  describe('focusNode', () => {
    it('setActiveNodeId + requestAnimationFrame 后调 focusNodeRef.current', async () => {
      const { setActiveNodeId, focusNodeRef, result } = setup();
      act(() => result.current.focusNode('n1'));
      expect(setActiveNodeId).toHaveBeenCalledWith('n1');
      // 等 rAF
      await act(async () => {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
      });
      const fn = (focusNodeRef.current as unknown as { mock: { calls: unknown[][] } }).mock;
      expect(fn.calls).toEqual([['n1']]);
    });
  });
});

function makeGraphWithNodes(nodes: WorkflowNode[]): WorkflowGraph {
  return { ...emptyGraph, nodes };
}
