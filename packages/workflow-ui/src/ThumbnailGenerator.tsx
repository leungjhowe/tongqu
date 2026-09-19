/**
 * 工作流缩略图生成器。
 * 基于 HTML Canvas 把 WorkflowGraph 渲染成 PNG data URL，
 * 用于项目卡片的封面展示。
 */

import type { WorkflowGraph } from '@tongqu/workflow-core';

export interface ThumbnailGeneratorProps {
  graph: WorkflowGraph;
  width?: number;
  height?: number;
}

/** 节点类型对应的填充色。 */
const NODE_COLORS: Record<string, string> = {
  data: '#3b82f6',
  text: '#3b82f6',
  'text-gen': '#3b82f6',
  transform: '#a855f7',
  output: '#22c55e',
  'export-file': '#22c55e',
  'export-json': '#22c55e',
  'export-ppt': '#22c55e',
  report: '#22c55e',
  image: '#f59e0b',
  'image-ai': '#f59e0b',
  file: '#06b6d4',
  map: '#10b981',
  'map-data': '#10b981',
  '3d-viewer': '#10b981',
  chart: '#8b5cf6',
  table: '#6366f1',
  filter: '#ec4899',
  aggregate: '#ec4899',
  convert: '#14b8a6',
  spatial: '#059669',
  'spatial-ai': '#059669',
  statistics: '#f97316',
  merge: '#8b5cf6',
  sensor: '#ef4444',
  template: '#64748b',
  predict: '#7c3aed',
};

/** 连线颜色（灰半透明）。 */
const EDGE_COLOR = 'rgba(148, 163, 184, 0.5)';

/** 默认画布尺寸（16:10）。 */
export const THUMB_WIDTH = 320;
export const THUMB_HEIGHT = 200;

/** 内边距，避免节点紧贴边缘。 */
const PADDING = 24;

/** 节点在缩略图中的固定尺寸。 */
const NODE_W = 56;
const NODE_H = 28;

/** 圆角矩形绘制辅助。 */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * 根据节点数量/类型生成渐变背景色。
 */
function backgroundFor(graph: WorkflowGraph): [string, string] {
  const nodes = graph.nodes;
  if (nodes.length === 0) {
    return ['#0f172a', '#1e293b'];
  }
  let hueSum = 0;
  let weight = 0;
  for (const n of nodes) {
    if (n.type === 'data') { hueSum += 210; weight++; }
    else if (n.type === 'transform') { hueSum += 280; weight++; }
    else if (n.type === 'output') { hueSum += 140; weight++; }
  }
  const base = weight > 0 ? hueSum / weight : 210;
  const h1 = base;
  const h2 = (base + 40) % 360;
  return [`hsl(${h1.toFixed(0)} 45% 18%)`, `hsl(${h2.toFixed(0)} 50% 12%)`];
}

function computeLayout(graph: WorkflowGraph, w: number, h: number) {
  const nodes = graph.nodes.filter((n) => n.position);
  if (nodes.length === 0) return new Map<string, { x: number; y: number }>();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    const x = n.position!.x;
    const y = n.position!.y;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const nodeExtent = 325;
  minX -= nodeExtent / 2;
  minY -= nodeExtent / 2;
  maxX += nodeExtent / 2;
  maxY += nodeExtent / 2;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const innerW = w - PADDING * 2;
  const innerH = h - PADDING * 2;
  const scale = Math.min(innerW / spanX, innerH / spanY);
  const offsetX = PADDING + (innerW - spanX * scale) / 2;
  const offsetY = PADDING + (innerH - spanY * scale) / 2;
  const map = new Map<string, { x: number; y: number }>();
  for (const n of nodes) {
    map.set(n.id, {
      x: offsetX + (n.position!.x - minX) * scale,
      y: offsetY + (n.position!.y - minY) * scale,
    });
  }
  return map;
}

export function renderThumbnailToDataUrl(
  graph: WorkflowGraph,
  width = THUMB_WIDTH,
  height = THUMB_HEIGHT,
): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const [c1, c2] = backgroundFor(graph);
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  if (graph.nodes.length === 0) return canvas.toDataURL('image/png');
  const layout = computeLayout(graph, width, height);
  ctx.strokeStyle = EDGE_COLOR;
  ctx.lineWidth = 1.5;
  for (const e of graph.edges) {
    const s = layout.get(e.source);
    const t = layout.get(e.target);
    if (!s || !t) continue;
    const sx = s.x + NODE_W / 2;
    const sy = s.y + NODE_H / 2;
    const tx = t.x + NODE_W / 2;
    const ty = t.y + NODE_H / 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    const cx = (sx + tx) / 2;
    const cy = (sy + ty) / 2;
    const dx = (tx - sx) / 4;
    const dy = (ty - sy) / 4;
    ctx.bezierCurveTo(cx - dy, cy + dx, cx + dy, cy - dx, tx, ty);
    ctx.stroke();
  }
  for (const n of graph.nodes) {
    const pos = layout.get(n.id);
    if (!pos) continue;
    const color = NODE_COLORS[n.type] ?? '#64748b';
    ctx.fillStyle = color;
    roundRect(ctx, pos.x, pos.y, NODE_W, NODE_H, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '10px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const label = n.title.length > 6 ? n.title.slice(0, 6) + '…' : n.title;
    ctx.fillText(label, pos.x + 6, pos.y + NODE_H / 2);
  }
  return canvas.toDataURL('image/png');
}
