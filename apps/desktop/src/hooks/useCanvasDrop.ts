import { useCallback } from 'react';
import type { MutableRefObject, DragEvent as ReactDragEvent } from 'react';
import type { WorkflowNode } from '@tongqu/workflow-core';
import { nextNodeId } from '@/lib/workflowSerialize';

/** 图片节点默认尺寸（宽高一致） */
const IMAGE_NODE_SIZE = 325;

interface UseCanvasDropOptions {
  /** 当前 graph 写入回调 */
  updateGraph: (updater: (prev: { nodes: WorkflowNode[] }) => { nodes: WorkflowNode[] }) => void;
  /** 选中新建节点的回调 */
  setActiveNodeId: (nodeId: string) => void;
  /** 更新节点 params 的回调 */
  handleUpdateNode: (nodeId: string, patch: { params?: Partial<WorkflowNode['params']> }) => void;
  /** React Flow 的 screen-to-flow position ref（由 WorkspaceCanvas 内部设置） */
  screenToFlowPosRef: MutableRefObject<((pos: { x: number; y: number }) => { x: number; y: number }) | null>;
  /** 图片节点尺寸（默认 325） */
  nodeSize?: number;
}

export interface UseCanvasDropReturn {
  /** 处理 ReactFlow 画布拖放 — 只接受 image/* 文件 */
  handleDrop: (e: ReactDragEvent<HTMLElement>) => void;
}

/**
 * 工作流画布拖放 hook — 把图片文件拖到画布上创建一个 image 节点。
 *
 * 设计：
 * - 只接受 image/* MIME 文件，其它跳过
 * - 节点位置：根据 ref 回调把屏幕坐标转换为 flow 坐标，并以节点中心对齐鼠标
 * - 节点创建是同步的（让 ReactFlow 立即渲染占位），FileReader 数据回写是异步的
 */
export function useCanvasDrop({
  updateGraph,
  setActiveNodeId,
  handleUpdateNode,
  screenToFlowPosRef,
  nodeSize,
}: UseCanvasDropOptions): UseCanvasDropReturn {
  const handleDrop = useCallback(
    (e: ReactDragEvent<HTMLElement>) => {
      const file = e.dataTransfer.files?.[0];
      if (!file || !file.type.startsWith('image/')) return;
      e.preventDefault();

      const size = nodeSize ?? IMAGE_NODE_SIZE;
      const nodeId = nextNodeId();
      const flowPos =
        screenToFlowPosRef.current?.({ x: e.clientX, y: e.clientY }) ??
        { x: e.clientX, y: e.clientY };
      const position = {
        x: flowPos.x - size / 2,
        y: flowPos.y - size / 2,
      };

      const newNode: WorkflowNode = {
        id: nodeId,
        type: 'image',
        title: '图片节点',
        params: { src: '', width: size, height: size },
        position,
      };
      updateGraph((prev) => ({ ...prev, nodes: [...prev.nodes, newNode] }));
      setActiveNodeId(nodeId);

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        handleUpdateNode(nodeId, {
          params: {
            src: dataUrl,
            name: file.name,
            size: file.size,
            mimeType: file.type,
            width: size,
            height: size,
          },
        });
      };
      reader.readAsDataURL(file);
    },
    [updateGraph, setActiveNodeId, handleUpdateNode, screenToFlowPosRef, nodeSize],
  );

  return { handleDrop };
}