# 测试触发器索引

> 所有可由 Playwright / e2e 测试触发的 `data-testid` 集合 — 用 stable id 而非文本/CSS 选择器，
> 避免 i18n / 重构破坏测试。

## 总览

| ID | 位置 | 触发什么 | 出现条件 |
|----|------|----------|---------|
| `global-chat-bar` | `packages/workflow-ui/src/GlobalChatBar.tsx` | 显示状态检测 | 永远（WorkspaceProject 顶部） |
| `global-chat-input` | 同上 | 自然语言 → Graph 编译入口 | 永远 |
| `global-chat-submit` | 同上 | 提交编译 | 输入框有内容时 |
| `map-node-maximize` | `packages/workflow-ui/src/nodes/MapNode.tsx` | 跳转 MapPage | 节点为 map 类型 |
| `map-container` | `packages/ui/src/components/MapPanel.tsx` | OL 地图实例 | MapNode / MapPage |
| `map-fit-layers` | `apps/desktop/src/pages/MapPage.tsx` | 一键框选所有图层 | MapPage 有图层时 |
| `map-upload-zone` | 同上 | 拖放 GeoJSON | MapPage |
| `map-upload-btn` | 同上 | 触发上传对话框 | MapPage |
| `map-upload-error` | 同上 | 上传失败提示 | 上传坏 GeoJSON 时 |
| `map-back-to-workspace` | 同上 | 返回 WorkspaceProject | MapPage 顶栏 |
| `map-sync-to-canvas` | 同上 | 把 GeoJSON → 节点 layers 回流 | MapPage 有图层时 |
| `map-no-layers` | 同上 | 空态提示 | MapPage 无图层 |
| `map-layer-${layer.id}` | 同上 | 单个图层条目 | 有图层时 |
| `map-layer-remove-${layer.id}` | 同上 | 删除单个图层 | 有图层时 |
| `node-status-badge` | `packages/workflow-ui/src/NodeStatusBadge.tsx` | 单节点状态徽章 | 节点有执行状态时 |
| `clear-node-statuses` | `apps/desktop/src/components/workflow/RunStatusToolbar.tsx` | 清空所有节点状态 | 至少一个节点有状态时 |

---

## 推荐测试剧本

### 1. 节点状态可视化（最小闭环）
1. 登录 → 进入 Workspace → 创建项目
2. 添加几个节点（data / transform / output）
3. 连线 → 点 **Run**
4. 断言：每个节点的 `node-status-badge` 出现并显示正确 status
5. 点 `clear-node-statuses` → 断言所有 badge 消失

### 2. GlobalChatBar → 节点 active
1. 在 global-chat-input 输入"做一个数据分析流"
2. 点 `global-chat-submit`
3. 等待编译完成 → 断言 graph 出现新节点
4. 双击某个节点 → 编辑器展开，断言 `global-chat-bar` 消失（让位）

### 3. MapNode 双击放大
1. 加一个 map 类型节点
2. 双击该节点 → `map-node-maximize` 触发跳转 MapPage
3. MapPage 出现 `map-container` + `map-fit-layers` + `map-back-to-workspace`

### 4. GeoJSON 上传 → 回流
1. 进入 MapPage
2. 用 playwright `setInputFiles('input[type=file]', '/path/to/test.geojson')`
3. 等待 `map-sync-to-canvas` 出现
4. 点 `map-sync-to-canvas`
5. 返回 WorkspaceProject，断言节点的 layers 数据已写入

### 5. 资产选择（未来规划）
> `AssetPicker.tsx` 还没加 `data-testid` — 等设计稳定后再加。

---

## 不在测试触发器范围内

以下用纯 UI 操作触发，不需要 testid：

- Canvas 节点拖拽（用 ReactFlow 内部 `__reactProps`）
- 浏览器原生拖放（GeoJSON 文件）
- 全屏 / 窗口缩放事件

---

## 维护规则

1. **新增交互点**：加 `data-testid={动作语义}-{对象ID?}` 形式
   - 例：`data-testid="node-delete-confirm"`（不要用 css 选择器）
2. **不要用纯文本**：i18n 会破坏测试
3. **多实例**：用 `${对象ID}` 后缀（例 `map-layer-${layer.id}`）
4. **不删老 ID**：废弃时给 6 个月过渡期再删

---

## 相关文档

- [`scripts/README.md`](../scripts/README.md) — 验证脚本使用
- [`docs/DESIGN_TOKENS.md`](./DESIGN_TOKENS.md) — 设计 token 总览
- [`.vscode/README.md`](../.vscode/README.md) — 团队编辑器配置