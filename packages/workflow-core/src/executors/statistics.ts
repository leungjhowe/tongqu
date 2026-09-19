import type { WorkflowNode } from '../types';

/**
 * 执行 statistics 节点。
 * 对输入数组计算描述性统计。
 *
 * 参数：
 * - field（可选）：从对象数组中提取的字段（默认整个值）
 * - metrics: 要计算的指标数组，默认 ['count','sum','avg','min','max','median','std']
 */
export async function executeStatisticsNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<Record<string, number | null>> {
  const data = inputs.input;
  if (!Array.isArray(data)) {
    return { count: 0, sum: 0, avg: 0, min: 0, max: 0, median: 0, std: 0 };
  }
  const field = node.params.field as string | undefined;
  const metricList = (node.params.metrics as string[]) ?? [
    'count', 'sum', 'avg', 'min', 'max', 'median', 'std',
  ];

  // 提取数值
  const values = field
    ? data.map((d) => Number((d as Record<string, unknown>)[field])).filter((v) => !isNaN(v))
    : data.map(Number).filter((v) => !isNaN(v));

  const result: Record<string, number | null> = {};
  for (const metric of metricList) {
    result[metric] = computeMetric(metric, values);
  }
  return result;
}

function computeMetric(metric: string, vals: number[]): number | null {
  if (vals.length === 0) return 0;
  switch (metric) {
    case 'count':
      return vals.length;
    case 'sum':
      return round4(vals.reduce((a, b) => a + b, 0));
    case 'avg':
      return round4(vals.reduce((a, b) => a + b, 0) / vals.length);
    case 'min':
      return round4(Math.min(...vals));
    case 'max':
      return round4(Math.max(...vals));
    case 'median': {
      const sorted = [...vals].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return round4(sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]);
    }
    case 'std': {
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      const variance = vals.reduce((s, v) => s + (v - avg) ** 2, 0) / vals.length;
      return round4(Math.sqrt(variance));
    }
    default:
      return null;
  }
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}