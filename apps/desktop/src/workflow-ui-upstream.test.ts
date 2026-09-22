/**
 * workflow-ui upstream-context 工具函数测试
 *
 * collectUpstreamContext / contextToPrompt 是 AI 节点 prompt 拼接的核心，
 * 多分支（10+ 种 NodeType × 资源收集逻辑），必须独立可测。
 */
import { describe, it, expect } from 'vitest';
import type { WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';
import {
  collectUpstreamContext,
  contextToPrompt,
  EMPTY_UPSTREAM_CONTEXT,
} from '@tongqu/workflow-ui';

function makeNode(overrides: Partial<WorkflowNode> = {}): WorkflowNode {
  return {
    id: overrides.id ?? 'n1',
    type: overrides.type ?? 'text',
    title: overrides.title ?? '测试节点',
    params: overrides.params ?? {},
    position: { x: 0, y: 0 },
  };
}

function makeGraph(nodes: WorkflowNode[], edges: Array<{ source: string; target: string }> = []): WorkflowGraph {
  return {
    id: 'g1',
    name: '',
    nodes,
    edges: edges.map((e, i) => ({ id: `e${i}`, source: e.source, target: e.target })),
  };
}

/* ------------------------------------------------------------------ */
/*  collectUpstreamContext                                            */
/* ------------------------------------------------------------------ */
describe('collectUpstreamContext', () => {
  it('空 graph → 返回 EMPTY_UPSTREAM_CONTEXT', () => {
    const ctx = collectUpstreamContext(makeGraph([]), 'n1');
    expect(ctx).toEqual({
      images: [], texts: [], files: [], data: [], mapLayers: [],
    });
  });

  it('节点无上游 → 返回空上下文', () => {
    const node = makeNode({ id: 'n1' });
    const ctx = collectUpstreamContext(makeGraph([node]), 'n1');
    expect(ctx).toEqual({
      images: [], texts: [], files: [], data: [], mapLayers: [],
    });
  });

  it('上游 image 节点有 src → 收集到 images', () => {
    const upstream = makeNode({
      id: 'up',
      type: 'image',
      params: { src: 'data:image/png;base64,AAA' },
    });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx.images).toEqual([
      { nodeId: 'up', title: upstream.title, src: 'data:image/png;base64,AAA' },
    ]);
  });

  it('上游 image-ai 节点 → 也收集到 images', () => {
    const upstream = makeNode({
      id: 'up',
      type: 'image-ai',
      params: { src: 'http://example.com/x.png' },
    });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx.images).toHaveLength(1);
  });

  it('上游 image 节点无 src → 不收集', () => {
    const upstream = makeNode({ id: 'up', type: 'image', params: {} });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx.images).toEqual([]);
  });

  it('上游 text 节点有 content → 收集到 texts', () => {
    const upstream = makeNode({
      id: 'up',
      type: 'text',
      params: { content: 'hello world' },
    });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx.texts).toEqual([
      { nodeId: 'up', title: upstream.title, content: 'hello world' },
    ]);
  });

  it('上游 text-gen / data 节点 → 也收集到 texts', () => {
    const t1 = makeNode({ id: 't1', type: 'text-gen', params: { content: 'AI 生成的文本' } });
    const t2 = makeNode({ id: 't2', type: 'data', params: { content: '数据' } });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([t1, t2, target], [
      { source: 't1', target: 'n1' },
      { source: 't2', target: 'n1' },
    ]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx.texts).toHaveLength(2);
    expect(ctx.texts.map((t) => t.content)).toEqual(['AI 生成的文本', '数据']);
  });

  it('上游 file 节点有 name → 收集到 files（含 mimeType）', () => {
    const upstream = makeNode({
      id: 'up',
      type: 'file',
      params: { name: 'data.csv', mimeType: 'text/csv' },
    });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx.files).toEqual([
      { nodeId: 'up', title: upstream.title, name: 'data.csv', mimeType: 'text/csv' },
    ]);
  });

  it('上游 file 节点无 mimeType → 默认空字符串', () => {
    const upstream = makeNode({
      id: 'up',
      type: 'file',
      params: { name: 'doc.pdf' },
    });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx.files[0]?.mimeType).toBe('');
  });

  it('上游 map / map-data 节点 → 收集到 mapLayers', () => {
    const upstream = makeNode({
      id: 'up',
      type: 'map-data',
      params: { layers: [{ name: 'L1' }, { name: 'L2' }] },
    });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx.mapLayers).toEqual([
      { nodeId: 'up', title: upstream.title, layers: [{ name: 'L1' }, { name: 'L2' }] },
    ]);
  });

  it('上游 map 节点 layers 不是数组 → 不收集', () => {
    const upstream = makeNode({
      id: 'up',
      type: 'map',
      params: { layers: 'not-an-array' },
    });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx.mapLayers).toEqual([]);
  });

  it('上游数据节点（filter / aggregate / statistics 等）有 content → 收集到 data', () => {
    const types = ['filter', 'aggregate', 'convert', 'statistics', 'merge', 'spatial', 'sensor', 'predict'] as const;
    for (const type of types) {
      const upstream = makeNode({
        id: 'up',
        type,
        params: { content: { result: 42 } },
      });
      const target = makeNode({ id: 'n1' });
      const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
      const ctx = collectUpstreamContext(graph, 'n1');
      expect(ctx.data).toEqual([
        { nodeId: 'up', title: upstream.title, value: { result: 42 } },
      ]);
    }
  });

  it('上游未知类型节点 → 不收集', () => {
    const upstream = makeNode({
      id: 'up',
      type: 'unknown_type' as unknown as WorkflowNode['type'],
      params: { content: 'anything' },
    });
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([upstream, target], [{ source: 'up', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx).toEqual({
      images: [], texts: [], files: [], data: [], mapLayers: [],
    });
  });

  it('多个上游混合 → 分类收集', () => {
    const nodes = [
      makeNode({ id: 'i1', type: 'image', params: { src: 'http://a.png' } }),
      makeNode({ id: 't1', type: 'text', params: { content: 'ctx' } }),
      makeNode({ id: 'f1', type: 'file', params: { name: 'data.csv' } }),
      makeNode({ id: 'm1', type: 'map-data', params: { layers: [] } }),
      makeNode({ id: 'd1', type: 'statistics', params: { content: { avg: 5 } } }),
      makeNode({ id: 'n1' }),
    ];
    const edges = ['i1', 't1', 'f1', 'm1', 'd1'].map((s) => ({ source: s, target: 'n1' }));
    const ctx = collectUpstreamContext(makeGraph(nodes, edges), 'n1');
    expect(ctx.images).toHaveLength(1);
    expect(ctx.texts).toHaveLength(1);
    expect(ctx.files).toHaveLength(1);
    expect(ctx.mapLayers).toHaveLength(1);
    expect(ctx.data).toHaveLength(1);
  });

  it('边指向已删除节点 → 静默跳过', () => {
    const target = makeNode({ id: 'n1' });
    const graph = makeGraph([target], [{ source: 'ghost', target: 'n1' }]);
    const ctx = collectUpstreamContext(graph, 'n1');
    expect(ctx).toEqual(EMPTY_UPSTREAM_CONTEXT);
  });
});

/* ------------------------------------------------------------------ */
/*  contextToPrompt                                                   */
/* ------------------------------------------------------------------ */
describe('contextToPrompt', () => {
  it('空上下文 → 返回空字符串', () => {
    expect(contextToPrompt(EMPTY_UPSTREAM_CONTEXT)).toBe('');
  });

  it('只含 texts → 输出"上游文本输入"', () => {
    const ctx = {
      ...EMPTY_UPSTREAM_CONTEXT,
      texts: [{ nodeId: 'n1', title: 'A', content: 'hello' }],
    };
    expect(contextToPrompt(ctx)).toContain('上游文本输入');
    expect(contextToPrompt(ctx)).toContain('- [A] hello');
  });

  it('只含 data → 输出"上游数据输入"（JSON 序列化）', () => {
    const ctx = {
      ...EMPTY_UPSTREAM_CONTEXT,
      data: [{ nodeId: 'n1', title: 'D', value: { x: 1 } }],
    };
    expect(contextToPrompt(ctx)).toContain('上游数据输入');
    expect(contextToPrompt(ctx)).toContain('- [D] {"x":1}');
  });

  it('只含 files → 输出"上游文件输入"', () => {
    const ctx = {
      ...EMPTY_UPSTREAM_CONTEXT,
      files: [{ nodeId: 'n1', title: 'F', name: 'data.csv', mimeType: 'text/csv' }],
    };
    expect(contextToPrompt(ctx)).toContain('上游文件输入');
    expect(contextToPrompt(ctx)).toContain('- [F] data.csv (text/csv)');
  });

  it('只含 images → 输出"上游图片输入"', () => {
    const ctx = {
      ...EMPTY_UPSTREAM_CONTEXT,
      images: [{ nodeId: 'n1', title: 'I1', src: 'http://a.png' }],
    };
    expect(contextToPrompt(ctx)).toContain('上游图片输入');
    expect(contextToPrompt(ctx)).toContain('[I1]');
  });

  it('只含 mapLayers → 输出"上游地图输入" + 图层数', () => {
    const ctx = {
      ...EMPTY_UPSTREAM_CONTEXT,
      mapLayers: [{ nodeId: 'n1', title: 'M', layers: [{}, {}, {}] }],
    };
    expect(contextToPrompt(ctx)).toContain('上游地图输入');
    expect(contextToPrompt(ctx)).toContain('[M] 3 个图层');
  });

  it('混合输入 → 按顺序输出多段（用 \\n 分隔）', () => {
    const ctx = {
      images: [{ nodeId: 'i1', title: 'I', src: 'a' }],
      texts: [{ nodeId: 't1', title: 'T', content: 'text' }],
      files: [{ nodeId: 'f1', title: 'F', name: 'x', mimeType: 'y' }],
      data: [{ nodeId: 'd1', title: 'D', value: 42 }],
      mapLayers: [{ nodeId: 'm1', title: 'M', layers: [] }],
    };
    const result = contextToPrompt(ctx);
    expect(result).toContain('上游文本输入');
    expect(result).toContain('上游数据输入');
    expect(result).toContain('上游文件输入');
    expect(result).toContain('上游图片输入');
    expect(result).toContain('上游地图输入');
  });

  it('多图 → 用"、"分隔', () => {
    const ctx = {
      ...EMPTY_UPSTREAM_CONTEXT,
      images: [
        { nodeId: 'i1', title: 'A', src: 'a' },
        { nodeId: 'i2', title: 'B', src: 'b' },
      ],
    };
    expect(contextToPrompt(ctx)).toContain('[A]、[B]');
  });
});

/* ------------------------------------------------------------------ */
/*  EMPTY_UPSTREAM_CONTEXT                                            */
/* ------------------------------------------------------------------ */
describe('EMPTY_UPSTREAM_CONTEXT', () => {
  it('所有字段都是空数组', () => {
    expect(EMPTY_UPSTREAM_CONTEXT).toEqual({
      images: [],
      texts: [],
      files: [],
      data: [],
      mapLayers: [],
    });
  });
});