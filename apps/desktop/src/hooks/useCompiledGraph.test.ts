import { describe, it, expect, vi } from 'vitest';
import { renderHook, type RenderHookResult } from '@testing-library/react';
import type { WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';
import { useCompiledGraph } from './useCompiledGraph';

function makeNode(overrides: Partial<WorkflowNode> = {}): WorkflowNode {
  return {
    id: 'n1',
    type: 'text',
    title: '节点',
    params: {},
    position: { x: 0, y: 0 },
    ...overrides,
  };
}

function makeGraph(nodes: WorkflowNode[]): WorkflowGraph {
  return { id: 'g1', name: '测试图', nodes, edges: [] };
}

interface RenderResult {
  result: RenderHookResult<ReturnType<typeof useCompiledGraph>, unknown>['result'];
  updateGraph: ReturnType<typeof vi.fn>;
  pushHistory: ReturnType<typeof vi.fn>;
}

function setup(opts: { nodeStepX?: number } = {}): RenderResult {
  const updateGraph = vi.fn();
  const pushHistory = vi.fn();
  const { result } = renderHook(() =>
    useCompiledGraph({
      updateGraph,
      pushHistory,
      nodeStepX: opts.nodeStepX,
    }),
  );
  return { result, updateGraph, pushHistory };
}

describe('useCompiledGraph', () => {
  it('所有节点有 position → 原样写入 updateGraph', () => {
    const { result, updateGraph } = setup();
    const nodes = [
      makeNode({ id: 'a', position: { x: 100, y: 50 } }),
      makeNode({ id: 'b', position: { x: 200, y: 100 } }),
    ];
    const graph = makeGraph(nodes);

    result.current.compileGraph(graph, '整体规划');

    expect(updateGraph).toHaveBeenCalledTimes(1);
    const passedGraph = updateGraph.mock.calls[0]?.[0] as WorkflowGraph;
    expect(passedGraph.nodes).toEqual(nodes);
    expect(pushedGraph_hasPosition(passedGraph, 'a', 100, 50)).toBe(true);
    expect(pushedGraph_hasPosition(passedGraph, 'b', 200, 100)).toBe(true);
  });

  it('节点无 position → 强制水平布局（i * 360, 0）', () => {
    const { result, updateGraph } = setup();
    const nodes = [
      makeNode({ id: 'a' }), // 无 position
      makeNode({ id: 'b' }), // 无 position
      makeNode({ id: 'c' }), // 无 position
    ];
    // delete position 字段
    nodes.forEach((n) => delete (n as { position?: unknown }).position);

    result.current.compileGraph(makeGraph(nodes), '多节点');

    const passedGraph = updateGraph.mock.calls[0]?.[0] as WorkflowGraph;
    expect(passedGraph.nodes[0]?.position).toEqual({ x: 0, y: 0 });
    expect(passedGraph.nodes[1]?.position).toEqual({ x: 360, y: 0 });
    expect(passedGraph.nodes[2]?.position).toEqual({ x: 720, y: 0 });
  });

  it('混合：有 position 保持 + 无 position 用默认布局', () => {
    const { result, updateGraph } = setup();
    const nodes = [
      makeNode({ id: 'a', position: { x: 999, y: 999 } }),
      makeNode({ id: 'b' }),
      makeNode({ id: 'c' }),
    ];
    nodes.slice(1).forEach((n) => delete (n as { position?: unknown }).position);

    result.current.compileGraph(makeGraph(nodes), '混合');

    const passedGraph = updateGraph.mock.calls[0]?.[0] as WorkflowGraph;
    expect(passedGraph.nodes[0]?.position).toEqual({ x: 999, y: 999 });
    expect(passedGraph.nodes[1]?.position).toEqual({ x: 360, y: 0 });
    expect(passedGraph.nodes[2]?.position).toEqual({ x: 720, y: 0 });
  });

  it('自定义 nodeStepX → 使用自定义间距', () => {
    const { result, updateGraph } = setup({ nodeStepX: 200 });
    const nodes = [
      makeNode({ id: 'a' }),
      makeNode({ id: 'b' }),
    ];
    nodes.forEach((n) => delete (n as { position?: unknown }).position);

    result.current.compileGraph(makeGraph(nodes), '紧凑');

    const passedGraph = updateGraph.mock.calls[0]?.[0] as WorkflowGraph;
    expect(passedGraph.nodes[0]?.position).toEqual({ x: 0, y: 0 });
    expect(passedGraph.nodes[1]?.position).toEqual({ x: 200, y: 0 });
  });

  it('pushHistory 写入 type=compile + 截断 explanation 到 50 字', () => {
    const { result, pushHistory } = setup();
    const longExplanation = '这是一段非常长的说明'.repeat(10); // > 50 字

    result.current.compileGraph(makeGraph([makeNode()]), longExplanation);

    expect(pushHistory).toHaveBeenCalledTimes(1);
    const [type, description] = pushHistory.mock.calls[0] ?? [];
    expect(type).toBe('compile');
    expect(description).toMatch(/^AI 编译：/);
    expect(description?.length).toBeLessThanOrEqual('AI 编译：'.length + 50);
    // 不截断时整段被包含
    expect(description).toContain(longExplanation.slice(0, 50));
  });

  it('short explanation (< 50 字) → 完整写入', () => {
    const { result, pushHistory } = setup();

    result.current.compileGraph(makeGraph([makeNode()]), '生成 3 个节点');

    const [, description] = pushHistory.mock.calls[0] ?? [];
    expect(description).toBe('AI 编译：生成 3 个节点');
  });

  it('空 explanation → history 写入 "AI 编译："', () => {
    const { result, pushHistory } = setup();

    result.current.compileGraph(makeGraph([makeNode()]), '');

    const [, description] = pushHistory.mock.calls[0] ?? [];
    expect(description).toBe('AI 编译：');
  });

  it('保留 compiledGraph 的其他字段（id / name / edges）', () => {
    const { result, updateGraph } = setup();
    const graph: WorkflowGraph = {
      id: 'g-compiled',
      name: 'AI 生成的图',
      nodes: [makeNode()],
      edges: [
        {
          id: 'e1',
          source: 'a',
          target: 'b',
          sourceHandle: undefined,
          targetHandle: undefined,
        },
      ],
    };

    result.current.compileGraph(graph, '保留 fields');

    const passedGraph = updateGraph.mock.calls[0]?.[0] as WorkflowGraph;
    expect(passedGraph.id).toBe('g-compiled');
    expect(passedGraph.name).toBe('AI 生成的图');
    expect(passedGraph.edges).toHaveLength(1);
    expect(passedGraph.edges[0]?.id).toBe('e1');
  });
});

/** helper: 检查图的某节点 position */
function pushedGraph_hasPosition(
  graph: WorkflowGraph,
  nodeId: string,
  x: number,
  y: number,
): boolean {
  const node = graph.nodes.find((n) => n.id === nodeId);
  return node?.position?.x === x && node?.position?.y === y;
}