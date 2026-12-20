import type { WorkflowNode, MapLayerSpec } from '../types';
import { coerceRows, extractFlowLines, computeFlowView } from './flowLines';
import { parseCrs, DEFAULT_CRS, type CrsCode } from '@tongqu/shared';

/** 无 params 时的兜底中心（北京）—— 与节点出厂默认值一致 */
const FALLBACK_CENTER: [number, number] = [116.4, 39.9];
/** 无 params 时的兜底缩放 */
const FALLBACK_ZOOM = 10;

/**
 * 节点 params 里会被识别为飞线样式的键。
 *
 * `layerName` / `layers` / `center` / `zoom` / `width` / `height` 是结构参数，
 * 不参与样式解析 —— 其余一律当作样式透传，这样用户在参数面板里
 * 加的任何 `lineWidth` / `颜色` / `弧度` 都能生效，不必维护白名单。
 */
const NON_STYLE_KEYS = new Set([
  'layers', 'center', 'zoom', 'width', 'height', 'layerName', 'autoFit', 'id', 'type', 'title',
  // 坐标系是结构参数（决定怎么投影），不属于视觉样式
  'sourceCrs',
]);

/** 飞线图层 id —— 与节点 id 绑定，保证重跑时覆盖而不是叠加 */
function flowLayerId(nodeId: string): string {
  return `flow-${nodeId}`;
}

/** 从节点 params 抽出样式参数（排除结构参数） */
function extractStyleParams(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (NON_STYLE_KEYS.has(k)) continue;
    if (v === undefined || v === null) continue;
    out[k] = v;
  }
  return out;
}

/**
 * 节点工厂给每个 map 节点填的出厂默认值。
 *
 * 见 `apps/desktop/src/hooks/useNodeFactory.ts`：
 * `{ layers: [], center: [116.4, 39.9], zoom: 10, ...base }`
 *
 * **这两个值不能当作「用户显式指定」** —— 否则每个新建节点都会被判成
 * 用户想看北京，自动对焦永远不生效。
 */
const FACTORY_DEFAULT_CENTER: readonly [number, number] = [116.4, 39.9];
const FACTORY_DEFAULT_ZOOM = 10;

/** center 是否为用户改过的值（不等于出厂默认、且合法） */
function isUserCenter(raw: unknown): raw is [number, number] {
  if (!Array.isArray(raw) || raw.length < 2) return false;
  const lon = Number(raw[0]);
  const lat = Number(raw[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return false;
  return !(lon === FACTORY_DEFAULT_CENTER[0] && lat === FACTORY_DEFAULT_CENTER[1]);
}

/** zoom 是否为用户改过的值（不等于出厂默认、且合法） */
function isUserZoom(raw: unknown): raw is number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return false;
  return raw !== FACTORY_DEFAULT_ZOOM;
}

/**
 * 读取 `autoFit` 开关。
 *
 * - 未设置 / true → 自动对焦到数据（center / zoom 由包围盒推导，
 *   但用户单独改过的那个字段仍然生效）
 * - false → 完全尊重 params.center / params.zoom，不做任何推导
 *
 * 这解决了「用户真的想看北京，但数据在广东」的歧义 ——
 * 默认北京坐标和出厂默认无法区分，所以给一个显式开关。
 */
function readAutoFit(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const t = raw.trim().toLowerCase();
    if (t === 'false' || t === '0' || t === 'off' || t === 'no') return false;
  }
  return true;
}

/**
 * 读取数据坐标系声明。
 *
 * 默认 WGS84 —— 业务数据（GPS 采集、车辆 OD）几乎全是 WGS84。
 * 用户可以在节点参数里写 `sourceCrs: 'gcj02'`（数据本身就是火星坐标）。
 *
 * 非法值静默回落默认，不抛错 —— 参数面板填错不该让地图空白。
 */
function readSourceCrs(raw: unknown): CrsCode {
  return parseCrs(raw) ?? DEFAULT_CRS;
}

/**
 * 地图节点执行器。
 *
 * ## 数据通路
 *
 * `text(CSV) → convert(csv→json) → map` 这条链上，map 节点**消费上游行数据**，
 * 派生出一层飞线图层（`kind: 'line'`，`options.lines` 存规范化后的飞线数组）。
 *
 * 旧实现签名是 `(node, _inputs)` —— 上游数据被整个丢弃，只回显 `params.layers`，
 * 所以无论上游接什么，地图永远只有节点自己配的图层。
 *
 * ## 样式：节点 params 里的非结构参数全部透传
 *
 * 用户在参数面板加 `lineWidth: 6` / `颜色: 蓝` / `弧度: 0.4` 之类的参数，
 * 会被原样复制进图层 `options.style`，由 gis-core 的 `resolveFlowStyle`
 * 归一化（含中英文别名、非法值回落默认值）。
 *
 * ## 视野：字段级优先级 + autoFit 开关
 *
 * 节点工厂给每个 map 节点填了出厂默认 `center: [116.4, 39.9]` / `zoom: 10`，
 * 所以「有值就尊重用户」会让自动对焦永远失效（每个新建节点都被当成想看北京）。
 * 因此按**字段独立判断是否等于出厂默认**：
 *
 * - 用户改过 `center`（≠ 出厂默认）→ 用用户的
 * - 用户改过 `zoom`（≠ 出厂默认）→ 用用户的
 * - 否则由飞线包围盒自动推导
 * - `autoFit: false` → 完全不推导，全听 params
 *
 * 这样「地图太小，zoom 改 12」立刻生效，而没动过的节点仍然自动对焦到数据。
 *
 * @returns 图层 + 视野；节点无 params 且无输入时仍返回兜底值（不返回 null）
 */
export async function executeMapNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<{ layers: MapLayerSpec[]; center: [number, number]; zoom: number } | null> {
  const paramsLayers = (node.params.layers as MapLayerSpec[]) ?? [];
  const paramCenter = node.params.center as [number, number] | undefined;
  const paramZoom = node.params.zoom as number | undefined;

  // 上游行数据 → 飞线（非法行在 extractFlowLines 里跳过，不整体抛错）
  const rows = coerceRows(inputs.input);
  const lines = rows ? extractFlowLines(rows) : [];

  if (lines.length === 0) {
    return {
      layers: paramsLayers,
      center: paramCenter ?? FALLBACK_CENTER,
      zoom: paramZoom ?? FALLBACK_ZOOM,
    };
  }

  const id = flowLayerId(node.id);
  const flowLayer: MapLayerSpec = {
    id,
    kind: 'line',
    name:
      typeof node.params.layerName === 'string' && node.params.layerName.trim() !== ''
        ? node.params.layerName.trim()
        : '车辆出入飞线',
    visible: true,
    source: 'inline',
    options: {
      lines,
      // 节点上的样式参数整体透传（含中英文别名），gis-core 侧负责归一化。
      // **刻意不写 showLabels 默认值** —— 顶层字段优先级高于 options.style，
      // 写死 true 会盖住用户在 params 里设的 showLabels: false。
      style: extractStyleParams(node.params),
      // 数据坐标系声明 —— gis-core 据此与底图坐标系对齐
      // （业务数据默认 WGS84，高德底图是 GCJ-02，差约 600 米）
      sourceCrs: readSourceCrs(node.params.sourceCrs),
    },
  };

  // 视野决策：autoFit=false → 全听用户；否则数据推导，但用户单独改过的字段优先
  const autoFit = readAutoFit(node.params.autoFit);
  const derived = autoFit ? computeFlowView(lines) : null;
  const userCenter = isUserCenter(node.params.center) ? (node.params.center as [number, number]) : null;
  const userZoom = isUserZoom(node.params.zoom) ? (node.params.zoom as number) : null;

  return {
    // 剔除同 id 的旧飞线层：MapPage「同步回画布」可能把上一次结果写回 params.layers，
    // 不剔除的话重跑会叠出重复图层。
    layers: [...paramsLayers.filter((l) => l?.id !== id), flowLayer],
    // 优先级：用户改过的值 > 数据推导 > params 原值（出厂默认） > 兜底
    center: userCenter ?? derived?.center ?? paramCenter ?? FALLBACK_CENTER,
    zoom: userZoom ?? derived?.zoom ?? paramZoom ?? FALLBACK_ZOOM,
  };
}
