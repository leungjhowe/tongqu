/**
 * 工作流图 → PNG data URL 渲染。
 *
 * 复用 workflow-ui 的 ThumbnailGenerator，保持缩略图与导出 PNG 视觉一致。
 */

import type { WorkflowGraph } from '@tongqu/workflow-core';

/** 把工作流图渲染为 PNG data URL。SSR 安全（非浏览器返回 null）。 */
export function renderGraphToPngDataUrl(
  graph: WorkflowGraph,
  width = 1280,
  height = 800,
): string | null {
  // 动态导入，避免在非 workflow-ui 环境（如纯 node 脚本）下强依赖
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@tongqu/workflow-ui');
    if (mod?.renderThumbnailToDataUrl) {
      return mod.renderThumbnailToDataUrl(graph, width, height);
    }
  } catch {
    // fallback：使用内置简易渲染
  }
  return fallbackRender(graph, width, height);
}

/** 极简 fallback（当 workflow-ui 不可用时使用）。 */
function fallbackRender(
  graph: WorkflowGraph,
  width: number,
  height: number,
): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 背景
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  // 节点
  const nodes = graph.nodes.filter((n) => n.position);
  if (nodes.length === 0) return canvas.toDataURL('image/png');

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    const x = n.position!.x, y = n.position!.y;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const pad = 40;
  const spanX = Math.max(1, maxX - minX + 650);
  const spanY = Math.max(1, maxY - minY + 650);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const offX = pad + ((width - pad * 2) - spanX * scale) / 2;
  const offY = pad + ((height - pad * 2) - spanY * scale) / 2;

  const colorMap: Record<string, string> = {
    data: '#3b82f6',
    transform: '#a855f7',
    output: '#22c55e',
  };

  // 连线
  ctx.strokeStyle = 'rgba(148,163,184,0.5)';
  ctx.lineWidth = 2;
  for (const e of graph.edges) {
    const s = nodes.find((n) => n.id === e.source);
    const t = nodes.find((n) => n.id === e.target);
    if (!s?.position || !t?.position) continue;
    const sx = offX + (s.position.x - minX + 162) * scale;
    const sy = offY + (s.position.y - minY + 162) * scale;
    const tx = offX + (t.position.x - minX + 162) * scale;
    const ty = offY + (t.position.y - minY + 162) * scale;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }

  // 节点
  for (const n of nodes) {
    if (!n.position) continue;
    const x = offX + (n.position.x - minX) * scale;
    const y = offY + (n.position.y - minY) * scale;
    const w = 325 * scale;
    const h = w;
    ctx.fillStyle = colorMap[n.type] ?? '#64748b';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = `${Math.max(12, 14 * scale)}px system-ui, sans-serif`;
    ctx.fillText(n.title.slice(0, 12), x + 8, y + h / 2 + 4);
  }

  return canvas.toDataURL('image/png');
}
