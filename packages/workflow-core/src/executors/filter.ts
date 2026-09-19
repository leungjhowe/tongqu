import type { WorkflowNode } from '../types';

/** 过滤节点 */
export async function executeFilterNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const data = inputs.input;
  if (!Array.isArray(data)) return data;

  const conditions = (node.params.conditions as Array<{ field: string; op: string; value: unknown }>) ?? [];
  const logic = (node.params.logic as 'and' | 'or') ?? 'and';

  return data.filter((item) => {
    const results = conditions.map((cond) => {
      const val = (item as Record<string, unknown>)[cond.field];
      switch (cond.op) {
        case 'eq': return val === cond.value;
        case 'ne': return val !== cond.value;
        case 'gt': return Number(val) > Number(cond.value);
        case 'lt': return Number(val) < Number(cond.value);
        case 'gte': return Number(val) >= Number(cond.value);
        case 'lte': return Number(val) <= Number(cond.value);
        case 'in': return String(val).includes(String(cond.value));
        default: return true;
      }
    });
    return logic === 'and' ? results.every(Boolean) : results.some(Boolean);
  });
}
