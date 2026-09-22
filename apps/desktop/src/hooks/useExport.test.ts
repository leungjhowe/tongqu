import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  exportWorkflowJson,
  exportWorkflowPng,
  exportWorkflowPdf,
  exportWorkflowPpt,
} from '@tongqu/export-core';
import { renderThumbnailToDataUrl } from '@tongqu/workflow-ui';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import type { ExportFormat } from '@tongqu/export-core';
import { useExport } from './useExport';

// 模拟 export-core 4 个导出函数 + workflow-ui 缩略图渲染
vi.mock('@tongqu/export-core', () => ({
  exportWorkflowJson: vi.fn(),
  exportWorkflowPng: vi.fn(),
  exportWorkflowPdf: vi.fn(),
  exportWorkflowPpt: vi.fn(),
}));

vi.mock('@tongqu/workflow-ui', () => ({
  renderThumbnailToDataUrl: vi.fn(),
}));

/** 构造最小 WorkflowGraph — 实际导出逻辑都是 mock，不关心节点细节 */
function makeGraph(name = '测试图'): WorkflowGraph {
  return {
    id: 'g1',
    name,
    nodes: [
      {
        id: 'n1',
        type: 'text',
        title: '节点',
        params: {},
        position: { x: 0, y: 0 },
      },
    ],
    edges: [],
  };
}

describe('useExport', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 默认所有导出都成功
    vi.mocked(exportWorkflowJson).mockResolvedValue({ success: true });
    vi.mocked(exportWorkflowPng).mockResolvedValue({ success: true });
    vi.mocked(exportWorkflowPdf).mockResolvedValue({ success: true });
    vi.mocked(exportWorkflowPpt).mockResolvedValue({ success: true });
    vi.mocked(renderThumbnailToDataUrl).mockReturnValue('data:image/png;base64,FAKE');
  });

  it('json 格式 → 调用 exportWorkflowJson', async () => {
    const graph = makeGraph('订单图');
    const { result } = renderHook(() => useExport({ graph }));

    await act(async () => {
      await result.current.handleExport('json');
    });

    expect(exportWorkflowJson).toHaveBeenCalledTimes(1);
    expect(exportWorkflowJson).toHaveBeenCalledWith(graph, '订单图');
    expect(exportWorkflowPng).not.toHaveBeenCalled();
    expect(exportWorkflowPdf).not.toHaveBeenCalled();
    expect(exportWorkflowPpt).not.toHaveBeenCalled();
  });

  it('png 格式 → 渲染缩略图 + 调用 exportWorkflowPng', async () => {
    const graph = makeGraph();
    const { result } = renderHook(() => useExport({ graph }));

    await act(async () => {
      await result.current.handleExport('png');
    });

    expect(renderThumbnailToDataUrl).toHaveBeenCalledWith(graph, 1280, 800);
    expect(exportWorkflowPng).toHaveBeenCalledWith(
      'data:image/png;base64,FAKE',
      expect.stringMatching(/.+/),
    );
  });

  it('pdf 格式 → 复用缩略图 + 调用 exportWorkflowPdf', async () => {
    const graph = makeGraph();
    const { result } = renderHook(() => useExport({ graph }));

    await act(async () => {
      await result.current.handleExport('pdf');
    });

    expect(renderThumbnailToDataUrl).toHaveBeenCalledTimes(1);
    expect(exportWorkflowPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        graph,
        format: 'pdf',
        fileName: expect.any(String),
        pngDataUrl: 'data:image/png;base64,FAKE',
      }),
    );
    expect(exportWorkflowPpt).not.toHaveBeenCalled();
  });

  it('ppt 格式 → 调用 exportWorkflowPpt（format=ppt）', async () => {
    const graph = makeGraph();
    const { result } = renderHook(() => useExport({ graph }));

    await act(async () => {
      await result.current.handleExport('ppt');
    });

    expect(exportWorkflowPpt).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'ppt' }),
    );
    expect(exportWorkflowPdf).not.toHaveBeenCalled();
  });

  it('both 格式 → json + png 同时导出', async () => {
    const graph = makeGraph();
    const { result } = renderHook(() => useExport({ graph }));

    await act(async () => {
      await result.current.handleExport('both');
    });

    expect(exportWorkflowJson).toHaveBeenCalledTimes(1);
    expect(exportWorkflowPng).toHaveBeenCalledTimes(1);
    expect(exportWorkflowPdf).not.toHaveBeenCalled();
    expect(exportWorkflowPpt).not.toHaveBeenCalled();
  });

  it('缩略图渲染失败（png 格式） → 跳过 exportWorkflowPng + warn', async () => {
    vi.mocked(renderThumbnailToDataUrl).mockReturnValueOnce(null);
    const { result } = renderHook(() => useExport({ graph: makeGraph() }));

    await act(async () => {
      await result.current.handleExport('png');
    });

    expect(exportWorkflowPng).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith('[export] PNG 渲染失败');
  });

  it('ExportResult.success=false → console.warn 携带 error', async () => {
    vi.mocked(exportWorkflowJson).mockResolvedValueOnce({
      success: false,
      error: '磁盘写满',
    });
    const { result } = renderHook(() => useExport({ graph: makeGraph() }));

    await act(async () => {
      await result.current.handleExport('json');
    });

    expect(warnSpy).toHaveBeenCalledWith('[export] JSON 导出失败:', '磁盘写满');
  });

  it('导出函数抛异常 → console.warn [export] 导出异常', async () => {
    vi.mocked(exportWorkflowJson).mockRejectedValueOnce(new Error('网络爆炸'));
    const { result } = renderHook(() => useExport({ graph: makeGraph() }));

    await act(async () => {
      await result.current.handleExport('json');
    });

    expect(warnSpy).toHaveBeenCalledWith('[export] 导出异常:', expect.any(Error));
  });

  it('PNG 导出失败 → console.warn [export] PNG 导出失败', async () => {
    vi.mocked(exportWorkflowPng).mockResolvedValueOnce({
      success: false,
      error: 'PNG 编码错误',
    });
    const { result } = renderHook(() => useExport({ graph: makeGraph() }));

    await act(async () => {
      await result.current.handleExport('png');
    });

    expect(warnSpy).toHaveBeenCalledWith('[export] PNG 导出失败:', 'PNG 编码错误');
  });

  it('PDF 导出失败 → console.warn [export] PDF 导出失败', async () => {
    vi.mocked(exportWorkflowPdf).mockResolvedValueOnce({
      success: false,
      error: 'PDF 写入错误',
    });
    const { result } = renderHook(() => useExport({ graph: makeGraph() }));

    await act(async () => {
      await result.current.handleExport('pdf');
    });

    expect(warnSpy).toHaveBeenCalledWith('[export] PDF 导出失败:', 'PDF 写入错误');
  });

  it('PPT 导出失败 → console.warn [export] PPT 导出失败', async () => {
    vi.mocked(exportWorkflowPpt).mockResolvedValueOnce({
      success: false,
      error: 'PPT 写入错误',
    });
    const { result } = renderHook(() => useExport({ graph: makeGraph() }));

    await act(async () => {
      await result.current.handleExport('ppt');
    });

    expect(warnSpy).toHaveBeenCalledWith('[export] PPT 导出失败:', 'PPT 写入错误');
  });

  it('fileName prop 优先于 graph.name', async () => {
    const graph = makeGraph('图名');
    const { result } = renderHook(() =>
      useExport({ graph, fileName: '自定义前缀' }),
    );

    await act(async () => {
      await result.current.handleExport('json');
    });

    expect(exportWorkflowJson).toHaveBeenCalledWith(graph, '自定义前缀');
  });

  it('graph 无 name + 无 fileName → 默认 workflow', async () => {
    const graph: WorkflowGraph = { ...makeGraph(''), name: '' };
    const { result } = renderHook(() => useExport({ graph }));

    await act(async () => {
      await result.current.handleExport('json');
    });

    expect(exportWorkflowJson).toHaveBeenCalledWith(graph, 'workflow');
  });

  it('pngSize 自定义尺寸', async () => {
    const graph = makeGraph();
    const { result } = renderHook(() =>
      useExport({ graph, pngSize: { width: 640, height: 480 } }),
    );

    await act(async () => {
      await result.current.handleExport('png');
    });

    expect(renderThumbnailToDataUrl).toHaveBeenCalledWith(graph, 640, 480);
  });

  it('pdf/ppt 缩略图为 null → 仍调用导出（pngDataUrl: undefined）', async () => {
    vi.mocked(renderThumbnailToDataUrl).mockReturnValueOnce(null);
    const { result } = renderHook(() => useExport({ graph: makeGraph() }));

    await act(async () => {
      await result.current.handleExport('pdf');
    });

    expect(exportWorkflowPdf).toHaveBeenCalledWith(
      expect.objectContaining({ pngDataUrl: undefined }),
    );
    expect(warnSpy).not.toHaveBeenCalledWith('[export] PNG 渲染失败');
  });
});

describe('useExport - 导出依赖', () => {
  it.each<ExportFormat>(['json', 'png', 'pdf', 'ppt'])(
    '%s 格式不会调用其他格式的导出函数',
    async (format) => {
      const { result } = renderHook(() =>
        useExport({ graph: makeGraph() }),
      );

      await act(async () => {
        await result.current.handleExport(format);
      });

      // 只调用了对应的导出函数
      const calls = {
        json: vi.mocked(exportWorkflowJson).mock.calls.length,
        png: vi.mocked(exportWorkflowPng).mock.calls.length,
        pdf: vi.mocked(exportWorkflowPdf).mock.calls.length,
        ppt: vi.mocked(exportWorkflowPpt).mock.calls.length,
      };
      const total = calls.json + calls.png + calls.pdf + calls.ppt;
      expect(total).toBeGreaterThanOrEqual(1);
      // 其他格式不应被调用
      if (format !== 'json') expect(calls.json).toBe(0);
      if (format !== 'png') expect(calls.png).toBe(0);
      if (format !== 'pdf') expect(calls.pdf).toBe(0);
      if (format !== 'ppt') expect(calls.ppt).toBe(0);
    },
  );
});