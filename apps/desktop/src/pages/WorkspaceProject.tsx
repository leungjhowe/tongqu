import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import { ReactFlowProvider, type NodeChange, useReactFlow } from "@xyflow/react";
import {
  WorkflowCanvas,
  NodeAttachments,
  AIChatPanel,
  renderThumbnailToDataUrl,
  collectUpstreamContext,
  contextToPrompt,
  type NodeChatMessage,
  type AIInputPayload,
  type UpstreamContext,
} from "@tongqu/workflow-ui";
import {
  getProjectById,
  touchProject,
  saveProjectGraph,
  saveProjectThumbnail,
  type Project,
} from "@tongqu/data-core";
import {
  execute,
  type WorkflowGraph,
  type WorkflowNode,
  type ExecutionResult,
  type NodeExecutionStatus,
} from "@tongqu/workflow-core";
import { llm, type LLMMessage } from "@tongqu/ai-core";
import {
  exportWorkflowJson,
  exportWorkflowPng,
  exportWorkflowPdf,
  exportWorkflowPpt,
  type ExportFormat,
} from "@tongqu/export-core";
import WorkflowToolbar from "@/components/workflow/WorkflowToolbar";
import GlobalChatBar from "@/components/workflow/GlobalChatBar";
import type { HistoryEntry } from "@/components/workflow/HistoryPanel";

/** 空工作流图（初始状态）。 */
const EMPTY_GRAPH: WorkflowGraph = { id: "graph", name: "", nodes: [], edges: [] };

/** 历史条目上限 */
const HISTORY_LIMIT = 50;

/** 防抖保存间隔（毫秒）。 */
const SAVE_DEBOUNCE_MS = 1500;

/** 缩略图生成防抖间隔（毫秒） — 比 graph 保存更久，避免频繁 canvas 渲染。 */
const THUMB_DEBOUNCE_MS = 2500;

/** 把 graph 序列化为 JSON 字符串。 */
function serializeGraph(graph: WorkflowGraph): string {
  return JSON.stringify(graph);
}

/** 解析 graph_data，失败时回退到空图。 */
function parseGraphData(
  raw: string | null | undefined,
  fallback: WorkflowGraph,
): WorkflowGraph {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      Array.isArray(parsed.nodes) &&
      Array.isArray(parsed.edges)
    ) {
      return parsed as WorkflowGraph;
    }
  } catch {
    // fallthrough
  }
  return fallback;
}

let nodeCounter = 0;
const nextNodeId = () => `node-${Date.now()}-${++nodeCounter}`;

let historyCounter = 0;
const nextHistoryId = () => `hist-${Date.now()}-${++historyCounter}`;

/* ------------------------------------------------------------------ */
/*  内层组件 — 在 ReactFlowProvider 内，可使用 useReactFlow()          */
/* ------------------------------------------------------------------ */
function WorkspaceCanvas(props: {
  graph: WorkflowGraph;
  activeNodeId: string | null;
  hoverNodeId: string | null;
  nodeDragging: boolean;
  viewportCenterRef: React.MutableRefObject<(() => { x: number; y: number }) | null>;
  nodeMessages: Map<string, NodeChatMessage[]>;
  nodeDrafts: Map<string, string>;
  pendingNodeIds: Set<string>;
  nodeStatuses: Record<string, NodeExecutionStatus>;
  onNodeClick: (nodeId: string) => void;
  onNodeDoubleClick: (nodeId: string) => void;
  onNodeMouseEnter: (id: string) => void;
  onNodeMouseLeave: () => void;
  onPaneClick: () => void;
  onNodeDragStart: () => void;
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
    hoverNodeId,
    nodeDragging,
    viewportCenterRef,
    nodeMessages,
    nodeDrafts,
    pendingNodeIds,
    nodeStatuses,
    onNodeClick,
    onNodeDoubleClick,
    onNodeMouseEnter,
    onNodeMouseLeave,
    onPaneClick,
    onNodeDragStart,
    onNodesChange,
    onNodeDragStop,
    onConnect,
    onDeleteEdge,
    onUpdateNode,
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
      hoverNodeId={hoverNodeId}
      viewportCenterRef={viewportCenterRef}
      messages={nodeMessages}
      drafts={nodeDrafts}
      pendingNodeIds={pendingNodeIds}
      onNodeClick={onNodeClick}
      onNodeDoubleClick={onNodeDoubleClick}
      onNodeMouseEnter={onNodeMouseEnter}
      onNodeMouseLeave={onNodeMouseLeave}
      onPaneClick={onPaneClick}
      onNodeDragStart={onNodeDragStart}
      onNodesChange={onNodesChange}
      onNodeDragStop={onNodeDragStop}
      onConnect={onConnect}
      onDeleteEdge={onDeleteEdge}
      onUpdateNode={onUpdateNode}
      onDraftChange={onDraftChange}
      onSendChat={onSendChat}
      onMaximizeNode={onMaximizeNode}
      nodeStatuses={nodeStatuses}
      attachmentDragging={nodeDragging}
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
              content={
                (activeNode?.params.content as string | undefined) ?? ''
              }
              messages={[]}
              pending={pendingNodeIds.has(activeNodeId)}
              nodeType={activeNode?.type ?? 'text'}
              inputImage={inputImage}
              onContentChange={(v) =>
                onUpdateNode(activeNodeId, {
                  params: {
                    ...(activeNode?.params ?? {}),
                    content: v,
                  },
                })
              }
              onSend={(text) => {
                if (text.trim()) void onSendChat(activeNodeId, text);
              }}
              onPayloadSend={(payload) => {
                void onSendChat(activeNodeId, payload.text, payload);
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
export default function WorkspaceProject() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  // 从模板创建时，路由 state 携带初始图（优先级高于持久化 graph_data）
  const initialGraphFromTemplate = location.state?.initialGraph as
    | WorkflowGraph
    | undefined;
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [graph, setGraph] = useState<WorkflowGraph>(EMPTY_GRAPH);
  // 双击激活的节点（编辑器展开）
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null);
  // 拖动中标识 — 隐藏吸附浮层
  const [nodeDragging, setNodeDragging] = useState(false);
  const handleDragStart = useCallback(() => setNodeDragging(true), []);

  const [nodeMessages, setNodeMessages] = useState<Map<string, NodeChatMessage[]>>(
    () => new Map()
  );
  const [nodeDrafts, setNodeDrafts] = useState<Map<string, string>>(
    () => new Map()
  );
  // AI 正在响应的节点（用于显示"AI 思考中"）
  const [pendingNodeIds, setPendingNodeIds] = useState<Set<string>>(
    () => new Set()
  );

  // 操作历史（最多 HISTORY_LIMIT 条）
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  // 工作流执行状态
  const [executing, setExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<ExecutionResult | null>(null);
  // 节点最新状态：'success' | 'error' | 'idle'
  const [nodeStatuses, setNodeStatuses] = useState<Record<string, NodeExecutionStatus>>({});

  const msgCounter = useRef(0);
  // 始终指向最新的 graph，让 chat 回调不需要把它列为依赖
  const graphRef = useRef(graph);
  graphRef.current = graph;

  // 上次成功保存的序列化 — 用于避免无变化时重复写入
  const lastSavedRef = useRef<string>(serializeGraph(EMPTY_GRAPH));
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 缩略图防抖定时器与最近一次生成的 data URL
  const thumbTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastThumbRef = useRef<string | null>(null);

  // 暴露 focus 方法给内层 WorkspaceCanvas 设置
  const focusNodeRef = useRef<((nodeId: string) => void) | null>(null);

  // Viewport center callback — populated by WorkflowCanvas
  const viewportCenterRef = useRef<(() => { x: number; y: number }) | null>(null);

  // 卸载前冲洗一次待保存数据，避免最后一刻改动丢失
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        // 强制保存（navigate / 卸载场景）
        if (id) {
          const latest = serializeGraph(graphRef.current);
          if (latest !== lastSavedRef.current) {
            lastSavedRef.current = latest;
            void saveProjectGraph(id, latest).catch((e) => {
              console.warn('[workspace] unmount flush 保存失败:', e);
            });
          }
        }
      }
      if (thumbTimerRef.current) {
        clearTimeout(thumbTimerRef.current);
        thumbTimerRef.current = null;
      }
    };
  }, [id]);

  /** 防抖保存图到数据库。只存 graph_data + updated_at。 */
  const persistGraph = useCallback((next: WorkflowGraph) => {
    if (!id) return;
    const serialized = serializeGraph(next);
    if (serialized === lastSavedRef.current) return; // 没有变化，跳过

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      // 闭包内重新读取最新序列化（防过期）
      const latest = serializeGraph(graphRef.current);
      if (latest === lastSavedRef.current) return;
      lastSavedRef.current = latest;
      void saveProjectGraph(id, latest).catch((e) => {
        console.warn("[workspace] 保存图失败:", e);
      });
    }, SAVE_DEBOUNCE_MS);

    // 缩略图独立防抖（比 graph 更久，避免频繁 canvas 渲染）
    scheduleThumbnail(next);
  }, [id]);

  /**
   * mutation 入口：更新 state 并触发防抖持久化。
   * 与 setGraph 形态一致（支持直接值或 updater），但初始加载请直接用 setGraph。
   */
  const updateGraph = useCallback(
    (updater: WorkflowGraph | ((prev: WorkflowGraph) => WorkflowGraph)) => {
      setGraph((prev) => {
        const next =
          typeof updater === "function"
            ? (updater as (p: WorkflowGraph) => WorkflowGraph)(prev)
            : updater;
        graphRef.current = next; // 同步 ref
        persistGraph(next); // 调度防抖保存
        return next;
      });
    },
    [persistGraph],
  );

  /** 防抖生成并保存缩略图。 */
  const scheduleThumbnail = useCallback((next: WorkflowGraph) => {
    if (thumbTimerRef.current) clearTimeout(thumbTimerRef.current);
    thumbTimerRef.current = setTimeout(() => {
      thumbTimerRef.current = null;
      const dataUrl = renderThumbnailToDataUrl(next);
      if (!dataUrl) return;
      if (dataUrl === lastThumbRef.current) return;
      lastThumbRef.current = dataUrl;
      void saveProjectThumbnail(id!, dataUrl).catch((e) => {
        console.warn("[workspace] 保存缩略图失败:", e);
      });
    }, THUMB_DEBOUNCE_MS);
  }, [id]);

  /** 追加一条历史记录（保留 snapshot 以便恢复） */
  const pushHistory = useCallback(
    (type: HistoryEntry["type"], description: string) => {
      setHistory((prev) => {
        const entry: HistoryEntry = {
          id: nextHistoryId(),
          ts: Date.now(),
          type,
          description,
          // 深拷贝当前 graph 快照（用于恢复）
          snapshot: structuredClone(graphRef.current),
        };
        const next = [entry, ...prev];
        return next.slice(0, HISTORY_LIMIT);
      });
    },
    []
  );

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
          lastSavedRef.current = serializeGraph(initial);
        }
        await touchProject(id);
        // 模板创建的图需立即持久化，避免刷新丢失
        if (!cancelled && initialGraphFromTemplate) {
          await saveProjectGraph(id!, serializeGraph(initialGraphFromTemplate));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  /** 更新节点局部字段（title/type/params） */
  const handleUpdateNode = useCallback(
    (nodeId: string, patch: Partial<WorkflowNode>) => {
      updateGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === nodeId ? { ...n, ...patch } : n
        ),
      }));
    },
    [updateGraph]
  );

  /** 双击地图节点 / 点放大按钮 → 跳转到全屏地图页，带上节点上下文 */
  const handleMaximizeNode = useCallback(
    (nodeId: string) => {
      const node = graphRef.current.nodes.find((n) => n.id === nodeId);
      if (!node) return;
      // 把节点当前 layers/center/zoom/title 透传到 MapPage
      navigate("/app/map", {
        state: {
          source: "workspace",
          projectId: id,
          nodeId: node.id,
          nodeTitle: node.title,
          nodeType: node.type,
          layers: (node.params.layers as unknown[]) ?? [],
          center: (node.params.center as [number, number] | undefined) ?? undefined,
          zoom: (node.params.zoom as number | undefined) ?? undefined,
        },
      });
    },
    [id, navigate],
  );

  /** MapPage 上传 GeoJSON 后同步回画布 → 更新节点的 params.layers */
  const handleMapLayersChange = useCallback(
    (nodeId: string, layers: unknown[]) => {
      updateGraph((g) => ({
        ...g,
        nodes: g.nodes.map((n) =>
          n.id === nodeId
            ? { ...n, params: { ...n.params, layers: layers as never[] } }
            : n,
        ),
      }));
      pushHistory('other', `同步地图图层 (${layers.length} 个)`);
    },
    [updateGraph, pushHistory],
  );

  // 暂存 MapPage 回流数据，等待 graph 加载完成后应用
  const pendingMapSyncRef = useRef<{ nodeId: string; layers: unknown[] } | null>(null);

  // 监听 MapPage 回流：location.state.fromMap
  // 重要：必须在 graph 已加载后才能应用，不然会用 EMPTY_GRAPH 的空 nodes 把 graph_data 覆盖成空
  useEffect(() => {
    const state = location.state as
      | { fromMap?: boolean; nodeId?: string; layers?: unknown[] }
      | null;
    if (!state?.fromMap || !state.nodeId || !Array.isArray(state.layers)) return;
    // 如果 graph 已加载且包含目标节点 → 直接应用；否则暂存等 graph 加载
    const targetExists = graphRef.current.nodes.some((n) => n.id === state.nodeId);
    if (targetExists) {
      handleMapLayersChange(state.nodeId, state.layers);
      navigate(location.pathname, { replace: true, state: null });
    } else {
      pendingMapSyncRef.current = { nodeId: state.nodeId, layers: state.layers };
    }
  }, [location.state, location.pathname, navigate, handleMapLayersChange]);

  // loadProject 完成后，检查暂存的回流
  useEffect(() => {
    if (!project || loading) return;
    const pending = pendingMapSyncRef.current;
    if (!pending) return;
    const targetExists = graphRef.current.nodes.some((n) => n.id === pending.nodeId);
    if (!targetExists) return;
    handleMapLayersChange(pending.nodeId, pending.layers);
    pendingMapSyncRef.current = null;
    navigate(location.pathname, { replace: true, state: null });
  }, [project, loading, navigate, handleMapLayersChange]);

  /** 从左侧工具栏新增节点 */
  const handleAddNode = useCallback((_type: WorkflowNode["type"]) => {
    const nodeId = nextNodeId();
    const nodeSize = 325;
    const baseOffset = 50;
    const randomRange = 30;

    // 计算视口中心（flow 坐标）
    const center = viewportCenterRef.current?.() ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    // 节点左上角 = 中心 - 半宽
    const cx = center.x - nodeSize / 2;
    const cy = center.y - nodeSize / 2;

    const currentNodes = graphRef.current.nodes;
    let position: { x: number; y: number };

    if (currentNodes.length === 0) {
      // 空画布：正中间
      position = { x: cx, y: cy };
    } else {
      // 逆时针 4 方位偏移: 左上 → 右上 → 右下 → 左下
      const cycle = (currentNodes.length - 1) % 4;
      const randX = (Math.random() - 0.5) * 2 * randomRange;
      const randY = (Math.random() - 0.5) * 2 * randomRange;
      switch (cycle) {
        case 0: // 左上
          position = { x: cx - baseOffset + randX, y: cy - baseOffset + randY };
          break;
        case 1: // 右上
          position = { x: cx + baseOffset + randX, y: cy - baseOffset + randY };
          break;
        case 2: // 右下
          position = { x: cx + baseOffset + randX, y: cy + baseOffset + randY };
          break;
        case 3: // 左下
        default:
          position = { x: cx - baseOffset + randX, y: cy + baseOffset + randY };
          break;
      }
    }

    // 根据节点类型生成默认参数（统一 325px 尺寸）
    const getNodeDefaults = (type: WorkflowNode["type"]): { title: string; params: Record<string, unknown> } => {
      const base = { width: 325, height: 325 };
      switch (type) {
        case 'text': case 'data': case 'text-gen':
          return { title: type === 'text-gen' ? 'AI 文本' : '文本节点', params: { content: '', ...base } };
        case 'image':
          return { title: '图片节点', params: { src: '', ...base } };
        case 'file':
          return { title: '文件节点', params: { name: '', size: 0, mimeType: '', ...base } };
        case 'map-data':
          return { title: '地图数据', params: { layers: [], center: [116.4, 39.9], zoom: 10, ...base } };
        case 'convert':
          return { title: '格式转换', params: { from: 'csv', to: 'json', ...base } };
        case 'filter':
          return { title: '数据过滤', params: { conditions: [], logic: 'and', ...base } };
        case 'aggregate':
          return { title: '数据聚合', params: { groupBy: [], aggregations: [], ...base } };
        case 'export-file': case 'export-json':
          return { title: '文件导出', params: { format: 'json', fileName: 'export', ...base } };
        case 'map':
          return { title: '地图视图', params: { layers: [], center: [116.4, 39.9], zoom: 10, ...base } };
        case 'chart':
          return { title: '图表视图', params: { type: 'bar', x: '', y: '', ...base } };
        case 'table':
          return { title: '表格视图', params: { columns: [], pageSize: 10, ...base } };
        default:
          return { title: type, params: { ...base } };
      }
    };
    const defaults = getNodeDefaults(_type);
    const newNode: WorkflowNode = {
      id: nodeId,
      type: _type,
      title: defaults.title,
      params: defaults.params,
      position,
    };
    updateGraph((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode],
    }));
    requestAnimationFrame(() => {
      setActiveNodeId(nodeId);
    });
    pushHistory("add-node", `新增${newNode.title} (${newNode.id})`);
  }, [pushHistory, updateGraph]);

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
      // 拖动结束也记一条（轻量描述，不记录 snapshot 以免频繁）
      setHistory((prev) => {
        // 避免过于频繁：若最近一条也是拖动类且 < 1s，则跳过
        const last = prev[0];
        if (last && last.type === "update-node" && last.description.startsWith("移动节点") && Date.now() - last.ts < 1000) {
          return prev;
        }
        const entry: HistoryEntry = {
          id: nextHistoryId(),
          ts: Date.now(),
          type: "update-node",
          description: `移动节点 ${nodeId}`,
          snapshot: structuredClone(graphRef.current),
        };
        return [entry, ...prev].slice(0, HISTORY_LIMIT);
      });
    },
    [handleUpdateNode]
  );

  // AbortController — 用于中断 AI 回复
  const abortControllerRef = useRef<AbortController | null>(null);
  const handleAbort = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (activeNodeId) {
      setPendingNodeIds((prev) => { const next = new Set(prev); next.delete(activeNodeId); return next; });
    }
  }, [activeNodeId]);

  // screenToFlowPosition ref — 由 WorkspaceCanvas 内部设置
  const screenToFlowPosRef = useRef<((pos: { x: number; y: number }) => { x: number; y: number }) | null>(null);

  // 画布拖放图片创建节点 — 放在鼠标位置
  const handleCanvasDrop = useCallback((e: React.DragEvent) => {
    const file = e.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    e.preventDefault();
    const nodeId = nextNodeId();
    const nodeSize = 325;
    const flowPos = screenToFlowPosRef.current?.({ x: e.clientX, y: e.clientY }) ?? { x: e.clientX, y: e.clientY };
    const position = { x: flowPos.x - nodeSize / 2, y: flowPos.y - nodeSize / 2 };
    const newNode: WorkflowNode = {
      id: nodeId,
      type: 'image',
      title: '图片节点',
      params: { src: '', width: 325, height: 325 },
      position,
    };
    updateGraph((prev) => ({ ...prev, nodes: [...prev.nodes, newNode] }));
    setActiveNodeId(nodeId);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      handleUpdateNode(nodeId, { params: { src: dataUrl, name: file.name, size: file.size, mimeType: file.type, width: 325, height: 325 } });
    };
    reader.readAsDataURL(file);
  }, [updateGraph, handleUpdateNode]);

  // 删除选中节点
  const handleDeleteNode = useCallback(() => {
    if (!activeNodeId) return;
    updateGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== activeNodeId),
      edges: prev.edges.filter((e) => e.source !== activeNodeId && e.target !== activeNodeId),
    }));
    setActiveNodeId(null);
    pushHistory("delete-node", `删除节点 ${activeNodeId}`);
  }, [activeNodeId, updateGraph, pushHistory]);

  // 键盘事件 — Delete 删除选中节点
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && activeNodeId) {
        // 不要在有焦点于 input/textarea 时触发
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        handleDeleteNode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeNodeId, handleDeleteNode]);

  // 暴露 handleAddNode 到 window（dev/E2E 用，避开 hover flyout 的脆弱性）
  useEffect(() => {
    (window as any).__workspaceAddNode = handleAddNode;
    return () => {
      delete (window as any).__workspaceAddNode;
    };
  }, [handleAddNode]);

  /** 更新某节点的草稿（输入框实时绑定） */
  const handleDraftChange = useCallback((nodeId: string, text: string) => {
    setNodeDrafts((prev) => {
      const next = new Map(prev);
      next.set(nodeId, text);
      return next;
    });
  }, []);

  /** 发送节点对话 */
  const handleSendChat = useCallback(
    async (nodeId: string, text: string, payload?: AIInputPayload) => {
      // 1) 用户消息入栈
      msgCounter.current += 1;
      const userMsg: NodeChatMessage = {
        id: `msg-${Date.now()}-${msgCounter.current}`,
        role: "user",
        content: text,
      };
      setNodeMessages((prev) => {
        const next = new Map(prev);
        next.set(nodeId, [...(next.get(nodeId) ?? []), userMsg]);
        return next;
      });
      // 2) 清空草稿
      setNodeDrafts((prev) => {
        const next = new Map(prev);
        next.set(nodeId, "");
        return next;
      });
      // 3) 标记 pending
      setPendingNodeIds((prev) => {
        const next = new Set(prev);
        next.add(nodeId);
        return next;
      });

      // 4) 创建 AbortController
      const controller = new AbortController();
      abortControllerRef.current = controller;

      // 5) 取节点上下文
      const node = graphRef.current.nodes.find((n) => n.id === nodeId);

      // 6) 组装 system 上下文 — 把 mentions/attachments 注入提示
      const mentionLine =
        payload && payload.mentions.length
          ? `\n@提及：${payload.mentions.map((m) => `${m.display}(${m.id})`).join("、")}`
          : "";
      const attachLine =
        payload && payload.attachments.length
          ? `\n附件：${payload.attachments
              .map((a) => `${a.file.name}(${a.type})`)
              .join("、")}`
          : "";

      // 6) 调 LLM — 区分图片节点（文生图/图生图）和文本节点（对话）
      let aiContent: string = '';
      let generatedImageDataUrl: string | null = null;
      const currentModel = llm.getCurrentModel();
      const isImageNode = node?.type === 'image';

      if (!currentModel) {
        aiContent = "请先选择 AI 模型";
      } else {
        try {
          if (isImageNode) {
            // 通用上游上下文采集
            const upstreamCtx = collectUpstreamContext(graphRef.current, nodeId);
            // 图片节点提示词 = 输入框文字 + 上游文本节点内容（否则会丢失详细提示词）
            const upstreamTexts = upstreamCtx.texts.map((t) => t.content).join('\n');
            const prompt = [text.trim(), upstreamTexts].filter(Boolean).join('\n');
            // 图片节点 — 图生图（有参考图）或文生图
            const imgRes = await llm.generateImage({
              model: currentModel.model.id,
              prompt: prompt || '生成一张图片',
              size: "1024x1024",
              image: upstreamCtx.images[0]?.src,
              signal: controller.signal,
            });
            generatedImageDataUrl = imgRes.imageDataUrl ?? imgRes.imageUrl;
            aiContent = generatedImageDataUrl ? "图片已生成" : "图片生成失败";
          } else {
            // 文本节点 — 对话（含上游上下文）
            const upstreamCtx = collectUpstreamContext(graphRef.current, nodeId);
            const upstreamPrompt = contextToPrompt(upstreamCtx);
            // 文本/文本生成节点：直接输出内容本身，避免 AI 回答口吻与客套语
            const nodeInstruction =
              node?.type === 'text' || node?.type === 'text-gen'
                ? '你是文本生成节点。请直接输出用户需要的内容本身，不要添加任何解释、称呼或客套语（如"好的""以下是""我来为您"等），不要复述或转述用户问题；可使用 Markdown（标题/加粗/列表）排版。'
                : '你是 TPS 交通规划 AI 工作流系统的助手。';
            const messages: LLMMessage[] = [
              {
                role: "system",
                content: `${nodeInstruction}\n节点：${node?.title ?? nodeId} (${node?.type ?? "未知"})\n参数：${JSON.stringify(node?.params ?? {})}${mentionLine}${attachLine}${upstreamPrompt ? `\n${upstreamPrompt}` : ''}\n用中文简洁回答，内容精炼。`,
              },
              { role: "user", content: text },
            ];
            const res = await llm.complete({
              model: currentModel.model.id,
              messages,
              maxTokens: 512,
              signal: controller.signal,
            });
            aiContent = res.content;
          }
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') {
            aiContent = '已停止生成';
          } else {
            aiContent = `AI 回复失败：${err instanceof Error ? err.message : "未知错误"}`;
          }
        }
      }

      // 7) AI 消息入栈
      msgCounter.current += 1;
      const aiMsg: NodeChatMessage = {
        id: `msg-${Date.now()}-${msgCounter.current}`,
        role: "ai",
        content: aiContent,
      };
      setNodeMessages((prev) => {
        const next = new Map(prev);
        next.set(nodeId, [...(next.get(nodeId) ?? []), aiMsg]);
        return next;
      });
      // 7) 取消 pending
      setPendingNodeIds((prev) => {
        const next = new Set(prev);
        next.delete(nodeId);
        return next;
      });
      // 8) 更新节点内容为 AI 回复（图片节点显示生成图片）
      updateGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                params: isImageNode && generatedImageDataUrl
                  ? { ...n.params, src: generatedImageDataUrl, content: aiContent }
                  : { ...n.params, content: aiContent },
              }
            : n
        ),
      }));
    },
    []
  );

  /* ---- 连线处理（带历史） ---- */
  const handleConnect = useCallback(
    (c: {
      source: string | null;
      target: string | null;
      sourceHandle?: string | null;
      targetHandle?: string | null;
    }) => {
      if (!c.source || !c.target || c.source === c.target) return;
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
      pushHistory("add-edge", `新增连线 ${c.source} → ${c.target}`);
    },
    [pushHistory, updateGraph]
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      updateGraph((prev) => ({
        ...prev,
        edges: prev.edges.filter((e) => e.id !== edgeId),
      }));
      pushHistory("delete-edge", `删除连线 ${edgeId}`);
    },
    [pushHistory, updateGraph]
  );

  /* ---- 节点聚焦（搜索面板选中后飞到节点） ---- */
  const handleFocusNode = useCallback((nodeId: string) => {
    setActiveNodeId(nodeId);
    // 等 React 状态更新后执行 fly-to（下一帧）
    requestAnimationFrame(() => {
      focusNodeRef.current?.(nodeId);
    });
  }, []);

  /* ---- 历史恢复 ---- */
  const handleRestoreHistory = useCallback(
    (entry: HistoryEntry) => {
      if (entry.snapshot) {
        updateGraph(entry.snapshot);
        setActiveNodeId(null);
      }
    },
    [updateGraph],
  );

  const handleClearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  /* ---- 工作流执行 ---- */
  const handleRunWorkflow = useCallback(async () => {
    if (executing) return;
    setExecuting(true);
    setExecutionResult(null);
    setNodeStatuses({});
    try {
      const result = await execute({
        graph: graphRef.current,
        inputs: {},
        // 依赖注入：LLM（ai-core）和 导出（export-core）。
        // 节点执行器通过 ctx.lm / ctx.export 调用，workflow-core 不直接依赖这两个包。
        lm: {
          complete: (req) => llm.complete(req as Parameters<typeof llm.complete>[0]),
        },
        export: {
          exportPpt: async (input) => {
            const res = await exportWorkflowPpt({
              graph: input.graph,
              format: 'ppt',
              fileName: input.title,
            });
            return {
              fileName: res.filePath ?? `${input.title ?? 'workflow'}.pptx`,
              size: 0,
            };
          },
        },
        // 实时上报：起手设 running / 结束设 success/error，
        // 画布节点边框 + 角标会随进度逐个点亮
        onProgress: (ev) => {
          setNodeStatuses((prev) => ({ ...prev, [ev.nodeId]: ev.status }));
        },
      });
      setExecutionResult(result);
    } catch (err) {
      console.warn("[workspace] 工作流执行失败:", err);
    } finally {
      setExecuting(false);
    }
  }, [executing]);

  /** 全局 Chat Bar 提交：把自然语言编译为 WorkflowGraph，替换当前画布 */
  const handleGlobalCompile = useCallback(
    (compiledGraph: WorkflowGraph, explanation: string) => {
      // 强制布局（即使 LLM 没给 position 也保证能看）
      const nodesWithLayout = compiledGraph.nodes.map((n, i) => ({
        ...n,
        position: n.position ?? { x: i * 360, y: 0 },
      }));
      const next: WorkflowGraph = {
        ...compiledGraph,
        nodes: nodesWithLayout,
      };
      updateGraph(next);
      pushHistory('compile', `AI 编译：${explanation.slice(0, 50)}`);
    },
    [updateGraph, pushHistory],
  );

  /* ---- 导出处理 ---- */
  const handleExport = useCallback(
    async (format: ExportFormat) => {
      const name = project?.name || graph.name || "workflow";
      try {
        if (format === "json" || format === "both") {
          const res = await exportWorkflowJson(graph, name);
          if (!res.success) console.warn("[export] JSON 导出失败:", res.error);
        }
        if (format === "png" || format === "both") {
          // 生成较大尺寸的缩略图用于 PNG 导出
          const dataUrl = renderThumbnailToDataUrl(graph, 1280, 800);
          if (dataUrl) {
            const res = await exportWorkflowPng(dataUrl, name);
            if (!res.success) console.warn("[export] PNG 导出失败:", res.error);
          } else {
            console.warn("[export] PNG 渲染失败");
          }
        }
        if (format === "pdf" || format === "ppt") {
          // 生成中等尺寸缩略图用于嵌入
          const dataUrl = renderThumbnailToDataUrl(graph, 1280, 800);
          const opts = { graph, format, fileName: name, pngDataUrl: dataUrl ?? undefined };
          const res =
            format === "pdf" ? await exportWorkflowPdf(opts) : await exportWorkflowPpt(opts);
          if (!res.success) console.warn(`[export] ${format.toUpperCase()} 导出失败:`, res.error);
        }
      } catch (err) {
        console.warn("[export] 导出异常:", err);
      }
    },
    [graph, project?.name],
  );

  if (loading) {
    return (
      <main className="flex-1 flex items-center justify-center bg-background">
        <div className="text-body text-muted-foreground">加载项目中...</div>
      </main>
    );
  }

  if (!project) {
    return (
      <main className="flex-1 flex items-center justify-center bg-background">
        <div className="text-body text-muted-foreground">项目不存在</div>
      </main>
    );
  }

  return (
    <main className="h-full w-full flex flex-col min-h-0 bg-background relative">
      {/* 顶部工具栏条：运行按钮 + 状态 */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 z-floating flex items-center gap-2 px-3 py-1.5 rounded-full bg-card/90 backdrop-blur-md border border-border shadow-elevation-2">
        <button
          type="button"
          onClick={handleRunWorkflow}
          disabled={executing}
          className="flex items-center gap-1.5 px-3 py-1 rounded-full text-caption font-medium text-primary-foreground bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-base"
        >
          {executing ? (
            <>
              <span className="inline-block w-2 h-2 rounded-full bg-primary-foreground animate-pulse" />
              执行中…
            </>
          ) : (
            <>
              <span className="text-xs">▶</span>
              运行
            </>
          )}
        </button>
        {executionResult && (
          <span className="text-micro text-muted-foreground">
            完成 {executionResult.durationMs.toFixed(0)}ms ·
            {executionResult.logs.filter((l) => l.level === 'error').length} 错误 ·
            {executionResult.logs.filter((l) => l.level === 'info').length} 节点
          </span>
        )}
        {Object.keys(nodeStatuses).length > 0 && (
          <button
            type="button"
            onClick={() => setNodeStatuses({})}
            className="text-micro text-muted-foreground hover:text-foreground px-2 py-0.5 rounded-full hover:bg-secondary transition-colors"
            title="清除节点状态高亮"
            data-testid="clear-node-statuses"
          >
            清除状态
          </button>
        )}
      </div>

      {/* 漂浮胶囊工具栏 */}
      <div className="absolute left-4 top-1/2 -translate-y-1/2 z-floating">
        <WorkflowToolbar
          onAddNode={handleAddNode}
          nodes={graph.nodes}
          onSelectNode={handleFocusNode}
          history={history}
          onRestoreHistory={handleRestoreHistory}
          onClearHistory={handleClearHistory}
          graphName={project?.name || graph.name}
          onExport={handleExport}
        />
      </div>

      {/* 一个 ReactFlowProvider 包住主画布，
          WorkflowCanvas 在内层通过 useReactFlow 拿到 setCenter */}
      <ReactFlowProvider>
        <div className="flex-1 min-h-0 relative" onDrop={handleCanvasDrop} onDragOver={(e) => e.preventDefault()}>
          <WorkspaceCanvas
            graph={graph}
            activeNodeId={activeNodeId}
            hoverNodeId={hoverNodeId}
            nodeDragging={nodeDragging}
            viewportCenterRef={viewportCenterRef}
            nodeMessages={nodeMessages}
            nodeDrafts={nodeDrafts}
            pendingNodeIds={pendingNodeIds}
            nodeStatuses={nodeStatuses}
            onNodeClick={handleNodeClick}
            onNodeDoubleClick={handleNodeDoubleClick}
            onNodeMouseEnter={(id) => setHoverNodeId(id)}
            onNodeMouseLeave={() => setHoverNodeId(null)}
            onPaneClick={handlePaneClick}
            onNodeDragStart={handleDragStart}
            onNodesChange={(changes: NodeChange[]) => {
              // React Flow 11 controlled mode 必备：
              // onNodesChange 实时写回拖拽的位置变化
              for (const c of changes) {
                if (c.type === 'position' && c.position) {
                  handleUpdateNode(c.id, { position: c.position });
                }
              }
            }}
            onNodeDragStop={handleNodeDragStop}
            onConnect={handleConnect}
            onDeleteEdge={handleDeleteEdge}
            onUpdateNode={handleUpdateNode}
            onDraftChange={handleDraftChange}
            onSendChat={handleSendChat}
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
        hidden={!!activeNodeId}
      />

      {/* 执行日志面板 — 底部浮层 */}
      {executionResult && (
        <div className="absolute bottom-4 right-4 z-floating max-w-md w-80 rounded-lg border border-border bg-card/95 backdrop-blur-md shadow-elevation-2 overflow-hidden">
          <div className="px-3 py-2 flex items-center justify-between border-b border-border">
            <span className="text-caption font-medium text-foreground">执行日志</span>
            <button
              type="button"
              onClick={() => {
                setExecutionResult(null);
                setNodeStatuses({});
              }}
              className="text-micro text-muted-foreground hover:text-foreground"
            >
              关闭
            </button>
          </div>
          <div className="max-h-52 overflow-y-auto p-2 space-y-1">
            {executionResult.logs.length === 0 ? (
              <div className="text-micro text-muted-foreground italic">无日志</div>
            ) : (
              executionResult.logs.map((log, idx) => (
                <div
                  key={`${log.nodeId}-${idx}`}
                  className={`text-micro px-2 py-0.5 rounded flex items-start gap-1.5 ${
                    log.level === 'error'
                      ? 'bg-destructive/10 text-destructive'
                      : log.level === 'warn'
                        ? 'bg-warning/10 text-warning'
                        : 'text-muted-foreground'
                  }`}
                >
                  <span className="shrink-0">
                    {log.level === 'error' ? '✗' : log.level === 'warn' ? '⚠' : '·'}
                  </span>
                  <span className="break-all">{log.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </main>
  );
}
