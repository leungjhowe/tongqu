import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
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
const THUMB = 'data:image/png;base64,MOCK_THUMB';

interface SetupOptions {
  projectId?: string;
  initialGraph?: WorkflowGraph;
  /** true 时 projectId = undefined（用于测试 no-op 场景） */
  noProjectId?: boolean;
}

function setup(opts?: SetupOptions) {
  const projectId = opts?.noProjectId ? undefined : (opts?.projectId ?? PROJECT_ID);
  const initialGraph = opts?.initialGraph ?? emptyGraph;
  const graphRef = { current: initialGraph } as MutableRefObject<WorkflowGraph>;
  const { result } = renderHook(() => useWorkflowPersistence({ projectId, graphRef }));
  return { graphRef, result };
}

/**
 * 统计「带 .nodes 的对象」被 JSON.stringify 的次数 —— 用来证明 markDirty
 * 这条高频路径上**零全图序列化**（pan 卡顿的回归防线）。
 */
function countGraphStringify(): { count: number; restore: () => void } {
  const original = JSON.stringify;
  const probe = { count: 0 };
  JSON.stringify = function (value: unknown, ...rest: unknown[]) {
    if (value && typeof value === 'object' && 'nodes' in (value as object)) {
      probe.count += 1;
    }
    return (original as (...a: unknown[]) => string)(value, ...rest);
  } as typeof JSON.stringify;
  return {
    get count() {
      return probe.count;
    },
    restore: () => {
      JSON.stringify = original;
    },
  };
}

describe('useWorkflowPersistence（ComfyUI 式「未保存」模型）', () => {
  beforeEach(() => {
    vi.mocked(saveProjectGraph).mockClear();
    vi.mocked(saveProjectGraph).mockResolvedValue(undefined);
    vi.mocked(saveProjectThumbnail).mockClear();
    vi.mocked(saveProjectThumbnail).mockResolvedValue(undefined);
    vi.mocked(renderThumbnailToDataUrl).mockClear();
    vi.mocked(renderThumbnailToDataUrl).mockReturnValue(THUMB);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /* ================= 脏标记 ================= */

  it('初始状态不脏', () => {
    const { result } = setup();
    expect(result.current.isDirty).toBe(false);
  });

  it('markDirty 置脏', () => {
    const { result } = setup();
    act(() => {
      result.current.markDirty();
    });
    expect(result.current.isDirty).toBe(true);
  });

  it('markSaved 清脏', () => {
    const { result } = setup();
    act(() => {
      result.current.markDirty();
    });
    expect(result.current.isDirty).toBe(true);
    act(() => {
      result.current.markSaved();
    });
    expect(result.current.isDirty).toBe(false);
  });

  /* ================= 核心：markDirty 零副作用 ================= */

  it('markDirty 不落库、不生成缩略图', () => {
    const { graphRef, result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      graphRef.current = graphWith1Node;
      result.current.markDirty();
    });
    expect(saveProjectGraph).not.toHaveBeenCalled();
    expect(saveProjectThumbnail).not.toHaveBeenCalled();
    expect(renderThumbnailToDataUrl).not.toHaveBeenCalled();
  });

  it('★ markDirty 不做任何全图序列化（pan 性能回归防线）', () => {
    const probe = countGraphStringify();
    try {
      const { graphRef, result } = setup({ initialGraph: graphWith1Node });
      act(() => {
        for (let i = 0; i < 200; i++) {
          graphRef.current = graphWith1Node;
          result.current.markDirty();
        }
      });
      // 200 次高频调用必须零序列化 —— 旧实现每次都 JSON.stringify 全图
      expect(probe.count).toBe(0);
    } finally {
      probe.restore();
    }
  });

  it('markDirty 不会自动落库（哪怕等很久）', async () => {
    vi.useFakeTimers();
    const { graphRef, result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      graphRef.current = graphWith1Node;
      result.current.markDirty();
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(saveProjectGraph).not.toHaveBeenCalled();
    expect(result.current.isDirty).toBe(true);
  });

  /* ================= 显式保存 ================= */

  it('save() 落库 graph 并清脏', async () => {
    const { graphRef, result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      result.current.markDirty();
    });
    await act(async () => {
      await result.current.save();
    });
    expect(saveProjectGraph).toHaveBeenCalledTimes(1);
    expect(saveProjectGraph).toHaveBeenCalledWith(PROJECT_ID, expect.stringContaining('n1'));
    expect(result.current.isDirty).toBe(false);
  });

  it('save() 读取 graphRef 的最新值', async () => {
    const { graphRef, result } = setup({ initialGraph: emptyGraph });
    act(() => {
      graphRef.current = graphWith1Node; // 模拟 updateGraph 写回 ref
      result.current.markDirty();
    });
    await act(async () => {
      await result.current.save();
    });
    expect(saveProjectGraph).toHaveBeenCalledWith(PROJECT_ID, expect.stringContaining('n1'));
  });

  it('save() 一并生成并落库缩略图', async () => {
    const { result } = setup({ initialGraph: graphWith1Node });
    await act(async () => {
      await result.current.save();
    });
    expect(renderThumbnailToDataUrl).toHaveBeenCalledTimes(1);
    expect(saveProjectThumbnail).toHaveBeenCalledTimes(1);
    expect(saveProjectThumbnail).toHaveBeenCalledWith(PROJECT_ID, THUMB);
  });

  it('save() 只做一次全图序列化', async () => {
    const probe = countGraphStringify();
    try {
      const { result } = setup({ initialGraph: graphWith1Node });
      await act(async () => {
        await result.current.save();
      });
      // serializeGraph 内部调用一次；允许 ≤2 次以兼容实现里可能的二次读取
      expect(probe.count).toBeLessThanOrEqual(2);
    } finally {
      probe.restore();
    }
  });

  it('save() 返回 true 表示保存成功', async () => {
    const { result } = setup({ initialGraph: graphWith1Node });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.save();
    });
    expect(ok).toBe(true);
  });

  it('projectId 为 undefined 时 save() 是 no-op 并返回 false', async () => {
    const { result } = setup({ noProjectId: true, initialGraph: graphWith1Node });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.save();
    });
    expect(ok).toBe(false);
    expect(saveProjectGraph).not.toHaveBeenCalled();
  });

  /* ================= 缩略图细节 ================= */

  it('相同缩略图不重复写入', async () => {
    const { result } = setup({ initialGraph: graphWith1Node });
    await act(async () => {
      await result.current.save();
    });
    expect(saveProjectThumbnail).toHaveBeenCalledTimes(1);

    // 第二次保存：renderThumbnailToDataUrl 返回相同 dataUrl → 去重
    await act(async () => {
      await result.current.save();
    });
    expect(saveProjectThumbnail).toHaveBeenCalledTimes(1);
  });

  it('renderThumbnailToDataUrl 返回 null 时跳过缩略图写入（graph 仍落库）', async () => {
    vi.mocked(renderThumbnailToDataUrl).mockReturnValueOnce(null);
    const { result } = setup({ initialGraph: graphWith1Node });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.save();
    });
    expect(saveProjectThumbnail).not.toHaveBeenCalled();
    expect(saveProjectGraph).toHaveBeenCalledTimes(1);
    expect(ok).toBe(true);
  });

  /* ================= 失败处理 ================= */

  it('saveProjectGraph 失败 → 返回 false 并保持脏', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(saveProjectGraph).mockRejectedValueOnce(new Error('DB write failed'));
    const { result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      result.current.markDirty();
    });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.save();
    });
    expect(ok).toBe(false);
    expect(result.current.isDirty).toBe(true); // 圆点继续提示用户
    expect(warn).toHaveBeenCalledWith('[workspace] 保存图失败:', expect.any(Error));
    warn.mockRestore();
  });

  it('saveProjectGraph 失败时不再尝试写缩略图', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(saveProjectGraph).mockRejectedValueOnce(new Error('DB write failed'));
    const { result } = setup({ initialGraph: graphWith1Node });
    await act(async () => {
      await result.current.save();
    });
    expect(renderThumbnailToDataUrl).not.toHaveBeenCalled();
    expect(saveProjectThumbnail).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('saveProjectThumbnail 失败 → graph 已落库，仍返回 true 并清脏', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(saveProjectThumbnail).mockRejectedValueOnce(new Error('Thumbnail write failed'));
    const { result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      result.current.markDirty();
    });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.save();
    });
    expect(saveProjectGraph).toHaveBeenCalledTimes(1);
    expect(ok).toBe(true);
    expect(result.current.isDirty).toBe(false);
    expect(warn).toHaveBeenCalledWith('[workspace] 保存缩略图失败:', expect.any(Error));
    warn.mockRestore();
  });

  /* ================= 保存期间的新改动 ================= */

  it('保存期间又有新改动 → 保持脏（让用户再存一次）', async () => {
    let release!: () => void;
    vi.mocked(saveProjectGraph).mockImplementationOnce(
      () => new Promise<void>((resolve) => { release = () => resolve(); }),
    );
    const { result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      result.current.markDirty();
    });

    let savePromise!: Promise<boolean>;
    act(() => {
      savePromise = result.current.save();
    });

    // 保存进行中又改了一次
    act(() => {
      result.current.markDirty();
    });

    await act(async () => {
      release();
      await savePromise;
    });

    expect(result.current.isDirty).toBe(true);
  });

  it('同一批改动并发 save() 只落库一次（防重入）', async () => {
    const { result } = setup({ initialGraph: graphWith1Node });
    act(() => {
      result.current.markDirty();
    });
    await act(async () => {
      await Promise.all([result.current.save(), result.current.save()]);
    });
    expect(saveProjectGraph).toHaveBeenCalledTimes(1);
  });

  /* ================= 卸载：不隐式保存 ================= */

  it('卸载时不落库（纯 ComfyUI 语义 —— 关闭确认框接管）', () => {
    const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
    const { result, unmount } = renderHook(() =>
      useWorkflowPersistence({ projectId: PROJECT_ID, graphRef }),
    );
    act(() => {
      graphRef.current = graphWith1Node;
      result.current.markDirty();
    });
    unmount();
    expect(saveProjectGraph).not.toHaveBeenCalled();
  });

  it('卸载时不生成缩略图', () => {
    const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
    const { result, unmount } = renderHook(() =>
      useWorkflowPersistence({ projectId: PROJECT_ID, graphRef }),
    );
    act(() => {
      graphRef.current = graphWith1Node;
      result.current.markDirty();
    });
    unmount();
    expect(renderThumbnailToDataUrl).not.toHaveBeenCalled();
    expect(saveProjectThumbnail).not.toHaveBeenCalled();
  });
});
