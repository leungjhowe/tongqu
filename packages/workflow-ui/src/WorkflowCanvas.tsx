import { useCallback, useMemo, memo, useRef, useState, type CSSProperties } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useReactFlow,
  type NodeChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './workflow.scss';
import type { WorkflowGraph, WorkflowNode, NodeExecutionStatus, NodeDataVersion } from '@tongqu/workflow-core';
import NodeEditor from './NodeEditor';
import NodeAttachments from './NodeAttachments';
import { getNodeFieldHints, getCrsWarning, type InlineHints } from './nodeFieldHints';
import FloatingEdge from './FloatingEdge';
import ConnectionOverlay from './ConnectionOverlay';
import EdgeScissors from './EdgeScissors';
import ImageNode from './nodes/ImageNode';
import FileNode from './nodes/FileNode';
import MapNode from './nodes/MapNode';
import GenericNode from './nodes/GenericNode';
import ChartNode from './nodes/ChartNode';
import TableNode from './nodes/TableNode';
import { getGenericNodeMeta } from './genericNodeMeta';

export interface NodeChatMessage {
  id: string;
  role: 'user' | 'ai';
  content: string;
}

export interface NodeEditorData extends Record<string, unknown> {
  title: string;
  /** 节点类型 — 渲染层按 type 查图标/配色（不能用 title，title 是用户可改的中文标题） */
  type: WorkflowNode['type'];
  params: Record<string, unknown>;
  versions?: NodeDataVersion[];
  active: boolean;
  /**
   * 节点执行产出（Run 后由外部传入）。
   * view 类节点（chart/table）靠它渲染真实数据；
   * view.ts 返回 `{type:'view', viewType, data}`，真实数据在 `.data`。
   */
  output?: unknown;
  messages: NodeChatMessage[];
  draft: string;
  pending: boolean;
  /** 节点执行状态（Run 后由 WorkspaceProject 实时驱动） */
  status?: NodeExecutionStatus;
  /** 节点助手错误：只用于强调节点边框，不触碰节点数据。 */
  chatError?: string;
  onTitleChange: (title: string) => void;
  onContentChange: (content: string) => void;
  /**
   * 节点内联参数编辑器 —— 参数变更回调。
   *
   * ComfyUI 风格的参数行直接写在节点内容区里，改完立刻写回 graph。
   * 可选：只有需要内联参数编辑的节点组件（GenericNode / MapNode）才消费它。
   * NodeEditor 这类内容型节点不用。
   */
  onParamsChange?: (params: Record<string, unknown>) => void;
  /** 节点专属字段提示（枚举下拉 + 说明 + 坐标系警告） */
  fieldHints?: InlineHints | null;
  /** 坐标系与底图的冲突提示 */
  crsWarning?: string | null;
  onDraftChange: (text: string) => void;
  onSend: () => void;
  onWidthChange: (width: number) => void;
  /** 地图节点专用 — 触发跳转到全屏地图页 */
  onMaximize?: () => void;
  onRestoreVersion?: (version: NodeDataVersion) => void;
}

export interface WorkflowCanvasProps {
  graph: WorkflowGraph;
  activeNodeId: string | null;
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
  onRestoreNodeVersion?: (nodeId: string, version: NodeDataVersion) => void;
  messages: Map<string, NodeChatMessage[]>;
  drafts: Map<string, string>;
  pendingNodeIds: Set<string>;
  nodeChatErrors?: Map<string, string>;
  onSendChat: (nodeId: string, text: string) => void;
  onDraftChange?: (nodeId: string, text: string) => void;
  /** 自定义吸附内容（如 <ChatPanel />），渲染在激活节点下方 */
  attachment?: React.ReactNode;
  /** 渲染在激活节点上方（如图片上传按钮） */
  attachmentAbove?: React.ReactNode;
  attachmentDragging?: boolean;
  /** Controls body-portaled attachments for keep-alive workspace tabs. */
  attachmentVisible?: boolean;
  readOnly?: boolean;
  /** 地图节点放大回调 — 跳转 /app/map */
  onMaximizeNode?: (nodeId: string) => void;
  /**
   * 节点执行状态映射：nodeId → 'idle' | 'running' | 'success' | 'error'。
   * 传 undefined 等价于全员 idle（默认状态）。
   */
  nodeStatuses?: Record<string, NodeExecutionStatus>;
  /**
   * 节点执行产出映射：nodeId → 该节点的 output。
   * chart / table 等视图节点靠它渲染真实数据。
   * 可选 —— 未 Run 或调用方未接执行结果时传 undefined，节点显示"尚未运行"空态。
   */
  nodeOutputs?: Record<string, unknown>;
  /**
   * 视口平移（pan）开始 / 结束回调。
   *
   * 供外层在 pan 途中做渲染降级 —— 桌面端 WKWebView 上画布浮层的
   * `backdrop-filter` 与 MiniMap 每帧重绘代价很高，且这些层与节点数量无关
   * （3 个节点时一样存在），所以降级要覆盖画布的兄弟浮层，由外层统一处理。
   */
  onPanStart?: () => void;
  onPanEnd?: () => void;
}

/* MiniMap 回调 / 样式 —— 模块级常量，避免每次渲染产生新引用导致 MiniMap 重绘 */
const MINIMAP_NODE_COLOR = (node: { data: Record<string, unknown> }) => {
  if (node.data.status === 'error') return 'hsl(var(--destructive))';
  if (node.data.status === 'success') return 'hsl(var(--success))';
  if (node.data.active || node.data.status === 'running') return 'hsl(var(--primary))';
  return 'hsl(var(--muted-foreground))';
};
const MINIMAP_STYLE: CSSProperties = { backgroundColor: 'hsl(var(--card))' };

export const WorkflowCanvas = memo(function WorkflowCanvas({
  graph,
  activeNodeId,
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
  onRestoreNodeVersion,
  messages,
  drafts,
  pendingNodeIds,
  nodeChatErrors,
  onSendChat,
  onDraftChange,
  attachment,
  attachmentAbove,
  attachmentDragging,
  attachmentVisible = true,
  readOnly = false,
  onMaximizeNode,
  nodeStatuses,
  nodeOutputs,
  onPanStart,
  onPanEnd,
}: WorkflowCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [portalRoot, setPortalRoot] = useState<HTMLDivElement | null>(null);
  const setContainerRef = useCallback((element: HTMLDivElement | null) => {
    containerRef.current = element;
    setPortalRoot(element);
  }, []);
  const nodes = useMemo(
    () =>
      graph.nodes.map((n) => {
        const nodeMessages = messages.get(n.id) ?? [];
        const draft = drafts.get(n.id) ?? '';
        const pending = pendingNodeIds.has(n.id);
        const isActive = activeNodeId === n.id;
        const status = nodeStatuses?.[n.id];
        const chatError = nodeChatErrors?.get(n.id);
        const data: NodeEditorData = {
          title: n.title,
          type: n.type,
          params: n.params,
          versions: n.versions ?? [],
          active: isActive,
          output: nodeOutputs?.[n.id],
          messages: nodeMessages,
          draft,
          pending,
          status,
          chatError,
          onTitleChange: (title: string) =>
            onUpdateNode?.(n.id, { title }),
          onRestoreVersion: (version: NodeDataVersion) => onRestoreNodeVersion?.(n.id, version),
          onContentChange: (content: string) =>
            onUpdateNode?.(n.id, {
              params: { ...n.params, content },
            }),
          // 节点内联参数编辑（ComfyUI 风格）
          onParamsChange: (params: Record<string, unknown>) =>
            onUpdateNode?.(n.id, { params }),
          fieldHints: getNodeFieldHints(n.type),
          crsWarning: getCrsWarning(n.params),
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
          className: chatError ? 'workflow-node--chat-error' : undefined,
          position: n.position ?? { x: 0, y: 0 },
          width: nodeWidth,
          height: nodeWidth,
          data,
        };
      }),
    [graph.nodes, activeNodeId, messages, drafts, pendingNodeIds, nodeChatErrors, onUpdateNode, onRestoreNodeVersion, onSendChat, onDraftChange, onMaximizeNode, nodeStatuses, nodeOutputs]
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
      chart: ChartNodeWrapper,
      table: TableNodeWrapper,
      // 3d-viewer 暂用 GenericNode（引入 Cesium 属后期工作）
      '3d-viewer': GenericNodeWrapper,
    }),
    []
  );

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
    <div ref={setContainerRef} className="workflow-canvas">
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
          onNodeDragStart?.(n.id);
        }}
        onNodeDragStop={(_, n) => {
          onNodeDragStop?.(n.id, n.position);
        }}
        fitView={false}
        defaultViewport={{ x: 0, y: 0, zoom: 1 }}
        minZoom={0.1}
        proOptions={{ hideAttribution: true }}
        // pan 开始 / 结束 —— 外层据此切渲染降级（见 onPanStart 注释）
        onMoveStart={onPanStart}
        onMoveEnd={onPanEnd}
      >
        <Background gap={24} size={1} color="hsl(var(--border-soft))" />
        <Controls aria-label="画布视图控制" />
        <MiniMap ariaLabel="工作流缩略导航，可拖动或缩放定位" pannable zoomable style={MINIMAP_STYLE} maskColor="hsl(var(--background) / 0.7)" nodeColor={MINIMAP_NODE_COLOR} nodeStrokeColor="hsl(var(--border))" />
        {activeNodeId && (attachment || attachmentAbove) && (
          <NodeAttachments activeNodeId={activeNodeId} portalRoot={portalRoot} portalVisible={attachmentVisible} dragging={attachmentDragging} childrenAbove={attachmentAbove}>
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

/**
 * 图标/配色/标签表与查表函数抽到 genericNodeMeta.ts（无 React 依赖，可单测）。
 * 注意必须按 type 查表，不能按 title —— title 是用户可改的中文标题。
 */
function GenericNodeWrapper(props: { data: NodeEditorData }) {
  const meta = getGenericNodeMeta(props.data.type);
  return (
    <GenericNode
      {...props.data}
      onParamsChange={props.data.onParamsChange ?? noopParamsChange}
      versions={props.data.versions}
      onRestoreVersion={props.data.onRestoreVersion}
      icon={meta.icon}
      color={meta.color}
      label={meta.label}
    />
  );
}

/** 兜底：无参数回调时忽略变更（画布总会提供真的实现） */
function noopParamsChange(): void {
  /* noop */
}


/** 图表节点 — ECharts 真实渲染（数据取自 data.output） */
function ChartNodeWrapper(props: { data: NodeEditorData }) {
  return <ChartNode {...props.data} />;
}

/** 表格节点 — 分页表格真实渲染（数据取自 data.output） */
function TableNodeWrapper(props: { data: NodeEditorData }) {
  return <TableNode {...props.data} />;
}
