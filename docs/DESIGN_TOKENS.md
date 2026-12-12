# Tongqu Design Tokens

> **自动生成** — 从 [`packages/ui/src/styles/_shadcn.scss`](packages/ui/src/styles/_shadcn.scss) + [`uno.config.ts`](uno.config.ts) 提取。
>
> 重新生成：`node scripts/generate-design-tokens.mjs`

**统计**：24 color tokens · 24 other tokens · 39 mapped to UnoCSS utilities

## Color Tokens


### Foreground

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--foreground` | `214 24% 95%` | `#EFF2F5` | ✓ |
| `--card-foreground` | `214 24% 95%` | `#EFF2F5` | ✓ |
| `--secondary-foreground` | `214 24% 95%` | `#EFF2F5` | ✓ |
| `--popover-foreground` | `214 24% 95%` | `#EFF2F5` | ✓ |
| `--muted-foreground` | `217 16% 78%` | `#BEC5D0` | ✓ |
| `--accent-foreground` | `214 24% 95%` | `#EFF2F5` | ✓ |
| `--ink-disabled` | `218 14% 58%` | `#8590A3` | ✓ |

### Primary

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--primary` | `192 88% 56%` | `#2CCAF2` | ✓ |
| `--primary-hover` | `192 88% 63%` | `#4ED2F4` | ✓ |
| `--primary-press` | `192 88% 50%` | `#0FC3F0` | ✓ |

### Destructive

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--destructive` | `0 84% 60%` | `#EF4343` | ✓ |

### Success

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--success` | `142 71% 45%` | `#21C45D` | ✓ |

### Warning

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--warning` | `38 92% 50%` | `#F59F0A` | ✓ |

### Info

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--info` | `199 89% 60%` | `#3EBAF4` | ✓ |

### Border / Input

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--border-soft` | `220 26% 27%` | `#333F57` | ✓ |
| `--border` | `220 24% 34%` | `#42506C` | ✓ |
| `--border-strong` | `220 22% 45%` | `#5A6A8C` | ✓ |
| `--input` | `220 24% 34%` | `#42506C` | ✓ |

### Ring

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--ring` | `192 88% 56%` | `#2CCAF2` | ✓ |

### Other

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--chart-up` | `0 78% 62%` | `#EA5353` | ✓ |
| `--chart-down` | `152 62% 48%` | `#2FC67F` | ✓ |
| `--chart-neutral` | `218 14% 58%` | `#8590A3` | ✓ |
| `--scrollbar-thumb` | `192 88% 56% / 0.4` | `#2CCAF2` | · |
| `--scrollbar-thumb-hover` | `192 88% 56% / 0.7` | `#2CCAF2` | · |

## Other Tokens

| CSS Variable | Value | 说明 |
|--------------|-------|------|
| `--background` | `220 32% 5.5%` |  |
| `--card` | `220 30% 15.2%` |  |
| `--secondary` | `220 28% 24.7%` |  |
| `--popover` | `220 26% 33.7%` |  |
| `--muted` | `220 28% 24.7%` |  |
| `--accent` | `220 28% 24.7%` |  |
| `--surface-float` | `220 24% 42.8%` |  |
| `--surface-overlay` | `220 26% 33.7%` |  |
| `--primary-foreground` | `220 32% 5.5%` |  |
| `--success-fg` | `220 32% 5.5%` |  |
| `--warning-fg` | `220 32% 5.5%` |  |
| `--info-fg` | `220 32% 5.5%` |  |
| `--destructive-foreground` | `220 32% 5.5%` |  |
| `--radius` | `0.375rem` | 圆角基础值 |
| `--z-base` | `0` | z-index 层（base） |
| `--z-canvas` | `1` | z-index 层（canvas） |
| `--z-sticky` | `10` | z-index 层（sticky） |
| `--z-sidebar` | `12` | z-index 层（sidebar） |
| `--z-floating` | `20` | z-index 层（floating） |
| `--z-chat` | `22` | z-index 层（chat） |
| `--z-overlay` | `40` | z-index 层（overlay） |
| `--z-modal` | `50` | z-index 层（modal） |
| `--z-toast` | `60` | z-index 层（toast） |
| `--z-tooltip` | `70` | z-index 层（tooltip） |

## Usage

### UnoCSS utility（颜色）

```tsx
<div className="bg-primary text-primary-foreground" />
<div className="border border-border-strong" />
<span className="text-success" />
```

### 直接 CSS variable

```css
.custom { background: hsl(var(--primary)); }
.faded { color: hsl(var(--muted-foreground) / 0.5); }
```

