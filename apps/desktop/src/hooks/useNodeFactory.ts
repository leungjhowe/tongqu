import { useCallback } from 'react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';
import { nextNodeId } from '@/lib/workflowSerialize';
import type { HistoryEntry } from '@/components/workflow/HistoryPanel';

const NODE_SIZE = 325;
const BASE_OFFSET = 50;
const RANDOM_RANGE = 30;

/** 根据节点类型返回默认 title + params（统一 325px 尺寸）。 */
function getNodeDefaults(
  type: WorkflowNode['type'],
): { title: string; params: Record<string, unknown> } {
  const base = { width: NODE_SIZE, height: NODE_SIZE };
  switch (type) {
    case 'text':
    case 'data':
    case 'text-gen':
      return {
        title: type === 'text-gen' ? 'AI 文本' : '文本节点',
        params: { content: '', ...base },
      };
    case 'image':
      return { title: '图片节点', params: { src: '', ...base } };
    case 'file':
      return {
        title: '文件节点',
        params: { name: '', size: 0, mimeType: '', ...base },
      };
    case 'map-data':
      return {
        title: '地图数据',
        params: { layers: [], center: [116.4, 39.9], zoom: 10, ...base },
      };
    case 'convert':
      return {
        title: '格式转换',
        params: { from: 'csv', to: 'json', ...base },
      };
    case 'filter':
      return {
        title: '数据过滤',
        params: { conditions: [], logic: 'and', ...base },
      };
    case 'aggregate':
      return {
        title: '数据聚合',
        params: { groupBy: [], aggregations: [], ...base },
      };
    case 'export-file':
    case 'export-json':
      return {
        title: '文件导出',
        params: { format: 'json', fileName: 'export', ...base },
      };
    case 'map':
      return {
        title: '地图视图',
        params: { layers: [], center: [116.4, 39.9], zoom: 10, ...base },
      };
    case 'chart':
      return { title: '图表视图', params: { type: 'bar', x: '', y: '', ...base } };
    case 'table':
      return {
        title: '表格视图',
        params: { columns: [], pageSize: 10, ...base },
      };
    default:
      return { title: type, params: { ...base } };
  }
}

/**
 * 节点位置算法：空画布居中；后续节点逆时针 4 方位偏移 + 小幅随机扰动，
 * 避免叠在一起，便于看到。
 */
function calcPosition(
  viewportCenter: () => { x: number; y: number } | null,
  existingNodesCount: number,
): { x: number; y: number } {
  const center =
    viewportCenter?.() ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const cx = center.x - NODE_SIZE / 2;
  const cy = center.y - NODE_SIZE / 2;

  if (existingNodesCount === 0) {
    return { x: cx, y: cy };
  }

  const cycle = (existingNodesCount - 1) % 4;
  const randX = (Math.random() - 0.5) * 2 * RANDOM_RANGE;
  const randY = (Math.random() - 0.5) * 2 * RANDOM_RANGE;
  switch (cycle) {
    case 0:
      return { x: cx - BASE_OFFSET + randX, y: cy - BASE_OFFSET + randY };
    case 1:
      return { x: cx + BASE_OFFSET + randX, y: cy - BASE_OFFSET + randY };
    case 2:
      return { x: cx + BASE_OFFSET + randX, y: cy + BASE_OFFSET + randY };
    case 3:
    default:
      return { x: cx - BASE_OFFSET + randX, y: cy + BASE_OFFSET + randY };
  }
}

export interface UseNodeFactoryOptions {
  graphRef: MutableRefObject<WorkflowGraph>;
  updateGraph: (
    updater: WorkflowGraph | ((prev: WorkflowGraph) => WorkflowGraph),
  ) => void;
  pushHistory: (type: HistoryEntry['type'], description: string) => void;
  /** 视口中心（flow 坐标）— 由 WorkflowCanvas 内部更新。 */
  viewportCenterRef: MutableRefObject<(() => { x: number; y: number }) | null>;
  /** 新增后激活该节点 — 用于打开节点编辑器。 */
  onAdded?: (nodeId: string) => void;
}

/**
 * 节点创建工厂。
 *
 * 职责：
 * - 生成节点 ID + 标题 + 默认 params（按 type 走 getNodeDefaults 表）
 * - 计算节点位置（视口中心 + 4 方位偏移 + 随机扰动）
 * - 写入 graph + pushHistory
 * - 通知调用方 setActiveNodeId（开编辑器）
 *
 * 注意：viewportCenterRef 由 WorkflowCanvas 在 useReactFlow().screenToFlowPosition
 * 拿到，每次渲染都更新。fallback 到 window.innerWidth/2（粗略）。
 */
export function useNodeFactory({
  graphRef,
  updateGraph,
  pushHistory,
  viewportCenterRef,
  onAdded,
}: UseNodeFactoryOptions) {
  const addNode = useCallback(
    (type: WorkflowNode['type']) => {
      const nodeId = nextNodeId();
      const position = calcPosition(
        () => viewportCenterRef.current?.() ?? null,
        graphRef.current.nodes.length,
      );
      const defaults = getNodeDefaults(type);
      const newNode: WorkflowNode = {
        id: nodeId,
        type,
        title: defaults.title,
        params: defaults.params,
        position,
      };
      updateGraph((prev) => ({
        ...prev,
        nodes: [...prev.nodes, newNode],
      }));
      requestAnimationFrame(() => onAdded?.(nodeId));
      pushHistory('add-node', `新增${newNode.title} (${newNode.id})`);
    },
    [graphRef, updateGraph, pushHistory, viewportCenterRef, onAdded],
  );

  return { addNode };
}

/**
 * 内部：用于测试。导出默认参数表和位置算法。
 */
export const __test = { getNodeDefaults, calcPosition, NODE_SIZE };
