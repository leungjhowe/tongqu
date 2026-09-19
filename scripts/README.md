# Scripts

`scripts/` 下放工程自动化脚本。所有脚本用 `node script-name.mjs` 直跑，或通过 `pnpm <script>` 包装。

## 当前脚本

### 🛠 generate-design-tokens.mjs

**目的**：从 `packages/ui/src/styles/_shadcn.scss` + `uno.config.ts` 自动提取所有 CSS 变量，生成 `docs/DESIGN_TOKENS.md`。

**使用**：
```bash
pnpm tokens:gen
# 或： node scripts/generate-design-tokens.mjs
```

**何时重跑**：每次修改 `_shadcn.scss` 或 `uno.config.ts` 之后。

### 🧪 verify-map-geojson.mjs

**目的**：端到端验证 MapPage GeoJSON 上传 + 数据回流到画布。

**前置**：
- 启动 dev server：`pnpm dev`（默认 http://localhost:1420）
- 浏览器为 Playwright Chromium

**使用**：
```bash
node scripts/verify-map-geojson.mjs
```

**测试流程**：
1. 登录 → 创建项目 → ChatBar 加地图节点（fallback 包含 map）
2. 双击 MapNode → 跳转 `/app/map`
3. 上传 fixture GeoJSON
4. 验证图层列表 + 地图渲染
5. 同步到画布 → 验证 `params.layers` 已持久化

## 何时添加脚本

✅ **应该添加**：可复用的工程自动化（生成代码、检查约束、CI 步骤）
❌ **不要添加**：一次性探索性脚本（直接用 `bash` 临时命令即可）
❌ **不要添加**：单元/集成测试（用 vitest/jest 框架，不写在 scripts/）