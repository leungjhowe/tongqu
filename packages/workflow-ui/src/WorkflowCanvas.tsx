import { useMemo, memo, useRef, useState, useCallback } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  applyNodeChanges,
  useReactFlow,
  type NodeChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { WorkflowGraph, WorkflowNode, NodeExecutionStatus } from '@tongqu/workflow-core';
import NodeEditor from './NodeEditor';
import NodeAttachments from './NodeAttachments';
import FloatingEdge from './FloatingEdge';
import ConnectionOverlay from './ConnectionOverlay';
import EdgeScissors from './EdgeScissors';
import ImageNode from './nodes/ImageNode';
import FileNode from './nodes/FileNode';
import MapNode from './nodes/MapNode';
import GenericNode from './nodes/GenericNode';

export interface NodeChatMessage {
  id: string;
  role: 'user' | 'ai';
  content: string;
}

export interface NodeEditorData extends Record<string, unknown> {
  title: string;
  params: Record<string, unknown>;
  active: boolean;
  hover: boolean;
  messages: NodeChatMessage[];
  draft: string;
  pending: boolean;
  /** 节点执行状态（Run 后由 WorkspaceProject 实时驱动） */
  status?: NodeExecutionStatus;
  onTitleChange: (title: string) => void;
  onContentChange: (content: string) => void;
  onDraftChange: (text: string) => void;
  onSend: () => void;
  onWidthChange: (width: number) => void;
  /** 地图节点专用 — 触发跳转到全屏地图页 */
  onMaximize?: () => void;
}

export interface WorkflowCanvasProps {
  graph: WorkflowGraph;
  activeNodeId: string | null;
  hoverNodeId?: string | null;
  /** 当前激活节点的预览文本（展示在 chat 顶部） */
  activeNodeContent?: string;
  /** Ref populated with a function to get the current viewport center in flow coordinates */
  viewportCenterRef?: React.MutableRefObject<(() => { x: number; y: number }) | null>;
  onNodeClick?: (nodeId: string) => void;
  onNodeMouseEnter?: (nodeId: string) => void;
  onNodeMouseLeave?: (nodeId: string) => void;
  onNodeDoubleClick?: (nodeId: string) => void;
  onPaneClick?: () => void;
  onNodeDragStart?: (nodeId: string) => void;
  onNodeDragStop?: (nodeId: string, position: { x: number; y: number }) => void;
  /** 节点变更（React Flow 必要 — 含拖拽过程中的位置更新）。接 applyNodeChanges 后写回 graph */
  onNodesChange?: (changes: NodeChange[]) => void;
  /** 新建连线 — React Flow onConnect 的回调 */
  onConnect?: (connection: { source: string | null; target: string | null; sourceHandle?: string | null; targetHandle?: string | null }) => void;
  /** 删除连线 */
  onDeleteEdge?: (edgeId: string) => void;
  onUpdateNode?: (nodeId: string, patch: Partial<WorkflowNode>) => void;
  messages: Map<string, NodeChatMessage[]>;
  drafts: Map<string, string>;
  pendingNodeIds: Set<string>;
  onSendChat: (nodeId: string, text: string) => void;
  onDraftChange?: (nodeId: string, text: string) => void;
  /** 自定义吸附内容（如 <ChatPanel />），渲染在激活节点下方 */
  attachment?: React.ReactNode;
  /** 渲染在激活节点上方（如图片上传按钮） */
  attachmentAbove?: React.ReactNode;
  attachmentDragging?: boolean;
  readOnly?: boolean;
  /** 地图节点放大回调 — 跳转 /app/map */
  onMaximizeNode?: (nodeId: string) => void;
  /**
   * 节点执行状态映射：nodeId → 'idle' | 'running' | 'success' | 'error'。
   * 传 undefined 等价于全员 idle（默认状态）。
   */
  nodeStatuses?: Record<string, NodeExecutionStatus>;
}

export const WorkflowCanvas = memo(function WorkflowCanvas({
  graph,
  activeNodeId,
  hoverNodeId,
  activeNodeContent,
  viewportCenterRef,
  onNodeClick,
  onNodeMouseEnter,
  onNodeMouseLeave,
  onNodeDoubleClick,
  onPaneClick,
  onNodeDragStart,
  onNodeDragStop,
  onNodesChange,
  onConnect,
  onDeleteEdge,
  onUpdateNode,
  messages,
  drafts,
  pendingNodeIds,
  onSendChat,
  onDraftChange,
  attachment,
  attachmentAbove,
  attachmentDragging,
  readOnly = false,
  onMaximizeNode,
  nodeStatuses,
}: WorkflowCanvasProps) {
  const nodes = useMemo(
    () =>
      graph.nodes.map((n) => {
        const nodeMessages = messages.get(n.id) ?? [];
        const draft = drafts.get(n.id) ?? '';
        const pending = pendingNodeIds.has(n.id);
        const isActive = activeNodeId === n.id;
        const status = nodeStatuses?.[n.id];
        const data: NodeEditorData = {
          title: n.title,
          params: n.params,
          hover: false, // hover is handled via CSS, not data — avoids re-render on hover
          active: isActive,
          messages: nodeMessages,
          draft,
          pending,
          status,
          onTitleChange: (title: string) =>
            onUpdateNode?.(n.id, { title }),
          onContentChange: (content: string) =>
            onUpdateNode?.(n.id, {
              params: { ...n.params, content },
            }),
          onDraftChange: (text: string) => onDraftChange?.(n.id, text),
          onSend: () => {
            const text = draft.trim();
            if (text) onSendChat(n.id, text);
          },
          onWidthChange: (width: number) =>
            onUpdateNode?.(n.id, {
              params: { ...n.params, width },
            }),
          onMaximize:
            n.type === 'map' || n.type === 'map-data'
              ? () => onMaximizeNode?.(n.id)
              : undefined,
        };
        const nodeWidth = (n.params.width as number | undefined) ?? 325;
        return {
          id: n.id,
          type: n.type,
          position: n.position ?? { x: 0, y: 0 },
          width: nodeWidth,
          height: nodeWidth,
          data,
        };
      }),
    [graph.nodes, activeNodeId, messages, drafts, pendingNodeIds, onUpdateNode, onSendChat, onDraftChange, onMaximizeNode, nodeStatuses]
  );

  const edges = useMemo(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
        type: 'floating', // custom edge：从节点 bbox 重算端点
      })),
    [graph.edges]
  );

  const nodeTypes = useMemo(
    () => ({
      // 文本/通用
      text: NodeEditorWrapper,
      data: NodeEditorWrapper,
      transform: NodeEditorWrapper,
      output: NodeEditorWrapper,
      'text-gen': NodeEditorWrapper,
      // 输入类
      image: ImageNodeWrapper,
      file: FileNodeWrapper,
      'map-data': MapNodeWrapper,
      sensor: GenericNodeWrapper,
      template: GenericNodeWrapper,
      // 处理类
      filter: GenericNodeWrapper,
      aggregate: GenericNodeWrapper,
      spatial: GenericNodeWrapper,
      convert: GenericNodeWrapper,
      statistics: GenericNodeWrapper,
      merge: GenericNodeWrapper,
      // AI 类
      'image-ai': GenericNodeWrapper,
      'spatial-ai': GenericNodeWrapper,
      predict: GenericNodeWrapper,
      // 输出类
      'export-file': GenericNodeWrapper,
      'export-ppt': GenericNodeWrapper,
      'export-json': GenericNodeWrapper,
      report: GenericNodeWrapper,
      // 展示类
      map: MapNodeWrapper,
      chart: GenericNodeWrapper,
      table: GenericNodeWrapper,
      '3d-viewer': GenericNodeWrapper,
    }),
    []
  );

  const containerRef = useRef<HTMLDivElement>(null);

  const edgeTypes = useMemo(() => ({ floating: FloatingEdge }), []);

  const { screenToFlowPosition } = useReactFlow();

  if (viewportCenterRef) {
    viewportCenterRef.current = () => {
      const container = containerRef.current;
      const w = container?.clientWidth || window.innerWidth;
      const h = container?.clientHeight || window.innerHeight;
      return screenToFlowPosition({ x: w / 2, y: h / 2 });
    };
  }

  return (
    <div ref={containerRef} style={{ width: '100%', height: '100%', position: 'relative' }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodesDraggable={!readOnly}
        elementsSelectable
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        panOnDrag
        panOnScroll
        selectionOnDrag={false}
        nodesConnectable={false}
        onNodesChange={(changes) => onNodesChange?.(changes)}
        onNodeClick={(_, n) => onNodeClick?.(n.id)}
        onNodeMouseEnter={(_, n) => onNodeMouseEnter?.(n.id)}
        onNodeMouseLeave={(_, n) => onNodeMouseLeave?.(n.id)}
        onNodeDoubleClick={(_, n) => onNodeDoubleClick?.(n.id)}
        onPaneClick={() => onPaneClick?.()}
        onNodeDragStart={(_, n) => {
          // console.log('[drag-debug] dragStart', n.id, n.position);
          onNodeDragStart?.(n.id);
        }}
        onNodeDrag={(_, n) => {
          // console.log('[drag-debug] drag', n.id, 'pos', n.position);
        }}
        onNodeDragStop={(_, n) => {
          onNodeDragStop?.(n.id, n.position);
        }}
        fitView={false}
        defaultViewport={{ x: 0, y: 0, zoom: 1 }}
        minZoom={0.1}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={32} size={1} color="#1f2937" />
        <Controls />
        <MiniMap pannable zoomable style={{ backgroundColor: 'hsl(var(--card))' }} maskColor="hsl(var(--background) / 0.7)" nodeColor={() => 'hsl(var(--primary))'} nodeStrokeColor="hsl(var(--border))" />
        {activeNodeId && (attachment || attachmentAbove) && (
          <NodeAttachments activeNodeId={activeNodeId} dragging={attachmentDragging} childrenAbove={attachmentAbove}>
            {attachment}
          </NodeAttachments>
        )}
        {onConnect && (
          <ConnectionOverlay onConnect={onConnect} containerRef={containerRef} />
        )}
      </ReactFlow>
      {onDeleteEdge && (
        <EdgeScissors onDeleteEdge={onDeleteEdge} containerRef={containerRef} />
      )}
    </div>
  );
});

function NodeEditorWrapper(props: { data: NodeEditorData }) {
  return <NodeEditor {...props.data} />;
}

function ImageNodeWrapper(props: { data: NodeEditorData }) {
  return <ImageNode {...props.data} />;
}

function FileNodeWrapper(props: { data: NodeEditorData }) {
  return <FileNode {...props.data} />;
}

function MapNodeWrapper(props: { data: NodeEditorData }) {
  // 提取 onMaximize 后从 data 中删除（xyflow 不允许 props.data 含未知字段警告）
  const { onMaximize, ...rest } = props.data;
  return <MapNode {...rest} onMaximize={onMaximize} />;
}

const GENERIC_ICONS: Record<string, { icon: string; color: string; label: string }> = {
  sensor: { icon: '📡', color: '#ef4444', label: '传感器' },
  template: { icon: '📋', color: '#64748b', label: '模板' },
  filter: { icon: '🔍', color: '#ec4899', label: '过滤' },
  aggregate: { icon: '📊', color: '#ec4899', label: '聚合' },
  spatial: { icon: '🗺️', color: '#059669', label: '空间运算' },
  convert: { icon: '🔄', color: '#14b8a6', label: '格式转换' },
  statistics: { icon: '📈', color: '#f97316', label: '统计' },
  merge: { icon: '🔗', color: '#8b5cf6', label: '合并' },
  'image-ai': { icon: '👁️', color: '#f59e0b', label: '图像识别' },
  'spatial-ai': { icon: '🧠', color: '#059669', label: '空间分析AI' },
  predict: { icon: '🔮', color: '#7c3aed', label: '预测模型' },
  'export-file': { icon: '💾', color: '#22c55e', label: '文件导出' },
  'export-ppt': { icon: '📑', color: '#22c55e', label: 'PPT导出' },
  'export-json': { icon: '📤', color: '#22c55e', label: 'JSON导出' },
  report: { icon: '📄', color: '#22c55e', label: '报告生成' },
  chart: { icon: '📉', color: '#8b5cf6', label: '图表' },
  table: { icon: '📋', color: '#6366f1', label: '表格' },
  '3d-viewer': { icon: '🌍', color: '#10b981', label: '3D视图' },
};

function GenericNodeWrapper(props: { data: NodeEditorData }) {
  const meta = GENERIC_ICONS[props.data.title] ?? { icon: '⚙️', color: '#64748b', label: '节点' };
  return <GenericNode {...props.data} icon={meta.icon} color={meta.color} label={meta.label} />;
}