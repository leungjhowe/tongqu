import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { ExecutionResult, NodeExecutionStatus, WorkflowGraph } from '@tongqu/workflow-core';
import { execute } from '@tongqu/workflow-core';
import { llm } from '@tongqu/ai-core';
import { exportWorkflowPpt } from '@tongqu/export-core';
import { renderThumbnailToDataUrl } from '@tongqu/workflow-ui';
import {
  loadNodeOutputs,
  saveNodeOutputs,
  pruneNodeOutputs,
} from '@/lib/nodeOutputsStore';

interface UseWorkflowExecutionOptions {
  /** 指向当前 graph 值的 ref — execute() 在闭包里读最新值。 */
  graphRef: MutableRefObject<WorkflowGraph>;
  /**
   * 当前项目 id — 执行产出按它持久化。
   *
   * 不传就不持久化（保持调用方自由）。
   */
  projectId?: string;
}

interface UseWorkflowExecutionReturn {
  /** 是否正在执行。 */
  executing: boolean;
  /** 上一次执行结果（null 表示还没跑过）。 */
  executionResult: ExecutionResult | null;
  /**
   * 节点产出映射（nodeId → 该节点的 output）。
   *
   * 来源优先级：本次执行 > 从 localStorage 恢复的。
   * 恢复机制让「点全屏再返回」和「F5 刷新」都能看到上次的渲染结果。
   */
  nodeOutputs: Record<string, unknown>;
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
  restoreNodeOutput: (nodeId: string, output: unknown) => void;
}

/**
 * 工作流执行控制器。
 *
 * 设计：
 * - `run()` 触发 execute()，由 workflow-core 通过 ctx.lm / ctx.export 调 LLM 和导出
 * - `onProgress` 实时上报节点状态（success/error/idle），UI 层据此渲染边框 + 角标
 * - `abort()` 终止当前执行（AbortController）
 *
 * ## 产出持久化（修「全屏返回后空白」）
 *
 * 产出原本只存在 React state 里，跳转页面组件一卸载就没了。
 * 现在按 projectId 存进 localStorage，组件挂载时读回恢复。
 *
 * 注意：依赖注入的 lm / export adapter 内部用 ai-core 单例 llm + export-core 的
 * exportWorkflowPpt。如果未来要替换为 mock / 自定义实现，需要把 adapter 提到外面传入。
 */
export function useWorkflowExecution({
  graphRef,
  projectId,
}: UseWorkflowExecutionOptions): UseWorkflowExecutionReturn {
  const [executing, setExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<ExecutionResult | null>(null);
  const [nodeStatuses, setNodeStatuses] = useState<Record<string, NodeExecutionStatus>>({});
  /** 从 localStorage 恢复的产出（本次执行之前跑的） */
  const [restoredOutputs, setRestoredOutputs] = useState<Record<string, unknown>>({});
  const abortControllerRef = useRef<AbortController | null>(null);

  // 挂载 / 切项目时恢复上次的产出
  useEffect(() => {
    if (!projectId) {
      setRestoredOutputs({});
      return;
    }
    setRestoredOutputs(loadNodeOutputs(projectId));
  }, [projectId]);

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

  const restoreNodeOutput = useCallback((nodeId: string, output: unknown) => {
    setRestoredOutputs((prev) => {
      const next = { ...prev };
      if (output === undefined) delete next[nodeId];
      else next[nodeId] = output;
      if (projectId) saveNodeOutputs(projectId, next);
      return next;
    });
    setExecutionResult(null);
  }, [projectId]);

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
        // 按执行顺序逐步填入产出；PPT 节点到达时可读取之前节点的结果。
        inputs: {},
        // 依赖注入：LLM（ai-core）和 导出（export-core）。
        // 节点执行器通过 ctx.lm / ctx.export 调用，workflow-core 不直接依赖这两个包。
        lm: {
          complete: (req) => llm.complete(req as Parameters<typeof llm.complete>[0]),
        },
        // 图片生成能力（image-ai 节点用）——
        // ai-core 的 LLMService.generateImage 走 /images/generations 接口，
        // OpenAI-compatible provider（豆包 Seedream / OpenAI 图像模型）都能用。
        image: {
          generate: (req) =>
            llm.generateImage(req as Parameters<typeof llm.generateImage>[0]),
        },
        export: {
          exportPpt: async (input) => {
            const graphPreview = renderThumbnailToDataUrl(graphRef.current, 1280, 800);
            const res = await exportWorkflowPpt({
              graph: input.graph,
              format: 'ppt',
              fileName: input.title,
              title: input.title,
              nodeOutputs: input.nodeOutputs,
              pngDataUrl: input.pngDataUrl ?? graphPreview ?? undefined,
            });
            if (!res.success) {
              throw new Error(res.error ?? 'PPT 导出失败');
            }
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
      // 持久化产出 —— 让「点全屏再返回」和「F5 刷新」都能看到渲染结果。
      // 保存失败（配额不足）静默忽略，不能影响主流程。
      if (projectId) {
        saveNodeOutputs(projectId, result.outputs);
      }
    } catch (err) {
      if (controller.signal.aborted) {
        // 用户主动中止 — 不报错
      } else {
        console.warn('[workspace] 工作流执行失败:', err);
        const message = err instanceof Error && err.message ? err.message : '工作流执行失败，请重试。';
        setExecutionResult({
          outputs: {},
          logs: [{ nodeId: graphRef.current.id, level: 'error', message, ts: Date.now() }],
          durationMs: 0,
        });
      }
    } finally {
      abortControllerRef.current = null;
      setExecuting(false);
    }
  }, [graphRef, projectId]);

  /**
   * 节点被删除后，剔除它的产出。
   *
   * 不清理的话：localStorage 里留着孤儿产出，恢复时会把 output
   * 错配到同 id 的新节点上（节点 id 复用的情况）。
   */
  const nodeOutputs = executionResult?.outputs ?? restoredOutputs;

  // 节点集合变化 → 清理孤儿产出
  const aliveNodeIds = graphRef.current.nodes.map((n) => n.id).join(',');
  useEffect(() => {
    if (!projectId) return;
    const alive = aliveNodeIds ? aliveNodeIds.split(',') : [];
    const pruned = pruneNodeOutputs(nodeOutputs, alive);
    if (Object.keys(pruned).length !== Object.keys(nodeOutputs).length) {
      saveNodeOutputs(projectId, pruned);
      setRestoredOutputs(pruned);
    }
    // nodeOutputs 本身是对象，每次 render 都新引用 —— 只在节点集合变化时重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aliveNodeIds, projectId]);

  return {
    executing,
    executionResult,
    nodeOutputs,
    nodeStatuses,
    run,
    abort,
    clearStatuses,
    clearResult,
    restoreNodeOutput,
  };
}
