import type { WorkflowNode } from '../types';

/**
 * 执行 view 类型节点（chart / table / 3d-viewer）。
 *
 * 这些节点是"视图节点" — 它们的渲染逻辑在 UI 层（独立组件），
 * 执行器只负责把上游 input 透传或简单包装。
 *
 * 抛错会被画布红框捕获，所以这里返回包装对象让节点表现为 success。
 */
export async function executeViewNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<{ type: 'view'; viewType: string; data: unknown }> {
  return {
    type: 'view',
    viewType: node.type,
    data: inputs.input ?? null,
  };
}