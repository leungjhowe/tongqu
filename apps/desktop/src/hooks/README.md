# Workspace Hooks

工作流画布相关 hooks。封装可独立单测的复合逻辑，让 WorkspaceProject 保持"组装 + 渲染"角色。

## 设计原则

1. **每个 hook 对应一个测试文件**（同目录 `*.test.ts`）
2. **依赖关系单向**（避免 hook 之间互相 import）
3. **不返回内部状态**（只暴露 callback 或结果集）
4. **参数最小化**（只接受 callback + 必要 props，不耦合 WorkspaceProject 内部）

## Hook 总览

| Hook | 职责 | 测试 | WorkspaceProject 行数 |
|------|------|------|----------------------|
| `useWorkflowHistory` | undo/redo + history panel 数据 | `useWorkflowHistory.test.ts` | ~82 src |
| `useWorkflowPersistence` | graph_data + 缩略图防抖写入 | `useWorkflowPersistence.test.ts` | ~120 src |
| `useWorkflowExecution` | 节点执行 + 进度回调 + abort | `useWorkflowExecution.test.ts` | ~111 src |
| `useNodeChat` | 节点级 Chat（图片/文本/text-gen） | `useNodeChat.test.ts` | ~224 src |
| `useNodeFactory` | 节点创建（getNodeDefaults + position） | `useNodeFactory.test.ts` | ~169 src |
| `useNodeCRUD` | 节点 CRUD + 连线 + 删除 + 草稿 | `useNodeCRUD.test.ts` | ~111 src |
| `useExport` | 4 种格式导出（json/png/pdf/ppt/both） | `useExport.test.ts` | ~75 src |
| `useCompiledGraph` | AI 编译结果落盘 + 强制布局 | `useCompiledGraph.test.ts` | ~60 src |
| `useCanvasDrop` | 拖放图片到画布创建 image 节点 | `useCanvasDrop.test.ts` | ~85 src |
| `useMapSyncBack` | MapPage → Workspace 回流同步 + 暂存 | `useMapSyncBack.test.ts` | ~85 src |

## 数据流

```
┌──────────────────────────────────────────────────────────────────┐
│                  WorkspaceProject (page)                         │
│                                                                  │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │ 数据层（state）                                              │ │
│  │   project, graph, activeNodeId, nodeDragging                 │ │
│  └────────────────────────────────────────────────────────────┘ │
│           │              │            │            │              │
│           ▼              ▼            ▼            ▼              │
│  ┌─────────────────┐ ┌────────────┐ ┌─────────┐ ┌──────────────┐ │
│  │ useWorkflow*    │ │ useNode*   │ │ useExport│ │ useMapSyncBack│ │
│  │ (History/       │ │ (Factory/  │ │          │ │              │ │
│  │  Persistence/   │ │  CRUD/     │ │          │ │              │ │
│  │  Execution)     │ │  Chat)     │ │          │ │              │ │
│  └─────────────────┘ └────────────┘ └─────────┘ └──────────────┘ │
│           │              │                                        │
│           └──────┬───────┘                                        │
│                  ▼                                                │
│         ┌────────────────┐ ┌────────────────┐                     │
│         │ useCompiledGraph│ │ useCanvasDrop  │                     │
│         └────────────────┘ └────────────────┘                     │
└──────────────────────────────────────────────────────────────────┘
```

## 各 hook 签名

### useWorkflowHistory
```ts
useWorkflowHistory({ graphRef }): {
  history: HistoryEntry[]
  pushHistory: (type, description) => void
  restoreHistory: (index) => void  // undo
  clearHistory: () => void
  redoStack: HistoryEntry[]
  redo: () => void
}
```

### useWorkflowPersistence
```ts
useWorkflowPersistence({ projectId, graphRef }): {
  persistGraph: (graph) => void       // 防抖 1.5s 写库
  scheduleThumbnail: (graph) => void  // 防抖 2.5s 生成缩略图
  markSaved: (graph) => void          // 标记为已保存（避免误判为"有变化"）
}
```

### useWorkflowExecution
```ts
useWorkflowExecution({ graphRef, projectId }): {
  runWorkflow: () => Promise<void>
  abortWorkflow: () => void
  executing: boolean
  executionResult: ExecutionResult | null
  nodeStatuses: Record<nodeId, NodeExecutionStatus>
  clearNodeStatuses: () => void
  clearExecutionResult: () => void
}
```

### useNodeChat
```ts
useNodeChat({ graphRef, updateGraph }): {
  nodeMessages: Map<nodeId, NodeChatMessage[]>
  nodeDrafts: Map<nodeId, string>
  pendingNodeIds: Set<nodeId>
  setDraft: (nodeId, text) => void
  sendChat: (nodeId, text, payload?) => Promise<void>
  abortChat: () => void
}
```

### useNodeFactory
```ts
useNodeFactory({ graphRef, updateGraph }): {
  handleAddNode: (type: NodeType, options?) => string  // 返回新 nodeId
  addImageNode: (src, options?) => string
  nextNodeId: () => string  // 暴露给 canvas drop / flyout
}
```

### useNodeCRUD
```ts
useNodeCRUD({ graphRef, updateGraph, pushHistory }): {
  handleUpdateNode: (nodeId, patch) => void
  handleConnect: (connection) => void
  handleDeleteEdge: (edgeId) => void
  handleDeleteNode: (nodeId) => void
  handleFocusNode: (nodeId) => void  // 聚焦画布到节点
  handleDraftChange: (nodeId, draft) => void
  recordNodeMove: (nodeId) => void  // 节流（< 1s 跳过）
}
```

### useExport
```ts
useExport({ graph, fileName?, pngSize? }): {
  handleExport: (format: 'json' | 'png' | 'pdf' | 'ppt' | 'both') => Promise<void>
}
```

### useCompiledGraph
```ts
useCompiledGraph({ updateGraph, pushHistory, nodeStepX? }): {
  compileGraph: (compiledGraph: WorkflowGraph, explanation: string) => void
}
```

### useCanvasDrop
```ts
useCanvasDrop({
  updateGraph, setActiveNodeId, handleUpdateNode, screenToFlowPosRef, nodeSize?
}): {
  handleDrop: (e: DragEvent) => void
}
```

### useMapSyncBack
```ts
useMapSyncBack({
  location, navigate, project, loading, graphRef, updateGraph, pushHistory,
}): void
```

## 添加新 hook 的规则

1. **必须独立可测**：测试文件不需要 mock React Flow / react-router 内部
2. **必须单职责**：一个 hook = 一个明确职责（如 `useCompiledGraph` 只管 AI 编译落盘）
3. **不在 hook 内调 React Flow / Router hook**：由调用方注入（避免 hook 与 UI 框架耦合）
4. **如有公开默认值/常量，从 `__test` 命名导出 export**（如 useNodeFactory 不需要 — 用 module 级常量）

## 已知边界 / 注意事项

- `useWorkflowPersistence.funCover` 全局 94% 但内部 setTimeout 闭包 L1 vitest v8 不跟踪（FNDA=0）— 是工具限制，非测试缺失
- `useMapSyncBack` 不返回 `handleMapLayersChange`（仅内部 useEffect 用）— 外部调用应通过 navigate state 触发
- `useExport` 文件名 fallback 用 `||`（不是 `??`），让空字符串也 fall back 到默认 'workflow'