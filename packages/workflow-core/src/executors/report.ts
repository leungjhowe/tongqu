import type { WorkflowNode } from '../types';

/**
 * 执行 report 节点。
 * 汇总所有上游输入（可能是数据 + 文本 + 统计），生成 Markdown 报告。
 *
 * 结构：
 * - # <title>
 * - ## Summary
 * - ## Sections（每个上游 input 一个 section，类型感知）
 */
export async function executeReportNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<string> {
  const title = (node.params.title as string) ?? node.title;
  const sections: Array<{ name: string; body: string }> = [];

  for (const [key, value] of Object.entries(inputs)) {
    if (value === null || value === undefined) continue;
    sections.push({
      name: key,
      body: renderValue(value),
    });
  }

  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(`生成时间: ${new Date().toISOString()}`);
  lines.push('');
  lines.push(`## Summary`);
  lines.push(`- 输入源: ${sections.length}`);
  lines.push(`- 节点: ${node.title} (${node.id})`);
  if (sections.length > 0) {
    lines.push('');
    lines.push(`## Sections`);
    for (const s of sections) {
      lines.push('');
      lines.push(`### ${s.name}`);
      lines.push('');
      lines.push(s.body);
    }
  }
  return lines.join('\n');
}

function renderValue(v: unknown): string {
  if (typeof v === 'string') return v;
  try {
    return '```json\n' + JSON.stringify(v, null, 2) + '\n```';
  } catch {
    return String(v);
  }
}