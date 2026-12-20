/**
 * NodeEditor 卡片的文本解析（纯函数，无 React 依赖，可脱离组件单测）。
 *
 * 背景：text-gen / transform / output 等节点的执行产出存在 `output` 里，
 * 而卡片原本只读 `params.content`（静态占位文案），导致 Run 之后
 * AI 真实生成的内容在画布上看不到 —— 执行成功但界面没反应。
 *
 * 规则：
 * 1. 有可显示的 `output` 且与静态内容不同 → 显示 output（source: 'output'）
 * 2. `output` 与静态内容完全一致（text / data 节点的常见情况）→ 仍按静态内容处理，
 *    保持可编辑，避免出现「运行过一次就再也改不了」的错觉
 * 3. output 为 null / undefined / 空串 / 无法序列化 → 回落 params.content
 * 4. params.content 也没有 → 回落 title；都没有 → 空态
 */

/** 文本来源 — 供 UI 打标记 & 测试断言 */
export type NodeTextSource = 'output' | 'params' | 'title' | 'empty';

export interface NodeTextInput {
  /** 节点执行产出（Run 后由外部传入） */
  output?: unknown;
  /** 节点静态内容 params.content */
  paramsContent?: unknown;
  /** 节点标题（最后兜底） */
  title?: string;
  /**
   * 用户手动编辑过卡片 → 以编辑结果为准，不再被 output 覆盖。
   * 重新运行（output 变化）后由组件重置为 false。
   */
  outputDismissed?: boolean;
  /** 节点类型 — 用于剥掉 output 执行器的元数据信封 */
  type?: string;
}

export interface ResolvedNodeText {
  text: string;
  source: NodeTextSource;
}

/**
 * 可显示文本的长度上限。
 * 超长的对象（几万行 JSON）直接塞进 DOM 会明显卡顿，宁可回落静态内容。
 */
export const MAX_OUTPUT_TEXT_CHARS = 20_000;

/** 基准字号（相对 nodeWidth 的比例） */
export const BASE_FONT_RATIO = 0.07;
/** 字号下限 —— 再小就看不清了，长文本超出部分靠卡片裁切 */
export const MIN_FONT_RATIO = 0.028;
/** 基准字号下方形卡片大约能容纳的字符数（1.6 行高、四周 15% 内边距的估算值） */
const CAPACITY_AT_BASE = 80;

/**
 * 把任意执行产出转成可显示文本；不可显示时返回 null。
 *
 * - 字符串：去空白后为空 → null（避免「运行成功但产出空串」把静态内容顶掉）
 * - 数字 / 布尔 / bigint：String()
 * - 对象 / 数组：JSON.stringify(v, null, 2)，超长或循环引用 → null
 * - null / undefined / function / symbol → null
 */
export function toDisplayText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    return value.trim() ? value : null;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'object') {
    let json: string | undefined;
    try {
      json = JSON.stringify(value, null, 2);
    } catch {
      return null; // 循环引用 / BigInt 混入
    }
    if (!json || json.length > MAX_OUTPUT_TEXT_CHARS) return null;
    return json;
  }
  return null; // function / symbol
}

/**
 * 剥掉执行器给产出套的元数据信封，只留真正有意义的正文。
 *
 * 目前只有 `output` 节点会包一层 `{nodeId, title, result, timestamp}`，
 * 直接 JSON.stringify 出来的卡片全是 id 和时间戳，读不到结果。
 * 形状对不上就原样返回，绝不猜测。
 */
export function unwrapOutput(value: unknown, type?: string): unknown {
  if (type !== 'output') return value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const rec = value as Record<string, unknown>;
  if ('result' in rec && 'nodeId' in rec) return rec.result;
  return value;
}

/** 决定卡片显示什么文本。 */
export function resolveNodeText(input: NodeTextInput): ResolvedNodeText {
  const paramsText = toDisplayText(input.paramsContent);
  const title = typeof input.title === 'string' ? input.title : '';
  const fallback = paramsText ?? (title.trim() ? title : '');
  const fallbackSource: NodeTextSource =
    paramsText !== null ? 'params' : title.trim() ? 'title' : 'empty';

  if (input.outputDismissed) return { text: fallback, source: fallbackSource };

  const outputText = toDisplayText(unwrapOutput(input.output, input.type));
  if (outputText !== null && outputText !== fallback) {
    return { text: outputText, source: 'output' };
  }
  return { text: fallback, source: fallbackSource };
}

/**
 * 按文本长度估算字号比例，让长产出尽量完整落在方形卡片里。
 *
 * 容量与字号平方成反比（每行字数 ∝ 1/f，行数 ∝ 1/f），所以用 sqrt 缩放；
 * 在 CAPACITY_AT_BASE 处与基准字号连续，避免短文本的字号突变。
 */
export function fitFontRatio(textLength: number): number {
  if (!Number.isFinite(textLength) || textLength <= CAPACITY_AT_BASE) return BASE_FONT_RATIO;
  const ratio = BASE_FONT_RATIO * Math.sqrt(CAPACITY_AT_BASE / textLength);
  return Math.max(MIN_FONT_RATIO, ratio);
}

/**
 * Scale the text inset down with long content so the node keeps more readable
 * area. Short content keeps a restrained inset; the value never grows beyond
 * 24px or shrinks below 8px on the supported node sizes.
 */
export function fitNodeTextPadding(nodeWidth: number, textLength: number): number {
  if (!Number.isFinite(nodeWidth) || nodeWidth <= 0) return 8;
  const basePadding = Math.min(24, Math.max(8, nodeWidth * 0.06));
  const contentScale = fitFontRatio(textLength) / BASE_FONT_RATIO;
  return Math.round(Math.max(8, Math.min(basePadding, basePadding * contentScale)));
}
