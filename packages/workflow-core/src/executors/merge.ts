import type { WorkflowNode } from '../types';

/**
 * 执行 merge 节点。
 * 把所有上游输入合并成一个数组。
 *
 * 参数：
 * - mode: 'array'（默认）把所有上游的 output 打包成数组；'concat' 仅当所有输入是数组时拼接；
 *   'zip' 把多输入按 index 对齐打包成 [{a, b}, ...]（仅当输入是等长数组时）。
 */
export async function executeMergeNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const mode = (node.params.mode as string) ?? 'array';
  // 收集所有上游 input（过滤掉 null/undefined 的孤立连接）
  const sources = Object.values(inputs).filter((v) => v !== undefined && v !== null);

  if (mode === 'concat' && sources.every((s) => Array.isArray(s))) {
    return sources.flat();
  }
  if (mode === 'zip' && sources.every((s) => Array.isArray(s))) {
    const len = Math.min(...sources.map((s) => (s as unknown[]).length));
    const result: Array<Record<string, unknown>> = [];
    for (let i = 0; i < len; i++) {
      const obj: Record<string, unknown> = {};
      sources.forEach((s, idx) => { obj[`input${idx}`] = (s as unknown[])[i]; });
      result.push(obj);
    }
    return result;
  }
  // 默认 'array'
  return sources;
}