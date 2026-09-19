import type { WorkflowNode } from '../types';

/**
 * 执行 predict 节点。
 * 对数值数组做简单预测。
 *
 * 支持的方法（params.method）：
 * - 'mean': 简单均值基线（返回单值数组）
 * - 'linear-extrapolate': 线性外推 — 用最后两点拟合斜率，向前预测 steps 个点
 * - 'moving-average': 滑动平均（params.window 默认 3）
 *
 * 参数：
 * - steps: 预测点数（默认 5，仅 linear-extrapolate 用）
 */
export async function executePredictNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const data = inputs.input;
  const method = (node.params.method as string) ?? 'mean';

  // 输入归一化：接受数组 or { series: [{t,v}] }
  let values: number[];
  if (Array.isArray(data)) {
    values = data.map(Number).filter((v) => !isNaN(v));
  } else if (data && typeof data === 'object' && 'series' in (data as object)) {
    values = ((data as { series: Array<{ v: number }> }).series).map((p) => Number(p.v)).filter((v) => !isNaN(v));
  } else {
    throw new Error(`predict 节点 "${node.title}" 需要数组或 {series} 输入`);
  }
  if (values.length === 0) {
    throw new Error(`predict 节点 "${node.title}" 输入无可用数值`);
  }

  switch (method) {
    case 'mean':
      return [round4(values.reduce((a, b) => a + b, 0) / values.length)];
    case 'linear-extrapolate': {
      const steps = Math.min(Math.max(Number(node.params.steps ?? 5), 1), 100);
      if (values.length < 2) return values;
      const last = values[values.length - 1];
      const prev = values[values.length - 2];
      const slope = last - prev;
      return Array.from({ length: steps }, (_, i) => round4(last + slope * (i + 1)));
    }
    case 'moving-average': {
      const window = Math.min(Math.max(Number(node.params.window ?? 3), 1), values.length);
      const result: number[] = [];
      for (let i = 0; i <= values.length - window; i++) {
        const slice = values.slice(i, i + window);
        result.push(round4(slice.reduce((a, b) => a + b, 0) / slice.length));
      }
      return result;
    }
    default:
      return values;
  }
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}