import { useCallback } from 'react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';
import type { HistoryEntry } from '@/components/workflow/HistoryPanel';

export interface UseNodeCRUDOptions {
  graphRef: MutableRefObject<WorkflowGraph>;
  updateGraph: (
    updater: WorkflowGraph | ((prev: WorkflowGraph) => WorkflowGraph),
  ) => void;
  pushHistory: (type: HistoryEntry['type'], description: string) => void;
  setActiveNodeId: (id: string | null) => void;
  /** 由 WorkflowCanvas 内部设置 — 飞向节点的 imperative API。 */
  focusNodeRef: MutableRefObject<((nodeId: string) => void) | null>;
}

/**
 * 节点 / 连线 CRUD 操作的简化封装。
 *
 * 设计：
 * - updateGraph 只接受 updater 函数（保持与 useWorkflowHistory 等其他 hook 一致）
 * - 所有写操作都 pushHistory（除非调用方显式不想要）
 * - deleteNode / deleteEdge 会自动清理引用了已删除节点 id 的连线
 * - focusNode 用 requestAnimationFrame 等 React 状态提交后再调 imperative API
 */
export function useNodeCRUD({
  graphRef,
  updateGraph,
  pushHistory,
  setActiveNodeId,
  focusNodeRef,
}: UseNodeCRUDOptions) {
  const updateNode = useCallback(
    (nodeId: string, patch: Partial<WorkflowNode>) => {
      updateGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === nodeId ? { ...n, ...patch } : n,
        ),
      }));
    },
    [updateGraph],
  );

  const deleteNode = useCallback(
    (nodeId: string) => {
      if (!nodeId) return;
      updateGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== nodeId),
        // 清理引用了已删除节点的连线
        edges: prev.edges.filter(
          (e) => e.source !== nodeId && e.target !== nodeId,
        ),
      }));
      setActiveNodeId(null);
      pushHistory('delete-node', `删除节点 ${nodeId}`);
    },
    [updateGraph, pushHistory, setActiveNodeId],
  );

  const connect = useCallback(
    (c: {
      source: string | null;
      target: string | null;
      sourceHandle?: string | null;
      targetHandle?: string | null;
    }) => {
      if (!c.source || !c.target || c.source === c.target) return;
      if (graphRef.current.nodes.find((node) => node.id === c.source)?.type === 'map') return;
      const id = `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      updateGraph((prev) => ({
        ...prev,
        edges: [
          ...prev.edges,
          {
            id,
            source: c.source!,
            target: c.target!,
            sourceHandle: c.sourceHandle ?? undefined,
            targetHandle: c.targetHandle ?? undefined,
          },
        ],
      }));
      pushHistory('add-edge', `新增连线 ${c.source} → ${c.target}`);
    },
    [graphRef, updateGraph, pushHistory],
  );

  const deleteEdge = useCallback(
    (edgeId: string) => {
      updateGraph((prev) => ({
        ...prev,
        edges: prev.edges.filter((e) => e.id !== edgeId),
      }));
      pushHistory('delete-edge', `删除连线 ${edgeId}`);
    },
    [updateGraph, pushHistory],
  );

  const focusNode = useCallback(
    (nodeId: string) => {
      setActiveNodeId(nodeId);
      // 等 React 状态提交后执行 fly-to（下一帧）
      requestAnimationFrame(() => {
        focusNodeRef.current?.(nodeId);
      });
    },
    [setActiveNodeId, focusNodeRef],
  );

  return { updateNode, deleteNode, connect, deleteEdge, focusNode };
}
