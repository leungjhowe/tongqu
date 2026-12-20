/**
 * 飞线（弧线）几何构造 —— 纯函数，无 OpenLayers 依赖，可脱离地图直接单测。
 *
 * ## 用途
 *
 * 把「起点 → 终点 + 流量」的数据行变成可以在地图上画的弧线坐标，
 * 并按流量映射线宽，让量级差异一眼可见。
 *
 * ## 为什么单独成文件
 *
 * 画弧线本身只是数值运算，不需要地图实例。放进 `map.ts` 就必须连带
 * OpenLayers 才能测试（happy-dom 里没有 canvas 布局）。抽出来后
 * `buildArcCoords` / `flowToWidth` 可以直接单测。
 */

/** 经纬度坐标对 [经度, 纬度] */
export type LonLat = [number, number];

/** 一条飞线的数据 */
export interface FlowLine {
  /** 起点名称 */
  fromName: string;
  /** 终点名称 */
  toName: string;
  /** 起点经纬度 */
  from: LonLat;
  /** 终点经纬度 */
  to: LonLat;
  /** 流量（车辆数等），用于映射线宽；缺失时按 0 处理 */
  value: number;
}

/** 默认采样段数 —— 48 段足以让弧线在省域尺度下看起来平滑 */
export const DEFAULT_ARC_SEGMENTS = 48;

/**
 * 弧线弯曲系数。
 *
 * 控制点在中点基础上沿法线方向偏移 `距离 × CURVATURE`。
 * 取 0.22 是经验值：太小（<0.1）看起来像直线，太大（>0.4）多条线会互相缠绕。
 */
export const ARC_CURVATURE = 0.22;

/** 线宽下限（px）—— 流量最小的线也要看得见 */
export const MIN_FLOW_WIDTH = 1.5;
/** 线宽上限（px）—— 流量最大的线不能把地图糊住 */
export const MAX_FLOW_WIDTH = 9;

/**
 * 两点间二次贝塞尔弧线采样。
 *
 * 起点 P0、终点 P2，控制点 P1 = 中点 + 法线方向 × 距离 × curvature。
 * 法线方向取 `-dy, dx`（相对位移旋转 90°），保证所有弧线朝同一侧弯曲
 * —— 若各自随机弯曲，多条飞线会交叉成乱麻。
 *
 * @param from 起点 [经度, 纬度]
 * @param to 终点 [经度, 纬度]
 * @param segments 采样段数，至少 2；非法值回落到 {@link DEFAULT_ARC_SEGMENTS}
 * @param curvature 弯曲系数，0 = 直线；非法值回落到 {@link ARC_CURVATURE}
 * @returns `segments + 1` 个坐标点（含起点与终点）
 */
export function buildArcCoords(
  from: LonLat,
  to: LonLat,
  segments: number = DEFAULT_ARC_SEGMENTS,
  curvature: number = ARC_CURVATURE,
): LonLat[] {
  const n =
    Number.isFinite(segments) && segments >= 2
      ? Math.floor(segments)
      : DEFAULT_ARC_SEGMENTS;

  const k =
    Number.isFinite(curvature) && curvature >= 0 && curvature <= 1
      ? curvature
      : ARC_CURVATURE;

  const [x0, y0] = from;
  const [x2, y2] = to;

  // 退化：起终点重合 → 无法构造方向，返回单点，避免 NaN
  const dx = x2 - x0;
  const dy = y2 - y0;
  if (dx === 0 && dy === 0) return [[x0, y0]];

  const dist = Math.hypot(dx, dy);
  const mx = (x0 + x2) / 2;
  const my = (y0 + y2) / 2;
  // 法线方向（单位化后乘以偏移量）
  const nx = -dy / dist;
  const ny = dx / dist;
  const offset = dist * k;
  const cx = mx + nx * offset;
  const cy = my + ny * offset;

  const coords: LonLat[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    // 二次贝塞尔：B(t) = u²·P0 + 2u·t·P1 + t²·P2
    coords.push([
      u * u * x0 + 2 * u * t * cx + t * t * x2,
      u * u * y0 + 2 * u * t * cy + t * t * y2,
    ]);
  }
  return coords;
}

/**
 * 流量 → 线宽（px）。
 *
 * 线性映射并夹在 `[minWidth, maxWidth]`。
 *
 * 刻意**不做**对数映射：车辆出入量这类数据的量级差通常在 10 倍以内，
 * 线性映射能保留「深圳 8 万辆 vs 清远 9 千辆」的真实视觉差距；
 * 对数映射会把它们压得几乎一样粗，反而丢信息。
 *
 * @param value 当前流量
 * @param min 数据集中的最小流量
 * @param max 数据集中的最大流量
 * @param minWidth 最小流量对应的线宽（px）
 * @param maxWidth 最大流量对应的线宽（px）
 */
export function flowToWidth(
  value: number,
  min: number,
  max: number,
  minWidth: number = MIN_FLOW_WIDTH,
  maxWidth: number = MAX_FLOW_WIDTH,
): number {
  if (!Number.isFinite(value)) return minWidth;
  // 全部相等（或区间非法）→ 取中间值，避免除零
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return (minWidth + maxWidth) / 2;
  }
  const ratio = (value - min) / (max - min);
  const clamped = Math.min(1, Math.max(0, ratio));
  return minWidth + clamped * (maxWidth - minWidth);
}

/**
 * 一组飞线的流量区间（用于线宽映射）。
 *
 * 只做 min/max 统计 —— 列名解析（`from_lon` / `daily_vehicles` 之类）
 * 属于数据 schema，是工作流层的职责，由 `workflow-core` 的 map 执行器负责。
 * 这里只认规范化的 {@link FlowLine} 形状。
 */
export function flowRange(lines: readonly FlowLine[]): { min: number; max: number } {
  if (lines.length === 0) return { min: 0, max: 0 };
  let min = Infinity;
  let max = -Infinity;
  for (const l of lines) {
    if (l.value < min) min = l.value;
    if (l.value > max) max = l.value;
  }
  return { min, max };
}

/**
 * 流量占比 → 线色。
 *
 * 低流量冷色 → 高流量暖色，符合「越繁忙越红」的直觉，
 * 也和国内金融配色「涨红跌绿」里「红 = 高」的方向一致。
 *
 * @param value 当前流量
 * @param min 数据集中的最小流量
 * @param max 数据集中的最大流量
 * @param lowColor 低流量端颜色（#rrggbb）
 * @param highColor 高流量端颜色（#rrggbb）
 * @returns CSS 颜色字符串
 */
export function flowColor(
  value: number,
  min: number,
  max: number,
  lowColor: string = FLOW_COLOR_LOW,
  highColor: string = FLOW_COLOR_HIGH,
): string {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return lowColor;
  }
  const ratio = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return mixColor(lowColor, highColor, ratio);
}

/** 低流量端颜色（冷蓝） */
export const FLOW_COLOR_LOW = '#60a5fa';
/** 高流量端颜色（暖红） */
export const FLOW_COLOR_HIGH = '#ef4444';

/** 两个 #rrggbb 之间按 ratio 线性插值 */
function mixColor(a: string, b: string, ratio: number): string {
  const pa = parseHex(a);
  const pb = parseHex(b);
  if (!pa || !pb) return a;
  const ch = (i: number) => Math.round(pa[i] + (pb[i] - pa[i]) * ratio);
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${hex(ch(0))}${hex(ch(1))}${hex(ch(2))}`;
}

function parseHex(c: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** 坐标对是否为合法经纬度（数字或可解析的数字字符串） */
function normalizeLonLat(raw: unknown): LonLat | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const lon = toFiniteNumber(raw[0]);
  const lat = toFiniteNumber(raw[1]);
  if (lon === null || lat === null) return null;
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return null;
  return [lon, lat];
}

function toFiniteNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const t = v.trim();
    if (t === '') return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * 校验并规范化图层 `options.lines`。
 *
 * 图层 spec 会随工作流图一起被 JSON 序列化存进数据库、再读回来，
 * 期间数字可能被存成字符串、字段可能缺失。这里做一层防御：
 * 坐标非法或起终点重合的条目**跳过**，不让一条坏数据把整层搞崩。
 *
 * @param raw `spec.options.lines` 的原始值
 * @returns 合法的飞线数组（输入不是数组时返回空数组）
 */
export function normalizeFlowLines(raw: unknown): FlowLine[] {
  if (!Array.isArray(raw)) return [];
  const out: FlowLine[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const from = normalizeLonLat(rec['from']);
    const to = normalizeLonLat(rec['to']);
    if (!from || !to) continue;
    if (from[0] === to[0] && from[1] === to[1]) continue;
    out.push({
      fromName: typeof rec['fromName'] === 'string' ? rec['fromName'] : '',
      toName: typeof rec['toName'] === 'string' ? rec['toName'] : '',
      from,
      to,
      value: toFiniteNumber(rec['value']) ?? 0,
    });
  }
  return out;
}
