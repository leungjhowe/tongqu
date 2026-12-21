import { useEffect, useState, useCallback, useRef } from "react";
import { Workflow, PanelRight, MousePointer2, GitBranch, FileQuestion, Crosshair } from "lucide-react";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import { ReactFlowProvider, type NodeChange, useReactFlow } from "@xyflow/react";
import {
  WorkflowCanvas,
  AIChatPanel,
  collectUpstreamContext,
  type NodeChatMessage,
  type AIInputPayload,
} from "@tongqu/workflow-ui";
import {
  getProjectById,
  touchProject,
  saveProjectGraph,
  type Project,
} from "@tongqu/data-core";
import {
  type WorkflowGraph,
  type WorkflowNode,
  type NodeExecutionStatus,
  type NodeDataVersion,
} from "@tongqu/workflow-core";
import WorkflowToolbar from "@/components/workflow/WorkflowToolbar";
import GlobalChatBar from "@/components/workflow/GlobalChatBar";
import RunStatusToolbar from "@/components/workflow/RunStatusToolbar";
import ExecutionLogPanel from "@/components/workflow/ExecutionLogPanel";
import NodeDetailPanel from "@/components/workflow/NodeDetailPanel";
import {
  EMPTY_GRAPH,
  serializeGraph,
  parseGraphData,
} from "@/lib/workflowSerialize";
import { useWorkflowHistory } from "@/hooks/useWorkflowHistory";
import { useWorkflowPersistence } from "@/hooks/useWorkflowPersistence";
import { useWorkflowExecution } from "@/hooks/useWorkflowExecution";
import { useNodeChat } from "@/hooks/useNodeChat";
import { useNodeFactory } from "@/hooks/useNodeFactory";
import { useNodeCRUD } from "@/hooks/useNodeCRUD";
import { useExport } from "@/hooks/useExport";
import { useCompiledGraph } from "@/hooks/useCompiledGraph";
import { useCanvasDrop } from "@/hooks/useCanvasDrop";
import { useMapSyncBack } from "@/hooks/useMapSyncBack";
import { useWorkspaceTabsStore } from "@/stores/workspaceTabsStore";
import { registerWorkspaceSaver } from "@/lib/workspaceSaveRegistry";
import { buildMapMaximizeState } from "@/lib/mapMaximizeState";
import { appendNodeVersion, createNodeVersion, supportsNodeVersions } from "@/lib/nodeVersionHistory";

/* ------------------------------------------------------------------ */
/*  内层组件 — 在 ReactFlowProvider 内，可使用 useReactFlow()          */
/* ------------------------------------------------------------------ */
function WorkspaceCanvas(props: {
  graph: WorkflowGraph;
  activeNodeId: string | null;
  nodeDragging: boolean;
  viewportCenterRef: React.MutableRefObject<(() => { x: number; y: number }) | null>;
  nodeMessages: Map<string, NodeChatMessage[]>;
  nodeDrafts: Map<string, string>;
  nodeChatErrors: Map<string, string>;
  pendingNodeIds: Set<string>;
  nodeStatuses: Record<string, NodeExecutionStatus>;
  nodeOutputs: Record<string, unknown>;
  attachmentVisible: boolean;
  onNodeClick: (nodeId: string) => void;
  onNodeDoubleClick: (nodeId: string) => void;
  onPaneClick: () => void;
  onNodeDragStart: () => void;
  /** pan 开始 / 结束 —— 透传给 WorkflowCanvas，用于切渲染降级 */
  onPanStart?: () => void;
  onPanEnd?: () => void;
  onNodesChange: (changes: NodeChange[]) => void;
  onNodeDragStop: (nodeId: string, position: { x: number; y: number }) => void;
  onConnect: (c: {
    source: string | null;
    target: string | null;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }) => void;
  onDeleteEdge: (edgeId: string) => void;
  onUpdateNode: (nodeId: string, patch: Partial<WorkflowNode>) => void;
  onRestoreNodeVersion: (nodeId: string, version: NodeDataVersion) => void;
  onDraftChange: (nodeId: string, text: string) => void;
  onSendChat: (nodeId: string, text: string, payload?: AIInputPayload) => Promise<void>;
  onAbort: () => void;
  screenToFlowPosRef: React.MutableRefObject<((pos: { x: number; y: number }) => { x: number; y: number }) | null>;
  /** 父组件注册的 focus 回调 */
  focusNodeRef: React.MutableRefObject<((nodeId: string) => void) | null>;
  onMaximizeNode?: (nodeId: string) => void;
}) {
  const {
    graph,
    activeNodeId,
    nodeDragging,
    viewportCenterRef,
    nodeMessages,
    nodeDrafts,
    nodeChatErrors,
    pendingNodeIds,
    nodeStatuses,
    nodeOutputs,
    attachmentVisible,
    onNodeClick,
    onNodeDoubleClick,
    onPaneClick,
    onNodeDragStart,
    onPanStart,
    onPanEnd,
    onNodesChange,
    onNodeDragStop,
    onConnect,
    onDeleteEdge,
    onUpdateNode,
    onRestoreNodeVersion,
    onDraftChange,
    onSendChat,
    onAbort,
    screenToFlowPosRef,
    focusNodeRef,
    onMaximizeNode,
  } = props;

  const rf = useReactFlow();

  // 暴露 screenToFlowPosition 到父组件
  useEffect(() => {
    screenToFlowPosRef.current = (pos: { x: number; y: number }) => rf.screenToFlowPosition(pos);
  }, [rf, screenToFlowPosRef]);

  // 暴露 focusNode 到父组件：飞到节点并选中
  // 直接赋值（每次渲染都刷新），与 WorkflowCanvas 里 viewportCenterRef 的模式一致
  focusNodeRef.current = (nodeId: string) => {
    const node = graph.nodes.find((n) => n.id === nodeId);
    if (!node || !node.position) return;
    const width = (node.params.width as number | undefined) ?? 325;
    const height = width;
    const x = node.position.x + width / 2;
    const y = node.position.y + height / 2;
    // 飞到该节点（带 zoom）
    void rf.setCenter(x, y, { zoom: 1.0, duration: 400 });
  };

  return (
    <WorkflowCanvas
      graph={graph}
      activeNodeId={activeNodeId}
      viewportCenterRef={viewportCenterRef}
      messages={nodeMessages}
      drafts={nodeDrafts}
      pendingNodeIds={pendingNodeIds}
      nodeChatErrors={nodeChatErrors}
      onNodeClick={onNodeClick}
      onNodeDoubleClick={onNodeDoubleClick}
      onPaneClick={onPaneClick}
      onNodeDragStart={onNodeDragStart}
      onPanStart={onPanStart}
      onPanEnd={onPanEnd}
      onNodesChange={onNodesChange}
      onNodeDragStop={onNodeDragStop}
      onConnect={onConnect}
      onDeleteEdge={onDeleteEdge}
      onUpdateNode={onUpdateNode}
      onRestoreNodeVersion={onRestoreNodeVersion}
      onDraftChange={onDraftChange}
      onSendChat={onSendChat}
      onMaximizeNode={onMaximizeNode}
      nodeStatuses={nodeStatuses}
      nodeOutputs={nodeOutputs}
      attachmentDragging={nodeDragging}
      attachmentVisible={attachmentVisible}
      attachmentAbove={
        activeNodeId ? (() => {
          const activeNode = graph.nodes.find((n) => n.id === activeNodeId);
          if (activeNode?.type === 'image') {
            return (
              <div className="w-[480px] flex justify-center">
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  id="image-node-upload"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const dataUrl = reader.result as string;
                      onUpdateNode(activeNodeId, {
                        params: {
                          ...(activeNode.params ?? {}),
                          src: dataUrl,
                          name: file.name,
                          size: file.size,
                          mimeType: file.type,
                        },
                      });
                    };
                    reader.readAsDataURL(file);
                  }}
                />
                <label
                  htmlFor="image-node-upload"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-dashed border-border hover:border-primary/50 hover:bg-secondary/50 cursor-pointer text-muted-foreground hover:text-primary transition-colors text-xs"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></svg>
                  上传图片
                </label>
              </div>
            );
          }
          return null;
        })() : undefined
      }
      attachment={
        activeNodeId ? (() => {
          const activeNode = graph.nodes.find((n) => n.id === activeNodeId);
          // 通用上游上下文采集
          const upstreamCtx = collectUpstreamContext(graph, activeNodeId);
          const inputImage = upstreamCtx.images[0]?.src;
          return (
            <AIChatPanel
              draft={nodeDrafts.get(activeNodeId)}
              onDraftChange={(text) => onDraftChange(activeNodeId, text)}
              content={
                (activeNode?.params.content as string | undefined) ?? ''
              }
              messages={nodeMessages.get(activeNodeId) ?? []}
              error={nodeChatErrors.get(activeNodeId)}
              pending={pendingNodeIds.has(activeNodeId)}
              nodeType={activeNode?.type ?? 'text'}
              inputImage={inputImage}
              onSend={(text) => {
                if (text.trim()) void onSendChat(activeNodeId, text);
              }}
              onAbort={onAbort}
            />
          );
        })() : undefined
      }
    />
  );
}

/* ------------------------------------------------------------------ */
/*  外层页面组件                                                      */
/* ------------------------------------------------------------------ */
export default function WorkspaceProject({ projectId, workspaceActive = true }: { projectId?: string; workspaceActive?: boolean } = {}) {
  const params = useParams<{ id: string }>();
  /**
   * projectId 优先取 prop —— 标签栏 keep-alive 时实例由 WorkspaceHost 渲染，
   * 不再挂在 `/app/workspace/:id` 路由下，`useParams` 拿到的是别人的 id。
   * 缺省回退到 useParams，保持直接走路由时（单标签）行为不变。
   */
  const id = projectId ?? params.id;
  const location = useLocation();
  const navigate = useNavigate();
  // 从模板创建时，路由 state 携带初始图（优先级高于持久化 graph_data）
  const initialGraphFromTemplate = location.state?.initialGraph as
    | WorkflowGraph
    | undefined;
  const [compileNotice, setCompileNotice] = useState<string | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [graph, setGraph] = useState<WorkflowGraph>(EMPTY_GRAPH);
  // 双击激活的节点（编辑器展开）
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  // 拖动中标识 — 隐藏吸附浮层
  const [nodeDragging, setNodeDragging] = useState(false);
  const handleDragStart = useCallback(() => setNodeDragging(true), []);

  // 节点对话状态（nodeMessages / nodeDrafts / pendingNodeIds）— 见 useNodeChat()
  // 操作历史（最多 HISTORY_LIMIT 条）— 见 useWorkflowHistory()
  // 工作流执行状态 — 见 useWorkflowExecution() hook
  // 节点最新状态：'success' | 'error' | 'idle'

  // 始终指向最新的 graph，让 chat 回调不需要把它列为依赖
  const graphRef = useRef(graph);
  graphRef.current = graph;

  // 暴露 focus 方法给内层 WorkspaceCanvas 设置
  const focusNodeRef = useRef<((nodeId: string) => void) | null>(null);

  // Viewport center callback — populated by WorkflowCanvas
  const viewportCenterRef = useRef<(() => { x: number; y: number }) | null>(null);

  /** 工作流持久化（hook — 改动只留内存标脏，显式保存才落库） */
  const { markDirty, save, markSaved, isDirty } = useWorkflowPersistence({
    projectId: id,
    graphRef,
  });

  /**
   * pan 开始 / 结束 —— **只给性能记录器打点，不做任何渲染降级**。
   *
   * 这里原本会给根容器挂 `.rf-panning`，用 `backdrop-filter: none !important`
   * 一次性关掉全树 331 个元素的模糊层。**实测证明它就是卡顿源本身，已删除**
   * （样式见 globals.scss 末尾的说明注释）。
   *
   * 真实 Tauri 窗口（WKWebView）的记录器数据：19 次 pan 里 4 次出现半秒级冻结
   * （dt = 1177 / 819 / 540 / 448 ms），冻结起点全部落在按下后 6-17ms，与这个
   * `classList.add` 的偏移（0-1ms）几乎重合。冻结期间事件循环心跳（50ms setTimeout）
   * 最大间隔仅 51-56ms，且同窗口记到 530 次 pointermove —— 主线程活着、事件处理
   * 正常，但 rAF 一次都没派发 ⇒ 阻塞在合成器 / GPU 层。拆除 5 个真实 backdrop-blur
   * 层会迫使 WKWebView 重建整棵图层树，这就是那半秒。
   *
   * 现在 pan 期间零 DOM 操作、零样式变更、零 React 重渲染。
   */
  const handlePanStart = useCallback(() => {
    // 记录器打点（未安装时为 undefined，可选调用即可）
    window.__panRecorderHook?.('moveStart');
  }, []);

  const handlePanEnd = useCallback(() => {
    window.__panRecorderHook?.('moveEnd');
  }, []);

  /** 把「有未落库改动」上报给标签栏，让标签显示圆点。 */
  const setTabDirty = useWorkspaceTabsStore((s) => s.setDirty);
  useEffect(() => {
    if (id) setTabDirty(id, isDirty);
  }, [id, isDirty, setTabDirty]);

  /**
   * 注册保存回调到全局注册表 —— 让标签栏保存按钮 / 关闭确认框 / 窗口关闭
   * 拦截都能保存本实例（graph state 只存在于这里）。
   *
   * 所有实例都要注册（不只是前台）：关闭应用窗口时需要能保存后台标签。
   */
  useEffect(() => {
    if (!id) return;
    return registerWorkspaceSaver(id, save);
  }, [id, save]);

  /**
   * mutation 入口：更新 state **并置脏**（ComfyUI 语义：改动只留内存，
   * 显式保存才落库）。
   *
   * 下一个值在事件处理器里直接算（不放在 setGraph 的 updater 里）——
   * React 19 StrictMode 下 updater 会跑两次，且渲染阶段产生副作用是反模式。
   * `graphRef.current` 必须**同步**赋值：同一事件里连续调 updateGraph 时，
   * 第二次要读到第一次的 next。
   */
  const updateGraph = useCallback(
    (updater: WorkflowGraph | ((prev: WorkflowGraph) => WorkflowGraph)) => {
      const prev = graphRef.current;
      const next =
        typeof updater === "function"
          ? (updater as (p: WorkflowGraph) => WorkflowGraph)(prev)
          : updater;
      graphRef.current = next; // 同步 ref —— 链式调用安全
      setGraph(next);
      markDirty(); // 只置脏：不序列化、不落库、不调度定时器
    },
    [markDirty],
  );

  /**
   * 只更新 state、**不置脏**的 mutation 入口 —— 专供高频瞬时更新用。
   *
   * 唯一使用点是拖拽途中的 position 回写（onNodesChange）：React Flow 受控模式
   * 必须回写 position 否则节点弹回原位，但每步都走 updateGraph 会让脏标记
   * 在拖拽途中反复抖动（且历史上还会触发全图 JSON.stringify）。
   *
   * 松手时 `onNodeDragStop` → `handleUpdateNode` → `updateGraph` 统一置脏。
   */
  const updateGraphTransient = useCallback(
    (updater: (prev: WorkflowGraph) => WorkflowGraph) => {
      setGraph((prev) => {
        const next = updater(prev);
        graphRef.current = next; // 同步 ref（松手置脏时要读到最新位置）
        return next;
      });
    },
    [],
  );

  /** 工作流操作历史（hook — 抽到 useWorkflowHistory） */
  const {
    history,
    pushHistory,
    recordNodeMove,
    restoreHistory,
    clearHistory,
  } = useWorkflowHistory(graphRef, updateGraph, setActiveNodeId);

  /** 工作流执行（hook — 抽到 useWorkflowExecution） */
  const {
    executing,
    executionResult,
    nodeOutputs,
    nodeStatuses,
    run: runWorkflow,
    clearStatuses: clearNodeStatuses,
    clearResult: clearExecutionResult,
    restoreNodeOutput,
  } = useWorkflowExecution({ graphRef, projectId: id });

  /** 节点对话状态（hook — 抽到 useNodeChat） */
  const {
    nodeMessages,
    nodeDrafts,
    pendingNodeIds,
    nodeChatErrors,
    setDraft: handleDraftChange,
    sendChat: handleSendChat,
    abortChat: handleAbort,
  } = useNodeChat({ graphRef, updateGraph });

  /** 节点创建工厂 — 抽到 useNodeFactory（位置算法 + 默认参数表） */
  const { addNode: handleAddNode } = useNodeFactory({
    graphRef,
    updateGraph,
    pushHistory,
    viewportCenterRef,
    onAdded: setActiveNodeId,
  });

  /** 节点 / 连线 CRUD — 抽到 useNodeCRUD */
  const {
    updateNode: handleUpdateNode,
    deleteNode: handleDeleteNodeRaw,
    connect: handleConnect,
    deleteEdge: handleDeleteEdge,
    focusNode: handleFocusNode,
  } = useNodeCRUD({
    graphRef,
    updateGraph,
    pushHistory,
    setActiveNodeId,
    focusNodeRef,
  });

  const handleVersionedUpdateNode = useCallback((nodeId: string, patch: Partial<WorkflowNode>) => {
    const current = graphRef.current.nodes.find((node) => node.id === nodeId);
    if (!current || !supportsNodeVersions(current.type)) {
      handleUpdateNode(nodeId, patch);
      return;
    }
    const changesData = (patch.params && JSON.stringify(patch.params) !== JSON.stringify(current.params)) ||
      (patch.title !== undefined && patch.title !== current.title);
    if (!changesData) {
      handleUpdateNode(nodeId, patch);
      return;
    }
    const baseline = createNodeVersion(current, nodeDrafts.get(nodeId) ?? '', nodeOutputs[nodeId]);
    updateGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((node) => {
        if (node.id !== nodeId) return node;
        const withVersion = appendNodeVersion(node, baseline, true);
        return { ...withVersion, ...patch };
      }),
    }));
  }, [handleUpdateNode, nodeDrafts, nodeOutputs, updateGraph]);

  const handleRestoreNodeVersion = useCallback((nodeId: string, version: NodeDataVersion) => {
    updateGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((node) => node.id === nodeId
        ? { ...node, title: version.title, params: structuredClone(version.params) }
        : node),
    }));
    handleDraftChange(nodeId, version.prompt);
    restoreNodeOutput(nodeId, version.output);
    clearNodeStatuses();
    clearExecutionResult();
  }, [updateGraph, handleDraftChange, restoreNodeOutput, clearNodeStatuses, clearExecutionResult]);

  const handleSendChatWithVersions = useCallback(async (nodeId: string, text: string, payload?: AIInputPayload) => {
    const before = graphRef.current.nodes.find((node) => node.id === nodeId);
    const succeeded = await handleSendChat(nodeId, text, payload);
    const after = graphRef.current.nodes.find((node) => node.id === nodeId);
    if (!succeeded || !before || !after || !supportsNodeVersions(after.type)) return;
    const nextVersion = createNodeVersion(after, text);
    updateGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((node) => node.id === nodeId ? appendNodeVersion(node, nextVersion) : node),
    }));
  }, [handleSendChat, updateGraph]);

  // Map-data output is generated during workflow execution, so checkpoint its
  // parameters, prompt and GeoJSON together for a genuinely restorable version.
  useEffect(() => {
    if (!executionResult) return;
    const generated = graphRef.current.nodes.filter((node) => node.type === 'map-data' && executionResult.outputs[node.id] != null);
    if (generated.length === 0) return;
    const nextNodes = graphRef.current.nodes.map((node) => {
        if (node.type !== 'map-data' || executionResult.outputs[node.id] == null) return node;
        const upstreamPrompt = collectUpstreamContext(graphRef.current, node.id).texts.map((item) => item.content).join('\n');
        const prompt = (typeof node.params.prompt === 'string' && node.params.prompt.trim()) || upstreamPrompt;
        const version = createNodeVersion(node, prompt, executionResult.outputs[node.id]);
        return appendNodeVersion(node, version);
      });
    if (nextNodes.some((node, index) => node !== graphRef.current.nodes[index])) {
      updateGraph((prev) => ({ ...prev, nodes: prev.nodes.map((node) => nextNodes.find((next) => next.id === node.id) ?? node) }));
    }
  }, [executionResult, updateGraph, graphRef]);
  /** useNodeCRUD 抽走之后 deleteNode 签名从 `() => void` 改为 `(nodeId: string) => void`，
   * 这里适配原来的使用点（keydown useEffect 依赖 activeNodeId）。 */
  const handleDeleteNode = useCallback(() => {
    if (activeNodeId) handleDeleteNodeRaw(activeNodeId);
  }, [activeNodeId, handleDeleteNodeRaw]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    const load = async () => {
      try {
        const p = await getProjectById(id);
        if (!cancelled) {
          setProject(p);
          // 优先级：模板传入的初始图 > 持久化的 graph_data > 空图
          const initial = initialGraphFromTemplate
            ? initialGraphFromTemplate
            : parseGraphData(p?.graphData ?? null, EMPTY_GRAPH);
          setGraph(initial);
          markSaved();
        }
        await touchProject(id);
        // 模板创建的图需立即持久化，避免刷新丢失
        if (!cancelled && initialGraphFromTemplate) {
          await saveProjectGraph(id!, serializeGraph(initialGraphFromTemplate));
        }
      } catch (error) {
        console.warn("[workspace] 项目加载失败", error);
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  /** 双击地图节点 / 点放大按钮 → 跳转到全屏地图页，带上节点上下文 */
  const handleMaximizeNode = useCallback(
    (nodeId: string) => {
      const node = graphRef.current.nodes.find((n) => n.id === nodeId);
      if (!node) return;
      // 把节点当前 layers/center/zoom/title 透传到 MapPage
      navigate("/app/map", {
        state: buildMapMaximizeState(node, nodeOutputs[nodeId], id),
      });
    },
    [id, navigate, nodeOutputs],
  );

  // MapPage → WorkspaceProject 回流同步（暂存 + 自动应用）
  useMapSyncBack({
    location,
    navigate,
    project,
    loading,
    graphRef,
    updateGraph: updateGraph as never,
    pushHistory,
    instanceProjectId: id,
  });

  /** 单击节点：选中（同时激活编辑器） */
  const handleNodeClick = useCallback((nodeId: string) => {
    setActiveNodeId(nodeId);
  }, []);

  /** 双击节点：激活 */
  const handleNodeDoubleClick = useCallback((nodeId: string) => {
    setActiveNodeId(nodeId);
  }, []);

  /** 点击画布空白：取消激活 */
  const handlePaneClick = useCallback(() => {
    setActiveNodeId(null);
  }, []);

  /** 节点拖动结束：保存新位置 + 显示吸附 */
  const handleNodeDragStop = useCallback(
    (nodeId: string, position: { x: number; y: number }) => {
      setNodeDragging(false);
      handleUpdateNode(nodeId, { position });
      // 拖动结束也记一条（hook 内部负责节流：< 1s 跳过）
      recordNodeMove(nodeId);
    },
    [handleUpdateNode, recordNodeMove]
  );

  // chat abort 由 useNodeChat() 内部管理 — handleAbort 从 hook 取得

  // screenToFlowPosition ref — 由 WorkspaceCanvas 内部设置
  const screenToFlowPosRef = useRef<((pos: { x: number; y: number }) => { x: number; y: number }) | null>(null);

  // 画布拖放图片创建节点 — 放在鼠标位置
  const { handleDrop: handleCanvasDrop } = useCanvasDrop({
    updateGraph: updateGraph as never,
    setActiveNodeId,
    handleUpdateNode,
    screenToFlowPosRef,
  });

  // 键盘事件 — Delete 删除选中节点
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!location.pathname.startsWith('/app/workspace/')) return;
      if (id && useWorkspaceTabsStore.getState().activeId !== id) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && activeNodeId) {
        // 不要在有焦点于 input/textarea 时触发
        const target = e.target as HTMLElement | null;
        if (target?.closest('input, textarea, select, button, [contenteditable]')) return;
        e.preventDefault();
        handleDeleteNode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeNodeId, handleDeleteNode, id, location.pathname]);

  // 暴露 handleAddNode 到 window（dev/E2E 用，避开 hover flyout 的脆弱性）
  //
  // ⚠️ keep-alive 下多个实例同时在 DOM 里，每个实例都会跑这个 effect ——
  // 后挂载的会覆盖先挂载的，结果钩子指向了**隐藏的那个实例**，
  // 加的节点跑到后台标签去了。必须只让前台实例注册。
  const isActiveTab = useWorkspaceTabsStore((s) => s.activeId === id);
  useEffect(() => {
    if (!isActiveTab) return;
    (window as any).__workspaceAddNode = handleAddNode;
    return () => {
      delete (window as any).__workspaceAddNode;
    };
  }, [handleAddNode, isActiveTab]);

  /** 节点草稿 / 发送 / 中止 — 由 useNodeChat() hook 提供 */

  /* ---- 连线 / 删除 / 聚焦 / 更新 全部由 useNodeCRUD 提供 ---- */
  /* ---- 历史恢复 ---- 由 useWorkflowHistory 提供 restoreHistory / clearHistory ---- */

  /* ---- 工作流执行 ---- 由 useWorkflowExecution 提供 runWorkflow / abortWorkflow ---- */

  /** 全局 Chat Bar 提交：把自然语言编译为 WorkflowGraph，替换当前画布 */
  const { compileGraph: applyCompiledGraph } = useCompiledGraph({
    updateGraph,
    pushHistory,
  });

  const handleGlobalCompile = useCallback((
    compiled: WorkflowGraph,
    explanation: string,
    previous?: WorkflowGraph,
  ) => {
    applyCompiledGraph(compiled, explanation, previous);
    setCompileNotice(explanation);
  }, [applyCompiledGraph]);

  useEffect(() => {
    const prompt = (location.state as { initialPrompt?: unknown } | null)?.initialPrompt;
    if (typeof prompt !== "string" || !prompt.trim() || loading || !project) return;
    setCompileNotice("描述已保留。创建工作流后，可在底部输入框继续生成流程草案。");
  }, [location.state, loading, project]);

  /* ---- 导出处理 ---- */
  const { handleExport } = useExport({ graph, fileName: project?.name });

  if (loading) {
    return (
      <main className="workflow-state" role="status" aria-label="正在加载工作流">
        <div className="workflow-state__skeleton" aria-hidden><span /><span /><span /></div>
        <p>正在恢复工作流与画布…</p>
      </main>
    );
  }

  if (!project) {
    return (
      <main className="workflow-state">
        <FileQuestion size={28} strokeWidth={1.4} aria-hidden />
        <h1>{loadError ? "暂时无法打开工作流" : "项目不存在"}</h1>
        <p>{loadError ? "读取项目时遇到问题，请返回项目列表后重试。" : "这个项目可能已被移除，请从项目列表打开其他工作流。"}</p>
        <button type="button" className="ui-button ui-button--secondary" onClick={() => navigate("/app/workspace")}>返回项目列表</button>
      </main>
    );
  }

  const activeNode = graph.nodes.find((node) => node.id === activeNodeId) ?? null;

  return (
    <main className="workflow-editor" aria-label="工作流编辑器">
      <header className="workflow-editor__commands">
        <div className="workflow-editor__identity">
          <div className="workflow-editor__mark" aria-hidden><Workflow size={17} strokeWidth={1.6} /></div>
          <div className="min-w-0">
            <span className="workflow-editor__eyebrow">通衢 / 空间分析工作台</span>
            <h1 title={project.name}>{project.name || graph.name}</h1>
            <p><span className="workflow-editor__save-dot" data-dirty={isDirty} aria-hidden />{isDirty ? "有未保存的修改" : "所有修改已保存"}</p>
          </div>
        </div>
        <div className="workflow-editor__actions">
          <button type="button" className="ui-button ui-button--ghost"
            aria-label={inspectorOpen ? "收起节点详情" : "打开节点详情"}
            aria-expanded={inspectorOpen} onClick={() => setInspectorOpen((open) => !open)}>
            <PanelRight aria-hidden /><span className="workflow-editor__inspector-label">节点详情</span>
          </button>
          <RunStatusToolbar executing={executing} executionResult={executionResult}
            hasNodeStatuses={Object.keys(nodeStatuses).length > 0}
            onRun={runWorkflow} onClearStatuses={clearNodeStatuses} />
        </div>
      </header>
      <div className="workflow-editor__body">
      <div className="workflow-editor__canvas">
      <div className="workflow-editor__canvas-index" aria-hidden="true">
        <Crosshair size={13} strokeWidth={1.5} />
        <span>模型空间</span><i />
        <span className="workflow-editor__canvas-index-en">MODEL SPACE</span>
      </div>
      <div className="workflow-editor__dock">
        <WorkflowToolbar onAddNode={handleAddNode} nodes={graph.nodes}
          onSelectNode={handleFocusNode} history={history}
          onRestoreHistory={restoreHistory} onClearHistory={clearHistory}
          graphName={project.name || graph.name} onExport={handleExport} />
      </div>

      {/* 一个 ReactFlowProvider 包住主画布，
          WorkflowCanvas 在内层通过 useReactFlow 拿到 setCenter */}
      <ReactFlowProvider>
        <div className="h-full min-h-0 relative" onDrop={handleCanvasDrop} onDragOver={(e) => e.preventDefault()}>
          <WorkspaceCanvas
            graph={graph}
            activeNodeId={activeNodeId}
            nodeDragging={nodeDragging}
            viewportCenterRef={viewportCenterRef}
            nodeMessages={nodeMessages}
            nodeDrafts={nodeDrafts}
            nodeChatErrors={nodeChatErrors}
            pendingNodeIds={pendingNodeIds}
            nodeStatuses={nodeStatuses}
            nodeOutputs={nodeOutputs}
            attachmentVisible={workspaceActive}
            onNodeClick={handleNodeClick}
            onNodeDoubleClick={handleNodeDoubleClick}
            onPaneClick={handlePaneClick}
            onNodeDragStart={handleDragStart}
            onPanStart={handlePanStart}
            onPanEnd={handlePanEnd}
            onNodesChange={(changes: NodeChange[]) => {
              // React Flow 受控模式必备：必须回写 position，否则节点会弹回原位。
              //
              // 但拖拽途中**只更新 state、不置脏** —— 见 updateGraphTransient。
              // 历史上这里每步都会触发全图 JSON.stringify（节点带图片 base64 /
              // GeoJSON 时是数百 KB），桌面端 WebView 上表现为明显卡顿。
              // 松手后由 onNodeDragStop → updateGraph 统一置脏。
              for (const c of changes) {
                if (c.type === 'position' && c.position) {
                  updateGraphTransient((prev) => ({
                    ...prev,
                    nodes: prev.nodes.map((n) =>
                      n.id === c.id ? { ...n, position: c.position! } : n,
                    ),
                  }));
                }
              }
            }}
            onNodeDragStop={handleNodeDragStop}
            onConnect={handleConnect}
            onDeleteEdge={handleDeleteEdge}
            onUpdateNode={handleVersionedUpdateNode}
            onRestoreNodeVersion={handleRestoreNodeVersion}
            onDraftChange={handleDraftChange}
            onSendChat={handleSendChatWithVersions}
            onAbort={handleAbort}
            screenToFlowPosRef={screenToFlowPosRef}
            focusNodeRef={focusNodeRef}
            onMaximizeNode={handleMaximizeNode}
          />
        </div>
      </ReactFlowProvider>

      {/* 全局 Chat Bar — 底部浮动（节点编辑器展开时让位） */}
      <GlobalChatBar
        onCompile={handleGlobalCompile}
        hasExistingNodes={graph.nodes.length > 0}
        initialPrompt={loading ? undefined : (location.state as { initialPrompt?: unknown } | null)?.initialPrompt}
        currentGraph={graph}
        hidden={!!activeNodeId}
      />

      {compileNotice && (
        <div className="pointer-events-none absolute bottom-20 left-1/2 z-floating w-[min(680px,calc(100vw-32px))] -translate-x-1/2">
          <div className="pointer-events-auto flex items-start justify-between gap-3 rounded-lg border border-border-strong bg-card px-4 py-3 text-caption text-foreground shadow-elevation-2">
            <p className="min-w-0 flex-1">{compileNotice}</p>
            <button
              type="button"
              onClick={() => setCompileNotice(null)}
              className="shrink-0 rounded px-2 py-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="关闭提示"
            >
              知道了
            </button>
          </div>
        </div>
      )}

      </div>
      {inspectorOpen && (
        <div className="workflow-editor__inspector">
          <NodeDetailPanel node={activeNode}
            messages={activeNodeId ? nodeMessages.get(activeNodeId) ?? [] : []}
            draft={activeNodeId ? nodeDrafts.get(activeNodeId) ?? "" : ""}
            onDraftChange={(text) => { if (activeNodeId) handleDraftChange(activeNodeId, text); }}
            onSend={(nodeId, text) => { void handleSendChat(nodeId, text); }}
            onClose={() => setInspectorOpen(false)} onUpdateNode={handleUpdateNode} />
        </div>
      )}
      {/* 工作流运行异常 — 固定在工作台最右侧，失败项可定位到对应节点 */}
      {executionResult?.logs.some((log) => log.level === 'error') && (
        <ExecutionLogPanel
          result={executionResult}
          graph={graph}
          onSelectNode={handleFocusNode}
          onClose={() => {
            clearExecutionResult();
            clearNodeStatuses();
          }}
        />
      )}
      </div>
      <footer className="workflow-editor__footer">
        <span className="workflow-editor__metrics"><span><GitBranch aria-hidden />{graph.nodes.length} 个节点</span><i aria-hidden />{graph.edges.length} 条连线</span>
        <span className="workflow-editor__selection"><MousePointer2 aria-hidden />{activeNode ? activeNode.title : "未选择节点"}</span>
        <span className="workflow-editor__hint">双击编辑内容 · 拖动端口连接 · Delete 删除选中节点</span>
      </footer>
    </main>
  );
}
