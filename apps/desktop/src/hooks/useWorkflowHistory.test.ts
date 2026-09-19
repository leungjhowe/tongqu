import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import { useWorkflowHistory } from './useWorkflowHistory';
import type { HistoryEntry } from '@/components/workflow/HistoryPanel';

const emptyGraph: WorkflowGraph = { id: 'g1', name: '', nodes: [], edges: [] };
const graphWith1Node: WorkflowGraph = {
  id: 'g1',
  name: 'test',
  nodes: [{ id: 'n1', type: 'data', position: { x: 0, y: 0 }, params: {}, title: 'node1' }],
  edges: [],
};

function setupHook() {
  const graphRef = { current: emptyGraph } as MutableRefObject<WorkflowGraph>;
  const updateGraph = vi.fn();
  const setActiveNodeId = vi.fn();
  const { result } = renderHook(() =>
    useWorkflowHistory(graphRef, updateGraph, setActiveNodeId),
  );
  return { graphRef, updateGraph, setActiveNodeId, result };
}

describe('useWorkflowHistory', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('初始为空历史', () => {
    const { result } = setupHook();
    expect(result.current.history).toEqual([]);
  });

  it('pushHistory 记录操作 + snapshot 深拷贝（互不影响）', () => {
    const { graphRef, result } = setupHook();
    graphRef.current = graphWith1Node;
    act(() => {
      result.current.pushHistory('add-node', '添加节点 n1');
    });
    expect(result.current.history).toHaveLength(1);
    expect(result.current.history[0]?.type).toBe('add-node');
    expect(result.current.history[0]?.description).toBe('添加节点 n1');
    expect(result.current.history[0]?.snapshot).toEqual(graphWith1Node);

    // 修改 graphRef.current 不应影响已存的 snapshot
    graphRef.current.nodes.push({
      id: 'n2',
      type: 'data',
      position: { x: 0, y: 0 },
      params: {},
      title: 'node2',
    });
    expect(result.current.history[0]?.snapshot?.nodes).toHaveLength(1);
  });

  it('超过 HISTORY_LIMIT 时丢弃最旧', () => {
    const { graphRef, result } = setupHook();
    graphRef.current = graphWith1Node;
    for (let i = 0; i < 60; i++) {
      act(() => {
        result.current.pushHistory('update-node', `操作 #${i}`);
      });
    }
    expect(result.current.history).toHaveLength(50);
    // 最新在头部
    expect(result.current.history[0]?.description).toBe('操作 #59');
  });

  it('restoreHistory 调用 updateGraph + setActiveNodeId(null)', () => {
    const { graphRef, updateGraph, setActiveNodeId, result } = setupHook();
    graphRef.current = graphWith1Node;
    act(() => {
      result.current.pushHistory('add-node', 'snapshot of 1-node graph');
    });
    const entry: HistoryEntry = result.current.history[0];

    act(() => {
      result.current.restoreHistory(entry);
    });
    expect(updateGraph).toHaveBeenCalledWith(entry.snapshot);
    expect(setActiveNodeId).toHaveBeenCalledWith(null);
  });

  it('restoreHistory 在 snapshot 缺失时是 no-op', () => {
    const { updateGraph, setActiveNodeId, result } = setupHook();
    const badEntry = {
      id: 'x',
      ts: Date.now(),
      type: 'add-node' as const,
      description: 'no snapshot',
      // snapshot 故意缺失
    } as unknown as HistoryEntry;
    act(() => {
      result.current.restoreHistory(badEntry);
    });
    expect(updateGraph).not.toHaveBeenCalled();
    expect(setActiveNodeId).not.toHaveBeenCalled();
  });

  it('clearHistory 清空且不写入历史自身', () => {
    const { graphRef, result } = setupHook();
    graphRef.current = graphWith1Node;
    act(() => {
      result.current.pushHistory('add-node', 'a');
    });
    act(() => {
      result.current.pushHistory('update-node', 'b');
    });
    expect(result.current.history).toHaveLength(2);
    act(() => {
      result.current.clearHistory();
    });
    expect(result.current.history).toEqual([]);
  });

  describe('recordNodeMove 节流', () => {
    it('同类型 < 1s 间隔的移动被合并', () => {
      const { graphRef, result } = setupHook();
      graphRef.current = graphWith1Node;
      vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
      act(() => result.current.recordNodeMove('n1'));
      expect(result.current.history).toHaveLength(1);

      // 间隔 500ms — 应该合并（不新增）
      vi.setSystemTime(new Date('2024-01-01T00:00:00.500Z'));
      act(() => result.current.recordNodeMove('n1'));
      expect(result.current.history).toHaveLength(1);

      // 间隔 1500ms — 视为新的移动（新增）
      vi.setSystemTime(new Date('2024-01-01T00:00:02Z'));
      act(() => result.current.recordNodeMove('n1'));
      expect(result.current.history).toHaveLength(2);
    });

    it('不同类型不会被节流', () => {
      const { graphRef, result } = setupHook();
      graphRef.current = graphWith1Node;
      vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
      act(() => result.current.recordNodeMove('n1'));
      act(() => result.current.pushHistory('delete-node', 'delete n1'));
      expect(result.current.history).toHaveLength(2);
    });
  });
});