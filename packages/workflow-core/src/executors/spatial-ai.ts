import type { ExecutionContext, WorkflowNode } from '../types';

/**
 * 执行 spatial-ai 节点 —— 自然语言 → 空间查询。
 *
 * ## 为什么这样设计
 *
 * 原本这个执行器直接抛「暂未实现」，理由是
 * 「需要 LLM + GIS 后端（如 PostGIS / geocoder）协同」。
 *
 * 但**不需要 PostGIS** —— 上游数据已经在内存里了（GeoJSON / 行数组），
 * LLM 只需要把自然语言翻译成一个**结构化查询**，剩下的纯计算本地就能做。
 *
 * 流程：
 * 1. LLM 读用户的自然语言 + 上游数据的字段结构，输出 JSON 查询描述
 * 2. 本地执行器按描述过滤 / 统计 / 计算空间指标
 *
 * ## 为什么不直接让 LLM 出结果
 *
 * 让 LLM 直接算数不可靠（它会编数字）。让 LLM 只做「翻译」、
 * 计算交给代码，结果可复现、可测试。
 *
 * ## 依赖注入
 *
 * 与 text-gen 一样通过 `ctx.lm` 拿 LLM 能力 —— workflow-core 不直接依赖 ai-core。
 */

/** LLM 输出的查询描述 */
export interface SpatialAiQuery {
  /** 操作类型 */
  op: SpatialAiOp;
  /** 过滤条件（op=filter 时用） */
  where?: Record<string, unknown>;
  /** 分组字段（op=aggregate 时用） */
  groupBy?: string;
  /** 统计字段（op=aggregate 时用） */
  valueField?: string;
  /** 聚合函数 */
  agg?: 'sum' | 'avg' | 'count' | 'min' | 'max';
  /** 半径（米），op=near 时用 */
  radiusMeters?: number;
  /** 中心点 [lon, lat]，op=near 时用 */
  center?: [number, number];
  /** LLM 的说明（给用户看） */
  reason?: string;
}

/** 支持的空间操作 */
export type SpatialAiOp =
  /** 直接返回全部要素 */
  | 'all'
  /** 按字段过滤 */
  | 'filter'
  /** 按字段分组统计 */
  | 'aggregate'
  /** 找距中心点最近的要素 */
  | 'near'
  /** 计算所有要素的包围盒 */
  | 'bbox'
  /** 计算质心 */
  | 'centroid'
  /** 统计要素数 */
  | 'count';

const OP_LABELS: Record<SpatialAiOp, string> = {
  all: '返回全部要素',
  filter: '按条件过滤',
  aggregate: '分组统计',
  near: '按距离查找',
  bbox: '计算范围',
  centroid: '计算质心',
  count: '统计要素数',
};

/**
 * 空间操作的 system prompt。
 *
 * 强调「只输出 JSON」「不要自己算数」—— 这是本设计的关键约束。
 */
const SPATIAL_AI_PROMPT = `你是 TPS 交通规划 AI 工作流系统的空间分析助手。

用户会用自然语言描述一个空间查询需求，你把它翻译成**结构化查询描述**。

## 可用操作（op）
- "all"：不做过滤，返回全部要素
- "filter"：按字段条件过滤要素（配 where）
- "aggregate"：分组统计（配 groupBy / valueField / agg）
- "near"：找距某点最近的要素（配 center [lon,lat] 和 radiusMeters）
- "bbox"：计算所有要素的经纬度包围盒
- "centroid"：计算所有要素的质心
- "count"：统计要素数量

## 聚合函数（agg）
"sum" | "avg" | "count" | "min" | "max"

## 硬性要求
1. **只输出一个 JSON 对象**，不要有任何解释文字、不要 markdown 代码块。
2. 你**只做翻译，不要自己计算结果**。数值计算由系统执行。
3. where 的值用字面量（数字 / 字符串 / 布尔），不要写表达式。
4. 字段名必须来自我给你的数据结构 —— 不要臆造字段。
5. 无法判断时选 "all"，并在 reason 里说明。

输出格式：
{"op": "...", "where": {...}, "groupBy": "...", "valueField": "...", "agg": "...", "center": [lon, lat], "radiusMeters": 1000, "reason": "..."}`;

/**
 * 执行 spatial-ai 节点。
 */
export async function executeSpatialAiNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
  ctx: Pick<ExecutionContext, 'lm' | 'signal'> = {},
): Promise<unknown> {
  if (!ctx.lm) {
    throw new Error(
      `spatial-ai 节点 "${node.title}" 需要 LLM 注入，但 ctx.lm 未提供。请在 Settings 配置 API key。`,
    );
  }

  // ── 上游数据：可能是 GeoJSON，也可能是行数组 ──
  const data = inputs.input;
  const features = extractFeatures(data);
  if (features.length === 0) {
    throw new Error(
      `spatial-ai 节点 "${node.title}" 上游没有可分析的要素（需要 GeoJSON 或对象数组）。`,
    );
  }

  // 字段结构给 LLM 参考 —— 它必须基于真实字段名做翻译
  const schema = describeSchema(features);
  const userQuestion =
    (typeof node.params.prompt === 'string' && node.params.prompt.trim()) ||
    (typeof inputs.question === 'string' && inputs.question.trim()) ||
    '';

  if (!userQuestion) {
    throw new Error(
      `spatial-ai 节点 "${node.title}" 缺少查询描述 —— 请填写 params.prompt 或连接上游文本节点。`,
    );
  }

  // ── 让 LLM 做翻译 ──
  const res = await ctx.lm.complete({
    model: '',
    messages: [
      {
        role: 'system',
        content: `${SPATIAL_AI_PROMPT}\n\n当前数据结构（共 ${features.length} 个要素）：\n${schema}`,
      },
      { role: 'user', content: userQuestion },
    ],
    temperature: 0,
    maxTokens: 512,
    signal: ctx.signal,
  });

  const query = parseQuery(res.content);
  if (!query) {
    throw new Error(
      `spatial-ai 节点 "${node.title}" 无法理解 LLM 的查询描述：` +
        `（${res.content.slice(0, 120)}${res.content.length > 120 ? '…' : ''}）`,
    );
  }

  // ── 本地执行计算 ──
  const result = runQuery(query, features);

  return {
    op: query.op,
    opLabel: OP_LABELS[query.op] ?? query.op,
    reason: query.reason ?? '',
    query,
    result,
    featureCount: features.length,
    matchedCount: countResult(result),
  };
}

/** 从 GeoJSON 或行数组里提取要素（统一成 { geometry, properties }） */
interface Feature {
  geometry: { type?: string; coordinates?: unknown } | null;
  properties: Record<string, unknown>;
}

function extractFeatures(data: unknown): Feature[] {
  if (data === null || data === undefined) return [];

  // GeoJSON FeatureCollection
  if (typeof data === 'object' && !Array.isArray(data) && 'features' in data) {
    const fc = data as { features?: unknown[] };
    if (!Array.isArray(fc.features)) return [];
    return fc.features
      .filter((f): f is { geometry?: unknown; properties?: unknown } =>
        f !== null && typeof f === 'object',
      )
      .map((f) => ({
        geometry:
          f.geometry && typeof f.geometry === 'object'
            ? (f.geometry as { type?: string; coordinates?: unknown })
            : null,
        properties:
          f.properties && typeof f.properties === 'object' && !Array.isArray(f.properties)
            ? (f.properties as Record<string, unknown>)
            : {},
      }));
  }

  // 行数组 → 每行一个要素，坐标从 lon/lat 列取
  if (Array.isArray(data)) {
    return data
      .filter(
        (r): r is Record<string, unknown> =>
          r !== null && typeof r === 'object' && !Array.isArray(r),
      )
      .map((r) => {
        const { lon, lat, longitude, latitude, ...rest } = r as Record<string, unknown>;
        const x = typeof lon === 'number' ? lon : typeof longitude === 'number' ? longitude : undefined;
        const y = typeof lat === 'number' ? lat : typeof latitude === 'number' ? latitude : undefined;
        return {
          geometry:
            x !== undefined && y !== undefined ? { type: 'Point', coordinates: [x, y] } : null,
          properties: rest,
        };
      });
  }

  return [];
}

/** 描述数据结构（字段名 + 类型 + 样例值）—— 给 LLM 做翻译依据 */
function describeSchema(features: Feature[]): string {
  const fields = new Map<string, { type: string; sample: unknown }>();
  for (const f of features.slice(0, 20)) {
    for (const [k, v] of Object.entries(f.properties)) {
      if (fields.has(k)) continue;
      fields.set(k, { type: typeof v, sample: v });
    }
  }
  const lines = Array.from(fields.entries()).map(
    ([name, info]) =>
      `  ${name}: ${info.type}${info.sample !== undefined ? `（样例：${String(info.sample)}）` : ''}`,
  );
  return lines.length > 0 ? lines.join('\n') : '  （无属性字段）';
}

/** 解析 LLM 输出的查询描述 */
export function parseQuery(content: string): SpatialAiQuery | null {
  if (typeof content !== 'string') return null;
  const trimmed = content.trim();
  if (trimmed === '') return null;

  const candidates: string[] = [trimmed];
  const block = trimmed.match(/```(?:json)?\s*([\s\S]+?)```/);
  if (block) candidates.push(block[1].trim());
  const start = trimmed.indexOf('{');
  if (start !== -1) {
    let depth = 0;
    let inStr = false;
    let escape = false;
    for (let i = start; i < trimmed.length; i++) {
      const c = trimmed[i];
      if (escape) { escape = false; continue; }
      if (inStr) {
        if (c === '\\') escape = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) { candidates.push(trimmed.slice(start, i + 1)); break; }
      }
    }
  }

  for (const raw of candidates) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const op = normalizeOp(parsed['op']);
      if (!op) continue;
      return {
        op,
        where: isPlainObject(parsed['where']) ? parsed['where'] : undefined,
        groupBy: typeof parsed['groupBy'] === 'string' ? parsed['groupBy'] : undefined,
        valueField: typeof parsed['valueField'] === 'string' ? parsed['valueField'] : undefined,
        agg: normalizeAgg(parsed['agg']),
        radiusMeters:
          typeof parsed['radiusMeters'] === 'number' ? parsed['radiusMeters'] : undefined,
        center: isLonLat(parsed['center']) ? parsed['center'] : undefined,
        reason: typeof parsed['reason'] === 'string' ? parsed['reason'] : undefined,
      };
    } catch {
      // 试下一个候选
    }
  }
  return null;
}

function normalizeOp(raw: unknown): SpatialAiOp | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim().toLowerCase();
  const map: Record<string, SpatialAiOp> = {
    all: 'all',
    filter: 'filter',
    aggregate: 'aggregate',
    near: 'near',
    bbox: 'bbox',
    centroid: 'centroid',
    count: 'count',
  };
  return map[t] ?? null;
}

function normalizeAgg(raw: unknown): 'sum' | 'avg' | 'count' | 'min' | 'max' | undefined {
  if (typeof raw !== 'string') return undefined;
  const t = raw.trim().toLowerCase();
  if (t === 'sum' || t === 'avg' || t === 'count' || t === 'min' || t === 'max') return t;
  return undefined;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isLonLat(v: unknown): v is [number, number] {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1])
  );
}

/** 按查询描述执行计算 */
function runQuery(query: SpatialAiQuery, features: Feature[]): unknown {
  switch (query.op) {
    case 'count':
      return features.length;

    case 'bbox': {
      const coords = allCoords(features);
      if (coords.length === 0) return null;
      const xs = coords.map((c) => c[0]);
      const ys = coords.map((c) => c[1]);
      return [
        round6(Math.min(...xs)),
        round6(Math.min(...ys)),
        round6(Math.max(...xs)),
        round6(Math.max(...ys)),
      ];
    }

    case 'centroid': {
      const coords = allCoords(features);
      if (coords.length === 0) return null;
      const sx = coords.reduce((s, c) => s + c[0], 0);
      const sy = coords.reduce((s, c) => s + c[1], 0);
      return [round6(sx / coords.length), round6(sy / coords.length)];
    }

    case 'filter': {
      const where = query.where ?? {};
      const matched = features.filter((f) => matchesWhere(f.properties, where));
      return {
        features: matched.map((f) => ({ geometry: f.geometry, properties: f.properties })),
        matched: matched.length,
      };
    }

    case 'aggregate': {
      if (!query.groupBy) {
        // 没分组 → 全表聚合
        return { groups: aggregateOver(features, query.valueField, query.agg) };
      }
      const groups = new Map<string, Feature[]>();
      for (const f of features) {
        const key = String(f.properties[query.groupBy] ?? '未知');
        const list = groups.get(key) ?? [];
        list.push(f);
        groups.set(key, list);
      }
      const rows = Array.from(groups.entries()).map(([key, list]) => ({
        key,
        count: list.length,
        ...aggregateOver(list, query.valueField, query.agg),
      }));
      return { groups: rows, groupCount: rows.length };
    }

    case 'near': {
      if (!query.center) return { features: [], matched: 0 };
      const scored = features
        .map((f) => {
          const c = firstCoord(f);
          if (!c) return null;
          return { feature: f, distance: distanceMeters(c, query.center!) };
        })
        .filter((x): x is { feature: Feature; distance: number } => x !== null)
        .sort((a, b) => a.distance - b.distance);
      const radius = query.radiusMeters;
      const hit = radius !== undefined ? scored.filter((s) => s.distance <= radius) : scored;
      return {
        features: hit.slice(0, 20).map((s) => ({
          geometry: s.feature.geometry,
          properties: { ...s.feature.properties, _distanceMeters: round6(s.distance) },
        })),
        matched: hit.length,
        nearest: scored[0]
          ? { properties: scored[0].feature.properties, distanceMeters: round6(scored[0].distance) }
          : null,
      };
    }

    case 'all':
    default:
      return {
        features: features.map((f) => ({ geometry: f.geometry, properties: f.properties })),
        matched: features.length,
      };
  }
}

/** 单个字段的聚合结果 */
function aggregateOver(
  features: Feature[],
  valueField: string | undefined,
  agg: 'sum' | 'avg' | 'count' | 'min' | 'max' | undefined,
): Record<string, unknown> {
  if (!valueField) return { value: features.length };
  const nums = features
    .map((f) => Number(f.properties[valueField]))
    .filter((n) => Number.isFinite(n));
  if (nums.length === 0) return { value: null };
  switch (agg ?? 'sum') {
    case 'avg':
      return { value: round6(nums.reduce((a, b) => a + b, 0) / nums.length) };
    case 'count':
      return { value: nums.length };
    case 'min':
      return { value: Math.min(...nums) };
    case 'max':
      return { value: Math.max(...nums) };
    case 'sum':
    default:
      return { value: round6(nums.reduce((a, b) => a + b, 0)) };
  }
}

/** 字段条件匹配 */
function matchesWhere(props: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const [key, expected] of Object.entries(where)) {
    const actual = props[key];
    if (expected === null) {
      if (actual !== null && actual !== undefined) return false;
      continue;
    }
    if (typeof expected === 'number') {
      const n = Number(actual);
      if (!Number.isFinite(n) || n !== expected) return false;
      continue;
    }
    if (typeof expected === 'boolean') {
      if (Boolean(actual) !== expected) return false;
      continue;
    }
    if (typeof expected === 'string') {
      if (String(actual) !== expected) return false;
      continue;
    }
    // 复杂值 → 按 JSON 字符串比较
    if (JSON.stringify(actual) !== JSON.stringify(expected)) return false;
  }
  return true;
}

/** 取要素的第一个坐标 */
function firstCoord(f: Feature): [number, number] | null {
  const coords = allCoords([f]);
  return coords[0] ?? null;
}

/** 收集所有要素的所有坐标 */
function allCoords(features: Feature[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const f of features) walkGeometry(f.geometry, out);
  return out;
}

function walkGeometry(
  g: { type?: string; coordinates?: unknown } | null,
  out: Array<[number, number]>,
): void {
  if (!g) return;
  switch (g.type) {
    case 'Point': {
      const c = g.coordinates as number[];
      if (Array.isArray(c) && c.length >= 2) out.push([c[0], c[1]]);
      break;
    }
    case 'LineString':
    case 'MultiPoint': {
      const arr = g.coordinates as number[][];
      if (Array.isArray(arr))
        arr.forEach((c) => Array.isArray(c) && c.length >= 2 && out.push([c[0], c[1]]));
      break;
    }
    case 'Polygon':
    case 'MultiLineString': {
      const arr = g.coordinates as number[][][];
      if (Array.isArray(arr))
        arr.forEach((r) =>
          Array.isArray(r) &&
          r.forEach((c) => Array.isArray(c) && c.length >= 2 && out.push([c[0], c[1]])),
        );
      break;
    }
    case 'MultiPolygon': {
      const arr = g.coordinates as number[][][][];
      if (Array.isArray(arr))
        arr.forEach((p) =>
          Array.isArray(p) &&
          p.forEach((r) =>
            Array.isArray(r) &&
            r.forEach((c) => Array.isArray(c) && c.length >= 2 && out.push([c[0], c[1]])),
          ),
        );
      break;
    }
  }
}

/** 两点距离（米）—— 简化球面公式 */
function distanceMeters(a: [number, number], b: [number, number]): number {
  const R = 6378137;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLon / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 结果里的匹配数量 */
function countResult(result: unknown): number {
  if (typeof result === 'number') return result;
  if (result && typeof result === 'object' && 'matched' in result) {
    const m = (result as { matched: unknown }).matched;
    return typeof m === 'number' ? m : 0;
  }
  if (result && typeof result === 'object' && 'groupCount' in result) {
    const g = (result as { groupCount: unknown }).groupCount;
    return typeof g === 'number' ? g : 0;
  }
  return 0;
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
