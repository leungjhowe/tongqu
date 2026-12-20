import { describe, it, expect, vi } from 'vitest';
import {
  executeImageAiNode,
  executeSpatialAiNode,
  executeOutputNode,
  executeViewNode,
  executeMapNode,
  executeFileNode,
  executeDataNode,
  executeExportFileNode,
} from '@tongqu/workflow-core';
import type { WorkflowNode } from '@tongqu/workflow-core';

function makeNode(overrides: Partial<WorkflowNode>): WorkflowNode {
  return {
    id: 'n1',
    type: 'data',
    title: '测试节点',
    params: {},
    position: { x: 0, y: 0 },
    ...overrides,
  };
}

describe('executeImageAiNode', () => {
  it('未注入图片生成能力 → 抛错（明确说明怎么配）', async () => {
    // ★ 这个断言从「暂未实现」改成了「需要图片生成能力」——
    // image-ai 已经真正接上 ai-core 的 generateImage 了（见 image-ai-node.test.ts）。
    // 完整行为覆盖在 apps/desktop/src/image-ai-node.test.ts。
    const node = makeNode({ type: 'image-ai' });
    await expect(executeImageAiNode(node, {})).rejects.toThrow(
      /image-ai.*图片生成能力/,
    );
  });
});

describe('executeSpatialAiNode', () => {
  it('未注入 LLM → 抛错（明确说明）', async () => {
    // ★ 同上：spatial-ai 已经实现（LLM 翻译 + 本地计算），
    // 完整行为覆盖在 apps/desktop/src/spatial-ai-node.test.ts。
    const node = makeNode({ type: 'spatial-ai', title: '空间 AI' });
    await expect(executeSpatialAiNode(node, {})).rejects.toThrow(
      /spatial-ai.*LLM/,
    );
  });
});

describe('executeOutputNode', () => {
  it('包装节点元数据 + 时间戳', async () => {
    const node = makeNode({ type: 'output', title: '输出节点' });
    const result = await executeOutputNode(node, { input: 'result data' });
    expect(result).toMatchObject({
      nodeId: 'n1',
      title: '输出节点',
      result: 'result data',
    });
    expect(typeof (result as { timestamp: number }).timestamp).toBe('number');
  });

  it('无 input → result=null', async () => {
    const node = makeNode({ type: 'output' });
    const result = await executeOutputNode(node, {});
    expect((result as { result: unknown }).result).toBeNull();
  });
});

describe('executeViewNode', () => {
  it('chart 节点 → {type:"view", viewType:"chart", data:...}', async () => {
    const node = makeNode({ type: 'chart' });
    const result = await executeViewNode(node, { input: [1, 2, 3] });
    expect(result).toEqual({ type: 'view', viewType: 'chart', data: [1, 2, 3] });
  });

  it('table 节点 → viewType=table', async () => {
    const node = makeNode({ type: 'table' });
    const result = await executeViewNode(node, { input: { rows: 5 } });
    expect(result.viewType).toBe('table');
  });

  it('3d-viewer 节点 → viewType=3d-viewer', async () => {
    const node = makeNode({ type: '3d-viewer' });
    const result = await executeViewNode(node, {});
    expect(result.viewType).toBe('3d-viewer');
    expect(result.data).toBeNull();
  });
});

describe('executeMapNode', () => {
  it('无 params → 默认北京坐标 + zoom 10', async () => {
    const node = makeNode({ type: 'map' });
    const result = await executeMapNode(node, {});
    expect(result).toEqual({
      layers: [],
      center: [116.4, 39.9],
      zoom: 10,
    });
  });

  it('有 params → 透传 layers/center/zoom', async () => {
    const node = makeNode({
      type: 'map-data',
      params: {
        layers: [{ id: 'l1', kind: 'flow', name: '路网', visible: true, source: 'geojson' }],
        center: [113.74, 22.81],
        zoom: 14,
      },
    });
    const result = await executeMapNode(node, {});
    expect(result?.center).toEqual([113.74, 22.81]);
    expect(result?.zoom).toBe(14);
    expect(result?.layers).toHaveLength(1);
  });
});

describe('executeFileNode', () => {
  it('有 name/size/mimeType → 构造 FileNodeOutput', async () => {
    const node = makeNode({
      type: 'file',
      params: { name: 'a.png', size: 1024, mimeType: 'image/png' },
    });
    const result = await executeFileNode(node, {});
    expect(result).toEqual({
      name: 'a.png',
      size: 1024,
      mimeType: 'image/png',
    });
  });

  it('无 name → 尝试从上游取', async () => {
    const node = makeNode({ type: 'file' });
    const upstream = { name: 'up.png', size: 500, mimeType: 'image/png' };
    const result = await executeFileNode(node, { input: upstream });
    expect(result).toEqual(upstream);
  });

  it('无 name + 无上游 → 返回 null', async () => {
    const node = makeNode({ type: 'file' });
    expect(await executeFileNode(node, {})).toBeNull();
  });

  it('size 缺失 → 默认 0；mimeType 缺失 → 默认 octet-stream', async () => {
    const node = makeNode({ type: 'file', params: { name: 'x.bin' } });
    const result = await executeFileNode(node, {});
    expect(result).toEqual({
      name: 'x.bin',
      size: 0,
      mimeType: 'application/octet-stream',
    });
  });
});

describe('executeDataNode', () => {
  it('有 params.content → 返回 content', async () => {
    const node = makeNode({ type: 'data', params: { content: 'A' } });
    expect(await executeDataNode(node, {})).toBe('A');
  });

  it('params.content=null → 透传 input', async () => {
    const node = makeNode({ type: 'data', params: { content: null } });
    expect(await executeDataNode(node, { input: 'from upstream' })).toBe(
      'from upstream',
    );
  });

  it('无 content + 有上游 → 透传 input', async () => {
    const node = makeNode({ type: 'data' });
    expect(await executeDataNode(node, { input: 'X' })).toBe('X');
  });

  it('无 content + 无上游 → 返回 null', async () => {
    const node = makeNode({ type: 'data' });
    expect(await executeDataNode(node, {})).toBeNull();
  });
});

describe('executeExportFileNode', () => {
  /** 拦截 <a>.click() 的辅助 */
  function spyClick() {
    const clickSpy = vi.fn();
    const orig = document.createElement;
    // 直接重写 createElement，不递归调用 orig
    document.createElement = function (tag: string) {
      const el = orig.call(document, tag);
      if (tag.toLowerCase() === 'a') (el as HTMLAnchorElement).click = clickSpy;
      return el;
    };
    return {
      clickSpy,
      restore: () => {
        document.createElement = orig;
      },
    };
  }

  it('json 格式 + 数组 → JSON.stringify + 触发 download', async () => {
    const { clickSpy, restore } = spyClick();
    try {
      const node = makeNode({
        type: 'export-json',
        params: { format: 'json', fileName: 'data' },
      });
      const result = await executeExportFileNode(node, { input: { a: 1 } });
      expect(result).toEqual({ fileName: 'data.json', size: expect.any(Number) });
      expect(clickSpy).toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it('csv 格式 + 对象数组 → CSV 内容', async () => {
    const { clickSpy, restore } = spyClick();
    try {
      const node = makeNode({
        type: 'export-file',
        params: { format: 'csv', fileName: 'rows' },
      });
      const result = await executeExportFileNode(node, {
        input: [
          { name: 'A', age: 10 },
          { name: 'B', age: 20 },
        ],
      });
      expect(result).toEqual({ fileName: 'rows.csv', size: expect.any(Number) });
      expect(clickSpy).toHaveBeenCalled();
      const size = (result as { size: number }).size;
      expect(size).toBeGreaterThan(0);
    } finally {
      restore();
    }
  });

  it('input 为 null/undefined → 返回 null 不触发下载', async () => {
    const { clickSpy, restore } = spyClick();
    try {
      const node = makeNode({
        type: 'export-file',
        params: { format: 'json', fileName: 'data' },
      });
      expect(await executeExportFileNode(node, { input: null })).toBeNull();
      expect(await executeExportFileNode(node, { input: undefined })).toBeNull();
      expect(clickSpy).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it('未知 format → fallback text/plain', async () => {
    const { clickSpy, restore } = spyClick();
    try {
      const node = makeNode({
        type: 'export-file',
        params: { format: 'xml', fileName: 'doc' },
      });
      const result = await executeExportFileNode(node, { input: 42 });
      expect(result).toEqual({ fileName: 'doc.xml', size: expect.any(Number) });
      expect(clickSpy).toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it('空数组 + csv → 空内容（size=0）', async () => {
    const { clickSpy, restore } = spyClick();
    try {
      const node = makeNode({
        type: 'export-file',
        params: { format: 'csv', fileName: 'empty' },
      });
      const result = await executeExportFileNode(node, { input: [] });
      expect(result).toEqual({ fileName: 'empty.csv', size: 0 });
      expect(clickSpy).toHaveBeenCalled();
    } finally {
      restore();
    }
  });
});