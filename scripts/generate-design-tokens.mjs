#!/usr/bin/env node
/**
 * 设计 token 自动生成器
 *
 * 从 packages/ui/src/styles/_shadcn.scss + uno.config.ts 提取所有设计 token，
 * 输出 docs/DESIGN_TOKENS.md。源码真相只在一处（_shadcn.scss），
 * 此脚本保证文档不会过期。
 *
 * 用法：
 *   node scripts/generate-design-tokens.mjs
 *
 * 重新生成时机：
 *   - 添加 / 修改 / 删除任何 CSS 变量后
 *   - 添加 / 修改 uno.config.ts theme.colors 映射后
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHADCN = resolve(ROOT, 'packages/ui/src/styles/_shadcn.scss');
const UNO = resolve(ROOT, 'uno.config.ts');
const OUT = resolve(ROOT, 'docs/DESIGN_TOKENS.md');

// ── 1. 解析 _shadcn.scss ──
const shadcnRaw = readFileSync(SHADCN, 'utf8');
const cssVars = parseCssVars(shadcnRaw);

// ── 2. 解析 uno.config.ts (theme.colors 区块) ──
const unoRaw = readFileSync(UNO, 'utf8');
const tokenMap = parseUnoTokenMap(unoRaw, cssVars);

// ── 3. 生成 markdown ──
const md = renderMarkdown(cssVars, tokenMap);
if (!existsSync(dirname(OUT))) mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, md);

console.log(`✓ Generated ${OUT}`);
console.log(`  - ${cssVars.colors.length} color tokens`);
console.log(`  - ${cssVars.others.length} other tokens (radius / z-index / scrollbar)`);
console.log(`  - ${tokenMap.mapped} mapped to UnoCSS utilities`);

// ════════════════════════════════════════════ 实现 ════════════════════════════════════════════

/**
 * 从 _shadcn.scss 提取 :root { --name: value; ... }
 */
function parseCssVars(raw) {
  const rootMatch = raw.match(/:root\s*\{([\s\S]*?)\}/);
  if (!rootMatch) throw new Error('_shadcn.scss: cannot find :root block');
  const body = rootMatch[1];
  const colors = [];
  const others = [];
  // 匹配 --name: value;
  const re = /--([a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = re.exec(body)) !== null) {
    const name = m[1];
    const value = m[2].trim();
    // 颜色识别：HSL 三段（h s% l%）即可。带 alpha 的归到 others（scrollbar thumb）
    if (/^\d+\s+\d+%\s+\d+%/.test(value)) {
      colors.push({ name, value });
    } else {
      others.push({ name, value });
    }
  }
  return { colors, others };
}

/**
 * 从 uno.config.ts theme.colors 区块解析 token 映射：
 *   name: 'hsl(var(--xxx) / <alpha-value>)' → xxx
 *   name: { DEFAULT: ..., foreground: 'hsl(var(--xxx) ...)' } → name.foreground 映射 xxx
 *
 * 返回 Set<cssVarName> 表示哪些 CSS var 被用到 utility 上。
 */
function parseUnoTokenMap(raw, cssVars) {
  // 提取 theme.colors { ... } 区块（第一层大括号匹配）
  const idx = raw.indexOf('colors:');
  if (idx < 0) return { mapped: 0, varSet: new Set() };
  const start = raw.indexOf('{', idx);
  let depth = 0;
  let end = start;
  for (let i = start; i < raw.length; i++) {
    if (raw[i] === '{') depth++;
    else if (raw[i] === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  const block = raw.slice(start + 1, end);
  const varSet = new Set();
  // 匹配 --xxx
  const re = /var\(--([a-z0-9-]+)\)/g;
  let m;
  while ((m = re.exec(block)) !== null) {
    varSet.add(m[1]);
  }
  return { mapped: varSet.size, varSet };
}

/** HSL "217 91% 60%" → "#3B82F6" (近似 hex) */
function hslToHex(hslStr) {
  const m = hslStr.match(/^(\d+)\s+(\d+)%\s+(\d+)%/);
  if (!m) return '';
  const h = Number(m[1]) / 360;
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;

  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (n) => Math.round(n * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

/**
 * 根据 CSS var 名字分组（heuristic 用途分组）。
 */
function groupColor(name) {
  if (name.includes('background') || name === 'canvas') return 'Background';
  if (name.includes('foreground') || name === 'ink-disabled') return 'Foreground';
  if (name.includes('card')) return 'Card';
  if (name.includes('popover')) return 'Popover';
  if (name === 'primary' || name.includes('primary-')) return 'Primary';
  if (name === 'secondary' || name === 'secondary-foreground') return 'Secondary';
  if (name === 'muted' || name === 'muted-foreground') return 'Muted';
  if (name === 'accent' || name === 'accent-foreground') return 'Accent';
  if (name.includes('destructive')) return 'Destructive';
  if (name.startsWith('success')) return 'Success';
  if (name.startsWith('warning')) return 'Warning';
  if (name.startsWith('info')) return 'Info';
  if (name.includes('border') || name === 'input') return 'Border / Input';
  if (name === 'ring') return 'Ring';
  if (name === 'surface-overlay') return 'Surface';
  if (name.startsWith('capsule')) return 'Capsule';
  return 'Other';
}

function renderMarkdown(cssVars, tokenMap) {
  const lines = [];
  lines.push('# Tongqu Design Tokens');
  lines.push('');
  lines.push('> **自动生成** — 从 [`packages/ui/src/styles/_shadcn.scss`](packages/ui/src/styles/_shadcn.scss) + [`uno.config.ts`](uno.config.ts) 提取。');
  lines.push('>');
  lines.push(`> 重新生成：\`node scripts/generate-design-tokens.mjs\``);
  lines.push('');
  lines.push(`**统计**：${cssVars.colors.length} color tokens · ${cssVars.others.length} other tokens · ${tokenMap.mapped} mapped to UnoCSS utilities`);
  lines.push('');

  // ── Color tokens 按组分组 ──
  lines.push('## Color Tokens');
  lines.push('');
  // 按 group 排序
  const groupOrder = ['Background', 'Foreground', 'Card', 'Popover', 'Primary', 'Secondary', 'Muted', 'Accent', 'Destructive', 'Success', 'Warning', 'Info', 'Border / Input', 'Ring', 'Surface', 'Capsule', 'Other'];
  const grouped = new Map();
  for (const c of cssVars.colors) {
    const g = groupColor(c.name);
    if (!grouped.has(g)) grouped.set(g, []);
    grouped.get(g).push(c);
  }
  for (const g of groupOrder) {
    const arr = grouped.get(g);
    if (!arr || arr.length === 0) continue;
    lines.push('');
    lines.push(`### ${g}`);
    lines.push('');
    lines.push('| CSS Variable | HSL | Hex (近似) | Mapped |');
    lines.push('|--------------|-----|------------|--------|');
    for (const c of arr) {
      const hex = hslToHex(c.value);
      const mapped = tokenMap.varSet.has(c.name) ? '✓' : '·';
      lines.push(`| \`--${c.name}\` | \`${c.value}\` | \`${hex}\` | ${mapped} |`);
    }
  }

  // ── Other tokens ──
  if (cssVars.others.length > 0) {
    lines.push('');
    lines.push('## Other Tokens');
    lines.push('');
    lines.push('| CSS Variable | Value | 说明 |');
    lines.push('|--------------|-------|------|');
    for (const o of cssVars.others) {
      const desc = describeOther(o.name);
      lines.push(`| \`--${o.name}\` | \`${o.value}\` | ${desc} |`);
    }
  }

  // ── Usage ──
  lines.push('');
  lines.push('## Usage');
  lines.push('');
  lines.push('### UnoCSS utility（颜色）');
  lines.push('');
  lines.push('```tsx');
  lines.push('<div className="bg-primary text-primary-foreground" />');
  lines.push('<div className="border border-border-strong" />');
  lines.push('<span className="text-success" />');
  lines.push('```');
  lines.push('');
  lines.push('### 直接 CSS variable');
  lines.push('');
  lines.push('```css');
  lines.push('.custom { background: hsl(var(--primary)); }');
  lines.push('.faded { color: hsl(var(--muted-foreground) / 0.5); }');
  lines.push('```');
  lines.push('');

  return lines.join('\n') + '\n';
}

function describeOther(name) {
  if (name === 'radius') return '圆角基础值';
  if (name.startsWith('z-')) return `z-index 层（${name.slice(2)}）`;
  if (name.startsWith('scrollbar')) return '滚动条颜色';
  return '';
}