/**
 * 「放大到全屏地图」的跳转 state 构造 —— 纯函数，可单测。
 *
 * ## 为什么单独抽出来
 *
 * 原实现在 `WorkspaceProject.tsx` 里内联，且只传 `node.params.layers`：
 *
 * ```ts
 * layers: (node.params.layers as unknown[]) ?? [],
 * ```
 *
 * 但**飞线图层是运行时派生的** —— `executeMapNode` 产出的图层 id 是
 * `flow-${nodeId}`，存在执行产出 `outputs[nodeId].layers` 里，
 * **不会写回 `node.params.layers`**。
 *
 * 结果：飞线工作流的 map 节点 `params.layers` 是 `[]`，
 * 全屏页拿到空数组 → 侧栏显示「图层 (0)」「节点暂未挂载图层」，地图是空的。
 *
 * 同理 `center` / `zoom`：自动对焦算出的视野在执行产出里，
 * `params.center` / `params.zoom` 要么没有、要么是出厂默认值。
 *
 * ## 优先级
 *
 * **执行产出 > 节点 params > 空** —— 执行产出是「刚刚跑出来的真实结果」，
 * 永远最权威；params 只是节点的静态配置。
 */
import type { WorkflowNode } from '@tongqu/workflow-core';

/** 跳转 state 的形状（与 MapPage 里的 MapNodeContext 对应） */
export interface MapMaximizeState {
  source: 'workspace';
  projectId?: string;
  nodeId?: string;
  nodeTitle?: string;
  nodeType?: string;
  /** 图层数组 —— 优先用执行产出 */
  layers: unknown[];
  /** 视口中心 —— 优先用执行产出 */
  center?: [number, number];
  /** 缩放级别 —— 优先用执行产出 */
  zoom?: number;
}

/** 执行产出的形状（map 执行器返回 { layers, center, zoom }） */
export interface MapNodeOutput {
  layers?: unknown;
  center?: unknown;
  zoom?: unknown;
}

/** 判断坐标对是否合法经纬度 */
function isLonLat(v: unknown): v is [number, number] {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    v[0] >= -180 &&
    v[0] <= 180 &&
    v[1] >= -90 &&
    v[1] <= 90
  );
}

/**
 * 构造跳转 state。
 *
 * @param node 目标节点
 * @param output 该节点最近一次执行产出（可能是 undefined）
 * @param projectId 当前项目 id
 */
export function buildMapMaximizeState(
  node: WorkflowNode,
  output: unknown,
  projectId?: string,
): MapMaximizeState {
  const out = (output ?? null) as MapNodeOutput | null;

  // ── 图层：执行产出优先，回落到 params ──
  const outLayers = Array.isArray(out?.layers) ? (out!.layers as unknown[]) : null;
  const paramLayers = Array.isArray(node.params.layers) ? (node.params.layers as unknown[]) : null;
  const layers = outLayers ?? paramLayers ?? [];

  // ── 视野：执行产出优先，回落到 params ──
  const outCenter = isLonLat(out?.center) ? out!.center : null;
  const paramCenter = isLonLat(node.params.center) ? (node.params.center as [number, number]) : null;

  const outZoom =
    typeof out?.zoom === 'number' && Number.isFinite(out!.zoom) ? out!.zoom : null;
  const paramZoom =
    typeof node.params.zoom === 'number' && Number.isFinite(node.params.zoom)
      ? node.params.zoom
      : null;

  return {
    source: 'workspace',
    projectId,
    nodeId: node.id,
    nodeTitle: node.title,
    nodeType: node.type,
    layers,
    center: outCenter ?? paramCenter ?? undefined,
    zoom: outZoom ?? paramZoom ?? undefined,
  };
}

/**
 * 「同步到画布」是否应该禁用。
 *
 * 没有图层时同步回去等于**清空**用户原有的图层 ——
 * 静默清空比不操作更糟。
 */
export function shouldDisableSync(layers: unknown[] | undefined): boolean {
  return !Array.isArray(layers) || layers.length === 0;
}
