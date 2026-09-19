import type { WorkflowNode } from '../types';

/**
 * 执行 template 节点。
 * 用 params.template 渲染输入文本。支持 {{input}} 占位（上游输入文本）
 * 和 {{var.key}} 占位（从 params.variables 字典取值）。
 */
export async function executeTemplateNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<string> {
  const template = (node.params.template as string | undefined) ?? '';
  const variables = (node.params.variables as Record<string, string>) ?? {};
  const input = String(inputs.input ?? '');

  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, expr) => {
    const key = String(expr).trim();
    if (key === 'input') return input;
    if (key.startsWith('var.')) {
      const varName = key.slice(4);
      return variables[varName] ?? '';
    }
    // 未知占位符保持原样（便于调试）
    return `{{${key}}}`;
  });
}