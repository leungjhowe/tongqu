/**
 * 上游数据行 → 飞线数据（纯函数，无地图依赖）。
 *
 * ## 为什么放在 workflow-core 而不是 gis-core
 *
 * 列名（`from_lon` / `daily_vehicles` 之类）是**数据 schema**，属于工作流层；
 * gis-core 只负责几何与渲染，不该知道上游 CSV 长什么样。
 * 这样 gis-core 的 `FlowLine` 是唯一的规范形状，
 * 而这里负责把「业务 CSV 行」翻译成那个形状。
 *
 * ## 关键事实：上游值全是字符串
 *
 * `convert.csvToJson` 的实现是 `obj[h] = vals[i] ?? ''` —— 所有值都是 string。
 * 所以经纬度**必须** `Number()` 转换，否则 LineString 坐标是字符串，
 * OpenLayers 会静默画不出任何东西（不报错，就是空白）。
 *
 * ## 容错原则
 *
 * 非法行**跳过**，不整体抛错：10 条线里 1 条缺经纬度，
 * 不该让另外 9 条也画不出来。
 */

/** 经纬度坐标对 [经度, 纬度] */
export type LonLat = [number, number];

/** 一条飞线（与 `@tongqu/gis-core` 的 `FlowLine` 结构兼容） */
export interface FlowLineData {
  fromName: string;
  toName: string;
  from: LonLat;
  to: LonLat;
  value: number;
}

/** 起点经度字段别名 */
const FROM_LON_KEYS = ['from_lon', 'fromLon', 'start_lon', 'startLon', 'origin_lon'];
/** 起点纬度字段别名 */
const FROM_LAT_KEYS = ['from_lat', 'fromLat', 'start_lat', 'startLat', 'origin_lat'];
/** 终点经度字段别名 */
const TO_LON_KEYS = ['to_lon', 'toLon', 'end_lon', 'endLon', 'dest_lon'];
/** 终点纬度字段别名 */
const TO_LAT_KEYS = ['to_lat', 'toLat', 'end_lat', 'endLat', 'dest_lat'];
/** 起点名称字段别名 */
const FROM_NAME_KEYS = ['from_city', 'fromCity', 'from_name', 'fromName', 'from', 'origin'];
/** 终点名称字段别名 */
const TO_NAME_KEYS = ['to_city', 'toCity', 'to_name', 'toName', 'to', 'destination', 'dest'];
/** 流量字段别名 */
const VALUE_KEYS = ['daily_vehicles', 'dailyVehicles', 'vehicles', 'value', 'flow', 'count'];

/** 读数值字段：兼容字符串数字；缺失/非法返回 null */
function readNumber(row: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const k of keys) {
    const v = row[k];
    if (v === undefined || v === null) continue;
    if (typeof v === 'number') {
      if (Number.isFinite(v)) return v;
      continue;
    }
    if (typeof v === 'string') {
      const t = v.trim();
      if (t === '') continue;
      const n = Number(t);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

/** 读字符串字段：空白视为缺失 */
function readString(row: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === 'string' && v.trim() !== '') return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return null;
}

/** 读一组经度 + 纬度字段；任一缺失或越界返回 null */
function readLonLat(
  row: Record<string, unknown>,
  lonKeys: readonly string[],
  latKeys: readonly string[],
): LonLat | null {
  const lon = readNumber(row, lonKeys);
  const lat = readNumber(row, latKeys);
  if (lon === null || lat === null) return null;
  // 越界坐标会被投影成天文数字，整屏错位 —— 直接判非法
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return null;
  return [lon, lat];
}

/**
 * 从行数组里提取飞线。
 *
 * @param rows 上游行数组（通常是 `convert.csvToJson` 的产出）
 * @returns 可渲染的飞线数组；输入不是数组时返回空数组
 */
export function extractFlowLines(rows: unknown): FlowLineData[] {
  if (!Array.isArray(rows)) return [];

  const lines: FlowLineData[] = [];
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) continue;
    const r = row as Record<string, unknown>;

    const from = readLonLat(r, FROM_LON_KEYS, FROM_LAT_KEYS);
    const to = readLonLat(r, TO_LON_KEYS, TO_LAT_KEYS);
    if (!from || !to) continue;
    // 起终点重合 → 走不出弧线
    if (from[0] === to[0] && from[1] === to[1]) continue;

    lines.push({
      fromName: readString(r, FROM_NAME_KEYS) ?? '',
      toName: readString(r, TO_NAME_KEYS) ?? '',
      from,
      to,
      value: readNumber(r, VALUE_KEYS) ?? 0,
    });
  }
  return lines;
}

/**
 * 把上游输入规整成行数组。
 *
 * 容忍几种上游形态，避免「连错一个节点就整条流程哑掉」：
 * - 对象数组（`convert.csvToJson` 的产出）→ 直接用
 * - `{ data: [...] }` / `{ result: [...] }` 包装 → 拆一层
 * - JSON 字符串 → `JSON.parse`
 * - CSV 文本 → 按逗号切分（用户可能跳过 convert 直接连 text → map）
 *
 * @returns 行数组；无法识别时返回 null
 */
export function coerceRows(input: unknown): unknown[] | null {
  if (input === null || input === undefined) return null;

  if (Array.isArray(input)) return input;

  if (typeof input === 'string') {
    const text = input.trim();
    if (text === '') return null;
    if (text.startsWith('[') || text.startsWith('{')) {
      try {
        const parsed: unknown = JSON.parse(text);
        return coerceRows(parsed);
      } catch {
        // 不是合法 JSON → 落到 CSV 分支
      }
    }
    return parseCsv(text);
  }

  if (typeof input === 'object') {
    const rec = input as Record<string, unknown>;
    if ('data' in rec) return coerceRows(rec['data']);
    if ('result' in rec) return coerceRows(rec['result']);
    if ('rows' in rec) return coerceRows(rec['rows']);
    // 单个对象 → 当作单行
    return [rec];
  }

  return null;
}

/**
 * 极简 CSV 解析（首行表头，逗号分隔）。
 *
 * 与 `convert.csvToJson` 行为一致（值全为字符串、不处理引号内逗号），
 * 保证「跳过 convert 节点直接连」与「走 convert」得到同样的结果。
 */
function parseCsv(text: string): unknown[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const vals = line.split(',').map((v) => v.trim());
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = vals[i] ?? '';
    });
    return obj;
  });
}

/** 视口尺寸假设（px）—— 画布卡片是 325，全屏地图更大，取折中 */
const ASSUMED_VIEWPORT_PX = 400;
/** 缩放级别夹取范围 */
const MIN_ZOOM = 3;
const MAX_ZOOM = 16;

/**
 * 由飞线数据推算视野（中心点 + 缩放级别）。
 *
 * **数据优先于 params**：节点出厂默认 center 是北京，若数据在广东而
 * 地图还看北京，用户只会看到一片空白。所以只要有派生数据，就以数据为准。
 *
 * @returns 视野；无有效飞线时返回 null（调用方回落 params / 默认值）
 */
export function computeFlowView(
  lines: readonly FlowLineData[],
  viewportPx: number = ASSUMED_VIEWPORT_PX,
): { center: [number, number]; zoom: number } | null {
  if (lines.length === 0) return null;

  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const l of lines) {
    for (const [lon, lat] of [l.from, l.to]) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) return null;

  const center: [number, number] = [(minLon + maxLon) / 2, (minLat + maxLat) / 2];
  const span = Math.max(maxLon - minLon, maxLat - minLat);

  // Web 墨卡托：zoom z 时全球 360° 铺满 256·2^z 像素。
  // 令视口刚好容纳 span：256·2^z = viewportPx · (360 / span)
  const zoom =
    span <= 0
      ? 12
      : Math.log2((viewportPx / 256) * (360 / span));

  return {
    center,
    zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom))),
  };
}
