import type { WorkflowNode } from '../types';

/** 格式转换节点 */
export async function executeConvertNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const from = node.params.from as string | undefined;
  const to = node.params.to as string | undefined;
  const input = inputs.input;

  if (input === undefined || input === null) return null;

  // CSV → JSON
  if (from === 'csv' && to === 'json') {
    return csvToJson(input as string);
  }
  // JSON → CSV
  if (from === 'json' && to === 'csv') {
    return jsonToCsv(input);
  }
  // 透传
  return input;
}

function csvToJson(csv: string): unknown[] {
  const lines = csv.trim().split('\n');
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const vals = line.split(',').map((v) => v.trim());
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h] = vals[i] ?? ''; });
    return obj;
  });
}

function jsonToCsv(data: unknown): string {
  if (!Array.isArray(data) || data.length === 0) return '';
  const headers = Object.keys(data[0] as Record<string, unknown>);
  const rows = data.map((item) =>
    headers.map((h) => String((item as Record<string, unknown>)[h] ?? '')).join(','),
  );
  return [headers.join(','), ...rows].join('\n');
}
