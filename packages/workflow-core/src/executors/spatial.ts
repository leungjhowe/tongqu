import type { WorkflowNode } from '../types';

/**
 * 执行 spatial 节点。
 * 对 GeoJSON 做基础空间运算。
 *
 * 支持的操作（params.operation）：
 * - 'bbox': 计算 FeatureCollection 的边界框 [minX, minY, maxX, maxY]
 * - 'centroid': 计算质心 [lng, lat]
 * - 'count': 统计要素数量
 * - 'feature-count': 同 count（语义别名）
 */
export async function executeSpatialNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const data = inputs.input;
  const operation = (node.params.operation as string) ?? 'bbox';

  if (!data || typeof data !== 'object' || !('features' in (data as object))) {
    // 非 GeoJSON：原样返回，让后续节点处理
    return data ?? null;
  }
  const fc = data as { features: Array<{ geometry?: unknown }> };
  const coords = collectCoords(fc);
  if (coords.length === 0) return null;

  switch (operation) {
    case 'count':
    case 'feature-count':
      return fc.features.length;
    case 'bbox': {
      const xs = coords.map((c) => c[0]);
      const ys = coords.map((c) => c[1]);
      return [
        round6(Math.min(...xs)),
        round6(Math.min(...ys)),
        round6(Math.max(...xs)),
        round6(Math.max(...ys)),
      ];
    }
    case 'centroid': {
      const sx = coords.reduce((s, c) => s + c[0], 0);
      const sy = coords.reduce((s, c) => s + c[1], 0);
      return [round6(sx / coords.length), round6(sy / coords.length)];
    }
    default:
      return data;
  }
}

function collectCoords(fc: { features: Array<{ geometry?: unknown }> }): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const f of fc.features) {
    walkGeometry(f.geometry, out);
  }
  return out;
}

function walkGeometry(g: unknown, out: Array<[number, number]>): void {
  if (!g || typeof g !== 'object') return;
  const geom = g as { type?: string; coordinates?: unknown };
  switch (geom.type) {
    case 'Point': {
      const c = geom.coordinates as number[];
      if (Array.isArray(c) && c.length >= 2) out.push([c[0], c[1]]);
      break;
    }
    case 'LineString':
    case 'MultiPoint': {
      const arr = geom.coordinates as number[][];
      if (Array.isArray(arr)) arr.forEach((c) => c.length >= 2 && out.push([c[0], c[1]]));
      break;
    }
    case 'Polygon':
    case 'MultiLineString': {
      const arr = geom.coordinates as number[][][];
      if (Array.isArray(arr)) arr.forEach((ring) => ring.forEach((c) => c.length >= 2 && out.push([c[0], c[1]])));
      break;
    }
    case 'MultiPolygon': {
      const arr = geom.coordinates as number[][][][];
      if (Array.isArray(arr)) arr.forEach((poly) => poly.forEach((ring) => ring.forEach((c) => c.length >= 2 && out.push([c[0], c[1]]))));
      break;
    }
  }
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}