/**
 * chart / table 视图节点的数据提取与字段推断（纯函数，无 React / ECharts 依赖）。
 *
 * 数据通路：`executeViewNode`（view.ts）返回
 *   `{ type: 'view', viewType: node.type, data: inputs.input ?? null }`
 * 所以真实数据在 `.data` 里。
 *
 * 抽成独立模块以便脱离 ECharts 直接单测。
 */

/** view.ts 产出的包装对象形状 */
export interface ViewOutput {
  type: 'view';
  viewType: string;
  data: unknown;
}

/** 空态类型 — 组件据此渲染不同的中文提示 */
export type EmptyReason = 'not-run' | 'no-data' | 'bad-shape';

/** 数据提取结果 */
export type ExtractResult =
  | { ok: true; rows: Array<Record<string, unknown>> }
  | { ok: false; reason: EmptyReason };

/**
 * 从节点 output 里取出可渲染的行数组。
 *
 * - output 为 undefined / null → 'not-run'（还没 Run）
 * - output 不是 `{type:'view', data}` 形状 → 'bad-shape'
 * - data 为空数组 / null → 'no-data'
 * - data 是对象数组 → 正常返回
 * - data 是纯数组（数字/字符串）→ 包装成 `{value: x}` 行
 * - data 是单个对象（如 statistics 的 `{count,sum,...}`）→ 包装成单行
 */
export function extractRows(output: unknown): ExtractResult {
  if (output === undefined || output === null) {
    return { ok: false, reason: 'not-run' };
  }

  // 拆包 view.ts 的包装对象
  let data: unknown = output;
  if (typeof output === 'object' && 'data' in (output as object)) {
    data = (output as { data: unknown }).data;
  }

  if (data === undefined || data === null) {
    return { ok: false, reason: 'no-data' };
  }

  if (Array.isArray(data)) {
    if (data.length === 0) return { ok: false, reason: 'no-data' };
    // 数组元素是对象 → 直接用；是标量 → 包装成 {value}
    const rows = data.map((item) =>
      item !== null && typeof item === 'object' && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : { value: item },
    );
    return { ok: true, rows };
  }

  if (typeof data === 'object') {
    // 单个对象（如 statistics 的 {count, sum, avg}）→ 当作单行
    return { ok: true, rows: [data as Record<string, unknown>] };
  }

  // 标量（数字/字符串/布尔）→ 包装成单行
  return { ok: true, rows: [{ value: data }] };
}

/** 字段推断结果 */
export interface FieldInference {
  /** 类目（x 轴）字段名 */
  category: string | null;
  /** 数值（y 轴）字段名 */
  numeric: string | null;
}

/**
 * 判断某字段在所有行里是否都是可解析的数字。
 * 全为数字才当数值列 —— 避免 "2024" 这种年份被误判。
 */
function isNumericColumn(rows: Array<Record<string, unknown>>, field: string): boolean {
  let sawValue = false;
  for (const row of rows) {
    const v = row[field];
    if (v === null || v === undefined || v === '') continue;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return false;
      sawValue = true;
      continue;
    }
    if (typeof v === 'string') {
      const n = Number(v.trim());
      if (v.trim() === '' || !Number.isFinite(n)) return false;
      sawValue = true;
      continue;
    }
    return false;
  }
  return sawValue;
}

/**
 * 自动推断类目列与数值列。
 *
 * 规则：优先取第一个非数值字段做类目、第一个数值字段做数值。
 * 两者都推断不出时返回 null，由组件显示中文提示。
 */
export function inferFields(rows: Array<Record<string, unknown>>): FieldInference {
  if (rows.length === 0) return { category: null, numeric: null };

  const first = rows[0];
  if (!first) return { category: null, numeric: null };

  const fields = Object.keys(first);
  let category: string | null = null;
  let numeric: string | null = null;

  for (const f of fields) {
    if (isNumericColumn(rows, f)) {
      if (numeric === null) numeric = f;
    } else if (category === null) {
      category = f;
    }
  }

  // 全是数值列时：拿第一列当类目（否则柱状图没有 x 轴）
  if (category === null && numeric !== null) {
    category = numeric;
    // 数值列退到第二列（若存在），否则与类目同列
    const rest = fields.filter((f) => f !== category && isNumericColumn(rows, f));
    numeric = rest[0] ?? category;
  }

  return { category, numeric };
}

/**
 * 解析最终使用的 x / y 字段名。
 *
 * params.x / params.y 显式指定时优先；为空或指定的字段不存在则回落到自动推断。
 */
export function resolveChartFields(
  rows: Array<Record<string, unknown>>,
  params: Record<string, unknown>,
): FieldInference {
  const inferred = inferFields(rows);
  const keys = rows.length > 0 && rows[0] ? Object.keys(rows[0]) : [];

  const rawX = typeof params.x === 'string' ? params.x.trim() : '';
  const rawY = typeof params.y === 'string' ? params.y.trim() : '';

  // 显式指定的字段必须真实存在，否则回落推断（避免用户填错字段名导致空图）
  const category = rawX && keys.includes(rawX) ? rawX : inferred.category;
  const numeric = rawY && keys.includes(rawY) ? rawY : inferred.numeric;

  return { category, numeric };
}

/** 支持的图表类型 */
export type ChartKind = 'bar' | 'line' | 'pie' | 'scatter';

const CHART_KINDS: readonly string[] = ['bar', 'line', 'pie', 'scatter'];

/** 读取 params.type，非法值回落到 bar */
export function resolveChartKind(params: Record<string, unknown>): ChartKind {
  const raw = typeof params.type === 'string' ? params.type.trim().toLowerCase() : '';
  return (CHART_KINDS.includes(raw) ? raw : 'bar') as ChartKind;
}

/** 把字段值安全转成数字（用于 y 值） */
export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const t = v.trim();
    if (t === '') return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** 把字段值安全转成类目字符串（用于 x / 图例） */
export function toCategory(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/**
 * 构造 ECharts series 数据。
 *
 * - bar / line：[{name, value}]
 * - pie：[{name, value}]
 * - scatter：[[x, y]]
 */
export function buildSeriesData(
  rows: Array<Record<string, unknown>>,
  fields: FieldInference,
  kind: ChartKind,
): Array<{ name: string; value: number | null }> | Array<[number, number]> {
  const { category, numeric } = fields;
  if (!numeric) return [];

  if (kind === 'scatter') {
    const out: Array<[number, number]> = [];
    for (const row of rows) {
      const y = toNumber(row[numeric]);
      const x = category ? toNumber(row[category]) : null;
      if (x !== null && y !== null) out.push([x, y]);
    }
    return out;
  }

  return rows.map((row) => ({
    name: category ? toCategory(row[category]) : '',
    value: toNumber(row[numeric]),
  }));
}

/* ---------------- 表格相关 ---------------- */

/**
 * 解析表格列名。
 *
 * params.columns（字符串数组）优先；为空或含不存在的字段则回落到所有字段。
 */
export function resolveColumns(
  rows: Array<Record<string, unknown>>,
  params: Record<string, unknown>,
): string[] {
  const allFields: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      if (!seen.has(k)) {
        seen.add(k);
        allFields.push(k);
      }
    }
  }

  const raw = params.columns;
  if (Array.isArray(raw)) {
    const wanted = raw.filter((c): c is string => typeof c === 'string' && c.trim() !== '');
    // 只保留真实存在的字段，避免整列空白
    const valid = wanted.map((c) => c.trim()).filter((c) => allFields.includes(c));
    if (valid.length > 0) return valid;
  }

  return allFields;
}

/** 读取 params.pageSize，非法值回落到 10，范围 1-500 */
export function resolvePageSize(params: Record<string, unknown>): number {
  const raw = params.pageSize;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 10;
  return Math.min(Math.max(Math.round(n), 1), 500);
}

/** 计算总页数（至少 1 页） */
export function calcPageCount(totalRows: number, pageSize: number): number {
  if (totalRows <= 0) return 1;
  return Math.max(1, Math.ceil(totalRows / pageSize));
}

/** 夹取页码到合法范围（1-based） */
export function clampPage(page: number, pageCount: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(Math.round(page), 1), Math.max(1, pageCount));
}

/** 取出某页的行 */
export function slicePage<T>(rows: T[], page: number, pageSize: number): T[] {
  const start = (page - 1) * pageSize;
  if (start >= rows.length) return [];
  return rows.slice(start, start + pageSize);
}

/** 单元格显示文本 */
export function formatCell(v: unknown): string {
  if (v === null) return 'null';
  if (v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** 判断单元格是否应右对齐（数字列） */
export function isNumericCell(v: unknown): boolean {
  return typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
}

/** 空态中文文案 */
export function emptyText(reason: EmptyReason): string {
  switch (reason) {
    case 'not-run':
      return '尚未运行';
    case 'no-data':
      return '无数据';
    case 'bad-shape':
    default:
      return '数据格式无法识别';
  }
}
