import type { WorkflowNode } from '@tongqu/workflow-core';

/**
 * 哪些节点类型配 AI 对话框。
 *
 * ## 为什么要有这张表
 *
 * 原来 `attachment` 浮层是「选中任何节点都弹 AI 对话框」。
 * 结果：用户点一个「格式转换」节点 —— 它的参数就三个下拉，
 * 却在下面弹出一个大输入框，还得先理解「跟 AI 聊」才能改参数。
 *
 * 这对**纯参数节点**是纯干扰：
 * - 它们的参数已经完全内联在节点里了（ComfyUI 风格），不需要对话框
 * - 它们不是 AI 节点，跟它聊 AI 没有意义
 *
 * ## 分类
 *
 * **需要对话框**：
 * - AI 节点（text-gen / image-ai / spatial-ai）—— 本来就是跟 AI 交互的
 * - 内容型节点（text / data / transform / output / report）
 *   —— 用户在这里写内容，或者让 AI 帮忙写
 *
 * **不需要对话框**：
 * - 纯参数节点（convert / filter / aggregate / statistics / predict /
 *   export-* / sensor / template / merge / spatial / image / file / map）
 *   —— 参数已内联，AI 也帮不上（改参数不需要 LLM）
 */

/** 需要 AI 对话框的节点类型 */
const CHAT_ENABLED: ReadonlySet<string> = new Set([
  // AI 节点
  'text-gen',
  'image-ai',
  'spatial-ai',
  // 内容型节点
  'text',
  'data',
  'transform',
  'output',
  'report',
  'template',
]);

/**
 * 这个节点类型要不要配 AI 对话框。
 *
 * @param nodeType 节点类型
 */
export function supportsNodeChat(nodeType: WorkflowNode['type'] | string): boolean {
  return CHAT_ENABLED.has(nodeType);
}

/**
 * 这个具体节点要不要配 AI 对话框。
 *
 * 除了类型，还要看节点有没有内容 —— 一个空的 text 节点
 * 仍然需要对话框（用户要在那儿写东西）。
 */
export function shouldShowNodeChat(node: WorkflowNode | null | undefined): boolean {
  if (!node) return false;
  return supportsNodeChat(node.type);
}

/** 导出类型表（供测试和 UI 提示用） */
export const CHAT_ENABLED_NODE_TYPES: readonly string[] = Array.from(CHAT_ENABLED);
