/**
 * MapNode 的 OpenLayers 实例生命周期决策（纯函数，无 React / OL 依赖）。
 *
 * 抽成独立模块以便脱离 OpenLayers / canvas 直接单测（happy-dom 没有布局）。
 *
 * ## 背景：同 ChartNode 的必现 bug「容器尺寸 0 时永久空白」
 *
 * 见 `chartLifecycle.ts` 的记录。两条缺陷叠加会静默失败：
 *
 * 1. 挂载时 `if (clientWidth === 0) return;` —— 尺寸 0 就**放弃 init**；
 * 2. ResizeObserver 回调只做 `instance?.resize()` —— 对**不存在的实例**是 no-op。
 *
 * 于是实例永远为 null，容器从 0 变成有尺寸后 `resize()` 什么都不做
 * → 地图永久空白，**且不报任何错**。
 *
 * ## 修法
 *
 * OpenLayers 允许在 0×0 容器上创建（内部会记下 target，尺寸后续由
 * `updateSize()` 校正）。所以决策只有一条：**有容器且该建，就建，不看尺寸**。
 */

/** 生命周期动作 */
export type MapLifecycleAction =
  /** 什么都不做（空态 / 容器未挂载） */
  | 'none'
  /** 创建地图实例 */
  | 'init'
  /** 实例已存在，只需按新尺寸校正 */
  | 'resize'
  /** 实例已存在，重建图层（数据或视野变了） */
  | 'rebuild';

/** 决策输入 */
export interface MapLifecycleInput {
  /** 是否有可渲染内容（空态不需要地图） */
  canRender: boolean;
  /** 地图实例是否已创建 */
  hasInstance: boolean;
  /** 容器是否已挂载到 DOM */
  hasContainer: boolean;
  /**
   * 容器当前宽度（px）。
   *
   * **不参与 init 决策** —— 仅用于诊断与回归断言：尺寸 0 时也必须返回 'init'，
   * 这正是旧 bug 的回归点。
   */
  width: number;
  /** 容器当前高度（px）。同 {@link width}，不参与决策。 */
  height: number;
}

/**
 * 决策下一步该做什么。
 *
 * - `canRender === false` → 'none'：空态不创建地图（省掉底图瓦片请求）
 * - 容器未挂载 → 'none'
 * - 实例缺失 → 'init'：**无论 width/height 是否为 0**
 * - 实例已存在 → 'resize'
 */
export function resolveMapLifecycle(
  input: MapLifecycleInput,
): MapLifecycleAction {
  const { canRender, hasInstance, hasContainer } = input;

  if (!canRender) return 'none';
  if (!hasContainer) return 'none';

  // 注意：此处刻意**不**检查 width / height。
  return hasInstance ? 'resize' : 'init';
}

/**
 * 容器是否已有可用尺寸。
 *
 * 仅用于诊断与测试断言，**不参与 init 决策**。
 */
export function hasUsableMapSize(width: number, height: number): boolean {
  return width > 0 && height > 0;
}

/**
 * 由节点 output 提取可渲染的地图内容（纯函数）。
 *
 * `executeMapNode` 的产出是 `{ layers, center, zoom }`。
 * 飞线图层是 `kind: 'line'` 且 `options.lines` 非空。
 */

/** 地图节点产出（executeMapNode 的返回形状） */
export interface MapOutput {
  layers?: unknown;
  center?: unknown;
  zoom?: unknown;
}

/** 归一化后的地图内容 */
export interface ResolvedMapContent {
  /** 可渲染的图层（已过滤掉空层） */
  layers: Array<Record<string, unknown>>;
  /** 视野中心 [经度, 纬度] */
  center: [number, number];
  /** 缩放级别 */
  zoom: number;
}

/** 飞线图层是否真的带数据（空 lines 的层不渲染） */
function isRenderableLayer(layer: Record<string, unknown>): boolean {
  if (layer['kind'] !== 'line') {
    // 非飞线层：至少要有 GeoJSON 文本或内联要素，否则空层
    const opts = layer['options'];
    if (opts === null || typeof opts !== 'object') return false;
    const o = opts as Record<string, unknown>;
    return Boolean(o['geojson']) || (typeof o['text'] === 'string' && o['text'] !== '');
  }
  const opts = layer['options'];
  if (opts === null || typeof opts !== 'object') return false;
  const lines = (opts as Record<string, unknown>)['lines'];
  return Array.isArray(lines) && lines.length > 0;
}

/** 坐标对是否为合法经纬度 */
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
 * 解析节点产出 → 可渲染内容。
 *
 * @param output `executeMapNode` 的产出
 * @param fallbackCenter 无有效 center 时的兜底（东莞，与 gis-core 一致）
 * @param fallbackZoom 无有效 zoom 时的兜底
 * @returns `null` 表示没有可渲染内容（空态）
 */
export function resolveMapContent(
  output: unknown,
  fallbackCenter: [number, number] = [113.74, 22.81],
  fallbackZoom = 12,
): ResolvedMapContent | null {
  if (output === null || output === undefined) return null;
  if (typeof output !== 'object' || Array.isArray(output)) return null;

  const rec = output as MapOutput;
  const rawLayers = Array.isArray(rec.layers) ? rec.layers : [];
  const layers = rawLayers
    .filter(
      (l): l is Record<string, unknown> =>
        l !== null && typeof l === 'object' && !Array.isArray(l),
    )
    .filter(isRenderableLayer);

  if (layers.length === 0) return null;

  const center = isLonLat(rec.center) ? rec.center : fallbackCenter;
  const zoom =
    typeof rec.zoom === 'number' && Number.isFinite(rec.zoom)
      ? Math.min(20, Math.max(1, rec.zoom))
      : fallbackZoom;

  return { layers, center, zoom };
}

/**
 * 两份地图内容是否等价（用于判断要不要重建图层）。
 *
 * **不能只比图层 id**：飞线层的 id 是 `flow-${nodeId}`，重跑工作流时 id 不变
 * 但 `options.lines` 里的数据可能完全换了（用户改了 CSV）。只比 id 会让
 * 重跑后地图还画着旧线。
 *
 * 因此对图层做结构化序列化后比较。为避免大图层（上千条线）每次渲染都
 * 序列化，超过 {@link FINGERPRINT_LIMIT} 字符时退化为「按引用比较」——
 * 上游每次产出都是新对象，引用不同即视为变化，代价只是多重建一次。
 */
export function isSameMapContent(
  a: ResolvedMapContent | null,
  b: ResolvedMapContent | null,
): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;

  const fa = fingerprint(a);
  const fb = fingerprint(b);
  if (fa === null || fb === null) return false;
  return fa === fb;
}

/** 序列化上限（字符）—— 超过则放弃指纹比较 */
export const FINGERPRINT_LIMIT = 200_000;

function fingerprint(content: ResolvedMapContent): string | null {
  try {
    const s = JSON.stringify([
      content.center,
      content.zoom,
      content.layers,
    ]);
    if (s.length > FINGERPRINT_LIMIT) return null;
    return s;
  } catch {
    // 循环引用等无法序列化的情况 → 视为「变了」，触发重建
    return null;
  }
}
