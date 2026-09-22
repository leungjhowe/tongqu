import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import { useWorkflowPersistence } from './useWorkflowPersistence';

// Mock data-core — 避免拉 IndexedDB
vi.mock('@tongqu/data-core', () => ({
  saveProjectGraph: vi.fn().mockResolvedValue(undefined),
  saveProjectThumbnail: vi.fn().mockResolvedValue(undefined),
}));

// Mock workflow-ui 的 renderThumbnailToDataUrl — 避免拉 ReactFlow 渲染
vi.mock('@tongqu/workflow-ui', () => ({
  renderThumbnailToDataUrl: vi.fn(() => 'data:image/png;base64,MOCK_THUMB'),
}));

import { saveProjectGraph, saveProjectThumbnail } from '@tongqu/data-core';
import { renderThumbnailToDataUrl } from '@tongqu/workflow-ui';

const emptyGraph: WorkflowGraph = { id: 'g1', name: '', nodes: [], edges: [] };
const graphWith1Node: WorkflowGraph = {
  id: 'g1',
  name: 'test',
  nodes: [{ id: 'n1', type: 'data', position: { x: 0, y: 0 }, params: {}, title: 'n1' }],
  edges: [],
};

const PROJECT_ID = 'project-abc';

interface SetupOptions {
  projectId?: string; // 传 undefined 或 不传 表示用 PROJECT_ID；传 null 表示 undefined
  initialGraph?: WorkflowGraph;
  /** true 时 projectId = undefined（用于测试 no-op 场景） */
  noProjectId?: boolean;
}

function setup(opts?: SetupOptions) {
  // 没传或 projectId 未指定 → 用 PROJECT_ID
  // 传 noProjectId=true → 用 undefined（测试 guard）
  const projectId = opts?.noProjectId ? undefined : (opts?.projectId ?? PROJECT_ID);
  const initialGraph = opts?.initialGraph ?? emptyGraph;
  const graphRef = { current: initialGraph } as MutableRefObject<WorkflowGraph>;
  const { result } = renderHook(() =>
    useWorkflowPersistence({ projectId, graphRef }),
  );
  return { graphRef, result };
}

describe('useWorkflowPersistence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(saveProjectGraph).mockClear();
    vi.mocked(saveProjectThumbnail).mockClear();
    vi.mocked(renderThumbnailToDataUrl).mockClear();
  });
  afterEach(() => {
    // 确保跨 test 不残留挂起的 setTimeout
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('projectId 为 undefined 时 persistGraph 是 no-op', async () => {
    const { result } = setup({ noProjectId: true, initialGraph: graphWith1Node });
    act(() => {
      result.current.persistGraph(graphWith1Node);
    });
    vi.advanceTimersByTime(2000);
    expect(saveProjectGraph).not.toHaveBeenCalled();
  });

  it('persistGraph 防抖写入数据库', async () => {
    const { graphRef, result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      graphRef.current = graphWith1Node; // 模拟 updateGraph
      result.current.persistGraph(graphWith1Node);
    });
    // 防抖 1500ms 内不写
    vi.advanceTimersByTime(1000);
    expect(saveProjectGraph).not.toHaveBeenCalled();
    // 过 1500ms 触发
    vi.advanceTimersByTime(600);
    expect(saveProjectGraph).toHaveBeenCalledTimes(1);
    expect(saveProjectGraph).toHaveBeenCalledWith(PROJECT_ID, expect.stringContaining('n1'));
  });

  it('连续多次 persistGraph 只写一次（防抖合并）', async () => {
    const { graphRef, result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      graphRef.current = graphWith1Node;
      result.current.persistGraph(graphWith1Node);
      result.current.persistGraph(graphWith1Node);
      result.current.persistGraph(graphWith1Node);
    });
    vi.advanceTimersByTime(2000);
    expect(saveProjectGraph).toHaveBeenCalledTimes(1);
  });

  it('markSaved 后相同 graph 不触发保存', async () => {
    const { graphRef, result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      result.current.markSaved(graphWith1Node);
    });
    act(() => {
      graphRef.current = graphWith1Node;
      result.current.persistGraph(graphWith1Node);
    });
    vi.advanceTimersByTime(2000);
    expect(saveProjectGraph).not.toHaveBeenCalled();
  });

  it('不同 graph 会触发保存', async () => {
    const { graphRef, result } = setup({ initialGraph: emptyGraph });
    act(() => {
      result.current.markSaved(emptyGraph);
    });
    act(() => {
      graphRef.current = graphWith1Node;
      result.current.persistGraph(graphWith1Node);
    });
    vi.advanceTimersByTime(2000);
    expect(saveProjectGraph).toHaveBeenCalledTimes(1);
  });

  it('scheduleThumbnail 防抖生成缩略图', async () => {
    const { result } = setup();
    act(() => {
      result.current.scheduleThumbnail(graphWith1Node);
    });
    vi.advanceTimersByTime(2000);
    expect(renderThumbnailToDataUrl).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(renderThumbnailToDataUrl).toHaveBeenCalledTimes(1);
    expect(saveProjectThumbnail).toHaveBeenCalledTimes(1);
    expect(saveProjectThumbnail).toHaveBeenCalledWith(PROJECT_ID, 'data:image/png;base64,MOCK_THUMB');
  });

  it('相同缩略图不重复写入', async () => {
    const { result } = setup();
    act(() => {
      result.current.scheduleThumbnail(graphWith1Node);
    });
    vi.advanceTimersByTime(2600);
    expect(saveProjectThumbnail).toHaveBeenCalledTimes(1);

    // 第二次：renderThumbnailToDataUrl 返回相同 dataUrl，应被去重
    act(() => {
      result.current.scheduleThumbnail(graphWith1Node);
    });
    vi.advanceTimersByTime(2600);
    expect(saveProjectThumbnail).toHaveBeenCalledTimes(1);
  });

  it('renderThumbnailToDataUrl 返回 null 时跳过', async () => {
    vi.mocked(renderThumbnailToDataUrl).mockReturnValueOnce(null);
    const { result } = setup();
    act(() => {
      result.current.scheduleThumbnail(graphWith1Node);
    });
    vi.advanceTimersByTime(2600);
    expect(saveProjectThumbnail).not.toHaveBeenCalled();
  });

  it('卸载时 flush 待保存数据', async () => {
    const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
    const { result, unmount } = renderHook(() =>
      useWorkflowPersistence({ projectId: PROJECT_ID, graphRef }),
    );
    graphRef.current = graphWith1Node;
    act(() => {
      result.current.persistGraph(graphWith1Node);
    });
    // 在防抖触发之前卸载
    vi.advanceTimersByTime(500);
    expect(saveProjectGraph).not.toHaveBeenCalled();
    unmount();
    // 卸载立刻 flush（不走 timer）
    expect(saveProjectGraph).toHaveBeenCalledTimes(1);
  });

  it('markSaved 后卸载时也不重写', async () => {
    const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
    const { result, unmount } = renderHook(() =>
      useWorkflowPersistence({ projectId: PROJECT_ID, graphRef }),
    );
    graphRef.current = graphWith1Node;
    act(() => {
      result.current.markSaved(graphWith1Node);
    });
    act(() => {
      result.current.persistGraph(graphWith1Node);
    });
    vi.advanceTimersByTime(500);
    unmount();
    expect(saveProjectGraph).not.toHaveBeenCalled();
  });

  it('saveProjectGraph 抛错时静默 warn（不阻塞后续写入）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(saveProjectGraph).mockRejectedValueOnce(new Error('DB write failed'));
    const { graphRef, result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      graphRef.current = graphWith1Node;
      result.current.persistGraph(graphWith1Node);
    });
    vi.advanceTimersByTime(1600);
    // 让 promise 解析 + 触发 catch
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        '[workspace] 保存图失败:',
        expect.any(Error),
      );
    });
    warn.mockRestore();
  });

  it('saveProjectThumbnail 抛错时静默 warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(saveProjectThumbnail).mockRejectedValueOnce(new Error('Thumbnail write failed'));
    const { result } = setup();
    act(() => {
      result.current.scheduleThumbnail(graphWith1Node);
    });
    vi.advanceTimersByTime(2600);
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        '[workspace] 保存缩略图失败:',
        expect.any(Error),
      );
    });
    warn.mockRestore();
  });

  it('scheduleThumbnail 第二次调用取消上一次 timer', async () => {
    const { result } = setup();
    act(() => {
      result.current.scheduleThumbnail(graphWith1Node);
    });
    vi.advanceTimersByTime(1000); // 未到 2500ms
    expect(renderThumbnailToDataUrl).not.toHaveBeenCalled();
    // 第二次调用 → 取消第一次 timer，重新调度
    act(() => {
      result.current.scheduleThumbnail(graphWith1Node);
    });
    vi.advanceTimersByTime(2000); // 总计 3000ms，但第二次 timer 只过了 2000ms
    expect(renderThumbnailToDataUrl).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600); // 第二次 timer 过了 2600ms
    expect(renderThumbnailToDataUrl).toHaveBeenCalledTimes(1);
    expect(saveProjectThumbnail).toHaveBeenCalledTimes(1);
  });

  it('DEBUG: 检查 thumbTimerRef.current 在第二次调用时 truthy', async () => {
    const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
    // 用 ref 拦截器 — 覆写 scheduleThumbnail 验证
    const { result } = renderHook(() =>
      useWorkflowPersistence({ projectId: PROJECT_ID, graphRef }),
    );
    // Hook 返回的 scheduleThumbnail 闭包内的 thumbTimerRef 是 hook 内部的 ref
    // 我们无法直接访问，但通过观察行为推断：
    // 连续调用 scheduleThumbnail 6 次 → 每次应取消上次
    for (let i = 0; i < 3; i++) {
      act(() => {
        result.current.scheduleThumbnail(graphWith1Node);
      });
      vi.advanceTimersByTime(1000);
    }
    // 最后一次调用后 advance 2600ms → 只触发 1 次（取消前面所有）
    vi.advanceTimersByTime(2600);
    expect(renderThumbnailToDataUrl).toHaveBeenCalledTimes(1);
    expect(saveProjectThumbnail).toHaveBeenCalledTimes(1);
  });

  it('timer 触发时 graphRef.current 已被 markSaved 同步 → 跳过写入', async () => {
    const { graphRef, result } = setup({ initialGraph: emptyGraph });
    act(() => {
      result.current.markSaved(emptyGraph);
    });
    // 先改 graphRef 再 persistGraph（最新 serialized != emptyGraph serialized）
    graphRef.current = graphWith1Node;
    act(() => {
      result.current.persistGraph(graphWith1Node);
    });
    vi.advanceTimersByTime(500); // 未到 1500ms
    // 在 timer 触发前 markSaved 把 lastSavedRef 同步成 graphWith1Node
    act(() => {
      result.current.markSaved(graphWith1Node);
    });
    vi.advanceTimersByTime(1500); // timer 触发
    expect(saveProjectGraph).not.toHaveBeenCalled();
  });

  it('卸载时 noProjectId → 不 flush', async () => {
    const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
    const { result, unmount } = renderHook(() =>
      useWorkflowPersistence({ projectId: undefined, graphRef }),
    );
    graphRef.current = graphWith1Node;
    act(() => {
      result.current.persistGraph(graphWith1Node);
    });
    vi.advanceTimersByTime(500);
    unmount();
    expect(saveProjectGraph).not.toHaveBeenCalled();
  });

  it('卸载 flush 时 saveProjectGraph 抛错时静默 warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(saveProjectGraph).mockRejectedValueOnce(new Error('Unmount flush failed'));
    const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
    const { result, unmount } = renderHook(() =>
      useWorkflowPersistence({ projectId: PROJECT_ID, graphRef }),
    );
    graphRef.current = graphWith1Node;
    act(() => {
      result.current.persistGraph(graphWith1Node);
    });
    vi.advanceTimersByTime(500);
    unmount();
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        '[workspace] unmount flush 保存失败:',
        expect.any(Error),
      );
    });
    warn.mockRestore();
  });
});