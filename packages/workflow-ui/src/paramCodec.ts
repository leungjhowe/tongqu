/**
 * 参数值类型保持编解码。
 *
 * 背景：NodeDetailPanel 早期实现无条件 `onChange({ ...params, [k]: String(v) })`，
 * 任何数组/对象/数字类型参数被用户编辑后**永久变成字符串**，导致 executor
 * 拿到 `"[]"` 后 `data.filter(c => conditions.map(...))` 直接 TypeError。
 *
 * 本模块提供"按原值类型回转"的能力，保证写回 graph 的值类型与编辑前一致。
 * 解析失败时返回 ok:false，由调用方保持原值并给出中文提示 —— 绝不静默写入坏数据。
 */

/** 参数值的原始类型分类 */
export type ParamValueKind = 'string' | 'number' | 'boolean' | 'array' | 'object' | 'nullish';

/** 解析结果：成功带值，失败带中文原因 */
export type ParseResult =
  | { ok: true; value: unknown }
  | { ok: false; error: string };

/**
 * 判定参数值的原始类型分类。
 *
 * null / undefined 归为 'nullish'：这类值没有可推断的类型，
 * 用户输入一律按字符串保留（不猜数字/布尔/JSON）。
 */
export function detectKind(value: unknown): ParamValueKind {
  if (value === null || value === undefined) return 'nullish';
  if (Array.isArray(value)) return 'array';
  switch (typeof value) {
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'string':
      return 'string';
    case 'object':
      return 'object';
    default:
      // function / symbol / bigint — 理论上不会出现在 params 里，按字符串兜底
      return 'nullish';
  }
}

/**
 * 把参数值转成可编辑的输入框文本。
 *
 * array / object 用 JSON.stringify（不能用 String()，否则对象显示成 [object Object]）。
 */
export function formatValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  // array / object
  try {
    return JSON.stringify(value);
  } catch {
    // 循环引用等极端情况 — 退回 String()，总比抛错好
    return String(value);
  }
}

/**
 * 按**原始类型**把用户输入的字符串解析回对应类型。
 *
 * 规则：
 * - string / nullish → 原样保留字符串（即使内容形如 "123" 也不转数字）
 * - number  → Number(v)，NaN / Infinity 拒绝
 * - boolean → 仅接受 'true' / 'false'（大小写不敏感），其余拒绝
 * - array / object → JSON.parse，且必须解析出对应容器类型
 *   （原为 array 却解析出 object 视为失败，反之亦然 —— 避免用户把数组改成对象）
 */
export function parseValue(raw: string, kind: ParamValueKind): ParseResult {
  switch (kind) {
    case 'string':
    case 'nullish':
      // 保留字符串：原类型是 string 时绝不因内容像数字而误转
      return { ok: true, value: raw };

    case 'number': {
      const trimmed = raw.trim();
      if (trimmed === '') {
        return { ok: false, error: '数字不能为空，已恢复原值' };
      }
      const n = Number(trimmed);
      if (!Number.isFinite(n)) {
        return { ok: false, error: `"${raw}" 不是合法数字，已恢复原值` };
      }
      return { ok: true, value: n };
    }

    case 'boolean': {
      const lowered = raw.trim().toLowerCase();
      if (lowered === 'true') return { ok: true, value: true };
      if (lowered === 'false') return { ok: true, value: false };
      return { ok: false, error: `布尔值只能是 true 或 false，已恢复原值` };
    }

    case 'array':
    case 'object': {
      const trimmed = raw.trim();
      if (trimmed === '') {
        return { ok: false, error: `${kindLabel(kind)}不能为空，已恢复原值` };
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return { ok: false, error: 'JSON 格式有误，已恢复原值' };
      }
      // 容器类型必须与原类型一致，防止数组被改成对象（executor 会炸）
      const actual = Array.isArray(parsed) ? 'array' : typeof parsed === 'object' && parsed !== null ? 'object' : 'other';
      if (actual !== kind) {
        return {
          ok: false,
          error: `原值是${kindLabel(kind)}，输入解析为${actual === 'other' ? '非容器类型' : kindLabel(actual as ParamValueKind)}，已恢复原值`,
        };
      }
      return { ok: true, value: parsed };
    }

    default:
      return { ok: true, value: raw };
  }
}

/** 类型的中文名，用于错误提示 */
export function kindLabel(kind: ParamValueKind): string {
  switch (kind) {
    case 'string':
      return '字符串';
    case 'number':
      return '数字';
    case 'boolean':
      return '布尔值';
    case 'array':
      return '数组';
    case 'object':
      return '对象';
    case 'nullish':
    default:
      return '空值';
  }
}

/** 新增参数行时可选的类型 */
export type NewParamType = 'string' | 'number' | 'boolean' | 'json';

export const NEW_PARAM_TYPE_OPTIONS: Array<{ value: NewParamType; label: string }> = [
  { value: 'string', label: '字符串' },
  { value: 'number', label: '数字' },
  { value: 'boolean', label: '布尔值' },
  { value: 'json', label: 'JSON' },
];

/**
 * 新增参数行时把输入文本转成所选类型。
 *
 * 默认 string —— 与改动前行为一致。
 * json 允许写入数组或对象（新增时没有"原类型"约束，两种容器都接受）。
 */
export function parseNewValue(raw: string, type: NewParamType): ParseResult {
  switch (type) {
    case 'string':
      return { ok: true, value: raw };

    case 'number': {
      const trimmed = raw.trim();
      if (trimmed === '') return { ok: false, error: '数字不能为空' };
      const n = Number(trimmed);
      if (!Number.isFinite(n)) return { ok: false, error: `"${raw}" 不是合法数字` };
      return { ok: true, value: n };
    }

    case 'boolean': {
      const lowered = raw.trim().toLowerCase();
      if (lowered === 'true') return { ok: true, value: true };
      if (lowered === 'false') return { ok: true, value: false };
      return { ok: false, error: '布尔值只能是 true 或 false' };
    }

    case 'json': {
      const trimmed = raw.trim();
      if (trimmed === '') return { ok: false, error: 'JSON 不能为空' };
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return { ok: false, error: 'JSON 格式有误' };
      }
      // 新增时接受数组或对象；标量（数字/字符串/布尔/null）不是 JSON 容器，拒绝
      const isContainer = Array.isArray(parsed) || (typeof parsed === 'object' && parsed !== null);
      if (!isContainer) {
        return { ok: false, error: 'JSON 需为数组或对象（如 [] 或 {}）' };
      }
      return { ok: true, value: parsed };
    }

    default:
      return { ok: true, value: raw };
  }
}
