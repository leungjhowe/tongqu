# TPS — 交通规划 AI 工作流系统

Tauri 2 + React 19 + TypeScript monorepo，用于构建“交通规划 AI 工作流系统”。UI 风格参考 **ComfyUI / VSCode Dark**（深色背景 #0f1116 / #111827，4~8px 圆角，分割清晰，hover 高亮，科技感）。

## 当前进度

- **27 种节点类型**，其中 **25 种可真实执行**；`image-ai` / `spatial-ai` 为显式 graceful 失败（需要图片生成 API / PostGIS 后端，未接不假装能跑）
- **622 个单元测试**全绿（`pnpm --filter @tongqu/desktop test`），全仓 `tsc --noEmit` 无错误
- 已端到端验证：完整工作流执行 → ECharts 图表 / 分页表格 / 地图渲染 → MiniMax M3 真实生成分析结论回写节点卡片
- 已接入 LLM 供应商：OpenAI / Google / DeepSeek / Qwen / 豆包 / MiniMax（均为 OpenAI 兼容或 Google 原生协议）

## 一、仓库结构

```
tps/
├── apps/
│   └── desktop/              # Tauri 2 主应用（唯一运行入口）
│       ├── src/              # React 前端（hooks / pages / components）
│       └── src-tauri/        # Rust 桌面壳
├── packages/
│   ├── shared/               # types / utils / constants
│   ├── ui/                   # 设计系统（Button / Panel / SplitLayout / NodeCard / MapPanel / ChatPanel）
│   ├── workflow-core/        # 工作流核心（Node/Edge/Graph + execute，不依赖 React）
│   ├── workflow-ui/          # React Flow 可视化层（含 ECharts 图表 / 分页表格节点）
│   ├── gis-core/             # OpenLayers 封装（只做能力层，无 UI）
│   ├── data-core/            # 数据持久化（桌面 SQLite / 浏览器 IndexedDB 双实现）
│   ├── ai-core/              # LLM 统一封装 + 工作流编译器
│   ├── asset-core/           # 模板 / 样式 / 配置中心
│   └── export-core/          # PPT / PNG / PDF 导出
├── tauri/
│   └── rust-core/            # Rust 能力层（占位，未来承载 GIS / DuckDB native 等）
├── pnpm-workspace.yaml
├── tsconfig.base.json        # strict TS + path aliases（@tongqu/*）
├── package.json              # 根脚本（dev / build / tauri:* / lint / clean）
└── README.md
```

## 二、分层规则（强制）

依赖方向必须自上而下，**禁止反向依赖**：

```
apps/desktop
    ↓
packages/*
    ↓
shared
```

补充约束：

- `workflow-core` **不得**依赖 React
- `gis-core` **不得**依赖 UI
- `ai-core` **不得**依赖 UI
- `shared` 只能被引用，**不得**依赖任何业务包

## 三、开发命令

环境要求：Node ≥ 20、pnpm ≥ 9。

```bash
# 1. 安装依赖（首次或更新后）
pnpm install

# 2. 启动桌面应用（开发模式，含 Vite HMR + Tauri 窗口）
pnpm tauri:dev

# 3. 仅启动前端（不开 Tauri 窗口）
pnpm dev

# 4. 打包桌面应用
pnpm tauri:build

# 5. 清理所有 workspace 包的产物
pnpm clean
```

## 四、测试与检查

```bash
# 全量单元测试（622 个）
pnpm --filter @tongqu/desktop test

# 单个测试文件
cd apps/desktop && npx vitest run src/node-text.test.ts

# 全仓类型检查（含 --noUnusedLocals --noUnusedParameters）
pnpm -r lint

# Playwright E2E（需先 pnpm dev 起前端）
pnpm --filter @tongqu/desktop e2e
```

测试用 happy-dom 环境，mock 跨文件污染敏感，vitest 配置为单 fork 串行执行。

## 五、目录速查

| 关注点 | 位置 |
| --- | --- |
| 前端入口 | `apps/desktop/src/main.tsx` |
| 路由 | `apps/desktop/src/router/` |
| 全局状态 | `apps/desktop/src/stores/` |
| Tauri 配置 | `apps/desktop/src-tauri/tauri.conf.json` |
| 设计系统组件 | `packages/ui/src/` |
| 工作流核心 | `packages/workflow-core/src/` |
| 节点执行器（27 种） | `packages/workflow-core/src/executors/` |
| React Flow 可视化 | `packages/workflow-ui/src/` |
| 节点卡片文本解析 | `packages/workflow-ui/src/nodeText.ts` |
| 卡片 Markdown 渲染 | `packages/workflow-ui/src/markdownHtml.ts` |
| GIS 能力层 | `packages/gis-core/src/` |
| LLM 供应商配置 | `packages/ai-core/src/config.ts` |
| Rust 能力层 | `tauri/rust-core/src/` |

## 六、节点执行产出如何显示在卡片上

画布节点卡片由 `packages/workflow-ui/src/NodeEditor.tsx` 渲染，文本来源由
`nodeText.ts` 的 `resolveNodeText()` 决定（纯函数，可单测）：

1. Run 之后有 `output` 且与静态内容不同 → 显示 `output`（`data-text-source="output"`）
2. `output` 与 `params.content` 完全一致 → 仍按静态内容处理，保持可编辑
3. `output` 为 `null` / 空串 / 超长 JSON → 回落 `params.content`，避免运行失败后卡片变空白
4. 用户手动编辑过卡片 → 编辑结果优先，直到下一次运行（`output` 变化）才重新接管

`output` 节点执行器会包一层 `{nodeId, title, result, timestamp}`，`unwrapOutput()` 负责剥掉，
否则卡片上全是 id 和时间戳。

卡片正文走 `dangerouslySetInnerHTML`（`markdownHtml.ts` 渲染，内部先转义），
不用 React children —— contentEditable 由 React 托管子节点时，用户一敲键盘 DOM 就和
虚拟树脱节，失焦卸载会抛 `removeChild` 错误。

## 七、配置 LLM 供应商

在「设置 → 模型供应商」填写 API key 后即可运行 `text-gen` 节点。未配置 key 时
执行器会在发请求前抛出中文错误，不会向供应商发出必然 401 的请求。

MiniMax Coding Plan 订阅 key（`sk-cp-` 开头）需配 `https://api.minimax.cn/v1`，
可用模型：`MiniMax-M3` / `MiniMax-M3.1-Flash` / `MiniMax-M2.5`
（`MiniMax-M2` / `M2.1` / `abab6.5s-chat` 已下线，返 2069，不要加进模型列表）。

## 八、后续路线

- 接入图片生成 provider（DALL-E / Stability / Replicate）落地 `image-ai`
- 接入 PostGIS / geocoder 落地 `spatial-ai`
- `3d-viewer` 目前用 GenericNode 占位，引入 Cesium 属后期工作
- 补录 `echarts` / `fake-indexeddb` 进 `pnpm-lock.yaml`（当前为手工安装，仅本机有效）
- 历史遗留的 `"[]"` 坏 graph 数据迁移

参考规范：`.claude/my/monorepo.md`。
