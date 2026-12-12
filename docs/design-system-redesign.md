# TPS 设计系统重做方案

> **产出人**：高见远（架构师）
> **适用范围**：`packages/ui/src/styles/*` + `uno.config.ts`（**不触碰任何节点组件内部样式**）
> **文档状态**：待用户拍板（见 §8）→ 拍板后交工程师落地
> **数值验证方式**：全文所有 hex / 亮度 / 对比度均由 HSL→RGB 精确换算后计算，非估算。
> 亮度统一用 **luma601**（`(0.299R + 0.587G + 0.114B) / 255`，即 Photoshop「明度」），对比度统一用 **WCAG 相对亮度** 公式。

---

## 1. 诊断

### 1.1 现状 token 实测值

| token | HSL | hex | luma601 | relL |
|---|---|---|---|---|
| `--background` | `222 47% 6%` | `#080c16` | 4.68% | 0.372% |
| `--card` | `220 39% 11%` | `#111827` | 9.26% | 0.919% |
| `--popover` / `--surface-overlay` | `220 39% 11%` | `#111827` | 9.26% | 0.919% |
| `--secondary` / `--muted` / `--accent` | `220 26% 14%` | `#1a212d` | 12.66% | 1.497% |
| `--capsule-bg` | `220 30% 12%` | `#151c28` | 10.70% | 1.143% |
| `--border-soft` | `220 26% 13%` | `#191e2a` | 11.71% | 1.302% |
| `--border` | `220 26% 17%` | `#202837` | 15.42% | 2.100% |
| `--border-strong` | `220 26% 24%` | `#2d384d` | 21.61% | 3.922% |
| `--primary` | `217 91% 60%` | `#3c83f6` | 48.19% | 23.847% |
| `--foreground` | `210 20% 92%` | `#e7ebef` | 91.87% | 82.638% |
| `--muted-foreground` | `218 11% 65%` | `#9ca3b0` | 63.68% | 36.397% |
| `--ink-disabled` | `218 11% 40%` | `#5b6371` | 38.51% | 12.340% |

### 1.2 「一片黑」的量化根因

| 对比对 | 对比度 | 判定 |
|---|---|---|
| `--foreground` vs `--background` | **16.31** | 优秀，正文不是问题 |
| `--muted-foreground` vs `--background` | **7.71** | 优秀 |
| `--muted-foreground` vs `--card` | **6.99** | 优秀 |
| **`--card` vs `--background`** | **1.10** | ❌ **根因①：卡片与背景几乎不可分辨** |
| **`--border` vs `--background`** | **1.32** | ❌ **根因②：边框低于 1.5 可见阈值** |
| `--secondary` vs `--card` | **1.10** | ❌ 次级表面与卡片同亮度差 |
| `--border` vs `--card` | **1.20** | ❌ 卡片描边不可见 |
| `--border-soft` vs `--card` | **1.06** | ❌ 几乎完全重合 |
| `--border-strong` vs `--card` | **1.51** | ⚠️ hover 态勉强可见 |
| `--capsule-bg` vs `--background` | **1.14** | ❌ 胶囊与背景糊在一起 |

**根因结论**：亮度梯度 `4.68% → 9.26% → 12.66% → 15.42%`，**每一级只差 3~5 个百分点**。
深色界面相邻表面需要 **≥ 8 个百分点** 才能被肉眼分辨；边框需要 **1.8~2.5** 对比度才「看得见一道线」。
当前 surface 阶梯最大单级差仅 4.58 pp，低于阈值一半 —— 这就是「一片黑」的完整解释。

**另一个被忽略的根因③**：节点默认边框是 `border-border/60` 叠加在 `bg-card` 上。
合成后实际色值 `#1a2231`，**与卡片对比度仅 1.11**。也就是说节点默认状态下**根本没有边框**，
卡片轮廓完全依赖 1.10 的底色差 —— 两个缺陷叠加，节点在画布上「消失」。

### 1.3 附带发现的 5 个既有 bug

| # | 位置 | 问题 | 影响 |
|---|---|---|---|
| B1 | `_mixins.scss:12` | `justify-content: justify-between;` 无效 CSS 值（下一行有正确的 `space-between` 兜底） | 无功能影响，纯垃圾代码 |
| B2 | `globals.scss:32` | `font-feature-settings` 里 `'cv11' on` 写了两次 | 无功能影响，配置错误 |
| B3 | `apps/desktop/package.json:24` + `globals.scss:22` | `@fontsource/inter` 装了零引用；实际字体走 **Google Fonts CDN** | **桌面端离线/墙内静默回退到 system-ui**，跨平台字形不一致 |
| B4 | `_variables.scss:21-29` | `$font-sans` / `$font-mono` / `$text-xs..$text-xl` 全部定义但零引用（`globals.scss` 硬编码了 `font-family` 和 `font-size: $text-base`） | 变量体系形同虚设，改一处不生效 |
| B5 | `_variables.scss:13-16` vs `_shadcn.scss:47-54` | `$z-canvas:1/$z-sidebar:10/$z-chat:20/$z-modal:100` 与 `--z-base..--z-tooltip`（0/1/10/20/40/50/60/70）**两套并存且数值冲突**（modal：100 vs 50） | 潜在层叠错乱；SCSS 那套零引用 |

> 补充核查结果：`_variables.scss` 中 `$z-*` / `$space-*` / `$font-*` / `$text-*`（除 `$text-base`）**全仓零引用**。
> `--surface-overlay` 这个 token 也**零引用**（只有声明）。落地时可安全重构。

---

## 2. 配色方案

### 2.1 Surface 层次栈（核心）

设计原则：**同色相（hue 220）固定，靠亮度（lightness）拉开层次，饱和度随亮度递增轻微递减**，
避免高层级 surface 过于「蓝」而抢戏。

| 层级 | 用途 | CSS 变量 | HSL（三段式） | hex | luma601 | relL |
|---|---|---|---|---|---|---|
| surface-0 | 画布 / 页面底 | `--background` | `220 32% 5.5%` | `#0a0d13` | 5.01% | 0.399% |
| surface-1 | 卡片 / 节点 / 面板 | `--card` | `220 30% 15.2%` | `#1b2332` | 13.46% | 1.665% |
| surface-2 | 次级容器 / hover 底 / 表头 | `--secondary` | `220 28% 24.7%` | `#2d3951` | 22.02% | 4.078% |
| surface-3 | 浮层 / 弹窗 / 下拉 | `--popover` | `220 26% 33.7%` | `#404e6c` | 30.29% | 7.621% |
| surface-4 | **仅 chrome**（分割线/滑块/骨架块，不承载文字） | `--surface-float` | `220 24% 42.8%` | `#536487` | 38.79% | 12.703% |

**相邻亮度差（硬性指标 ≥ 8 pp）**：

| 过渡 | 亮度差 | 对比度 | 判定 |
|---|---|---|---|
| surface-0 → surface-1 | **+8.44 pp** | 1.23 | ✅ |
| surface-1 → surface-2 | **+8.56 pp** | 1.36 | ✅ |
| surface-2 → surface-3 | **+8.27 pp** | 1.39 | ✅ |
| surface-3 → surface-4 | **+8.50 pp** | 1.40 | ✅ |
| 总跨度 | **+33.77 pp** | — | 现状仅 10.74 pp |

> **⚠️ surface-4 的使用纪律**：surface-4 亮度 38.79%，`--foreground` 在其上对比度仅 **5.28**、
> `--muted-foreground` 仅 **3.41** —— **均不达标**。因此 surface-4 **严禁承载任何文字**，
> 仅用于分割线、滑块轨道、骨架屏占位块等纯图形元素。承载文字的最高层是 **surface-3**。

### 2.2 文字 token

| token | HSL | hex | luma601 |
|---|---|---|---|
| `--foreground` | `214 24% 95%` | `#eff2f5` | 94.68% |
| `--muted-foreground` | `217 16% 78%` | `#bec5d0` | 76.93% |
| `--ink-disabled` | `218 14% 58%` | `#8590a3` | 56.03% |

**对比度矩阵（行 = 文字，列 = surface）**：

| | surface-0 | surface-1 | surface-2 | surface-3 | surface-4 ⚠️ |
|---|---|---|---|---|---|
| `--foreground` | **17.31** | **14.02** | **10.29** | **7.40** | 5.28 |
| `--muted-foreground` | **11.19** | **9.07** | **6.66** | **4.79** | 3.41 |
| `--ink-disabled` | 6.03 | 4.89 | 3.59 | 2.58 | 1.84 |

**硬性指标校验**：
- 正文（`--foreground`）在 surface-0..3 上最小 **7.40** ≥ 7 ✅
- 次要文字（`--muted-foreground`）在 surface-0..3 上最小 **4.79** ≥ 4.5 ✅
- 禁用文字（`--ink-disabled`）按 WCAG 非必要文本 AA-large（≥ 3.0）标准，在 surface-0..2 上为 6.03 / 4.89 / 3.59 ✅（**surface-3 上 2.58 不达标 → 禁用态不得出现在浮层内**）

### 2.3 边框 token

| token | HSL | hex | luma601 |
|---|---|---|---|
| `--border-soft` | `220 26% 27%` | `#333f57` | 24.34% |
| `--border` | `220 24% 34%` | `#42506c` | 30.98% |
| `--border-strong` | `220 22% 45%` | `#5a6a8c` | 41.21% |

**对比度矩阵（行 = 边框，列 = surface）**：

| | surface-0 | surface-1 | surface-2 | surface-3 |
|---|---|---|---|---|
| `--border-soft` | **1.84** | 1.49 | 1.05 | 1.36 |
| `--border` | **2.40** | 1.95 | 1.43 | 1.03 |
| `--border-strong` | **3.59** | 2.91 | 2.13 | 1.54 |

**硬性指标校验（边框 vs canvas 需 1.8~2.5）**：
- `--border-soft` = **1.84** ✅
- `--border` = **2.40** ✅
- `--border-strong` = **3.59**（hover / 强调态，允许 > 2.5）✅

> **设计说明**：边框的主要使命是「在 surface-1 上划出卡片轮廓」，次要使命是「在 canvas 上直接可见」。
> `--border` 同时满足 canvas 2.40 与 card 1.95。若组件把 `--border` 直接画在 **surface-3 浮层**上，
> 对比度会掉到 1.03（几乎不可见）—— **浮层内请用 `--border-strong`（1.54）或直接用阴影分隔**。

### 2.4 主色方案（3 个方向，需用户拍板）

当前 `--primary: 217 91% 60%`（`#3c83f6`）是标准 Tailwind 蓝-500，辨识度高但**极其通用**，
和 Linear / Vercel / 各类 SaaS 撞脸，没有「交通规划」的行业气质。给 3 个方向：

#### 方向 A — 工程蓝（保留现状，风险最低）

| token | HSL | hex | vs canvas | vs card | vs surface-2 |
|---|---|---|---|---|---|
| `--primary` | `217 91% 60%` | `#3c83f6` | 5.34 | 4.33 | 3.18 |
| `--primary-hover` | `217 91% 67%` | `#5e99f7` | 6.83 | 5.53 | 4.06 |
| `--primary-press` | `217 91% 54%` | `#1f71f4` | 4.38 | 3.55 | 2.60 |
| `--ring` | `217 91% 60%` | `#3c83f6` | 5.34 | 4.33 | 3.18 |

- **取舍**：零改动成本，`--ring` / `glow-primary` / `elevation-focus` / `capsule-border-active` 全部不用改。
  缺点是**没有解决「太通用」这个原始诉求**。
- **问题**：在 surface-2（`#2d3951`）上对比度仅 3.18，在 surface-3 上仅 2.29 —— 按钮放在次级容器里会变糊。

#### 方向 B — 交通青（推荐）

| token | HSL | hex | vs canvas | vs card | vs surface-2 | vs surface-3 |
|---|---|---|---|---|---|---|
| `--primary` | `192 88% 56%` | `#2ccaf2` | **10.04** | **8.13** | **5.97** | 4.29 |
| `--primary-hover` | `192 88% 63%` | `#4ed2f4` | 10.97 | 8.89 | 6.53 | 4.69 |
| `--primary-press` | `192 88% 50%` | `#0fc3f0` | 9.34 | 7.56 | 5.55 | 4.00 |
| `--ring` | `192 88% 56%` | `#2ccaf2` | 10.04 | 8.13 | 5.97 | 4.29 |

- **气质**：青蓝取自**交通信号灯 / 道路导视牌 / 高速路牌**的色系，与「交通规划」直接呼应；
  同时青色在深色画布上比蓝色更「发光」，首屏视觉冲击更强（契合用户「首屏要炸」的诉求）。
- **优势**：对比度全方向碾压 —— vs canvas 10.04（方向 A 只有 5.34），在 surface-2/3 上依然可用。
- **代价**：`--primary-foreground` 保持深色（`#0a0d13`）在青色上对比度 **10.04**，完美；
  但**白色文字**在青色上只有 **1.72** —— 任何 `text-white` 配 `bg-primary` 的写法必须改成 `text-primary-foreground`。
  需同步改 `glow-primary` / `elevation-focus` / `capsule-border-active` 的硬编码色值。

#### 方向 C — 数据靛紫

| token | HSL | hex | vs canvas | vs card | vs surface-2 |
|---|---|---|---|---|---|
| `--primary` | `245 75% 66%` | `#7267e9` | 4.47 | 3.62 | 2.66 |
| `--primary-hover` | `245 75% 72%` | `#8b82ed` | 6.03 | 4.89 | 3.59 |
| `--primary-press` | `245 75% 60%` | `#594ce6` | 3.33 | 2.70 | 1.98 |
| `--ring` | `245 75% 66%` | `#7267e9` | 4.47 | 3.62 | 2.66 |

- **气质**：偏「数据科学 / BI 仪表盘」，理性克制。
- **取舍**：与语义色 `--info`（`199 89% 60%` 青）区分度最高，色相不会和 success/warning 打架。
  缺点是**对比度最低**（vs surface-2 仅 2.66），在次级容器上几乎不可读，且紫色与「交通」关联弱。

**推荐**：**方向 B**。理由：① 对比度指标全面最优，无需为「按钮放在次级容器里」额外打补丁；
② 行业气质对位最准；③ 青色在深色背景上的发光感直接服务「首屏视觉冲击」诉求。

### 2.5 语义色与「涨红跌绿」的冲突处理

**冲突本质**：系统状态色（success = 成功/完成）与数据涨跌色（红 = 涨 / 绿 = 跌）**共用红绿两色但含义相反**。
在交通规划场景里，图表会同时出现「节点执行成功（绿）」和「流量上涨（红）」—— 若不隔离，工程师会读错。

**处理方案：双轨隔离 —— 状态色归系统，涨跌色归数据，且语义色不改动。**

**系统状态色（保持现状，仅微调前景）**：

| token | HSL | hex | vs canvas | vs card | vs surface-2 | 用途 |
|---|---|---|---|---|---|---|
| `--success` | `142 71% 45%` | `#21c45d` | 8.44 | 6.84 | 5.02 | 节点执行成功 / 校验通过 |
| `--warning` | `38 92% 50%` | `#f59f0a` | 9.12 | 7.39 | 5.42 | 警告 / 阈值接近 |
| `--destructive` | `0 84% 60%` | `#ef4343` | 5.14 | 4.17 | 3.06 | 节点执行失败 / 破坏性操作 |
| `--info` | `199 89% 60%` | `#3ebaf4` | 8.83 | 7.15 | 5.25 | 提示 / 中性信息 |

**数据涨跌色（新增独立 token，仅图表/数值使用）**：

| token | HSL | hex | vs canvas | vs card | 用途 |
|---|---|---|---|---|---|
| `--chart-up`（涨） | `0 78% 62%` | `#ea5353` | 5.43 | 4.40 | 指标上涨（国内习惯：红） |
| `--chart-down`（跌） | `152 62% 48%` | `#2fc67f` | 8.80 | 7.13 | 指标下跌（国内习惯：绿） |
| `--chart-neutral` | `218 14% 58%` | `#8590a3` | 6.03 | 4.89 | 持平 |

**三条隔离纪律（写进 code review checklist）**：
1. `--success` / `--destructive` **只用于系统状态**（节点状态徽章、表单校验、操作反馈），永不用于图表数据。
2. `--chart-up` / `--chart-down` **只用于图表与数值涨跌**，永不用于系统状态。
3. 涨跌色**永远配方向符号**（`▲` / `▼`）或 `+` / `-` 前缀 —— 不依赖颜色单独传达含义（兼顾色觉障碍用户）。

> **与 `--destructive` 的色相重叠处理**：`--destructive`（`0 84% 60%`）与 `--chart-up`（`0 78% 62%`）色相接近。
> 靠「不同 token 名 + 不同使用场景」隔离；且图表里的红色永远是「涨」而不是「错」，
> 图表组件不应在这两处复用同一个类名。

### 2.6 徽章前景色修复（`NodeStatusBadge` 依赖）

`NodeStatusBadge.tsx` 用 `hsl(var(--success-fg))` / `hsl(var(--destructive-foreground))` / `hsl(var(--primary-foreground))` 渲染图标。
现状 `--destructive-foreground: 210 20% 92%` 在 `--destructive` 上对比度仅 **3.37** ❌（低于 4.5）。

| 组合 | 现状对比度 | 新方案 | 判定 |
|---|---|---|---|
| `--success-fg` on `--success` | 8.49 | **8.44**（fg 跟随 canvas 变深） | ✅ |
| `--destructive-foreground` on `--destructive` | **3.37** ❌ | **5.14**（改为深色 `220 32% 5.5%`） | ✅ |
| `--primary-foreground` on `--primary`(A) | 5.37 | 5.34 (A) / **10.04** (B) | ✅ |
| `--warning-fg` on `--warning` | 9.16 | 9.12 | ✅ |
| `--info-fg` on `--info` | 8.87 | 8.83 | ✅ |

**关键改动**：`--destructive-foreground` 从浅色改为深色 `220 32% 5.5%`（`#0a0d13`），与其它 `*-fg` 保持一致。
白色文字在红色上无论怎么提亮都过不了 4.5（纯白也仅 3.78），**必须用深色前景**。

### 2.7 胶囊 token 重新对齐 surface 栈

现状 `--capsule-bg: 220 30% 12%`（luma 10.70%）与 `--background` 对比度仅 1.14，且游离在 surface 栈之外。
重新对齐：

| token | HSL | hex | luma601 | vs canvas | 现状对比度 |
|---|---|---|---|---|---|
| `--capsule-bg` | `220 30% 16%` | `#1d2535` | 14.29% | 1.27 | 1.14 |
| `--capsule-bg-hover` | `220 30% 22%` | `#273249` | 19.35% | 1.52 | — |
| `--capsule-border` | `220 26% 34%` | `#404f6d` | 30.56% | **2.37** | 1.34 |
| `--capsule-border-active` | 跟随 `--primary` | — | — | — | — |

**说明**：`.capsule` 实际渲染用 `hsl(var(--capsule-bg) / 0.7)` + `backdrop-filter: blur(8px)`，
所以视觉上是半透明叠在 backdrop 上，1.27 的纯色对比度偏保守 —— 真正的可见度由 **2.37 的边框** 承担
（现状边框仅 1.34）。这是「胶囊看得见」的关键。

### 2.8 完整 `_shadcn.scss` 新内容

> 见 §6.1（落地清单），那里给完整可粘贴文件。

---

## 3. 字体方案

### 3.1 现状问题（必须解决）

1. `@fontsource/inter` **装了零引用**（`apps/desktop/package.json:24`）。
2. `globals.scss:22` 走 **Google Fonts CDN** —— Tauri 桌面端在**离线 / 国内网络**下加载失败，
   静默回退到 `system-ui`，导致 macOS 走 SF Pro、Windows 走 Segoe UI，**跨平台字形与字宽不一致**
   （15px 的文本在两个系统上行长不同，密集布局会错位）。
3. `globals.scss:27` 硬编码 `font-family`，与 `_variables.scss` 的 `$font-sans` 完全脱钩（B4）。
4. `uno.config.ts:115` 的 `theme.fontFamily.sans` 又是一份独立硬编码 —— **全仓 3 处字体声明互相不一致**。

### 3.2 候选字体

| 候选 | 气质 | 授权 | 取舍 |
|---|---|---|---|
| **Geist**（Vercel） | 几何无衬线，x-height 大，字形现代锐利；数字等宽对齐好 | SIL OFL 1.1（可商用） | ✅ **推荐**。相比 Inter 有更明显的几何特征与更紧的字距，「工程工具感」强；Vercel 出品但 MIT/OFL 授权无捆绑风险 |
| **Manrope** | 人文几何混合，笔画略带弧度，标题大字号表现力强 | SIL OFL 1.1（可商用） | 备选。标题更有冲击力（适合首页大字标），但正文在 13-14px 密集表格里略松散 |
| **IBM Plex Sans** | 工业工程感最强，字形硬朗，带 IBM 品牌的「严谨」气质 | SIL OFL 1.1（可商用） | 备选。行业气质最贴「工程」，但拉丁字宽偏宽，中文混排时西文显得过大，需调 `letter-spacing` |

**统一推荐：Geist（sans） + Geist Mono（mono）**。理由：
- 同一设计家族，sans/mono 字宽比例协调 —— 节点参数面板里「标签 + 数值」的混排对齐好看。
- 数字字形（`tabular-nums`）在图表/表格场景下对齐优秀，交通数据表格是高频场景。
- 有 `@fontsource/geist-sans` 与 `@fontsource/geist-mono` 两个现成包，**打包方案零摩擦**。

### 3.3 离线加载方案（必做）

**核心原则：绝不让桌面端依赖任何 CDN。** 字体文件必须打进 bundle。

**采用 `@fontsource` 显式子集导入**（比手写 `@font-face` 更省事，且 Vite 会自动 hash 字体文件）：

```ts
// apps/desktop/src/main.tsx —— 在 import "@tongqu/ui/styles" 之前
import "@fontsource/geist-sans/latin-400.css";
import "@fontsource/geist-sans/latin-500.css";
import "@fontsource/geist-sans/latin-600.css";
import "@fontsource/geist-mono/latin-400.css";
import "@fontsource/geist-mono/latin-500.css";
```

**为什么用 `latin-*.css` 而不是 `400.css`**：
`400.css` 包含 cyrillic / greek / vietnamese / latin-ext / latin **全部 5~6 个子集**的 `@font-face`，
浏览器会按 `unicode-range` 按需下载 —— 桌面端打包会带进 **30+ 个 woff2**（约 1.5MB+ 无用体积）。
`latin-400.css` 只含拉丁子集，**每个字重仅 1 个 woff2（约 20~25KB）**，4 个字重 ≈ 100KB。

**`package.json` 变更**：
```diff
- "@fontsource/inter": "^5.3.0",
+ "@fontsource/geist-sans": "^5.1.0",
+ "@fontsource/geist-mono": "^5.1.0",
```
> 工程师需用 `pnpm add` 实际拉包（**本方案阶段不执行 install**），并确认版本号可用。

**必须删掉** `globals.scss:22` 的 `@import url('https://fonts.googleapis.com/...')` 整行。

**Vite 侧确认**：`vite.config.ts` 无需改动 —— `@fontsource` 的 CSS 里 `url(./files/*.woff2)` 是相对路径，
Vite 的 asset pipeline 会自动解析并产出 hashed 字体资源。

### 3.4 字体栈完整声明（含中文回退）

中文界面必须显式声明中文字体，否则 Windows 会落到 SimSun（宋体）、macOS 落到 PingFang 之外的默认，
**衬线中文在深色 UI 上极难看**。完整栈：

```scss
$font-sans:
  'Geist',                          // 拉丁（本地打包，离线可用）
  -apple-system, BlinkMacSystemFont, // macOS 系统兜底（Geist 加载失败时）
  'Segoe UI',                        // Windows 系统兜底
  'PingFang SC',                     // macOS 中文
  'HarmonyOS Sans SC',               // HarmonyOS 中文
  'Microsoft YaHei UI',              // Windows 中文（UI 优化版，比 Microsoft YaHei 字距更紧）
  'Noto Sans SC',                    // Linux / 通用开源中文
  'Source Han Sans SC',              // 思源黑体（设计师常装）
  system-ui, sans-serif;

$font-mono:
  'Geist Mono',
  'JetBrains Mono',
  'Fira Code',
  ui-monospace,
  'SFMono-Regular',
  Menlo, Consolas,
  'PingFang SC', 'Microsoft YaHei UI', 'Noto Sans SC',   // mono 里的中文也要走黑体
  monospace;
```

**中文回退的关键点**：
- `'Microsoft YaHei UI'` 优先于 `'Microsoft YaHei'` —— 前者是 UI 优化字重，字距更紧凑。
- `PingFang SC` 必须写在 macOS 系统兜底**之后**、Windows 字体**之前** —— 字体栈按序匹配，
  放在 `-apple-system` 后面能保证「拉丁走 Geist，中文走 PingFang」而不是被 `-apple-system` 抢走全部字符。
- **不引入中文字体文件**（中文 woff2 动辄 3~8MB，桌面端 bundle 不可接受）—— 系统自带黑体足够。

**`font-feature-settings` 修正**（同时修 B2）：
```scss
// 现状（globals.scss:32，有重复 cv11）
font-feature-settings: 'ss01' on, 'cv11' on, 'cv02' on, 'cv11' on;

// 新：Geist 无 Inter 的 ss01/cv11/cv02 特性，直接移除整行，
// 改为数值等宽（表格/图表场景刚需）
font-variant-numeric: tabular-nums;
```
> 移除 `font-feature-settings` 而非替换，是因为 Geist 的 OpenType 特性集与 Inter 不同，
> 沿用 Inter 的特性开关对 Geist 无意义（未知特性会被浏览器忽略，但会误导后来人）。
> `tabular-nums` 是 Geist 真实支持的特性，且是交通数据表格的刚需。

### 3.5 字号阶梯：保留 12 档，但修 3 处

**结论：保留 `uno.config.ts` 现有的 12 档结构与全部档位名**（`safelist` 引用了其中 10 个，改名会牵连 JSX 字符串拼接）。

**理由**：12 档本身不算多（Material 3 有 15 档），问题不在数量而在**个别档位间距过密**：

| 档位 | px | lh | 行高 px | 字重 | 字距 | 诊断 |
|---|---|---|---|---|---|---|
| display-lg | 40 | 1.10 | 44.00 | 600 | -0.025em | OK |
| display-md | 32 | 1.15 | 36.80 | 600 | -0.02em | OK |
| h1 | 24 | 1.25 | 30.00 | 600 | -0.01em | OK |
| h2 | 20 | 1.30 | 26.00 | 600 | -0.01em | OK |
| h3 | 16 | 1.40 | 22.40 | 600 | -0.005em | ⚠️ 与 body-lg 同号 |
| body-lg | 16 | 1.55 | 24.80 | 400 | 0 | ⚠️ 与 h3 同号 |
| body | 15 | 1.55 | 23.25 | 400 | 0 | ⚠️ 与 body-sm 仅差 1px |
| body-sm | 14 | 1.55 | 21.70 | 400 | 0 | ⚠️ 与 body 仅差 1px |
| caption | 13 | 1.40 | 18.20 | 500 | 0.005em | OK |
| micro | 12 | 1.30 | **15.60** | 500 | 0.01em | ⚠️ 行高 < 16px |
| button | 14 | 1.00 | 14.00 | 500 | 0 | OK（按钮有自身 padding） |
| link | 14 | 1.40 | 19.60 | 500 | 0 | OK |

**只改 3 个值，不动任何档位名**：

| 档位 | 现状 | 改为 | 理由 |
|---|---|---|---|
| `body` | `15px / 1.55` | **`16px / 1.55`** | 15 与 14 只差 1px，视觉上分不出层级；提到 16 后 body(16) / body-sm(14) 差 2px，层级明确。Geist 的 x-height 比 Inter 大 3~4%，16px 的视觉大小约等于 Inter 的 15.5px，**不会让界面显得更大** |
| `micro` | `12px / 1.30` | **`12px / 1.40`** | 行高 15.6px 低于 16px 最小可读行高；提到 1.40 → 16.8px |
| `h3` | `16px / 1.40 / 600` | **`17px / 1.40 / 600`** | 与 body-lg(16px) 完全同号导致层级模糊；提到 17px 与 body-lg 拉开 |

> **⚠️ 回归提示**：`body` 从 15→16 会让所有用 `text-body` 的地方变粗 1px。
> 节点内部（`GenericNode` / `NodeParamsInline` / `NodeEditor`）若用了 `text-body` 会受影响 ——
> 需在 §7 的回归验证里专门检查。**节点内部用的是 `style={{ fontSize: `${nodeWidth * BASE_FONT_RATIO}px` }}` 这种计算字号，不受 `text-body` 影响**（已核查 `NodeEditor.tsx:231`），但仍需实测确认。

### 3.6 字体相关改动文件汇总

| 文件 | 改动 |
|---|---|
| `apps/desktop/package.json` | `@fontsource/inter` → `@fontsource/geist-sans` + `@fontsource/geist-mono` |
| `apps/desktop/src/main.tsx` | 顶部加 5 行 `@fontsource/*/latin-*.css` 导入 |
| `packages/ui/src/styles/globals.scss` | 删 Google Fonts `@import`；`font-family` 改用 `$font-sans`；`font-feature-settings` 换 `font-variant-numeric: tabular-nums` |
| `packages/ui/src/styles/_variables.scss` | `$font-sans` / `$font-mono` 换成完整中文回退栈；`$text-*` 与 `uno.config.ts` 字号对齐 |
| `uno.config.ts` | `theme.fontFamily.sans/mono` 换成同一份栈；`fontSize` 改 3 个值 |

---

## 4. 间距与圆角

### 4.1 间距节奏

**现状**：SCSS 定义 `4/8/12/16/24/32`（6 档）。
**实测代码里实际使用的 UnoCSS 数值档**：`0 0.5 1 1.5 2 2.5 3 3.5 4 5 6 7 8 9 10 12 16 20`（18 档）。

UnoCSS 的 `presetUno` 用 **4px 基准栅格**（`1` = 0.25rem = 4px），所以实际在用的是：
`2px 4px 6px 8px 10px 12px 14px 16px 20px 24px 28px 32px 36px 40px 48px 64px 80px`

**结论：SCSS 的 6 档严重不足，需扩到 11 档**，补齐代码里真实在用但 SCSS 未定义的档位：

| SCSS 变量 | 值 | UnoCSS 对应 | 状态 |
|---|---|---|---|
| `$space-0` | `0` | `0` | 新增 |
| `$space-0\.5` | `2px` | `0.5` | **新增**（`p-0.5` / `gap-0.5` 在用） |
| `$space-1` | `4px` | `1` | 保留 |
| `$space-1\.5` | `6px` | `1.5` | **新增** |
| `$space-2` | `8px` | `2` | 保留 |
| `$space-2\.5` | `10px` | `2.5` | **新增** |
| `$space-3` | `12px` | `3` | 保留 |
| `$space-3\.5` | `14px` | `3.5` | **新增** |
| `$space-4` | `16px` | `4` | 保留 |
| `$space-5` | `20px` | `5` | **新增**（注意：现状 `$space-5` 是 24px，**这是破坏性改名**，见下） |
| `$space-6` | `24px` | `6` | **语义变更**（原 32px） |
| `$space-7` | `28px` | `7` | **新增** |
| `$space-8` | `32px` | `8` | **语义变更**（原 `$space-6`） |
| `$space-9` | `36px` | `9` | 新增 |
| `$space-10` | `40px` | `10` | **新增**（页面级留白，首页大板块间距） |
| `$space-12` | `48px` | `12` | **新增** |
| `$space-16` | `64px` | `16` | **新增** |
| `$space-20` | `80px` | `20` | **新增** |

**⚠️ 破坏性变更警示**：现状 `$space-5: 24px` / `$space-6: 32px`，改为 `$space-5: 20px` / `$space-6: 24px` 后
**语义与数值都变了**。但已核查：**`$space-*` 全仓零引用**（仅在 `_variables.scss` 定义），
所以这次重排**零回归风险**，可以放心执行。**若将来有代码开始引用 `$space-5`，必须记住它已不再是 24px。**

> **落地建议**：为了避免「SCSS 变量与 UnoCSS 数字键不一致」的长期陷阱，
> **建议 SCSS 变量名直接用像素值命名**：`$space-4px` / `$space-8px` / `$space-16px` ……
> 与 UnoCSS 的 `p-4` / `p-8` / `p-16` 一一对应，永不歧义。这是更彻底的收口方案，
> 但会让变量名变长 —— **列为 §8 待决策项**。

### 4.2 圆角体系

**结论：完全不动。** 现状已自洽，且节点硬编码了圆角值，改 `--radius` 有回归风险。

| token | 值 | px |
|---|---|---|
| `none` | `0` | 0 |
| `xs` | `2px` | 2 |
| `sm` | `4px` | 4 |
| `DEFAULT` / `md` | `var(--radius)` = `0.375rem` | **6** |
| `lg` | `10px` | 10 |
| `xl` | `14px` | 14 |
| `2xl` | `20px` | 20 |
| `pill` / `full` | `9999px` | — |

**不能动 `--radius` 的原因**（已核查节点源码）：
`GenericNode.tsx:51` / `MapNode.tsx:259` / `ChartNode.tsx:309` / `TableNode.tsx:72` / `FileNode.tsx:62` / `ImageNode.tsx:51`
统一用 `rounded-xl`（14px），内层遮罩用 **硬编码** `rounded-[11px]`（如 `GenericNode.tsx:55` 的 `absolute inset-[1px] rounded-[11px]`）。
`14 - 2(边框) = 12`，但代码写的是 11 —— 说明这层遮罩是按当前边框宽度手工调过的。
改 `--radius` 不会影响 `rounded-xl`（它是固定 14px），但**绝不能改 `rounded-xl` 的 14px 值**，
否则所有节点的内层遮罩圆角会失配。

---

## 5. 层次与动效

### 5.1 Elevation 阶梯

**结论：4 级 + focus + 3 个 glow 的结构够用，只需把阴影色从 `hsl(220 47% 2%)` 换成新的 canvas 深色并略微提高 alpha。**

现状阴影色 `hsl(220 47% 2%)` = `#030407`（relL ≈ 0.1%），比新 canvas `#0a0d13` 更黑。
在 surface 1~3（亮度 13%~30%）上，阴影仍然有效，但**在新 canvas 上投不出可见阴影**（canvas 本身已经很暗）。

| 档位 | 现状 | 新方案 | 用途 |
|---|---|---|---|
| `elevation-0` | `none` | `none` | 不变 |
| `elevation-1` | `0 1px 2px hsl(220 47% 2% / 0.4)` | `0 1px 2px hsl(220 45% 2% / 0.5)` | 卡片微浮（卡片在 canvas 上靠边框而非阴影分层） |
| `elevation-2` | `0 1px 2px …/0.4, 0 4px 12px …/0.5` | `0 1px 2px hsl(220 45% 2% / 0.5), 0 4px 12px hsl(220 45% 2% / 0.6)` | 下拉 / 悬浮按钮 |
| `elevation-3` | `0 1px 2px …/0.4, 0 8px 24px …/0.6` | `0 1px 2px hsl(220 45% 2% / 0.5), 0 8px 24px hsl(220 45% 2% / 0.7)` | 模态框 / 浮层 |
| `elevation-focus` | `0 0 0 2px hsl(217 91% 60% / 0.6)` | `0 0 0 2px hsl(var(--primary) / 0.6)` | **改为引用 `--primary` 变量**，主色切换时自动跟随 |
| `glow-primary` | `0 0 12px hsl(217 91% 60% / 0.25)` | `0 0 12px hsl(var(--primary) / 0.25)` | 同上 |
| `glow-success` | `0 0 12px hsl(142 71% 45% / 0.22)` | `0 0 12px hsl(var(--success) / 0.22)` | 改为引用变量 |
| `glow-destructive` | `0 0 12px hsl(0 84% 60% / 0.22)` | `0 0 12px hsl(var(--destructive) / 0.22)` | 改为引用变量 |

**关键改进**：把 3 个 glow + focus 的**硬编码 HSL 改成 `hsl(var(--x) / a)` 引用**。
这样切换主色方向（A/B/C）时不需要同步改 `uno.config.ts` —— **消除一处必然的漏改点**。

> **⚠️ 注意**：`shadow-glow-primary` 被 `getNodeBorderClass` 的 `active` 态使用
> （`NodeStatusBadge.tsx:81`：`node-active border-primary shadow-glow-primary`）。
> 改为 `hsl(var(--primary) / 0.25)` 后**效果与现状完全等价**（若选方向 A），选 B/C 时会自动跟随新主色 —— 属于「等价或更好」，符合节点不动原则。

**新增 2 个 elevation（可选，P2）**：
| 档位 | 值 | 用途 |
|---|---|---|
| `elevation-4` | `0 2px 4px hsl(220 45% 2% / 0.5), 0 16px 40px hsl(220 45% 2% / 0.75)` | 首页 Hero 卡片 / 全屏模态 |
| `elevation-inset` | `inset 0 1px 0 hsl(220 24% 42.8% / 0.12)` | 输入框内凹高光（深色 UI 的精致感来源） |

### 5.2 动效曲线与时长

**结论：曲线 4 条够用且质量高，不改；时长 5 档够用，不改。仅补 1 条弹簧曲线。**

| 曲线 | 值 | 评价 |
|---|---|---|
| `standard` | `cubic-bezier(0.2, 0, 0, 1)` | 优秀 —— Material 3 标准曲线，通用 |
| `emphasized` | `cubic-bezier(0.3, 0, 0, 1)` | 优秀 —— 起步更快，适合入场 |
| `decelerate` | `cubic-bezier(0, 0, 0, 1)` | 正确（入场） |
| `accelerate` | `cubic-bezier(0.3, 0, 1, 1)` | 正确（退场） |

| 时长 | 值 | 评价 |
|---|---|---|
| `instant` | 60ms | 合理（hover 反馈） |
| `fast` | 120ms | 合理 |
| `base` | 200ms | 合理 |
| `slow` | 280ms | 合理（面板展开） |
| `slower` | 400ms | 合理（页面级转场） |

**唯一建议新增**：
```
spring: cubic-bezier(0.34, 1.56, 0.64, 1)   // 轻微回弹
```
**理由**：`globals.scss` 里已经**手写了两处** `cubic-bezier(0.34, 1.56, 0.64, 1)`
（`:180` 的 `.node-handle-plus` 和 `:274` 的 `.node-resize-handle`），
说明这个「弹出回弹」曲线在项目里被真实需要，但**没有进 UnoCSS theme**，导致重复硬编码。
收进 theme 后这两处可以改成 `ease-spring`（**但这两处在 `globals.scss`，属于节点交互样式 —— 本方案不强制改，仅登记为 P2 优化**）。

**`_variables.scss` 的 `$transition-fast/base` 修正**：
现状是 `120ms ease` / `200ms ease` —— **`ease` 关键字（`cubic-bezier(0.25, 0.1, 0.25, 1)`）与 UnoCSS 的 `standard` 曲线不一致**，
导致 SCSS 组件与 UnoCSS 组件动效手感有细微差别。改为：
```scss
$transition-fast: 120ms cubic-bezier(0.2, 0, 0, 1);
$transition-base: 200ms cubic-bezier(0.2, 0, 0, 1);
```
**同时补 3 档**（`$transition-instant` / `$transition-slow` / `$transition-slower`）与 UnoCSS 对齐。

### 5.3 z-index 两套体系收口（B5）

**现状冲突**：

| SCSS (`_variables.scss`) | 值 | CSS (`_shadcn.scss`) | 值 | 冲突 |
|---|---|---|---|---|
| — | — | `--z-base` | 0 | — |
| `$z-canvas` | 1 | `--z-canvas` | 1 | ✅ 一致 |
| — | — | `--z-sticky` | 10 | — |
| `$z-sidebar` | 10 | — | — | ⚠️ 与 sticky 同值 |
| `$z-chat` | 20 | `--z-floating` | 20 | ⚠️ 与 floating 同值 |
| — | — | `--z-overlay` | 40 | — |
| — | — | `--z-modal` | 50 | — |
| — | — | `--z-toast` | 60 | — |
| — | — | `--z-tooltip` | 70 | — |
| `$z-modal` | **100** | `--z-modal` | **50** | ❌ **数值直接冲突** |

**收口方案：删除 SCSS 的 `$z-*` 全部 4 个变量，只保留 CSS `--z-*` 一套。**

**依据**：已核查 `$z-canvas` / `$z-sidebar` / `$z-chat` / `$z-modal` **全仓零引用**，
删除零风险。CSS `--z-*` 是 `uno.config.ts` 的 `theme.zIndex` 唯一数据源，已被 `z-floating` / `z-modal` / `z-tooltip` 实际使用（12 处）。

**新增 2 个语义层**（填补 sidebar / chat 的语义空缺，避免将来又有人私造数值）：
```scss
--z-sidebar: 12;   /* 侧边栏：高于 sticky(10)，低于 floating(20) */
--z-chat: 22;      /* 对话面板：高于 floating(20)，低于 overlay(40) */
```

**`--z-modal: 50` vs 现状代码里的 `z-50` / `z-[9999]` / `z-[10000]` 的关系**：
已核查代码里还有裸数值 `z-10`(16处) / `z-20`(10处) / `z-30`(6处) / `z-50`(3处) / `z-0`(1处) / `z-[9999]`(1处) / `z-[10000]`(1处)。
- `z-10` / `z-20` / `z-30` / `z-50` 语义上对应 sticky / floating / (无对应) / modal，**不强制改**（改动面过大，属 P2）。
- `z-[9999]` / `z-[10000]` 是**脱离体系的孤岛**，建议改为 `z-tooltip`(70) 或新增 `--z-max: 100`。
  **但需先确认这两处的用途**（`grep -rn "z-\[9999\]\|z-\[10000\]"`），**列为 P2，不在本次落地范围**。

---

## 6. 落地清单

### 6.1 `packages/ui/src/styles/_shadcn.scss` — 完整新内容

```scss
:root {
  /* ── 基础前景 / 背景 ─────────────────────────────────── */
  --background: 220 32% 5.5%;            /* surface-0 canvas  #0a0d13  luma  5.01% */
  --foreground: 214 24% 95%;             /*                    #eff2f5  luma 94.68% */

  /* ── Surface 层次栈（相邻亮度差 >= 8pp）──────────────── */
  --card: 220 30% 15.2%;                 /* surface-1 card     #1b2332  luma 13.46%  +8.44pp */
  --card-foreground: 214 24% 95%;

  --popover: 220 26% 33.7%;              /* surface-3 overlay  #404e6c  luma 30.29%  +8.27pp */
  --popover-foreground: 214 24% 95%;

  --secondary: 220 28% 24.7%;            /* surface-2 raised   #2d3951  luma 22.02%  +8.56pp */
  --secondary-foreground: 214 24% 95%;

  --muted: 220 28% 24.7%;                /* 复用 surface-2 */
  --muted-foreground: 217 16% 78%;       /*                    #bec5d0  luma 76.93% */

  --accent: 220 28% 24.7%;               /* 复用 surface-2 */
  --accent-foreground: 214 24% 95%;

  /* surface-4：仅 chrome（分割线/滑块/骨架块），严禁承载文字 */
  --surface-float: 220 24% 42.8%;        /* surface-4 chrome   #536487  luma 38.79%  +8.50pp */

  /* 保留旧名以兼容（现状零引用，保留仅为平滑迁移，可在下个大版本删除） */
  --surface-overlay: 220 26% 33.7%;      /* = --popover */

  /* ── 主色（方向 B 交通青；见 §8 决策项）────────────── */
  --primary: 192 88% 56%;                /* #2ccaf2 */
  --primary-foreground: 220 32% 5.5%;    /* #0a0d13  对比度 10.04 */
  --primary-hover: 192 88% 63%;          /* #4ed2f4 */
  --primary-press: 192 88% 50%;          /* #0fc3f0 */
  --ring: 192 88% 56%;

  /* ── 系统状态色（仅用于系统状态，永不用于图表数据）──── */
  --success: 142 71% 45%;                /* #21c45d */
  --success-fg: 220 32% 5.5%;            /* #0a0d13  对比度 8.44 */
  --warning: 38 92% 50%;                 /* #f59f0a */
  --warning-fg: 220 32% 5.5%;            /* 对比度 9.12 */
  --info: 199 89% 60%;                   /* #3ebaf4 */
  --info-fg: 220 32% 5.5%;               /* 对比度 8.83 */
  --destructive: 0 84% 60%;              /* #ef4343 */
  --destructive-foreground: 220 32% 5.5%;/* 深色！白字在红上仅 3.78 过不了 4.5 */

  /* ── 数据涨跌色（仅用于图表/数值，涨红跌绿）────────── */
  --chart-up: 0 78% 62%;                 /* #ea5353  涨 */
  --chart-down: 152 62% 48%;             /* #2fc67f  跌 */
  --chart-neutral: 218 14% 58%;          /* #8590a3  平 */

  /* ── 边框（vs canvas 对比度 1.84 / 2.40 / 3.59）────── */
  --border-soft: 220 26% 27%;            /* #333f57  CR 1.84 */
  --border: 220 24% 34%;                 /* #42506c  CR 2.40 */
  --border-strong: 220 22% 45%;          /* #5a6a8c  CR 3.59 */
  --input: 220 24% 34%;                  /* = --border */

  --ink-disabled: 218 14% 58%;           /* #8590a3 */

  --radius: 0.375rem;                    /* 6px，保持不变（节点硬编码 rounded-xl/rounded-[11px]） */

  /* ── z-index 命名层（唯一数据源；SCSS $z-* 已删除）───── */
  --z-base: 0;
  --z-canvas: 1;
  --z-sticky: 10;
  --z-sidebar: 12;
  --z-floating: 20;
  --z-chat: 22;
  --z-overlay: 40;
  --z-modal: 50;
  --z-toast: 60;
  --z-tooltip: 70;

  /* ── 滚动条 ─────────────────────────────────────────── */
  --scrollbar-thumb: 192 88% 56% / 0.4;
  --scrollbar-thumb-hover: 192 88% 56% / 0.7;
}
```

> **注意 `--scrollbar-thumb` 的写法**：现状是 `217 91% 60% / 0.4`（**在变量值里带了 alpha**），
> 而 `_scrollbar.scss` 用 `hsl(var(--scrollbar-thumb))` 消费 —— 这是**合法的特殊写法**（变量里含 `/` 分隔的 alpha），
> 与其它 token 的 `hsl(var(--x) / <alpha-value>)` 模式不同。**保持原写法不变**，只改色相。
> ⚠️ 但注意：`uno.config.ts` 里**没有** `scrollbar` 颜色映射，所以这个值不会被 UnoCSS 工具类消费，无兼容问题。

### 6.2 `packages/ui/src/styles/_variables.scss` — 完整新内容

```scss
// ── 间距（4px 基准栅格，与 UnoCSS 数字键一一对应）──────
// ⚠️ $space-5 / $space-6 语义已变更：原 24px/32px → 现 20px/24px。
//    已核查全仓零引用，本次重排零回归风险。
$space-0: 0;
$space-0-5: 2px;      // p-0.5
$space-1: 4px;        // p-1
$space-1-5: 6px;      // p-1.5
$space-2: 8px;        // p-2
$space-2-5: 10px;     // p-2.5
$space-3: 12px;       // p-3
$space-3-5: 14px;     // p-3.5
$space-4: 16px;       // p-4
$space-5: 20px;       // p-5
$space-6: 24px;       // p-6
$space-7: 28px;       // p-7
$space-8: 32px;       // p-8
$space-9: 36px;       // p-9
$space-10: 40px;      // p-10
$space-12: 48px;      // p-12
$space-16: 64px;      // p-16
$space-20: 80px;      // p-20

// ── 布局尺寸 ─────────────────────────────────────────────
$header-height: 44px;
$sidebar-width: 220px;
$sidebar-collapsed-width: 56px;
$chat-panel-width: 320px;

// ── z-index（已删除 $z-*，统一用 _shadcn.scss 的 --z-*）──
// 原 $z-canvas/$z-sidebar/$z-chat/$z-modal 全仓零引用且与 --z-* 数值冲突，
// 删除以消除双轨制。新增 --z-sidebar:12 / --z-chat:22 见 _shadcn.scss。

// ── 动效（曲线与 uno.config.ts transitionTimingFunction.standard 对齐）──
$transition-instant: 60ms cubic-bezier(0.2, 0, 0, 1);
$transition-fast: 120ms cubic-bezier(0.2, 0, 0, 1);
$transition-base: 200ms cubic-bezier(0.2, 0, 0, 1);
$transition-slow: 280ms cubic-bezier(0.2, 0, 0, 1);
$transition-slower: 400ms cubic-bezier(0.2, 0, 0, 1);

// ── 字体栈（含中文回退；Geist 本地打包，见 main.tsx）──────
$font-sans:
  'Geist',
  -apple-system, BlinkMacSystemFont,
  'Segoe UI',
  'PingFang SC',
  'HarmonyOS Sans SC',
  'Microsoft YaHei UI',
  'Noto Sans SC',
  'Source Han Sans SC',
  system-ui, sans-serif;

$font-mono:
  'Geist Mono',
  'JetBrains Mono',
  'Fira Code',
  ui-monospace,
  'SFMono-Regular',
  Menlo, Consolas,
  'PingFang SC', 'Microsoft YaHei UI', 'Noto Sans SC',
  monospace;

// ── 字号（与 uno.config.ts fontSize 对齐）────────────────
// 原 $text-xs..$text-xl 定义后零引用，现与 UnoCSS 档位对齐并被 globals.scss 消费
$text-micro: 12px;     // micro
$text-caption: 13px;   // caption
$text-body-sm: 14px;   // body-sm / button / link
$text-body: 16px;      // body（由 15 提升，见 §3.5）
$text-body-lg: 16px;   // body-lg
$text-h3: 17px;        // h3（由 16 提升，见 §3.5）
$text-h2: 20px;        // h2
$text-h1: 24px;        // h1
$text-display-md: 32px;
$text-display-lg: 40px;
```

> **⚠️ 破坏性变更**：`$text-base` 被删除（改名 `$text-body` 并从 14px 改为 16px）。
> 唯一引用点 `globals.scss:28` 的 `font-size: $text-base;` 必须同步改为 `font-size: $text-body;`。
> **⚠️ 这会让全局基准字号从 14px 变成 16px —— 影响面很大**：
> 所有未显式声明 `font-size` 的元素会继承 16px（现状 14px）。
> **这是一个需要用户拍板的决策点**（见 §8 D5），推荐**不改全局基准字号**，仅改 UnoCSS 的 `text-body` 档位。
> 若采用推荐方案，`globals.scss` 保持 `font-size: $text-base`（14px），`_variables.scss` 保留 `$text-base: 14px`。

### 6.3 `packages/ui/src/styles/globals.scss` — 字体声明改动

**改动 1：删除 Google Fonts CDN（第 21~22 行）**
```diff
-/* Inter 字体 — 跨平台一致（macOS/Windows 都走 Inter，不走 SF Pro / Segoe UI 回退） */
-@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
```
> 字体改为由 `apps/desktop/src/main.tsx` 导入 `@fontsource/geist-sans/latin-*.css` 本地打包。

**改动 2：`html` 块的字体声明（第 24~33 行）**
```diff
 html {
   background: hsl(var(--background));
   color: hsl(var(--foreground));
-  font-family: 'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
+  font-family: $font-sans;
   font-size: $text-base;
   line-height: 1.5;
   -webkit-font-smoothing: antialiased;
   -moz-osx-font-smoothing: grayscale;
-  font-feature-settings: 'ss01' on, 'cv11' on, 'cv02' on, 'cv11' on;
+  /* Geist 无 Inter 的 ss01/cv11/cv02 特性；tabular-nums 是数据表格刚需 */
+  font-variant-numeric: tabular-nums;
 }
```

**改动 3（可选，P2）：两处硬编码弹簧曲线收进 theme**
第 180 行与第 274 行的 `cubic-bezier(0.34, 1.56, 0.64, 1)` 可改为 `ease-spring`（需先在 `uno.config.ts` 加曲线）。
**属于节点交互样式，本方案不强制改。**

### 6.4 `uno.config.ts` — theme 键改动

| theme 键 | 改动 | 说明 |
|---|---|---|
| `colors.primary` | **无**（已是 `hsl(var(--primary) / <alpha-value>)`） | 主色切换只需改 `_shadcn.scss` |
| `colors` | **新增** `surface-float` / `chart-up` / `chart-down` / `chart-neutral` 4 个映射 | 见下方代码 |
| `borderRadius` | **无** | 见 §4.2 |
| `fontFamily.sans` | 换成完整中文回退栈 | 见下方代码 |
| `fontFamily.mono` | 换成完整中文回退栈 | 见下方代码 |
| `fontSize['body']` | `15px` → `16px` | §3.5 |
| `fontSize['micro']` | `line-height` `1.30` → `1.40` | §3.5 |
| `fontSize['h3']` | `16px` → `17px` | §3.5 |
| `transitionDuration` | **无** | §5.2 |
| `transitionTimingFunction` | **新增** `spring` | §5.2 |
| `boxShadow` | 阴影色 alpha 调整 + 3 个 glow 改引用变量 | §5.1 |
| `zIndex` | **新增** `sidebar` / `chat` | §5.3 |
| `safelist` | **新增** 7 个类名（见下） | 原有约 70 个**全部保留** |

**具体代码片段**：

```ts
// colors: 在 'surface-overlay' 附近新增
'surface-float': 'hsl(var(--surface-float) / <alpha-value>)',
'chart-up': 'hsl(var(--chart-up) / <alpha-value>)',
'chart-down': 'hsl(var(--chart-down) / <alpha-value>)',
'chart-neutral': 'hsl(var(--chart-neutral) / <alpha-value>)',

// fontFamily: 换成完整栈
fontFamily: {
  sans: [
    'Geist', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"',
    '"PingFang SC"', '"HarmonyOS Sans SC"', '"Microsoft YaHei UI"',
    '"Noto Sans SC"', '"Source Han Sans SC"', 'system-ui', 'sans-serif',
  ],
  mono: [
    '"Geist Mono"', '"JetBrains Mono"', '"Fira Code"',
    'ui-monospace', '"SFMono-Regular"', 'Menlo', 'Consolas',
    '"PingFang SC"', '"Microsoft YaHei UI"', '"Noto Sans SC"', 'monospace',
  ],
},

// fontSize: 只改 3 个值
'body': ['16px', { 'line-height': '1.55', 'font-weight': '400' }],       // was 15px
'micro': ['12px', { 'line-height': '1.40', 'font-weight': '500', 'letter-spacing': '0.01em' }],  // was 1.30
'h3': ['17px', { 'line-height': '1.40', 'font-weight': '600', 'letter-spacing': '-0.005em' }],   // was 16px

// transitionTimingFunction: 新增 spring
spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',

// boxShadow: 阴影色 + glow 改引用变量
boxShadow: {
  'elevation-0': 'none',
  'elevation-1': '0 1px 2px hsl(220 45% 2% / 0.5)',
  'elevation-2': '0 1px 2px hsl(220 45% 2% / 0.5), 0 4px 12px hsl(220 45% 2% / 0.6)',
  'elevation-3': '0 1px 2px hsl(220 45% 2% / 0.5), 0 8px 24px hsl(220 45% 2% / 0.7)',
  'elevation-focus': '0 0 0 2px hsl(var(--primary) / 0.6)',
  'glow-primary': '0 0 12px hsl(var(--primary) / 0.25)',
  'glow-success': '0 0 12px hsl(var(--success) / 0.22)',
  'glow-destructive': '0 0 12px hsl(var(--destructive) / 0.22)',
},

// zIndex: 新增 2 层
sidebar: 'var(--z-sidebar)',
chat: 'var(--z-chat)',
```

**`safelist` 同步**：
- **原有约 70 个类名一个都不用删** —— 所有 `--card` / `--border` / `--primary` 等变量名都没变，只是值变了，类名自然不变。
- **新增 7 个**（防止 JSX 动态拼接失效）：
```ts
'bg-surface-float', 'text-chart-up', 'text-chart-down', 'text-chart-neutral',
'bg-chart-up', 'bg-chart-down',
'z-sidebar', 'z-chat',
```

### 6.5 `apps/desktop/package.json` + `main.tsx`

```diff
 // package.json dependencies
-    "@fontsource/inter": "^5.3.0",
+    "@fontsource/geist-sans": "^5.1.0",
+    "@fontsource/geist-mono": "^5.1.0",
```

```diff
 // apps/desktop/src/main.tsx —— 必须在 "@tongqu/ui/styles" 之前
 import "virtual:uno.css";
+import "@fontsource/geist-sans/latin-400.css";
+import "@fontsource/geist-sans/latin-500.css";
+import "@fontsource/geist-sans/latin-600.css";
+import "@fontsource/geist-mono/latin-400.css";
+import "@fontsource/geist-mono/latin-500.css";
 import "@tongqu/ui/styles";
```

> **⚠️ 顺序要求**：字体 CSS 必须在 `@tongqu/ui/styles` **之前**导入，
> 否则 `globals.scss` 的 `font-family` 声明虽已生效，但字体文件尚未注册会有一次 FOIT 闪烁。
> （实际影响很小，因为 `@font-face` 是 CSS 解析时注册的，与 `font-family` 声明顺序无关；
> 放在前面只是为了可读性。）

### 6.6 `packages/ui/src/styles/_mixins.scss` — 修 B1

```diff
 @mixin flex-between {
   display: flex;
   align-items: center;
-  justify-content: justify-between;
   justify-content: space-between;
 }
```

### 6.7 顺带修的 5 个 bug 汇总

| # | Bug | 修法 | 落点 |
|---|---|---|---|
| B1 | `justify-content: justify-between` 无效值 | 删掉该行 | `_mixins.scss:12` |
| B2 | `font-feature-settings` 重复 `cv11` | 整行替换为 `font-variant-numeric: tabular-nums` | `globals.scss:32` |
| B3 | 字体走 Google Fonts CDN，桌面端会挂 | 删 `@import url(...)`；改 `@fontsource` 本地打包 | `globals.scss:22` + `main.tsx` + `package.json` |
| B4 | `$font-sans` / `$text-*` 定义后零引用 | `globals.scss` 改为消费 `$font-sans`；`_variables.scss` 字号与 UnoCSS 对齐 | `globals.scss:27-28` + `_variables.scss` |
| B5 | `$z-*` 与 `--z-*` 双轨冲突（modal 100 vs 50） | 删 `$z-*` 4 个变量；新增 `--z-sidebar:12` / `--z-chat:22` | `_variables.scss:13-16` + `_shadcn.scss` + `uno.config.ts` |

---

## 7. 风险与回归点

### 7.1 视觉必然变化的组件（token 值变化导致）

| 组件 / 页面 | 变化 | 风险等级 |
|---|---|---|
| **所有节点**（`GenericNode` / `MapNode` / `ChartNode` / `TableNode` / `FileNode` / `ImageNode`） | 底色 `bg-card` `#111827` → `#1b2332`（+4.20 pp）；默认边框 `border-border/60` 合成后 `#1a2231`→`#323e55`，**与卡片对比度 1.11 → 1.47**；hover 边框 `#2d384d`→`#5a6a8c`，**对比度 1.51 → 2.91** | 🟡 **中** —— 节点变亮变清晰，属「更好」但**视觉必然变化**，需截图存档对比 |
| `MapNode.tsx:296` / `:335` | `bg-background/90` / `bg-background/92` 遮罩色随 canvas 变深（`#080c16`→`#0a0d13`），变化极小 | 🟢 低 |
| `TableNode.tsx:128` | `hover:bg-secondary/40` — secondary 从 12.66% 提到 22.02%，hover 底色明显变亮 | 🟡 中 |
| `ChartNode.tsx:225/286` | ECharts `splitLine` / `axisLine` 用 `hsl(var(--border))` — 从 `#202837` 变 `#42506c`，**网格线明显变亮** | 🟡 **中** —— 需确认图表网格线不会过于抢眼 |
| `ChartNode.tsx:224/239/255/262/291` | ECharts 标签用 `hsl(var(--muted-foreground))` — 从 `#9ca3b0` 变 `#bec5d0`，标签变亮 | 🟢 低（更易读） |
| `FloatingEdge.tsx:18` | 非活跃连线 `hsl(var(--muted-foreground) / 0.35)` — 底色变亮，连线略微变亮 | 🟢 低 |
| `markdownHtml.ts:34` | 行内代码背景 `hsl(var(--secondary))` — 明显变亮 | 🟢 低 |
| `WorkflowCanvas.tsx:299` | MiniMap 背景 `hsl(var(--card))` + 遮罩 `hsl(var(--background)/0.7)` | 🟢 低 |
| **`bg-secondary` 全仓 92 处** | secondary 从 `#1a212d` 变 `#2d3951`（+9.36 pp）—— **这是影响面最大的单项** | 🟡 **中** |
| **`border-border` 全仓 140 处** | 边框从 `#202837` 变 `#42506c`，**所有边框变明显** | 🟡 **中** |
| `text-muted-foreground` 全仓 235 处 | 从 `#9ca3b0` 变 `#bec5d0`，次要文字变亮 | 🟢 低（更易读） |
| `.capsule`（`_capsule.scss`） | 背景/边框明显变亮（边框对比度 1.34 → 2.37） | 🟡 中 |
| `.react-flow__controls-button`（`globals.scss:254`） | `hsl(var(--card))` + `hsl(var(--border))` 边框 | 🟢 低 |
| 滚动条（`_scrollbar.scss`） | thumb 色相从 217 变 192（随主色） | 🟢 低 |

### 7.2 `safelist` 受影响情况

**结论：原有约 70 个类名全部安全，无需删除任何一个。**

原因：所有 CSS 变量名（`--card` / `--border` / `--primary` / `--success` …）**一个都没改名**，
只是值变了。UnoCSS 的 `safelist` 存的是**类名**（如 `bg-card`），类名由 `theme.colors` 的键决定，
键没变 → 类名不变 → 动态拼接不失效。

**需要验证的 4 个「值相关」的 safelist 项**（值变了，需确认视觉可接受）：
| safelist 项 | 依赖 token | 变化 |
|---|---|---|
| `text-success/80` / `bg-success/80` | `--success` | 值未变（`142 71% 45%`），仅 `success-fg` 变深 |
| `border-border-strong` | `--border-strong` | `#2d384d` → `#5a6a8c`，hover 边框明显变亮 |
| `shadow-glow-primary` | 硬编码 → `hsl(var(--primary)/0.25)` | **选方向 B 时青色光晕**，需确认节点 active 态观感 |
| `bg-capsule-bg/0.7` / `/0.4` | `--capsule-bg` | `12%` → `16%`，半透明叠底略亮 |

### 7.3 验证步骤（工程师必做，按序执行）

**Step 0 — 落地前基线存档（必须先做）**
```bash
# dev server 已在 1420 运行，不要重启
# 用 Playwright 或手动截图以下 6 个页面，存为 baseline/
#   1. /                首页 DashboardHome
#   2. /login           登录页（含 Backdrop 动画）
#   3. /templates       模板页
#   4. /assets          资产页
#   5. /map             地图页
#   6. /workspace/:id   工作区（含 6 种节点：Generic/Map/Chart/Table/File/Image）
# 截图分辨率固定 1440×900，节点画布需包含至少 6 个不同类型节点 + 全部 6 种边框状态
```
> 用 `apps/desktop` 已有的 Playwright（`pnpm e2e`）跑一次截图更稳妥，但**不要 `pnpm e2e:install`**（会下载浏览器）。

**Step 1 — 单元测试**
```bash
pnpm --filter @tongqu/desktop test     # vitest run，全绿才继续
pnpm --filter @tongqu/desktop lint     # tsc --noEmit
```

**Step 2 — 对比度自动化校验（新增脚本，建议加进 repo）**
写一个 `scripts/verify-tokens.mjs`，读 `_shadcn.scss` 解析 HSL，按本方案 §2 的硬性指标断言：
```
断言 1：相邻 surface 亮度差 >= 8pp
断言 2：--border / --border-soft vs --background 在 [1.8, 2.5]
断言 3：--foreground vs surface-0..3 >= 7
断言 4：--muted-foreground vs surface-0..3 >= 4.5
断言 5：各 *-fg vs 对应语义色 >= 4.5
```
> 这个脚本能防止将来有人改 token 时再次退化成「一片黑」，**强烈建议落地**（P1）。

**Step 3 — 视觉回归比对**
逐页对比 baseline 截图，重点检查：
- [ ] **节点 6 态边框**：`error` / `success` / `running` / `pending` / `active` / `default` 全部可分辨
- [ ] 节点默认态（`border-border/60`）边框**可见但不抢眼**（目标：与卡片对比度约 1.47）
- [ ] 节点 hover 态（`border-border-strong`）**明显变亮但不过曝**（目标 2.91）
- [ ] `ChartNode` 网格线不过亮（`--border` 从 15.42% 提到 30.98%）
- [ ] `TableNode` 的 `hover:bg-secondary/40` 不突兀
- [ ] 首页「一片黑」是否解决：surface-0 与 surface-1 能明确分辨
- [ ] `.capsule` 边框可见（对比度 1.34 → 2.37）
- [ ] 无白字配青底（方向 B 的 `text-white` + `bg-primary` 会只有 1.72 对比度）

**Step 4 — 字体离线验证（关键）**
```bash
# 断网后打开应用（或在 DevTools 里勾选 Offline）
# 检查：DevTools > Network > Font 里应全是本地文件（localhost / tauri://），无 fonts.googleapis.com
# 检查：DevTools > Computed > font-family 实际生效字体应为 Geist（不是 system-ui 回退）
# 检查：macOS 上中文字符应为 PingFang SC，Windows 上应为 Microsoft YaHei UI
```

**Step 5 — 跨平台字形验证**
因为 Geist 现在**本地打包**，macOS 与 Windows 应呈现**完全一致**的拉丁字形。
对比两平台同一页面截图，节点文字不应出现换行差异（现状走 CDN 会回退到 SF Pro / Segoe UI，字宽不同）。

**Step 6 — reduced-motion 与无障碍**
- [ ] `prefers-reduced-motion: reduce` 下动画全部收拢（`globals.scss:87` 已有安全网）
- [ ] 键盘 Tab 焦点环可见（`elevation-focus` 改引用 `--primary` 后仍可见）
- [ ] 色觉障碍模拟（Chrome DevTools > Rendering > Emulate vision deficiencies）：
      `--success` 与 `--chart-down` 都是绿色系 —— **确认它们出现在不同场景**，不靠颜色单独区分

---

## 8. 待用户决策

| # | 决策点 | 选项 | 推荐 | 理由 |
|---|---|---|---|---|
| **D1** | **主色方向** | A 工程蓝（保留 `#3c83f6`）/ **B 交通青（`#2ccaf2`）** / C 数据靛紫（`#7267e9`） | **B 交通青** | 对比度全面最优（vs canvas 10.04 vs A 的 5.34），在 surface-2/3 上仍可用；色系取自交通信号/导视牌，行业气质最贴；青色在深色画布上发光感强，直接服务「首屏视觉冲击」诉求。**代价**：需把 `text-white` + `bg-primary` 全部改成 `text-primary-foreground`（白字在青底仅 1.72） |
| **D2** | **字体选择** | **Geist + Geist Mono** / Manrope / IBM Plex Sans | **Geist** | 同一家族 sans/mono 字宽协调；`tabular-nums` 在交通数据表格对齐优秀；`@fontsource` 有现成包，零摩擦；相比 Inter 几何特征更明显。Manrope 标题更冲击但正文密集表格略松；Plex Sans 工程感最强但拉丁字宽偏宽、中文混排显大 |
| **D3** | **涨跌色与状态色冲突** | ① **双轨隔离**（`--chart-up/down` 独立 token，语义色不动）/ ② 全局红涨绿跌（`--success` 改红）/ ③ 只在图表组件内局部覆盖 | **① 双轨隔离** | ② 会让「节点执行成功」变红，与用户心智冲突且是破坏性语义反转；③ 靠组件自觉，长期必然腐化。① 用不同 token 名 + code review 纪律 + 「永远配 ▲▼ 符号」三条约束落地 |
| **D4** | **`body` 字号 15→16** | ① **改**（`text-body` 16px）/ ② 不改（保持 15px） | **① 改** | 15 与 14 只差 1px 分不出层级；Geist 的 x-height 比 Inter 大 3~4%，16px 视觉约等于 Inter 15.5px，不会显得更大。**但需实测**节点内是否有 `text-body`（已核查节点用计算字号 `nodeWidth * BASE_FONT_RATIO`，不受影响） |
| **D5** | **全局基准字号** | ① **不改**（`html { font-size: 14px }` 保持）/ ② 改 16px | **① 不改** | 改全局基准字号会波及所有未显式声明字号的元素，回归面过大且与 D4 目标重复。**D4 只改 UnoCSS 的 `text-body` 档位即可达成层级清晰**，全局基准不动 → `_variables.scss` 保留 `$text-base: 14px` |
| **D6** | **`--destructive-foreground` 改深色** | ① **改深色**（`#0a0d13`，对比度 5.14）/ ② 保持浅色（3.37，不达标） | **① 改深色** | 白字在红底上无论怎么提亮都过不了 4.5（纯白仅 3.78），**必须用深色前景**。且与其它 `*-fg` 保持一致。**⚠️ 需检查全仓是否有 `text-destructive-foreground` 配浅色预期的写法** |
| **D7** | **`$space-*` 命名方案** | ① 按数字键（`$space-5` = 20px，对齐 UnoCSS `p-5`）/ ② **按像素值**（`$space-20px`） | **② 按像素值** | ① 的 `$space-5` 语义已从 24px 变 20px，将来有代码引用时会踩坑；② 永无歧义，代价是变量名变长。**若选 ②，`_variables.scss` 与 `uno.config.ts` 需同步改名**（本方案 §6.2 按 ① 给出，工程师按 ② 调整即可） |
| **D8** | **`--surface-overlay` 旧名** | ① **保留为 `--popover` 别名** / ② 直接删除 | **① 保留** | 已核查零引用，删除零风险；但保留一个版本可平滑迁移，避免将来有人 grep 到旧名以为漏改。**下个大版本再删** |
| **D9** | **`elevation-4` / `elevation-inset` 新增** | ① **加**（P2）/ ② 不加 | **① 加** | `elevation-inset`（输入框内凹高光）是深色 UI 精致感的关键来源，首页重做时大概率用得上；`elevation-4` 服务首页 Hero 卡片。成本低（2 行配置） |
| **D10** | **`z-[9999]` / `z-[10000]` 孤岛** | ① **本次不改**（P2，先确认用途）/ ② 改为 `z-tooltip` 或新增 `--z-max: 100` | **① 本次不改** | 这两处脱离 z 体系，属技术债；但改动需先确认业务用途，仓促改可能破坏全屏/置顶逻辑。**列入 backlog** |

### 8.1 落地优先级建议

| 优先级 | 范围 |
|---|---|
| **P0** | §6.1 `_shadcn.scss` 全量替换 + §6.3 `globals.scss` 字体 + §6.5 `package.json`/`main.tsx` 字体打包 + §6.6 修 B1（这批做完「一片黑」立刻解决） |
| **P1** | §6.4 `uno.config.ts` 同步 + §6.2 `_variables.scss` + §7.3 Step 2 对比度校验脚本 + D1/D2/D6 拍板项 |
| **P2** | §5.1 `elevation-4`/`inset` + §5.2 `ease-spring` + §5.3 `z-[9999]` 收口 + §6.3 弹簧曲线收进 theme |

---

## 附录 A：数值自洽性核对表

| 硬性指标 | 目标 | 实际 | 判定 |
|---|---|---|---|
| 相邻 surface 亮度差 | ≥ 8 pp | min = **8.27 pp** | ✅ |
| `--border` vs canvas | 1.8 ~ 2.5 | **2.40** | ✅ |
| `--border-soft` vs canvas | 1.8 ~ 2.5 | **1.84** | ✅ |
| `--border-strong` vs canvas | ≥ 1.8 | **3.59** | ✅ |
| 正文 vs surface-0..3 | ≥ 7 | min = **7.40** | ✅ |
| 次要文字 vs surface-0..3 | ≥ 4.5 | min = **4.79** | ✅ |
| `success-fg` on `success` | ≥ 4.5 | **8.44** | ✅ |
| `destructive-foreground` on `destructive` | ≥ 4.5 | **5.14**（改深色后） | ✅ |
| `warning-fg` on `warning` | ≥ 4.5 | **9.12** | ✅ |
| `info-fg` on `info` | ≥ 4.5 | **8.83** | ✅ |
| `primary-foreground` on `primary`(B) | ≥ 4.5 | **10.04** | ✅ |
| 节点默认边框 vs 卡片 | 优于现状 1.11 | **1.47** | ✅ |
| 节点 hover 边框 vs 卡片 | 优于现状 1.51 | **2.91** | ✅ |
| 节点底色 vs canvas | 优于现状 1.10 | **1.23** | ✅ |

## 附录 B：计算方法

```
HSL → RGB：标准公式，s/l 归一化到 [0,1]，四舍五入到 0~255 整数
luma601 = (0.299R + 0.587G + 0.114B) / 255        （即 Photoshop「明度」，用于 surface 亮度梯度）
relL    = 0.2126·lin(R) + 0.7152·lin(G) + 0.0722·lin(B)   （WCAG 相对亮度）
          lin(c) = c/255 ≤ 0.04045 ? c/12.92 : ((c+0.055)/1.055)^2.4
对比度   = (max(relL_a, relL_b) + 0.05) / (min(relL_a, relL_b) + 0.05)
```

> **说明**：surface 亮度梯度用 `luma601`（感知明度），对比度用 WCAG `relL`。两者数值不同是正常的 ——
> `luma601` 更贴近人眼对「亮/暗」的直觉分级，`relL` 是 WCAG 标准的无障碍度量。
> 文中表格同时给出两个值，便于交叉核对。

**HSL lightness 的求解方式**：给定目标 `luma601` 与 (hue, saturation)，用二分法在 lightness ∈ [0,100] 上求解
（`luma601` 对 lightness 单调递增），精度 0.1%。因此表中 HSL 的 lightness 是**小数**（如 `15.2%`），
直接写入 CSS 即可得到精确的目标亮度。
