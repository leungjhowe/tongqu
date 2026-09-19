# Tongqu Design Tokens

> **自动生成** — 从 [`packages/ui/src/styles/_shadcn.scss`](packages/ui/src/styles/_shadcn.scss) + [`uno.config.ts`](uno.config.ts) 提取。
>
> 重新生成：`node scripts/generate-design-tokens.mjs`

**统计**：33 color tokens · 9 other tokens · 35 mapped to UnoCSS utilities

## Color Tokens


### Background

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--background` | `222 47% 6%` | `#080C16` | ✓ |

### Foreground

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--foreground` | `210 20% 92%` | `#E7EBEF` | ✓ |
| `--card-foreground` | `210 20% 92%` | `#E7EBEF` | ✓ |
| `--popover-foreground` | `210 20% 92%` | `#E7EBEF` | ✓ |
| `--primary-foreground` | `222 47% 6%` | `#080C16` | ✓ |
| `--secondary-foreground` | `210 20% 92%` | `#E7EBEF` | ✓ |
| `--muted-foreground` | `218 11% 65%` | `#9CA3B0` | ✓ |
| `--accent-foreground` | `210 20% 92%` | `#E7EBEF` | ✓ |
| `--destructive-foreground` | `210 20% 92%` | `#E7EBEF` | ✓ |
| `--ink-disabled` | `218 11% 40%` | `#5B6371` | ✓ |

### Card

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--card` | `220 39% 11%` | `#111827` | ✓ |

### Popover

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--popover` | `220 39% 11%` | `#111827` | ✓ |

### Primary

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--primary` | `217 91% 60%` | `#3C83F6` | ✓ |
| `--primary-hover` | `217 91% 67%` | `#5E99F7` | ✓ |
| `--primary-press` | `217 91% 54%` | `#1F71F4` | ✓ |

### Secondary

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--secondary` | `220 26% 14%` | `#1A212D` | ✓ |

### Muted

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--muted` | `220 26% 14%` | `#1A212D` | ✓ |

### Accent

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--accent` | `220 26% 14%` | `#1A212D` | ✓ |

### Destructive

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--destructive` | `0 84% 60%` | `#EF4343` | ✓ |

### Success

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--success` | `142 71% 45%` | `#21C45D` | ✓ |
| `--success-fg` | `222 47% 6%` | `#080C16` | ✓ |

### Warning

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--warning` | `38 92% 50%` | `#F59F0A` | ✓ |
| `--warning-fg` | `222 47% 6%` | `#080C16` | ✓ |

### Info

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--info` | `199 89% 60%` | `#3EBAF4` | ✓ |
| `--info-fg` | `222 47% 6%` | `#080C16` | ✓ |

### Border / Input

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--border` | `220 26% 17%` | `#202837` | ✓ |
| `--input` | `220 26% 17%` | `#202837` | ✓ |
| `--border-strong` | `220 26% 24%` | `#2D384D` | ✓ |
| `--border-soft` | `220 26% 13%` | `#191E2A` | ✓ |

### Ring

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--ring` | `217 91% 60%` | `#3C83F6` | ✓ |

### Surface

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--surface-overlay` | `220 39% 11%` | `#111827` | ✓ |

### Other

| CSS Variable | HSL | Hex (近似) | Mapped |
|--------------|-----|------------|--------|
| `--scrollbar-thumb` | `217 91% 60% / 0.4` | `#3C83F6` | · |
| `--scrollbar-thumb-hover` | `217 91% 60% / 0.7` | `#3C83F6` | · |

## Other Tokens

| CSS Variable | Value | 说明 |
|--------------|-------|------|
| `--radius` | `0.375rem` | 圆角基础值 |
| `--z-base` | `0` | z-index 层（base） |
| `--z-canvas` | `1` | z-index 层（canvas） |
| `--z-sticky` | `10` | z-index 层（sticky） |
| `--z-floating` | `20` | z-index 层（floating） |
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

