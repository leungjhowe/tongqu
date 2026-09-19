import { useCallback, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import type { HistoryEntry } from '@/components/workflow/HistoryPanel';
import { nextHistoryId } from '@/lib/workflowSerialize';

const HISTORY_LIMIT = 50;
const MOVE_THROTTLE_MS = 1000;

/**
 * 工作流操作历史（undo/redo snapshot 栈）。
 *
 * 用法：
 *   const graphRef = useRef(graph);
 *   const { history, pushHistory, recordNodeMove, restoreHistory, clearHistory } =
 *     useWorkflowHistory(graphRef, updateGraph, setActiveNodeId);
 *
 * - `pushHistory(type, desc)`：记录一个 snapshot 操作（基于 graphRef.current 深拷贝）
 * - `recordNodeMove(nodeId)`：拖动结束；与最近一条"移动节点"间隔 < 1s 跳过（节流）
 * - `restoreHistory(entry)`：用 entry.snapshot 替换 graph
 * - `clearHistory`：清空（受保护操作，不记入自身）
 */
export function useWorkflowHistory(
  graphRef: MutableRefObject<WorkflowGraph>,
  updateGraph: (updater: WorkflowGraph | ((prev: WorkflowGraph) => WorkflowGraph)) => void,
  setActiveNodeId: Dispatch<SetStateAction<string | null>>,
) {
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const pushHistory = useCallback(
    (type: HistoryEntry['type'], description: string) => {
      setHistory((prev) => {
        const entry: HistoryEntry = {
          id: nextHistoryId(),
          ts: Date.now(),
          type,
          description,
          snapshot: structuredClone(graphRef.current),
        };
        return [entry, ...prev].slice(0, HISTORY_LIMIT);
      });
    },
    [graphRef],
  );

  const recordNodeMove = useCallback((nodeId: string) => {
    setHistory((prev) => {
      const last = prev[0];
      if (
        last &&
        last.type === 'update-node' &&
        last.description.startsWith('移动节点') &&
        Date.now() - last.ts < MOVE_THROTTLE_MS
      ) {
        return prev;
      }
      const entry: HistoryEntry = {
        id: nextHistoryId(),
        ts: Date.now(),
        type: 'update-node',
        description: `移动节点 ${nodeId}`,
        snapshot: structuredClone(graphRef.current),
      };
      return [entry, ...prev].slice(0, HISTORY_LIMIT);
    });
  }, [graphRef]);

  const restoreHistory = useCallback(
    (entry: HistoryEntry) => {
      if (entry.snapshot) {
        updateGraph(entry.snapshot);
        setActiveNodeId(null);
      }
    },
    [updateGraph, setActiveNodeId],
  );

  const clearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  return { history, pushHistory, recordNodeMove, restoreHistory, clearHistory };
}