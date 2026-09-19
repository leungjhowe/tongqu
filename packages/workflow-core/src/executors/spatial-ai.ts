import type { WorkflowNode } from '../types';

/**
 * 执行 spatial-ai 节点。
 *
 * 当前状态：graceful 失败 + 清晰错误信息。
 *
 * 未来扩展点：
 * - 自然语言 → 空间查询（如 "查询长安区所有酒店" → spatial filter）
 * - 需要 LLM + GIS 后端（如 PostGIS / geocoder）协同
 */
export async function executeSpatialAiNode(
  node: WorkflowNode,
  _inputs: Record<string, unknown>,
): Promise<unknown> {
  throw new Error(
    `spatial-ai 节点 "${node.title}" 暂未实现（需要 LLM + GIS 后端协同，如 PostGIS / geocoder）。`,
  );
}