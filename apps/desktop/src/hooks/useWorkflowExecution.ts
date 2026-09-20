import { useCallback, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { ExecutionResult, NodeExecutionStatus, WorkflowGraph } from '@tongqu/workflow-core';
import { execute } from '@tongqu/workflow-core';
import { llm } from '@tongqu/ai-core';
import { exportWorkflowPpt } from '@tongqu/export-core';

interface UseWorkflowExecutionOptions {
  /** 指向当前 graph 值的 ref — execute() 在闭包里读最新值。 */
  graphRef: MutableRefObject<WorkflowGraph>;
}

interface UseWorkflowExecutionReturn {
  /** 是否正在执行。 */
  executing: boolean;
  /** 上一次执行结果（null 表示还没跑过）。 */
  executionResult: ExecutionResult | null;
  /** 每个节点的最新状态（success/error/idle），用于画布边框 + 角标。 */
  nodeStatuses: Record<string, NodeExecutionStatus>;
  /** 启动一次工作流执行。重复点击会忽略。 */
  run: () => Promise<void>;
  /** 中断当前执行。 */
  abort: () => void;
  /** 清空节点状态高亮（清除运行后的边框/角标）。 */
  clearStatuses: () => void;
  /** 清空执行结果（关闭执行日志面板时调用）。 */
  clearResult: () => void;
}

/**
 * 工作流执行控制器。
 *
 * 设计：
 * - `run()` 触发 execute()，由 workflow-core 通过 ctx.lm / ctx.export 调 LLM 和导出
 * - `onProgress` 实时上报节点状态（success/error/idle），UI 层据此渲染边框 + 角标
 * - `abort()` 终止当前执行（AbortController）
 *
 * 注意：依赖注入的 lm / export adapter 内部用 ai-core 单例 llm + export-core 的
 * exportWorkflowPpt。如果未来要替换为 mock / 自定义实现，需要把 adapter 提到外面传入。
 */
export function useWorkflowExecution({
  graphRef,
}: UseWorkflowExecutionOptions): UseWorkflowExecutionReturn {
  const [executing, setExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<ExecutionResult | null>(null);
  const [nodeStatuses, setNodeStatuses] = useState<Record<string, NodeExecutionStatus>>({});
  const abortControllerRef = useRef<AbortController | null>(null);

  const abort = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }, []);

  const clearStatuses = useCallback(() => {
    setNodeStatuses({});
  }, []);

  const clearResult = useCallback(() => {
    setExecutionResult(null);
  }, []);

  const run = useCallback(async () => {
    if (abortControllerRef.current) return; // 已在执行中
    setExecuting(true);
    setExecutionResult(null);
    setNodeStatuses({});
    const controller = new AbortController();
    abortControllerRef.current = controller;
    try {
      const result = await execute({
        graph: graphRef.current,
        inputs: {},
        // 依赖注入：LLM（ai-core）和 导出（export-core）。
        // 节点执行器通过 ctx.lm / ctx.export 调用，workflow-core 不直接依赖这两个包。
        lm: {
          complete: (req) => llm.complete(req as Parameters<typeof llm.complete>[0]),
        },
        export: {
          exportPpt: async (input) => {
            const res = await exportWorkflowPpt({
              graph: input.graph,
              format: 'ppt',
              fileName: input.title,
            });
            return {
              fileName: res.filePath ?? `${input.title ?? 'workflow'}.pptx`,
              // TODO: 等 export-core 返回 size 后透传；目前 hook 不知道文件大小
              size: 0,
            };
          },
        },
        signal: controller.signal,
        // 实时上报：起手设 running / 结束设 success/error，
        // 画布节点边框 + 角标会随进度逐个点亮
        onProgress: (ev) => {
          setNodeStatuses((prev) => ({ ...prev, [ev.nodeId]: ev.status }));
        },
      });
      setExecutionResult(result);
    } catch (err) {
      if (controller.signal.aborted) {
        // 用户主动中止 — 不报错
      } else {
        console.warn('[workspace] 工作流执行失败:', err);
      }
    } finally {
      abortControllerRef.current = null;
      setExecuting(false);
    }
  }, [graphRef]);

  return { executing, executionResult, nodeStatuses, run, abort, clearStatuses, clearResult };
}