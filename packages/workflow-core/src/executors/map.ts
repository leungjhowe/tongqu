import type { WorkflowNode, MapLayerSpec, NodeType } from '../types';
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

/** 从上游输出提取可直接交给 gis-core 的 GeoJSON 图层。 */
function extractGeoJsonLayer(input: unknown, nodeId: string): MapLayerSpec | null {
  let value: unknown = input;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.layers)) return null;
    if ('data' in record) value = record.data;
    else if ('result' in record) value = record.result;
  }

  let text: string | null = null;
  if (typeof value === 'string') {
    const match = value.match(/```(?:geojson|json)?\s*([\s\S]*?)```/i);
    text = (match?.[1] ?? value).trim();
  } else if (value && typeof value === 'object') {
    const candidate = value as Record<string, unknown>;
    if (candidate.type === 'Feature' || candidate.type === 'FeatureCollection') {
      try { text = JSON.stringify(value); } catch { return null; }
    }
  }
  if (!text || (text[0] !== '{' && text[0] !== '[')) return null;

  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (parsed.type !== 'Feature' && parsed.type !== 'FeatureCollection') return null;
    const featureCount = parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)
      ? parsed.features.length
      : 1;
    return {
      id: `geojson-${nodeId}`,
      kind: 'flow',
      name: 'GeoJSON 图层',
      visible: true,
      source: 'geojson',
      options: { text, featureCount },
    };
  } catch {
    return null;
  }
}

function parseGeoJsonText(raw: string): { text: string; value: Record<string, unknown>; featureCount: number } | null {
  // 推理模型可能把思考过程放进 content；它不是 GeoJSON 正文。
  const withoutThink = raw.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, '').trim();
  const fenced = withoutThink.match(/```(?:geojson|json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? withoutThink).trim();

  // 从自然语言包裹的响应中提取第一个完整 JSON 对象。不能简单 slice 到末尾，
  // 因为有些模型会在 JSON 后附带“以上是结果”等解释。
  for (let start = 0; start < candidate.length; start++) {
    if (candidate[start] !== '{') continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < candidate.length; index++) {
      const char = candidate[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') { inString = true; continue; }
      if (char === '{') depth++;
      if (char === '}') depth--;
      if (depth !== 0) continue;
      try {
        const parsed = JSON.parse(candidate.slice(start, index + 1)) as Record<string, unknown>;
        if (parsed.type !== 'Feature' && parsed.type !== 'FeatureCollection') {
          // 允许调用方把模型拒绝原因显示成明确错误，而不是笼统的非法 JSON。
          if (typeof parsed.error === 'string') throw new Error(`模型拒绝生成边界：${parsed.error}`);
          break;
        }
        const featureCount = parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)
          ? parsed.features.length
          : 1;
        if (featureCount === 0 || !validateGeoJson(parsed)) return null;
        return { text: JSON.stringify(parsed), value: parsed, featureCount };
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('模型拒绝生成边界：')) throw error;
      }
      break;
    }
  }
  return null;
}

function parseFirstJsonObject(raw: string): Record<string, unknown> | null {
  const candidate = raw.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, '').trim();
  for (let start = 0; start < candidate.length; start++) {
    if (candidate[start] !== '{') continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < candidate.length; index++) {
      const char = candidate[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') { inString = true; continue; }
      if (char === '{') depth++;
      if (char === '}') depth--;
      if (depth !== 0) continue;
      try {
        const value = JSON.parse(candidate.slice(start, index + 1)) as unknown;
        return value && typeof value === 'object' && !Array.isArray(value)
          ? value as Record<string, unknown>
          : null;
      } catch {
        break;
      }
    }
  }
  return null;
}

function geoJsonLayerFromParsed(
  parsed: { text: string; featureCount: number },
  nodeId: string,
  name = 'AI 行政区划',
): MapLayerSpec {
  return {
    id: `geojson-${nodeId}`,
    kind: 'flow',
    name,
    visible: true,
    source: 'geojson',
    options: { text: parsed.text, featureCount: parsed.featureCount },
  };
}

function hasCoordinates(value: unknown): boolean {
  if (Array.isArray(value)) {
    if (value.length >= 2 && value.every((item) => typeof item === 'number' && Number.isFinite(item))) return true;
    return value.some(hasCoordinates);
  }
  return false;
}

function validateGeoJson(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (record.type === 'Feature') {
    const geometry = record.geometry;
    return Boolean(geometry && typeof geometry === 'object' && hasCoordinates((geometry as Record<string, unknown>).coordinates));
  }
  if (record.type !== 'FeatureCollection' || !Array.isArray(record.features) || record.features.length === 0) return false;
  return record.features.every((feature) => validateGeoJson(feature));
}

function visitCoordinates(value: unknown, visit: (lon: number, lat: number) => void): void {
  if (!Array.isArray(value)) return;
  if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
    visit(value[0], value[1]);
    return;
  }
  value.forEach((item) => visitCoordinates(item, visit));
}

function deriveGeoJsonView(value: Record<string, unknown>): { center: [number, number]; zoom: number } {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const features = value.type === 'FeatureCollection' ? value.features : [value];
  for (const feature of (features as unknown[])) {
    if (!feature || typeof feature !== 'object') continue;
    const geometry = (feature as Record<string, unknown>).geometry;
    if (!geometry || typeof geometry !== 'object') continue;
    visitCoordinates((geometry as Record<string, unknown>).coordinates, (lon, lat) => {
      if (lon < minLon) minLon = lon;
      if (lat < minLat) minLat = lat;
      if (lon > maxLon) maxLon = lon;
      if (lat > maxLat) maxLat = lat;
    });
  }
  if (!Number.isFinite(minLon)) return { center: FALLBACK_CENTER, zoom: FALLBACK_ZOOM };
  const span = Math.max(maxLon - minLon, maxLat - minLat, 0.01);
  const zoom = Math.min(16, Math.max(3, Math.round(Math.log2(360 / span) - 1)));
  return { center: [(minLon + maxLon) / 2, (minLat + maxLat) / 2], zoom };
}

const GEOJSON_GENERATOR_PROMPT = `你是 GIS 数据生成器。根据用户的自然语言需求生成可直接用于地图渲染的 GeoJSON。

硬性要求：
1. 只输出一个合法的 GeoJSON FeatureCollection JSON 对象，不要解释，不要 Markdown，不要代码围栏。
2. 识别用户提到的地点、对象和行政区层级；不要预设任何城市、国家、行政区名称、层级或数量。
3. 每个空间对象必须是 Feature，行政区边界使用 Polygon 或 MultiPolygon，名称写入 properties.name。
4. 边界坐标必须是完整、闭合的经纬度坐标，不要返回空 coordinates、省略号、伪造字段或示例占位符。
5. 无法可靠生成真实边界时，直接输出：{"error":"无法生成可靠的边界数据，请提供可信的 GeoJSON 数据源"}。
5. 坐标使用 WGS84 经纬度顺序 [经度, 纬度]。

用户需求：`;

const MAP_DATA_RESOLVER_PROMPT = `你是地图数据解析器。只输出一个 JSON 对象。

当用户请求行政区、行政边界、下一级行政区或某地点的区县边界时，输出：
{"kind":"administrative-boundary","placeName":"用户原话中明确提到的地点名称","scope":"self"或"children"}
不要猜测或编造行政区划编码；placeName 只复制用户提到的地点名称，scope 在“下一级、子区域、各区县”等表达时使用 children。

当用户已经提供 GeoJSON、坐标或其他明确空间数据时，输出：
{"kind":"geojson","data":用户提供的完整 GeoJSON 对象}

当需求无法判断或不是行政区边界时，输出：
{"kind":"generate-geojson"}

不要猜坐标，不要返回省略号，不要输出 Markdown。`;

interface MapDataRelationContext {
  upstreamTypes?: NodeType[];
  upstreamTitles?: string[];
}

function describeMapDataRelation(ctx: MapDataRelationContext): string {
  const types = ctx.upstreamTypes ?? [];
  if (types.length === 0) {
    return '当前节点没有上游节点。请把地图需求写在地图数据节点的 prompt 参数中。';
  }
  const labels: Record<string, string> = {
    text: '文本需求',
    data: '结构化数据',
    template: '模板文本',
    'text-gen': 'AI 生成文本',
    file: '文件元数据或文件内容',
    convert: '格式转换后的数据',
    spatial: '空间运算结果',
    'spatial-ai': '空间 AI 分析结果',
    'map-data': '已有地图数据',
  };
  const unique = [...new Set(types)].map((type) => labels[type] ?? type);
  if (types.every((type) => ['text', 'template', 'text-gen'].includes(type))) {
    return `上游提供的是${unique.join('、')}，应把上游内容理解为用户的地图生成需求；不要要求用户重复填写 prompt。`;
  }
  if (types.some((type) => ['file', 'convert', 'spatial', 'spatial-ai', 'map-data'].includes(type))) {
    return `上游提供的是${unique.join('、')}。优先保留其中已有的 GeoJSON / 图层数据；只有确实是自然语言需求时才调用模型生成 GeoJSON，不要把文件名或分析摘要当作边界坐标。`;
  }
  return `上游节点类型：${unique.join('、')}。先判断输入是自然语言需求、GeoJSON 还是结构化数据，再选择生成或透传，不能凭空编造空间数据。`;
}

function buildGeoJsonPrompt(userPrompt: string): string {
  return `${GEOJSON_GENERATOR_PROMPT}\n\n用户原始描述：${userPrompt}\n\n请自行补齐未写明但地图渲染必需的输出约束；不要改变用户要求的地点和行政区层级。`;
}

function normalizeAdministrativeName(value: string): string {
  return value
    .replace(/\s+/g, '')
    .replace(/[“”"'‘’]/g, '')
    .replace(/(下一级|下属|子区域|各区县|行政区|行政边界|边界|区域)$/u, '');
}

function administrativeNameMatches(featureName: string, requestedName: string): boolean {
  const feature = normalizeAdministrativeName(featureName);
  const requested = normalizeAdministrativeName(requestedName);
  if (!feature || !requested) return false;
  if (feature === requested) return true;
  const stripSuffix = (value: string) => value.replace(/(特别行政区|自治州|自治县|新区|地区|盟|省|市|区|县)$/u, '');
  return stripSuffix(feature) === stripSuffix(requested);
}

function inferAdministrativePlaceName(prompt: string): string {
  const locationPart = prompt.replace(/(下一级|下属|子区域|各区县|下辖|子行政区|下级|行政区|行政边界|边界).*$/u, '');
  const matches = [...locationPart.matchAll(/[\u4e00-\u9fa5]{2,12}(?:特别行政区|自治州|自治县|新区|省|市|区|县|盟|地区)/gu)]
    .map((match) => match[0].replace(/^(显示|获取|给我|生成|查询|绘制|展示|查看|提供)/u, ''))
    .filter(Boolean);
  return matches.at(-1) ?? '';
}

function inferAdministrativeScope(prompt: string): 'self' | 'children' {
  return /(下一级|下属|子区域|各区县|下辖|子行政区|下级)/u.test(prompt) ? 'children' : 'self';
}

async function fetchAdministrativeCollection(adcode: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const target = `https://geo.datav.aliyun.com/areas_v3/bound/${adcode}_full.json`;
  const requestUrl = typeof window !== 'undefined' && window.location.port === '1420'
    ? (() => { const proxy = new URL('/__geo_boundary', window.location.origin); proxy.searchParams.set('target', target); return proxy.toString(); })()
    : target;
  const response = await fetch(requestUrl, { signal });
  if (!response.ok) throw new Error(`行政区划数据源返回 HTTP ${response.status}`);
  return response.json() as Promise<Record<string, unknown>>;
}

async function fetchAdministrativeBoundary(adcode: string, scope: '' | '_full', signal?: AbortSignal): Promise<Record<string, unknown>> {
  const target = `https://geo.datav.aliyun.com/areas_v3/bound/${adcode}${scope}.json`;
  const requestUrl = typeof window !== 'undefined' && window.location.port === '1420'
    ? (() => { const proxy = new URL('/__geo_boundary', window.location.origin); proxy.searchParams.set('target', target); return proxy.toString(); })()
    : target;
  const response = await fetch(requestUrl, { signal });
  if (!response.ok) throw new Error(`行政区划数据源返回 HTTP ${response.status}`);
  return response.json() as Promise<Record<string, unknown>>;
}

/** 在公开行政区划树中按名称找编码，避免让模型凭空编造边界坐标或编码。 */
async function findAdministrativeAdcode(placeName: string, signal?: AbortSignal): Promise<string | null> {
  let frontier = ['100000'];
  for (let depth = 0; depth < 4; depth++) {
    const collections = depth === 0
      ? [await fetchAdministrativeCollection('100000', signal)]
      : await Promise.all(frontier.map((adcode) => fetchAdministrativeCollection(adcode, signal)));
    const features = collections.flatMap((collection) => Array.isArray(collection.features) ? collection.features : []);
    const match = features.find((feature) => {
      if (!feature || typeof feature !== 'object') return false;
      const properties = (feature as Record<string, unknown>).properties;
      if (!properties || typeof properties !== 'object') return false;
      const name = (properties as Record<string, unknown>).name;
      return typeof name === 'string' && administrativeNameMatches(name, placeName);
    });
    if (match && typeof match === 'object') {
      const properties = (match as Record<string, unknown>).properties;
      const adcode = properties && typeof properties === 'object'
        ? (properties as Record<string, unknown>).adcode
        : null;
      if (typeof adcode === 'number' && Number.isFinite(adcode)) return String(adcode).padStart(6, '0');
      if (typeof adcode === 'string' && /^\d{6}$/.test(adcode)) return adcode;
    }
    frontier = features
      .map((feature) => {
        if (!feature || typeof feature !== 'object') return null;
        const properties = (feature as Record<string, unknown>).properties;
        if (!properties || typeof properties !== 'object') return null;
        const adcode = (properties as Record<string, unknown>).adcode;
        const childrenNum = Number((properties as Record<string, unknown>).childrenNum ?? 0);
        return childrenNum > 0 && /^\d{6}$/.test(String(adcode)) ? String(adcode) : null;
      })
      .filter((adcode): adcode is string => Boolean(adcode));
    if (frontier.length === 0) break;
  }
  return null;
}

/** 地图数据节点：自然语言 → 严格 GeoJSON 图层。 */
export async function executeMapDataNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
  ctx: { lm?: { complete: (req: { model: string; messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>; temperature?: number; maxTokens?: number; signal?: AbortSignal }) => Promise<{ content: string }> }; signal?: AbortSignal } & MapDataRelationContext,
): Promise<{ layers: MapLayerSpec[]; center: [number, number]; zoom: number }> {
  const input = inputs.input ?? node.params.prompt;

  // 已经是 GeoJSON 时不再调用模型，便于文件/地图数据节点串联。
  const direct = typeof input === 'string' ? parseGeoJsonText(input) : null;
  if (direct) {
    const view = deriveGeoJsonView(direct.value);
    return {
      layers: [geoJsonLayerFromParsed(direct, node.id, 'GeoJSON 行政区划')],
      ...view,
    };
  }
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const raw = JSON.stringify(input);
    const parsed = parseGeoJsonText(raw);
    if (parsed) {
      return { layers: [geoJsonLayerFromParsed(parsed, node.id)], ...deriveGeoJsonView(parsed.value) };
    }
  }

  const prompt = typeof input === 'string' ? input.trim() : '';
  if (!prompt) {
    throw new Error(`地图数据节点「${node.title}」缺少自然语言需求。请连接文本节点，或在参数中填写 prompt。`);
  }
  if (!ctx.lm) {
    throw new Error(`地图数据节点「${node.title}」需要调用模型生成 GeoJSON，但当前没有可用的模型。请先配置并启用模型。`);
  }

  const resolution = await ctx.lm.complete({
    model: '',
    messages: [{ role: 'system', content: `${MAP_DATA_RESOLVER_PROMPT}\n\n连线关系上下文：${describeMapDataRelation(ctx)}` }, { role: 'user', content: prompt }],
    temperature: 0,
    maxTokens: 1200,
    signal: ctx.signal,
  });
  let resolutionValue: Record<string, unknown> | null = null;
  resolutionValue = parseFirstJsonObject(resolution.content);

  const inferredPlaceName = inferAdministrativePlaceName(prompt);
  const inferredScope = inferAdministrativeScope(prompt);
  const resolverRefusedBoundary = /无法.*边界|可靠.*边界|不能.*行政区|拒绝.*边界/u.test(resolution.content);
  const shouldUseAdministrativeSource = resolutionValue?.kind === 'administrative-boundary'
    || (Boolean(inferredPlaceName)
      && (resolutionValue?.kind === 'generate-geojson'
        || typeof resolutionValue?.error === 'string'
        || resolverRefusedBoundary));
  if (shouldUseAdministrativeSource) {
    const explicitAdcode = String(resolutionValue?.adcode ?? '').match(/^\d{6}$/)?.[0];
    const placeName = typeof resolutionValue?.placeName === 'string' ? resolutionValue.placeName.trim() : inferredPlaceName;
    const adcode = explicitAdcode ?? (placeName ? await findAdministrativeAdcode(placeName, ctx.signal) : null);
    const scope = resolutionValue?.scope === 'self' || (!resolutionValue?.scope && inferredScope === 'self') ? '' : '_full';
    if (!adcode) throw new Error(`地图数据节点「${node.title}」无法在行政区划数据源中找到「${placeName || '用户需求中的地点'}」，请补充更完整的地点名称和行政区层级。`);
    let value: Record<string, unknown>;
    try {
      value = await fetchAdministrativeBoundary(adcode, scope, ctx.signal);
    } catch (error) {
      const detail = error instanceof Error ? error.message : '未知网络错误';
      const status = detail.match(/HTTP (\d+)/)?.[1];
      throw new Error(status
        ? `地图数据节点「${node.title}」获取行政区边界失败（HTTP ${status}）。`
        : `地图数据节点「${node.title}」获取行政区边界失败：${detail}。`);
    }
    if (!validateGeoJson(value)) throw new Error(`地图数据节点「${node.title}」获取到的行政区数据不完整，未包含有效边界坐标。`);
    const text = JSON.stringify(value);
    const parsed = { text, value, featureCount: value.type === 'FeatureCollection' ? (value.features as unknown[]).length : 1 };
    return { layers: [geoJsonLayerFromParsed(parsed, node.id, '行政区划边界')], ...deriveGeoJsonView(value) };
  }

  let response = resolution;
  let parsed: ReturnType<typeof parseGeoJsonText> = null;
  const resolutionGeoJson = parseGeoJsonText(resolution.content);
  if (resolutionGeoJson) {
    // 兼容没有执行分类指令、直接返回 GeoJSON 的模型。
    parsed = resolutionGeoJson;
  } else {
    response = await ctx.lm.complete({
    model: '',
    messages: [{ role: 'system', content: `${buildGeoJsonPrompt(prompt)}\n\n连线关系上下文：${describeMapDataRelation(ctx)}` }, { role: 'user', content: prompt }],
    temperature: 0,
    maxTokens: 32000,
    signal: ctx.signal,
    });
    parsed = null;
  }
  if (!parsed) {
    try {
      parsed = parseGeoJsonText(response.content);
    } catch (error) {
      throw error;
    }
  }
  // 首次响应可能被截断或混入非 JSON 文本，给模型一次严格纠错机会。
  if (!parsed) {
    response = await ctx.lm.complete({
      model: '',
      messages: [
        { role: 'system', content: `${buildGeoJsonPrompt(prompt)}\n\n连线关系上下文：${describeMapDataRelation(ctx)}` },
        { role: 'user', content: prompt },
        { role: 'assistant', content: response.content },
        { role: 'user', content: '上一次响应无法解析为完整 GeoJSON。请重新输出完整 FeatureCollection，只输出 JSON，不要解释；不要截断，不要使用省略号。' },
      ],
      temperature: 0,
      maxTokens: 32000,
      signal: ctx.signal,
    });
    parsed = parseGeoJsonText(response.content);
  }
  if (!parsed) {
    const sample = response.content.replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new Error(`地图数据节点「${node.title}」未返回合法 GeoJSON。模型响应摘要：${sample || '空响应'}。请检查模型是否输出完整 FeatureCollection，以及 geometry 是否包含完整边界坐标。`);
  }
  if (!validateGeoJson(parsed.value)) {
    throw new Error(`地图数据节点「${node.title}」未返回包含有效 geometry 坐标的 GeoJSON。请提供完整空间数据或更明确的地图需求。`);
  }
  const view = deriveGeoJsonView(parsed.value);
  return {
    layers: [geoJsonLayerFromParsed(parsed, node.id)],
    ...view,
  };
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

  // 地图数据节点输出的图层可以继续传给地图视图；文本/AI 节点若返回标准
  // GeoJSON，也直接封装成矢量图层。普通自然语言不会被误当成地图数据。
  const upstream = inputs.input;
  const upstreamRecord = upstream && typeof upstream === 'object' && !Array.isArray(upstream)
    ? upstream as Record<string, unknown>
    : null;
  const upstreamCenter = Array.isArray(upstreamRecord?.center)
    && upstreamRecord.center.length >= 2
    && Number.isFinite(Number(upstreamRecord.center[0]))
    && Number.isFinite(Number(upstreamRecord.center[1]))
    ? [Number(upstreamRecord.center[0]), Number(upstreamRecord.center[1])] as [number, number]
    : null;
  const upstreamZoom = typeof upstreamRecord?.zoom === 'number' && Number.isFinite(upstreamRecord.zoom)
    ? upstreamRecord.zoom
    : null;
  const upstreamLayers = upstream && typeof upstream === 'object' && !Array.isArray(upstream)
    && Array.isArray((upstream as Record<string, unknown>).layers)
    ? (upstream as Record<string, unknown>).layers as MapLayerSpec[]
    : [];
  const upstreamGeoJson = extractGeoJsonLayer(upstream, node.id);
  const inputLayers = upstreamLayers.length > 0 ? upstreamLayers : upstreamGeoJson ? [upstreamGeoJson] : [];
  const baseLayers = [...paramsLayers];
  for (const layer of inputLayers) {
    if (layer?.id && !baseLayers.some((existing) => existing?.id === layer.id)) baseLayers.push(layer);
  }

  // 上游行数据 → 飞线（非法行在 extractFlowLines 里跳过，不整体抛错）
  const rows = coerceRows(inputs.input);
  const lines = rows ? extractFlowLines(rows) : [];

  if (lines.length === 0) {
    return {
      layers: baseLayers,
      center: upstreamCenter ?? paramCenter ?? FALLBACK_CENTER,
      zoom: upstreamZoom ?? paramZoom ?? FALLBACK_ZOOM,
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
    layers: [...baseLayers.filter((l) => l?.id !== id), flowLayer],
    // 优先级：用户改过的值 > 数据推导 > params 原值（出厂默认） > 兜底
    center: userCenter ?? derived?.center ?? paramCenter ?? FALLBACK_CENTER,
    zoom: userZoom ?? derived?.zoom ?? paramZoom ?? FALLBACK_ZOOM,
  };
}
