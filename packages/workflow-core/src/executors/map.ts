import type { WorkflowNode, MapLayerSpec } from '../types';

/** 地图节点：输出图层配置 */
export async function executeMapNode(
  node: WorkflowNode,
  _inputs: Record<string, unknown>,
): Promise<{ layers: MapLayerSpec[]; center: [number, number]; zoom: number } | null> {
  const layers = (node.params.layers as MapLayerSpec[]) ?? [];
  const center = (node.params.center as [number, number]) ?? [116.4, 39.9];
  const zoom = (node.params.zoom as number) ?? 10;

  return { layers, center, zoom };
}
