import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import type {
  ExecutionContext,
  ExecutionResult,
  WorkflowGraph,
} from '@tongqu/workflow-core';

// Mock workflow-core 的 execute 函数
vi.mock('@tongqu/workflow-core', async () => {
  const actual = await vi.importActual<typeof import('@tongqu/workflow-core')>(
    '@tongqu/workflow-core',
  );
  return {
    ...actual,
    execute: vi.fn(),
  };
});

// Mock ai-core 的 llm 单例
vi.mock('@tongqu/ai-core', () => ({
  llm: {
    complete: vi.fn(),
  },
}));

// Mock export-core 的 exportWorkflowPpt
vi.mock('@tongqu/export-core', () => ({
  exportWorkflowPpt: vi.fn(),
}));

import { execute } from '@tongqu/workflow-core';
import { llm } from '@tongqu/ai-core';
import { exportWorkflowPpt } from '@tongqu/export-core';
import { useWorkflowExecution } from './useWorkflowExecution';

const emptyGraph: WorkflowGraph = { id: 'g1', name: '', nodes: [], edges: [] };

/** 让 mock execute 返回成功结果，并把 onProgress 事件按顺序触发。 */
function makeExecuteSuccess(
  result: ExecutionResult = {
    outputs: {},
    logs: [],
    durationMs: 100,
  },
  progressEvents: Parameters<NonNullable<ExecutionContext['onProgress']>>[0][] = [],
) {
  return vi.mocked(execute).mockImplementationOnce(async (ctx) => {
    // 顺序触发 onProgress 事件
    for (const ev of progressEvents) {
      ctx.onProgress?.(ev);
    }
    return result;
  });
}

/** 让 mock execute 抛错（模拟运行时失败）。 */
function makeExecuteReject(error: Error) {
  return vi.mocked(execute).mockRejectedValueOnce(error);
}

/** 让 mock execute 等待 abort signal。 */
/** 让 mock execute 等待 abort signal。 */
function makeExecuteWaitsForAbort() {
  return vi
    .mocked(execute)
    .mockImplementationOnce(async (ctx) => {
      return new Promise<ExecutionResult>((_resolve, reject) => {
        ctx.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    });
}

describe('useWorkflowExecution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('初始状态', () => {
    it('executing=false / result=null / statuses={}', () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));
      expect(result.current.executing).toBe(false);
      expect(result.current.executionResult).toBeNull();
      expect(result.current.nodeStatuses).toEqual({});
    });
  });

  describe('run()', () => {
    it('成功执行：返回 result + 状态恢复', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      const expected: ExecutionResult = { outputs: {}, logs: [], durationMs: 50 };
      makeExecuteSuccess(expected);

      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));
      let promise!: Promise<void>;
      act(() => {
        promise = result.current.run();
      });
      // executing 应该立刻变 true
      expect(result.current.executing).toBe(true);
      await act(async () => {
        await promise;
      });
      expect(result.current.executing).toBe(false);
      expect(result.current.executionResult).toEqual(expected);
    });

    it('onProgress 触发会更新 nodeStatuses', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      makeExecuteSuccess(
        { outputs: {}, logs: [], durationMs: 10 },
        [
          { nodeId: 'n1', status: 'success', ts: 1 },
          { nodeId: 'n2', status: 'error', ts: 2 },
          { nodeId: 'n3', status: 'success', ts: 3 },
        ],
      );
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));

      await act(async () => {
        await result.current.run();
      });

      expect(result.current.nodeStatuses).toEqual({
        n1: 'success',
        n2: 'error',
        n3: 'success',
      });
    });

    it('execute 抛错时清空 executing 但不抛到调用方', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      makeExecuteReject(new Error('boom'));

      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));

      await act(async () => {
        await result.current.run();
      });

      expect(result.current.executing).toBe(false);
      expect(result.current.executionResult).toBeNull();
    });

    it('执行失败时静默处理（不抛 promise rejection）', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      makeExecuteReject(new Error('runtime'));
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));

      // 应该 resolve 而不是 reject
      await act(async () => {
        await result.current.run();
      });
      // console.warn 被调用了
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('重复点击 run 第二次会被忽略（已在执行）', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      makeExecuteWaitsForAbort();
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));

      let p1!: Promise<void>;
      act(() => {
        p1 = result.current.run();
      });
      expect(execute).toHaveBeenCalledTimes(1);
      // 第二次调用被忽略
      await act(async () => {
        await result.current.run();
      });
      expect(execute).toHaveBeenCalledTimes(1);

      // 清场
      act(() => {
        result.current.abort();
      });
      await act(async () => {
        await p1;
      });
    });
  });

  describe('abort()', () => {
    it('主动中止时不写 console.warn（区别于真实错误）', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      makeExecuteWaitsForAbort();
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));

      let promise!: Promise<void>;
      act(() => {
        promise = result.current.run();
      });
      act(() => {
        result.current.abort();
      });
      await act(async () => {
        await promise;
      });

      // abort 走的是 AbortError 分支，不写 warn
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });

  describe('clearStatuses / clearResult', () => {
    it('clearStatuses 清空 nodeStatuses 但不动 result', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      makeExecuteSuccess(
        { outputs: {}, logs: [], durationMs: 1 },
        [{ nodeId: 'n1', status: 'success', ts: 1 }],
      );
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));
      await act(async () => {
        await result.current.run();
      });
      expect(result.current.nodeStatuses.n1).toBe('success');

      act(() => {
        result.current.clearStatuses();
      });
      expect(result.current.nodeStatuses).toEqual({});
      expect(result.current.executionResult).not.toBeNull();
    });

    it('clearResult 清空 executionResult 但不动 nodeStatuses', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      makeExecuteSuccess(
        { outputs: {}, logs: [], durationMs: 1 },
        [{ nodeId: 'n1', status: 'success', ts: 1 }],
      );
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));
      await act(async () => {
        await result.current.run();
      });

      act(() => {
        result.current.clearResult();
      });
      expect(result.current.executionResult).toBeNull();
      expect(result.current.nodeStatuses.n1).toBe('success');
    });
  });

  describe('依赖注入', () => {
    it('execute 调用时把 llm.complete 和 exportWorkflowPpt 注入到 ctx', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      makeExecuteSuccess();
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));

      await act(async () => {
        await result.current.run();
      });

      const callArgs = vi.mocked(execute).mock.calls[0]?.[0];
      expect(callArgs).toBeDefined();
      expect(callArgs?.lm).toBeDefined();
      expect(typeof callArgs?.lm?.complete).toBe('function');
      expect(callArgs?.export).toBeDefined();
      expect(typeof callArgs?.export?.exportPpt).toBe('function');
      expect(callArgs?.signal).toBeDefined();
      expect(callArgs?.signal).toBeInstanceOf(AbortSignal);
    });

    it('lm.complete 调用代理到 llm.complete', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      vi.mocked(llm.complete).mockResolvedValueOnce({
        content: 'ok',
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      });
      let capturedCtx: ExecutionContext | undefined;
      vi.mocked(execute).mockImplementationOnce(async (ctx) => {
        capturedCtx = ctx;
        return { outputs: {}, logs: [], durationMs: 1 };
      });
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));
      await act(async () => {
        await result.current.run();
      });

      // 模拟 workflow-core 内部某 executor 调用 ctx.lm.complete
      await capturedCtx?.lm?.complete({
        model: 'm',
        messages: [{ role: 'user', content: 'hi' }],
      });
      expect(llm.complete).toHaveBeenCalledTimes(1);
    });

    it('export.exportPpt 调用 exportWorkflowPpt，文件名取 title', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      vi.mocked(exportWorkflowPpt).mockResolvedValueOnce({
        success: true,
        filePath: '/tmp/foo.pptx',
      });
      let capturedCtx: ExecutionContext | undefined;
      vi.mocked(execute).mockImplementationOnce(async (ctx) => {
        capturedCtx = ctx;
        return { outputs: {}, logs: [], durationMs: 1 };
      });
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));
      await act(async () => {
        await result.current.run();
      });

      const out = await capturedCtx?.export?.exportPpt({
        graph: emptyGraph,
        nodeOutputs: {},
        title: 'MyWorkflow',
      });
      expect(exportWorkflowPpt).toHaveBeenCalledWith({
        graph: emptyGraph,
        format: 'ppt',
        fileName: 'MyWorkflow',
      });
      expect(out?.fileName).toBe('/tmp/foo.pptx');
      // 注：ExportResult 不含 size，hook 暂时返回 0（TODO: 等 export-core 提供 size 后透传）
      expect(out?.size).toBe(0);
    });

    it('exportWorkflowPpt 返回无 filePath 时 fallback 拼接 title.pptx', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      vi.mocked(exportWorkflowPpt).mockResolvedValueOnce({
        success: true,
      });
      let capturedCtx: ExecutionContext | undefined;
      vi.mocked(execute).mockImplementationOnce(async (ctx) => {
        capturedCtx = ctx;
        return { outputs: {}, logs: [], durationMs: 1 };
      });
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));
      await act(async () => {
        await result.current.run();
      });

      const out = await capturedCtx?.export?.exportPpt({
        graph: emptyGraph,
        nodeOutputs: {},
        title: undefined,
      });
      expect(out?.fileName).toBe('workflow.pptx');
    });

    it('execute 的 signal 真实生效（abort 时走中止分支）', async () => {
      const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
      makeExecuteWaitsForAbort();
      const { result } = renderHook(() => useWorkflowExecution({ graphRef }));

      let p!: Promise<void>;
      act(() => {
        p = result.current.run();
      });
      const callArgs = vi.mocked(execute).mock.calls[0]?.[0];
      expect(callArgs?.signal?.aborted).toBe(false);

      act(() => {
        result.current.abort();
      });
      expect(callArgs?.signal?.aborted).toBe(true);

      await act(async () => {
        await p;
      });
      expect(result.current.executing).toBe(false);
    });
  });
});
