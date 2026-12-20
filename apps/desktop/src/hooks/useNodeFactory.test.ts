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

    it('convert 节点不带格式参数（格式自动识别）', () => {
      const { updateGraph, result } = setup();
      act(() => result.current.addNode('convert'));
      const updater = updateGraph.mock.calls[0]?.[0];
      const newGraph = (updater as (g: WorkflowGraph) => WorkflowGraph)(emptyGraph);
      const params = newGraph.nodes[0]?.params ?? {};
      expect(params).not.toHaveProperty('from');
      expect(params).not.toHaveProperty('to');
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

  describe('位置算法 4 cycle 覆盖', () => {
    // Mock Math.random 让 ±30 随机扰动可预测
    beforeEach(() => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5); // (0.5 - 0.5) * 2 * 30 = 0
    });

    it('cycle=1（右上）：count=2', () => {
      const pos = __test.calcPosition(() => ({ x: 500, y: 400 }), 2);
      // (count-1)%4 = 1 → cx + 50, cy - 50
      // cx = 500 - 162.5 = 337.5, cy = 400 - 162.5 = 237.5
      expect(pos.x).toBeCloseTo(337.5 + 50, 1);
      expect(pos.y).toBeCloseTo(237.5 - 50, 1);
    });

    it('cycle=2（右下）：count=3', () => {
      const pos = __test.calcPosition(() => ({ x: 500, y: 400 }), 3);
      expect(pos.x).toBeCloseTo(337.5 + 50, 1);
      expect(pos.y).toBeCloseTo(237.5 + 50, 1);
    });
  });

  describe('getNodeDefaults 全部 type 覆盖', () => {
    it('file 节点默认 name/size/mimeType', () => {
      const d = __test.getNodeDefaults('file');
      expect(d.title).toBe('文件节点');
      expect(d.params.name).toBe('');
      expect(d.params.size).toBe(0);
      expect(d.params.mimeType).toBe('');
    });

    it('filter 节点默认空 conditions + and 逻辑', () => {
      const d = __test.getNodeDefaults('filter');
      expect(d.title).toBe('数据过滤');
      expect(d.params.conditions).toEqual([]);
      expect(d.params.logic).toBe('and');
    });

    it('aggregate 节点默认空 groupBy/aggregations', () => {
      const d = __test.getNodeDefaults('aggregate');
      expect(d.title).toBe('数据聚合');
      expect(d.params.groupBy).toEqual([]);
      expect(d.params.aggregations).toEqual([]);
    });

    it('export-file 是"文件导出"、export-json 是"JSON 导出"', () => {
      expect(__test.getNodeDefaults('export-file').title).toBe('文件导出');
      expect(__test.getNodeDefaults('export-json').title).toBe('JSON 导出');
      // 两者共用 export-file.ts 执行器，params 字段一致
      expect(__test.getNodeDefaults('export-json').params.format).toBe('json');
    });

    it('map 节点用北京中心', () => {
      const d = __test.getNodeDefaults('map');
      expect(d.title).toBe('地图视图');
      expect(d.params.center).toEqual([116.4, 39.9]);
    });

    it('chart 节点默认 bar 图', () => {
      const d = __test.getNodeDefaults('chart');
      expect(d.title).toBe('图表视图');
      expect(d.params.type).toBe('bar');
    });

    it('table 节点默认 pageSize=10', () => {
      const d = __test.getNodeDefaults('table');
      expect(d.title).toBe('表格视图');
      expect(d.params.pageSize).toBe(10);
    });

    it('data 节点复用 text 模板', () => {
      expect(__test.getNodeDefaults('data').title).toBe('文本节点');
    });
  });

  describe('getNodeDefaults 新增 15 种类型覆盖', () => {
    it('text-gen 默认 params 贴合 text-gen.ts 读取的字段', () => {
      const d = __test.getNodeDefaults('text-gen');
      expect(d.title).toBe('AI 文本');
      expect(d.params.systemPrompt).toBe('');
      expect(d.params.temperature).toBe(0.7);
      expect(d.params.maxTokens).toBe(1024);
      // content 供 UI 层（NodeEditor / upstream-context / useNodeChat）使用
      expect(d.params.content).toBe('');
      // 不写死 model：模型由 Settings 全局选中项决定，写死会覆盖
      // ai-core 的 getActiveModel() 选路并把字面量发给 API
      expect('model' in d.params).toBe(false);
    });

    it('image-ai / spatial-ai 未实现，params 只有尺寸', () => {
      for (const t of ['image-ai', 'spatial-ai'] as const) {
        const d = __test.getNodeDefaults(t);
        expect(d.params).toEqual({ width: 325, height: 325 });
      }
      expect(__test.getNodeDefaults('image-ai').title).toBe('AI 图像');
      expect(__test.getNodeDefaults('spatial-ai').title).toBe('AI 空间');
    });

    it('predict 默认 linear-extrapolate + steps/window', () => {
      const d = __test.getNodeDefaults('predict');
      expect(d.title).toBe('趋势预测');
      expect(d.params.method).toBe('linear-extrapolate');
      expect(d.params.steps).toBe(5);
      expect(d.params.window).toBe(3);
    });

    it('spatial 默认 operation=bbox', () => {
      const d = __test.getNodeDefaults('spatial');
      expect(d.title).toBe('空间运算');
      expect(d.params.operation).toBe('bbox');
    });

    it('statistics 默认 field + 全量 metrics', () => {
      const d = __test.getNodeDefaults('statistics');
      expect(d.title).toBe('描述统计');
      expect(d.params.field).toBe('');
      expect(d.params.metrics).toEqual([
        'count',
        'sum',
        'avg',
        'min',
        'max',
        'median',
        'std',
      ]);
    });

    it('merge 默认 mode=array', () => {
      const d = __test.getNodeDefaults('merge');
      expect(d.title).toBe('数据合并');
      expect(d.params.mode).toBe('array');
    });

    it('template 默认 template + variables', () => {
      const d = __test.getNodeDefaults('template');
      expect(d.title).toBe('模板渲染');
      expect(d.params.template).toBe('{{input}}');
      expect(d.params.variables).toEqual({});
    });

    it('sensor 默认 scenario/count/intervalMs（不含未被读取的 seed）', () => {
      const d = __test.getNodeDefaults('sensor');
      expect(d.title).toBe('传感器');
      expect(d.params.scenario).toBe('temperature');
      expect(d.params.count).toBe(10);
      expect(d.params.intervalMs).toBe(1000);
      expect('seed' in d.params).toBe(false);
    });

    it('transform 默认 operation/pattern/template', () => {
      const d = __test.getNodeDefaults('transform');
      expect(d.title).toBe('数据变换');
      expect(d.params.operation).toBe('uppercase');
      expect(d.params.pattern).toBe('');
      expect(d.params.template).toBe('');
    });

    it('report 默认 title', () => {
      const d = __test.getNodeDefaults('report');
      expect(d.title).toBe('报告生成');
      expect(d.params.title).toBe('分析报告');
    });

    it('export-ppt 默认 title', () => {
      const d = __test.getNodeDefaults('export-ppt');
      expect(d.title).toBe('PPT 导出');
      expect(d.params.title).toBe('工作流报告');
    });

    it('output / 3d-viewer 只有尺寸（执行器不读 params）', () => {
      expect(__test.getNodeDefaults('output').title).toBe('结果输出');
      expect(__test.getNodeDefaults('output').params).toEqual({
        width: 325,
        height: 325,
      });
      expect(__test.getNodeDefaults('3d-viewer').title).toBe('3D 视图');
      expect(__test.getNodeDefaults('3d-viewer').params).toEqual({
        width: 325,
        height: 325,
      });
    });
  });

  describe('getNodeDefaults 27 种类型全覆盖', () => {
    // 与 packages/workflow-core/src/types/index.ts 的 NodeType 保持一致
    const ALL_TYPES: WorkflowNode['type'][] = [
      'data', 'transform', 'output',
      'text', 'image', 'file', 'map-data', 'sensor', 'template',
      'filter', 'aggregate', 'spatial', 'convert', 'statistics', 'merge',
      'text-gen', 'image-ai', 'spatial-ai', 'predict',
      'export-file', 'export-ppt', 'export-json', 'report',
      'map', 'chart', 'table', '3d-viewer',
    ];

    it('恰好 27 种类型', () => {
      expect(ALL_TYPES).toHaveLength(27);
    });

    it('每种类型都返回中文 title + 325 尺寸', () => {
      for (const t of ALL_TYPES) {
        const d = __test.getNodeDefaults(t);
        // title 不得是英文 type 名（即不得落到 default 分支）
        expect(d.title).not.toBe(t);
        expect(d.title).toMatch(/[\u4e00-\u9fa5]/);
        expect(d.params.width).toBe(325);
        expect(d.params.height).toBe(325);
      }
    });
  });
});
