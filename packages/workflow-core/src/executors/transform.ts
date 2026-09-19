import type { WorkflowNode } from '../types';

/**
 * 执行 transform 节点。
 * 根据 params.operation 对输入执行相应转换。
 *
 * 支持的操作：
 * - 'uppercase': 文本大写
 * - 'lowercase': 文本小写
 * - 'json-parse': 解析 JSON
 * - 'json-stringify': 序列化 JSON
 * - 'extract': 正则提取 (params.pattern)
 * - 'template': 简单模板替换 (params.template, 用 {{input}} 占位)
 */
export async function executeTransformNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const inputText = String(inputs.input ?? '');
  const operation = node.params.operation as string | undefined;

  switch (operation) {
    case 'uppercase':
      return inputText.toUpperCase();
    case 'lowercase':
      return inputText.toLowerCase();
    case 'json-parse':
      return JSON.parse(inputText);
    case 'json-stringify':
      return JSON.stringify(inputs.input, null, 2);
    case 'extract': {
      const pattern = node.params.pattern as string | undefined;
      if (!pattern) {
        throw new Error(`transform 节点 "${node.title}" 缺少 params.pattern`);
      }
      const re = new RegExp(pattern);
      const match = inputText.match(re);
      return match ? match[0] : '';
    }
    case 'template': {
      const template = node.params.template as string | undefined;
      if (template === undefined) {
        throw new Error(`transform 节点 "${node.title}" 缺少 params.template`);
      }
      return template.replace(/\{\{input\}\}/g, inputText);
    }
    default:
      // 未知操作时透传输入（便于调试）
      return inputText;
  }
}
