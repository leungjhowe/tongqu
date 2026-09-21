import { useCallback } from 'react';
import type { WorkflowGraph } from '@tongqu/workflow-core';

const DEFAULT_NODE_X_STEP = 360; // 节点默认水平间距（px）
const DEFAULT_NODE_Y = 0;
const EXPLANATION_PREVIEW_MAX = 50; // history description 截断长度

interface UseCompiledGraphOptions {
  /** 写入新 graph 的回调（WorkspaceProject 的 setState） */
  updateGraph: (next: WorkflowGraph) => void;
  /** 写入 history 记录的回调 */
  pushHistory: (type: 'compile', description: string) => void;
  /** 节点默认水平间距（默认 360） */
  nodeStepX?: number;
}

export interface UseCompiledGraphReturn {
  /** 把 AI 编译结果落盘：补齐 position → updateGraph → pushHistory */
  compileGraph: (compiledGraph: WorkflowGraph, explanation: string) => void;
}

/**
 * 全局 Chat Bar（自然语言编译）回调 hook。
 *
 * 设计：
 * - 编译后的节点可能没有 position（LLM 没指定），强制布局保证可读
 * - 强制布局规则：缺失 position 的节点水平 i * stepX 排列
 * - history 记录截断 explanation 到 50 字避免撑爆侧栏
 */
export function useCompiledGraph({
  updateGraph,
  pushHistory,
  nodeStepX,
}: UseCompiledGraphOptions): UseCompiledGraphReturn {
  const compileGraph = useCallback(
    (compiledGraph: WorkflowGraph, explanation: string) => {
      const step = nodeStepX ?? DEFAULT_NODE_X_STEP;
      const nodesWithLayout = compiledGraph.nodes.map((n, i) => ({
        ...n,
        position: n.position ?? { x: i * step, y: DEFAULT_NODE_Y },
      }));
      const next: WorkflowGraph = {
        ...compiledGraph,
        nodes: nodesWithLayout,
      };
      updateGraph(next);
      pushHistory(
        'compile',
        `AI 编译：${explanation.slice(0, EXPLANATION_PREVIEW_MAX)}`,
      );
    },
    [updateGraph, pushHistory, nodeStepX],
  );

  return { compileGraph };
}