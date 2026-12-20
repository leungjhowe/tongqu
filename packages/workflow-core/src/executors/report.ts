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

  // 去重：execute.ts 的 collectInputs 在多上游时会把第一个上游同时写进
  // `input` 和它自己的 nodeId key（后者供多输入节点按 ID 取值）。
  // 直接 Object.entries 会让第一个上游生成两个 section。
  // 规则：inputs 里存在 `input` 之外的 key 时，`input` 视为别名跳过；
  //       只有 `input` 一个 key 时（单上游）正常生成 `### input` section。
  const keys = Object.keys(inputs);
  const effectiveKeys = keys.length > 1 ? keys.filter((k) => k !== 'input') : keys;
  for (const key of effectiveKeys) {
    const value = inputs[key];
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