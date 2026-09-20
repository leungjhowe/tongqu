import { describe, it, expect } from 'vitest';
import { topologicalSort } from '@tongqu/workflow-core';
import type { WorkflowGraph } from '@tongqu/workflow-core';

const empty: WorkflowGraph = { id: 'g', name: '', nodes: [], edges: [] };

describe('@tongqu/workflow-core/topologicalSort', () => {
  it('空图返回空数组', () => {
    expect(topologicalSort(empty)).toEqual([]);
  });

  it('无连线图：每个节点 indegree=0，顺序按 graph.nodes 顺序', () => {
    const graph: WorkflowGraph = {
      ...empty,
      nodes: [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'a' },
        { id: 'b', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'b' },
        { id: 'c', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'c' },
      ],
    };
    expect(topologicalSort(graph)).toEqual(['a', 'b', 'c']);
  });

  it('简单 a→b→c 拓扑排序', () => {
    const graph: WorkflowGraph = {
      ...empty,
      nodes: [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'a' },
        { id: 'b', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'b' },
        { id: 'c', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'c' },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'b', target: 'c' },
      ],
    };
    const order = topologicalSort(graph);
    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('菱形拓扑：a→b, a→c, b→d, c→d（b 和 c 顺序可任意）', () => {
    const graph: WorkflowGraph = {
      ...empty,
      nodes: [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'a' },
        { id: 'b', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'b' },
        { id: 'c', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'c' },
        { id: 'd', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'd' },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'a', target: 'c' },
        { id: 'e3', source: 'b', target: 'd' },
        { id: 'e4', source: 'c', target: 'd' },
      ],
    };
    const order = topologicalSort(graph);
    // a 一定在 b / c / d 前，d 一定在 a / b / c 后
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('d'));
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('d'));
    expect(order.indexOf('c')).toBeLessThan(order.indexOf('d'));
    expect(order).toHaveLength(4);
  });

  it('检测环并抛出错误（错误信息含环中节点）', () => {
    const graph: WorkflowGraph = {
      ...empty,
      nodes: [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'a' },
        { id: 'b', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'b' },
        { id: 'c', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'c' },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'b', target: 'c' },
        { id: 'e3', source: 'c', target: 'a' }, // 环
      ],
    };
    expect(() => topologicalSort(graph)).toThrowError(/环/);
  });

  it('指向不存在节点的边被忽略（不抛错）', () => {
    const graph: WorkflowGraph = {
      ...empty,
      nodes: [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'a' },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'ghost' }, // target 不存在
      ],
    };
    expect(topologicalSort(graph)).toEqual(['a']);
  });
});
