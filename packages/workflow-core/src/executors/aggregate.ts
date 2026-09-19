import type { WorkflowNode } from '../types';

/** 聚合节点 */
export async function executeAggregateNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const data = inputs.input;
  if (!Array.isArray(data)) return data;

  const groupBy = (node.params.groupBy as string[]) ?? [];
  const aggs = (node.params.aggregations as Array<{ field: string; func: string; alias: string }>) ?? [];

  if (groupBy.length === 0) {
    // 全局聚合
    const result: Record<string, unknown> = {};
    for (const agg of aggs) {
      result[agg.alias] = calcAgg(data, agg.field, agg.func);
    }
    return [result];
  }

  // 分组聚合
  const groups = new Map<string, unknown[]>();
  for (const item of data) {
    const key = groupBy.map((g) => String((item as Record<string, unknown>)[g])).join('|');
    const arr = groups.get(key) ?? [];
    arr.push(item);
    groups.set(key, arr);
  }

  return Array.from(groups.entries()).map(([key, items]) => {
    const result: Record<string, unknown> = {};
    groupBy.forEach((g, i) => { result[g] = key.split('|')[i]; });
    for (const agg of aggs) {
      result[agg.alias] = calcAgg(items, agg.field, agg.func);
    }
    return result;
  });
}

function calcAgg(data: unknown[], field: string, func: string): unknown {
  const vals = data.map((d) => Number((d as Record<string, unknown>)[field])).filter((v) => !isNaN(v));
  switch (func) {
    case 'sum': return vals.reduce((a, b) => a + b, 0);
    case 'avg': return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    case 'count': return data.length;
    case 'max': return Math.max(...vals, 0);
    case 'min': return Math.min(...vals, 0);
    default: return 0;
  }
}
