import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';
import { useNodeFactory, __test } from './useNodeFactory';

const emptyGraph: WorkflowGraph = { id: 'g1', name: '', nodes: [], edges: [] };

function setup(opts?: {
  graph?: WorkflowGraph;
  viewportCenter?: () => { x: number; y: number } | null;
}) {
  const graphRef = {
    current: opts?.graph ?? emptyGraph,
  } as MutableRefObject<WorkflowGraph>;
  const viewportCenterRef = {
    current: opts?.viewportCenter ?? (() => null),
  } as MutableRefObject<(() => { x: number; y: number } | null) | (() => { x: number; y: number } | null)>;
  const updateGraph = vi.fn();
  const pushHistory = vi.fn();
  const onAdded = vi.fn();

  // 注意：第二个类型签名不严格 — 用宽松类型避免 lint 干扰
  const { result } = renderHook(() =>
    useNodeFactory({
      graphRef: graphRef as MutableRefObject<WorkflowGraph>,
      updateGraph,
      pushHistory,
      viewportCenterRef: viewportCenterRef as unknown as MutableRefObject<(() => { x: number; y: number }) | null>,
      onAdded,
    }),
  );

  return { graphRef, updateGraph, pushHistory, onAdded, result };
}

describe('useNodeFactory', () => {
  beforeEach(() => {
    // 让 NODE_SIZE 不依赖 window（jsdom 默认 1024x768）
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1024);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(768);
  });

  describe('addNode', () => {
    it('text 节点用默认 title + params', async () => {
      const { updateGraph, pushHistory, onAdded, result } = setup();
      act(() => result.current.addNode('text'));
      // 等 requestAnimationFrame 走完（happy-dom 会真的调 callback）
      await act(async () => {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
      });
      expect(updateGraph).toHaveBeenCalledTimes(1);
      expect(pushHistory).toHaveBeenCalledWith('add-node', expect.stringContaining('文本节点'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      const added = newGraph.nodes[0];
      expect(added?.type).toBe('text');
      expect(added?.title).toBe('文本节点');
      expect(added?.params).toMatchObject({ content: '', width: 325, height: 325 });
      expect(typeof added?.id).toBe('string');
      expect(typeof added?.position).toBe('object');
      expect(onAdded).toHaveBeenCalledWith(added?.id);
    });

    it('image 节点 params 包含 src', () => {
      const { updateGraph, result } = setup();
      act(() => result.current.addNode('image'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      const added = newGraph.nodes[0];
      expect(added?.type).toBe('image');
      expect(added?.params).toMatchObject({ src: '', width: 325, height: 325 });
      expect(added?.title).toBe('图片节点');
    });

    it('text-gen 节点 title 是 "AI 文本"', () => {
      const { updateGraph, result } = setup();
      act(() => result.current.addNode('text-gen'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      expect(newGraph.nodes[0]?.title).toBe('AI 文本');
    });

    it('map-data 节点 params 包含 layers / center / zoom', () => {
      const { updateGraph, result } = setup();
      act(() => result.current.addNode('map-data'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      expect(newGraph.nodes[0]?.params).toMatchObject({
        layers: [],
        center: [116.4, 39.9],
        zoom: 10,
      });
    });

    it('convert 节点默认 from=csv to=json', () => {
      const { updateGraph, result } = setup();
      act(() => result.current.addNode('convert'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      expect(newGraph.nodes[0]?.params).toMatchObject({ from: 'csv', to: 'json' });
    });

    it('未识别类型 fallback 用 type 字符串作 title + 默认 size', () => {
      // 类型断言只为测 fallback 分支
      const { updateGraph, result } = setup();
      act(() => result.current.addNode('future-type' as unknown as WorkflowNode['type']));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      expect(newGraph.nodes[0]?.title).toBe('future-type');
      expect(newGraph.nodes[0]?.params).toMatchObject({ width: 325, height: 325 });
    });
  });

  describe('位置算法', () => {
    it('空画布节点居中（视口中心 - NODE_SIZE/2）', () => {
      const viewportCenter = () => ({ x: 500, y: 400 });
      const { updateGraph, result } = setup({ viewportCenter });
      act(() => result.current.addNode('text'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      // 500 - 162.5 = 337.5, 400 - 162.5 = 237.5
      expect(newGraph.nodes[0]?.position?.x).toBeCloseTo(337.5, 1);
      expect(newGraph.nodes[0]?.position?.y).toBeCloseTo(237.5, 1);
    });

    it('已有 1 节点：cycle=0（逆时针左上）', () => {
      const viewportCenter = () => ({ x: 500, y: 400 });
      const graph: WorkflowGraph = {
        ...emptyGraph,
        nodes: [{ id: 'n1', type: 'text', position: { x: 0, y: 0 }, params: {}, title: 'n1' }],
      };
      const { updateGraph, result } = setup({ graph, viewportCenter });
      act(() => result.current.addNode('text'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(graph);
      // cycle=0 = 左上: cx - 50, cy - 50 (±30 随机)
      expect(newGraph.nodes[1]?.position?.x).toBeGreaterThan(337.5 - 50 - 30);
      expect(newGraph.nodes[1]?.position?.x).toBeLessThan(337.5 - 50 + 30);
      expect(newGraph.nodes[1]?.position?.y).toBeGreaterThan(237.5 - 50 - 30);
      expect(newGraph.nodes[1]?.position?.y).toBeLessThan(237.5 - 50 + 30);
    });

    it('已有 4 节点：cycle=3（左下）', () => {
      const viewportCenter = () => ({ x: 500, y: 400 });
      const nodes = Array.from({ length: 4 }, (_, i) => ({
        id: `n${i}`,
        type: 'text' as const,
        position: { x: 0, y: 0 },
        params: {},
        title: `n${i}`,
      }));
      const graph: WorkflowGraph = { ...emptyGraph, nodes };
      const { updateGraph, result } = setup({ graph, viewportCenter });
      act(() => result.current.addNode('text'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(graph);
      // cycle=3 = 左下: cx - 50, cy + 50
      expect(newGraph.nodes[4]?.position?.x).toBeGreaterThan(337.5 - 50 - 30);
      expect(newGraph.nodes[4]?.position?.x).toBeLessThan(337.5 - 50 + 30);
      expect(newGraph.nodes[4]?.position?.y).toBeGreaterThan(237.5 + 50 - 30);
      expect(newGraph.nodes[4]?.position?.y).toBeLessThan(237.5 + 50 + 30);
    });

    it('viewportCenter 返回 null 时 fallback 到 window.innerWidth/2', () => {
      const viewportCenter = (): { x: number; y: number } | null => null;
      // 默认 mock: 1024 / 768
      const { updateGraph, result } = setup({ viewportCenter });
      act(() => result.current.addNode('text'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      // center = (512, 384), cx=512-162.5=349.5, cy=384-162.5=221.5
      expect(newGraph.nodes[0]?.position?.x).toBeCloseTo(349.5, 1);
      expect(newGraph.nodes[0]?.position?.y).toBeCloseTo(221.5, 1);
    });
  });

  describe('__test 导出', () => {
    it('getNodeDefaults 是 pure function', () => {
      expect(__test.getNodeDefaults('text').title).toBe('文本节点');
      expect(__test.getNodeDefaults('image').params.src).toBe('');
      expect(__test.NODE_SIZE).toBe(325);
    });

    it('calcPosition 直接可调', () => {
      const pos = __test.calcPosition(() => ({ x: 100, y: 200 }), 0);
      expect(pos.x).toBeCloseTo(100 - 162.5, 1);
      expect(pos.y).toBeCloseTo(200 - 162.5, 1);
    });
  });
});
