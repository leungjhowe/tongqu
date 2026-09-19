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
});