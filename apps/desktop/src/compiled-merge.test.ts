/**
 * 增量编译的**节点配对**逻辑测试。
 *
 * ## 为什么这是独立的一层
 *
 * 真浏览器验证撞出过一个严重 bug：
 * LLM 回传的节点 id 是 `n3`，而原图是 `p7mXicix6...`。
 * 补回逻辑只按 id 匹配 → 原 map 节点被当成「漏掉的」补回 →
 * **同一位置出现两个 map 节点**（3 个变 4 个）。
 *
 * 修法是三层配对：id → 位置 → 类型+顺序。
 * 这里用纯函数测试覆盖每一层，以及它们组合出来的行为。
 */
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCompiledGraph } from '@/hooks/useCompiledGraph';
import type { WorkflowGraph } from '@tongqu/workflow-core';

const PREV: WorkflowGraph = {
  id: 'g1',
  name: '广州车辆出入飞线',
  nodes: [
    { id: 'n1', type: 'text', title: '数据', params: { content: 'CSV原文' }, position: { x: 80, y: 120 } },
    { id: 'n2', type: 'convert', title: '转换', params: { from: 'csv' }, position: { x: 505, y: 120 } },
    { id: 'n3', type: 'map', title: '地图', params: { layers: [] }, position: { x: 930, y: 20 } },
  ],
  edges: [
    { id: 'e1', source: 'n1', target: 'n2' },
    { id: 'e2', source: 'n2', target: 'n3' },
  ],
};

function setup() {
  const updates: WorkflowGraph[] = [];
  const histories: string[] = [];
  const { result } = renderHook(() =>
    useCompiledGraph({
      updateGraph: (g) => updates.push(g),
      pushHistory: (_t, desc) => histories.push(desc),
    }),
  );
  return {
    compile: (g: WorkflowGraph, explanation = 'ok', prev?: WorkflowGraph) =>
      act(() => {
        result.current.compileGraph(g, explanation, prev);
      }),
    updates,
    histories,
  };
}

describe('增量合并 — 第一层：id 精确匹配', () => {
  it('LLM 保持 id 不变 → 节点原样保留，不补回', () => {
    const { compile, updates } = setup();
    compile(
      {
        id: 'g1',
        name: 'x',
        nodes: PREV.nodes.map((n) =>
          n.id === 'n3' ? { ...n, params: { ...n.params, maxWidth: 22 } } : n,
        ),
        edges: PREV.edges,
      },
      'ok',
      PREV,
    );
    expect(updates).toHaveLength(1);
    expect(updates[0].nodes).toHaveLength(3);
    const map = updates[0].nodes.find((n) => n.id === 'n3')!;
    expect(map.params.maxWidth).toBe(22);
  });
});

describe('增量合并 — 第二层：位置匹配（LLM 换了 id）', () => {
  it('LLM 换了 id 但 position 不变 → 还原成原 id', () => {
    const { compile, updates } = setup();
    compile(
      {
        id: 'g1',
        name: 'x',
        nodes: [
          { id: 'x1', type: 'text', title: '数据', params: { content: 'CSV原文' }, position: { x: 80, y: 120 } },
          { id: 'x2', type: 'convert', title: '转换', params: { from: 'csv' }, position: { x: 505, y: 120 } },
          { id: 'x3', type: 'map', title: '地图', params: { maxWidth: 22 }, position: { x: 930, y: 20 } },
        ],
        edges: [
          { id: 'xe1', source: 'x1', target: 'x2' },
          { id: 'xe2', source: 'x2', target: 'x3' },
        ],
      },
      'ok',
      PREV,
    );
    expect(updates[0].nodes).toHaveLength(3);
    expect(updates[0].nodes.map((n) => n.id).sort()).toEqual(['n1', 'n2', 'n3']);
    const map = updates[0].nodes.find((n) => n.id === 'n3')!;
    expect(map.params.maxWidth).toBe(22);
  });

  it('边的 source/target 也跟着 id 还原', () => {
    const { compile, updates } = setup();
    compile(
      {
        id: 'g1',
        name: 'x',
        nodes: [
          { id: 'x1', type: 'text', title: '数据', params: {}, position: { x: 80, y: 120 } },
          { id: 'x2', type: 'convert', title: '转换', params: {}, position: { x: 505, y: 120 } },
          { id: 'x3', type: 'map', title: '地图', params: { maxWidth: 22 }, position: { x: 930, y: 20 } },
        ],
        edges: [
          { id: 'xe1', source: 'x1', target: 'x2' },
          { id: 'xe2', source: 'x2', target: 'x3' },
        ],
      },
      'ok',
      PREV,
    );
    // 边必须指向还原后的 id，不能是 LLM 的 x1/x2
    for (const e of updates[0].edges) {
      expect(['n1', 'n2', 'n3']).toContain(e.source);
      expect(['n1', 'n2', 'n3']).toContain(e.target);
    }
    expect(updates[0].edges).toHaveLength(2);
  });
});

describe('增量合并 — 第三层：类型+顺序匹配（id 和 position 都变了）', () => {
  it('★ LLM 同时改了 id 和 position → 不能产生重复节点', () => {
    // 这是真浏览器验证撞出来的真实场景：
    // 原图 map 在 {930, 20}，LLM 回的是 {720, 0}（差 210px，超出位置容差）
    const { compile, updates } = setup();
    compile(
      {
        id: 'g1',
        name: 'x',
        nodes: [
          { id: 'a', type: 'map', title: '地图', params: { maxWidth: 22 }, position: { x: 720, y: 0 } },
        ],
        edges: [],
      },
      'ok',
      PREV,
    );
    // 关键断言：节点数必须是 3（原图 3 个），不能是 4
    expect(updates[0].nodes).toHaveLength(3);
    const ids = updates[0].nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(3);
    // map 节点用的是原 id
    expect(ids).toContain('n3');
  });

  it('类型+顺序配对时不会把两个同类节点配到同一个原节点', () => {
    const prev: WorkflowGraph = {
      id: 'g',
      name: 'x',
      nodes: [
        { id: 'm1', type: 'map', title: '地图1', params: {}, position: { x: 0, y: 0 } },
        { id: 'm2', type: 'map', title: '地图2', params: {}, position: { x: 400, y: 0 } },
      ],
      edges: [],
    };
    const { compile, updates } = setup();
    compile(
      {
        id: 'g',
        name: 'x',
        nodes: [
          { id: 'z1', type: 'map', title: '地图1', params: { maxWidth: 5 }, position: { x: 111, y: 111 } },
          { id: 'z2', type: 'map', title: '地图2', params: { maxWidth: 9 }, position: { x: 222, y: 222 } },
        ],
        edges: [],
      },
      'ok',
      prev,
    );
    expect(updates[0].nodes).toHaveLength(2);
    const ids = updates[0].nodes.map((n) => n.id).sort();
    expect(ids).toEqual(['m1', 'm2']);
    // 第一个配 m1，第二个配 m2 —— 不能都是 m1
    expect(updates[0].nodes.find((n) => n.params.maxWidth === 5)?.id).toBe('m1');
    expect(updates[0].nodes.find((n) => n.params.maxWidth === 9)?.id).toBe('m2');
  });
});

describe('增量合并 — 补回 LLM 完全没提到的节点', () => {
  it('LLM 只回 map 节点 → 数据节点被补回', () => {
    const { compile, updates } = setup();
    compile(
      {
        id: 'g1',
        name: 'x',
        nodes: [{ id: 'n3', type: 'map', title: '地图', params: { maxWidth: 22 }, position: { x: 930, y: 20 } }],
        edges: [],
      },
      'ok',
      PREV,
    );
    expect(updates[0].nodes).toHaveLength(3);
    const text = updates[0].nodes.find((n) => n.type === 'text')!;
    expect(text.params.content).toBe('CSV原文');
    // 指向补回节点的边也要补
    expect(updates[0].edges).toHaveLength(2);
  });

  it('history 里提示「漏了 N 个节点」', () => {
    const { compile, histories } = setup();
    compile(
      {
        id: 'g1',
        name: 'x',
        nodes: [{ id: 'n3', type: 'map', title: '地图', params: {}, position: { x: 930, y: 20 } }],
        edges: [],
      },
      'ok',
      PREV,
    );
    expect(histories[0]).toContain('漏了 2 个节点');
  });
});

describe('增量合并 — 不传 previousGraph 时行为不变', () => {
  it('新图原样落盘，不做任何补回', () => {
    const { compile, updates } = setup();
    compile(
      {
        id: 'g1',
        name: 'x',
        nodes: [{ id: 'q1', type: 'text', title: '文本', params: {}, position: { x: 0, y: 0 } }],
        edges: [],
      },
      'ok',
    );
    expect(updates[0].nodes).toHaveLength(1);
    expect(updates[0].nodes[0].id).toBe('q1');
  });

  it('没有 position 的节点仍会被布局', () => {
    const { compile, updates } = setup();
    compile(
      { id: 'g1', name: 'x', nodes: [{ id: 'q1', type: 'text', params: {} } as never], edges: [] },
      'ok',
    );
    expect(updates[0].nodes[0].position).toEqual({ x: 0, y: 0 });
  });
});
