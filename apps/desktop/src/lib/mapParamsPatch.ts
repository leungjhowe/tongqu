/**
 * 节点对话里「AI 回参数补丁」的解析 —— 纯函数，可单测。
 *
 * ## 用途
 *
 * 用户在 map 节点里对 AI 说「把飞线调粗一点」「换成蓝色」，
 * AI 应该回一个 JSON 参数补丁，系统把它**合并**进节点 params。
 *
 * ## 为什么解析失败必须回退
 *
 * 原来的逻辑是：`params.content = aiContent` —— 无条件把 AI 回复写进 params。
 * 对 map 节点来说这是**破坏性的**：AI 回一句「好的，我把线宽调粗了」，
 * 就会把节点的 `content` 覆盖成这句话，而 `layers` / `width` / `height` 这些
 * 真正的参数还好着，但 `content` 里原本可能有用户写的东西。
 *
 * 更糟的是：解析失败时如果还走这条路，用户的节点就被污染了。
 * 所以：**能解析成 JSON → 合并参数；解析不了 → 当普通对话，不动 params**。
 */

/**
 * 从 AI 回复里提取参数补丁。
 *
 * 容忍：
 * - 纯 JSON：`{"params": {"maxWidth": 14}}`
 * - ```json 代码块包裹
 * - JSON 前后有说明文字（提取第一个完整的 `{...}`）
 * - 直接给参数对象：`{"maxWidth": 14}`（没有 params 外层）
 *
 * @param content AI 回复原文
 * @returns 解析出的参数补丁；解析失败返回 null
 */
export function parseParamsPatch(content: string): Record<string, unknown> | null {
  if (typeof content !== 'string') return null;
  const trimmed = content.trim();
  if (trimmed === '') return null;

  const candidates: string[] = [];

  // 1) 整段就是 JSON
  candidates.push(trimmed);

  // 2) ```json 代码块
  const codeBlock = trimmed.match(/```(?:json)?\s*([\s\S]+?)```/);
  if (codeBlock) candidates.push(codeBlock[1].trim());

  // 3) 从原文里找第一个平衡的 {...}
  const braceStart = trimmed.indexOf('{');
  if (braceStart !== -1) {
    const extracted = extractBalancedJson(trimmed, braceStart);
    if (extracted) candidates.push(extracted);
  }

  for (const raw of candidates) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) continue;

    const rec = parsed as Record<string, unknown>;
    // 有 params 外层 → 取 params
    const inner = rec['params'];
    if (inner !== null && typeof inner === 'object' && !Array.isArray(inner)) {
      return inner as Record<string, unknown>;
    }
    // 没有 params 外层 → 整对象就是参数补丁
    return rec;
  }

  return null;
}

/**
 * 从 `start` 位置开始提取平衡的 JSON 对象文本。
 *
 * 正确处理字符串字面量里的 `{` `}` 和转义引号。
 */
function extractBalancedJson(text: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  let escape = false;

  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (inStr) {
      if (c === '\\') escape = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
    } else if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * 把参数补丁**合并**进现有 params。
 *
 * ## 为什么不整体替换
 *
 * `layers` / `width` / `height` / `sourceCrs` 这些是结构参数，
 * AI 通常不会提到 —— 整体替换会把它们全删掉，
 * 节点直接变成「无图层数据」的空白。
 *
 * 合并语义：只写入补丁里出现的键，**不删原有键**。
 */
export function mergeParamsPatch(
  current: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return { ...current, ...patch };
}

/**
 * 生成「已更新」提示文案。
 *
 * 列出实际改动的键值，让用户知道 AI 到底动了什么。
 */
export function formatPatchSummary(patch: Record<string, unknown>): string {
  const entries = Object.entries(patch).map(([k, v]) => `${k}=${formatValue(v)}`);
  return entries.length > 0 ? `已更新：${entries.join('，')}` : '未检测到可应用的参数修改';
}

/** 值的中文友好展示 */
function formatValue(v: unknown): string {
  if (v === null) return 'null';
  if (v === undefined) return 'undefined';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}
