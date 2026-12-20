/**
 * 飞线样式解析 —— 纯函数，无 OpenLayers 依赖。
 *
 * ## 为什么需要这个模块
 *
 * 飞线图层最初把线宽、颜色、弧度全部写死（`map.ts` 里直接读常量）。
 * 结果是用户改不了任何东西 —— 节点参数面板是通用 KV 编辑器，
 * 用户能加 `lineWidth: 6` 这样的参数，但执行器不读它，等于没加。
 *
 * 本模块把「用户可能填的宽松参数」翻译成「渲染层要用的规范样式」。
 * 所有非法值都**静默回落默认值**（不抛错、不渲染失败）——
 * 用户在参数面板里填错一个数，不该让整张地图空白。
 */

/** 归一化后的飞线样式 */
export interface FlowStyle {
  /** 最小流量对应的线宽（px） */
  minWidth: number;
  /** 最大流量对应的线宽（px） */
  maxWidth: number;
  /** 弧线弯曲系数（0 = 直线，越大越弯） */
  curvature: number;
  /** 弧线采样段数 */
  segments: number;
  /** 低流量端颜色（#rrggbb） */
  lowColor: string;
  /** 高流量端颜色（#rrggbb） */
  highColor: string;
  /** 固定线色（设置后覆盖 lowColor/highColor 渐变） */
  fixedColor: string | null;
  /** 是否显示终点城市名标签 */
  showLabels: boolean;
  /** 标签字号（px） */
  labelSize: number;
  /** 是否显示终点圆点 */
  showDots: boolean;
  /** 弧线不透明度 0~1 */
  opacity: number;
  /** 是否显示白色描边 */
  showOutline: boolean;
}

/** 默认样式 —— 与最初写死的值一致，保证老数据渲染结果不变 */
export const DEFAULT_FLOW_STYLE: FlowStyle = {
  minWidth: 1.5,
  maxWidth: 9,
  curvature: 0.22,
  segments: 48,
  lowColor: '#60a5fa',
  highColor: '#ef4444',
  fixedColor: null,
  showLabels: true,
  labelSize: 12,
  showDots: true,
  opacity: 0.9,
  showOutline: true,
};

/** 线宽合法范围（px） */
export const WIDTH_BOUNDS = { min: 0.5, max: 40 } as const;
/** 弯曲系数合法范围 */
export const CURVATURE_BOUNDS = { min: 0, max: 1 } as const;
/** 采样段数合法范围 */
export const SEGMENTS_BOUNDS = { min: 2, max: 256 } as const;
/** 标签字号合法范围（px） */
export const LABEL_SIZE_BOUNDS = { min: 8, max: 32 } as const;

/** 宽松的数值读取：兼容 number / 数字字符串 / 带单位后缀 */
function readNum(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const t = raw.trim();
    if (t === '') return null;
    // 容忍 "6px" / "1.5 px" 这类带单位写法
    const m = /^(-?\d+(?:\.\d+)?)\s*(?:px)?$/i.exec(t);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** 宽松的布尔读取：兼容 boolean / "true" / "false" / 1 / 0 */
function readBool(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0 ? true : false;
  if (typeof raw === 'string') {
    const t = raw.trim().toLowerCase();
    if (t === 'true' || t === '1' || t === 'yes' || t === 'on') return true;
    if (t === 'false' || t === '0' || t === 'no' || t === 'off') return false;
  }
  return null;
}

/** 宽松的颜色读取：#rgb / #rrggbb / rgb() / rgba() / 常见颜色名 */
function readColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  if (t === '') return null;
  if (/^#[0-9a-f]{3}$/i.test(t)) {
    // #abc → #aabbcc
    return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`.toLowerCase();
  }
  if (/^#[0-9a-f]{6}$/i.test(t)) return t.toLowerCase();
  if (/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)$/i.test(t)) return t;
  const named: Record<string, string> = {
    red: '#ef4444', blue: '#3b82f6', green: '#22c55e', yellow: '#eab308',
    orange: '#f97316', purple: '#a855f7', pink: '#ec4899', cyan: '#06b6d4',
    white: '#ffffff', black: '#000000', gray: '#6b7280', grey: '#6b7280',
    红: '#ef4444', 蓝: '#3b82f6', 绿: '#22c55e', 黄: '#eab308',
    橙: '#f97316', 紫: '#a855f7', 粉: '#ec4899', 青: '#06b6d4',
    白: '#ffffff', 黑: '#000000', 灰: '#6b7280',
  };
  return named[t.toLowerCase()] ?? named[t] ?? null;
}

/** 夹取到 [min, max] */
function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * 从节点 params（宽松）解析出规范样式。
 *
 * ## 支持的参数名（每个都有中英文别名）
 *
 * | 语义 | 参数名（任选其一） |
 * |---|---|
 * | 最小线宽 | `minWidth` / `min_width` / `线宽最小` |
 * | 最大线宽 | `maxWidth` / `max_width` / `线宽最大` / `lineWidth`（同时设定两端） |
 * | 弯曲度 | `curvature` / `bend` / `弧度` / `弯曲度` |
 * | 采样段数 | `segments` / `采样段数` |
 * | 低流量色 | `lowColor` / `colorLow` / `低流量色` |
 * | 高流量色 | `highColor` / `colorHigh` / `高流量色` |
 * | 固定色 | `color` / `lineColor` / `颜色`（覆盖渐变） |
 * | 显示标签 | `showLabels` / `labels` / `显示标签` |
 * | 标签字号 | `labelSize` / `fontSize` / `标签字号` |
 * | 显示圆点 | `showDots` / `dots` / `显示圆点` |
 * | 不透明度 | `opacity` / `不透明度` |
 * | 白色描边 | `outline` / `showOutline` / `描边` |
 *
 * @param params 节点 params（也可能直接是图层 options）
 * @returns 规范样式；非法值全部回落默认值
 */
export function resolveFlowStyle(params: unknown): FlowStyle {
  const style: FlowStyle = { ...DEFAULT_FLOW_STYLE };
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    return style;
  }
  const p = params as Record<string, unknown>;

  /**
   * 查找源：`params.style` 子对象 + `params` 顶层。
   *
   * 执行器把节点上的样式参数整体塞进 `options.style`，所以必须查子对象；
   * 同时保留顶层查找以兼容直接写在 `options` 上的情况。
   * **顶层优先于子对象** —— 同一字段两处都有时，用户直接在图层上写的更明确。
   */
  const nested =
    p['style'] !== null && typeof p['style'] === 'object' && !Array.isArray(p['style'])
      ? (p['style'] as Record<string, unknown>)
      : null;

  /** 按别名列表取第一个能解析的值（先顶层，后 style 子对象） */
  const pick = <T>(keys: string[], read: (v: unknown) => T | null): T | null => {
    for (const src of [p, nested]) {
      if (!src) continue;
      for (const k of keys) {
        if (!(k in src)) continue;
        const v = read(src[k]);
        if (v !== null) return v;
      }
    }
    return null;
  };

  // ── 线宽 ──
  const single = pick(['lineWidth', 'line_width', '线宽'], readNum);
  const minW = pick(['minWidth', 'min_width', '线宽最小'], readNum);
  const maxW = pick(['maxWidth', 'max_width', '线宽最大'], readNum);

  if (single !== null) {
    // 单一 lineWidth：两端同宽（等宽线，不做流量映射）
    const w = clamp(single, WIDTH_BOUNDS.min, WIDTH_BOUNDS.max);
    style.minWidth = w;
    style.maxWidth = w;
  }
  if (minW !== null) style.minWidth = clamp(minW, WIDTH_BOUNDS.min, WIDTH_BOUNDS.max);
  if (maxW !== null) style.maxWidth = clamp(maxW, WIDTH_BOUNDS.min, WIDTH_BOUNDS.max);

  // min > max 会让映射反相，静默纠正为相等
  if (style.minWidth > style.maxWidth) {
    style.minWidth = style.maxWidth;
  }

  // ── 弧度 / 采样 ──
  const curv = pick(['curvature', 'bend', '弧度', '弯曲度'], readNum);
  if (curv !== null) style.curvature = clamp(curv, CURVATURE_BOUNDS.min, CURVATURE_BOUNDS.max);

  const seg = pick(['segments', '采样段数'], readNum);
  if (seg !== null) {
    style.segments = Math.round(clamp(seg, SEGMENTS_BOUNDS.min, SEGMENTS_BOUNDS.max));
  }

  // ── 颜色 ──
  const fixed = pick(['color', 'lineColor', 'line_color', '颜色', '线色'], readColor);
  if (fixed !== null) style.fixedColor = fixed;

  const low = pick(['lowColor', 'colorLow', 'low_color', '低流量色'], readColor);
  if (low !== null) style.lowColor = low;

  const high = pick(['highColor', 'colorHigh', 'high_color', '高流量色'], readColor);
  if (high !== null) style.highColor = high;

  // ── 开关 / 尺寸 ──
  const labels = pick(['showLabels', 'show_labels', 'labels', '显示标签'], readBool);
  if (labels !== null) style.showLabels = labels;

  const labelSize = pick(['labelSize', 'label_size', 'fontSize', '标签字号'], readNum);
  if (labelSize !== null) {
    style.labelSize = clamp(labelSize, LABEL_SIZE_BOUNDS.min, LABEL_SIZE_BOUNDS.max);
  }

  const dots = pick(['showDots', 'show_dots', 'dots', '显示圆点'], readBool);
  if (dots !== null) style.showDots = dots;

  const opacity = pick(['opacity', '不透明度'], readNum);
  if (opacity !== null) style.opacity = clamp(opacity, 0, 1);

  const outline = pick(['outline', 'showOutline', 'show_outline', '描边'], readBool);
  if (outline !== null) style.showOutline = outline;

  return style;
}

/** 把 #rrggbb 转成带透明度的 rgba()；其他格式原样返回 */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return color;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1)})`;
}
