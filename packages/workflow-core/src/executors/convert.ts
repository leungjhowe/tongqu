import type { WorkflowNode } from '../types';
import { parseCrs, transformPoint, DEFAULT_CRS, type CrsCode } from '@tongqu/shared';

/**
 * 格式转换节点 —— 自动识别上游格式 + 声明坐标系。
 *
 * ## 为什么不再有 from / to
 *
 * 原来要求用户声明「源格式 / 目标格式」，还要求声明哪些列是经纬度。
 * 但上游**根本不保证是标准 CSV**：
 *
 * - text 节点里可能是用户口语化输入的一整段话，数据夹在中间
 * - 可能是另一个 AI 生成的文本，带 markdown 代码围栏或 markdown 表格
 * - 可能是 data 节点的产出（已经是行数组）
 * - 也可能是 GeoJSON
 *
 * 让用户先判断「这是什么格式」再填参数，是把识别工作推给了用户。
 * 他只想画个飞线，不该被迫理解 CSV 和 JSON 的区别。
 *
 * 所以这里改成：**格式自动识别，用户只需要声明坐标系** —— 因为坐标系
 * 是唯一无法从数据本身推断的信息（WGS84 和 GCJ-02 的数值长得一样）。
 *
 * ## 节点参数（只有两个）
 *
 * - `sourceCrs`：源数据的坐标系（默认 `wgs84`）
 * - `targetCrs`：目标坐标系（默认 = `sourceCrs`，即不转换）
 *
 * 存量数据里可能还留着 `from` / `to` / `lonFields` / `latFields` / `valueFields`，
 * **这里一个都不读** —— 靠自动识别得到同样的结果。
 *
 * ## 输出
 *
 * 一律是**行数组**（`Record<string, unknown>[]`），下游 `coerceRows` /
 * `extractFlowLines` 吃的就是这个形状。
 *
 * ## 容错原则
 *
 * 完全认不出表格 → 返回 `null`，**不抛错**。
 * 上游是一段纯口语描述时，安静地返回 null 比抛异常有用 ——
 * 节点状态会显示「无产出」，用户能看懂。
 */

/** 数值列自动识别的排除项 —— 这些列即使长得像数字也不转（可能是编号） */
const NON_NUMERIC_HINTS = ['id', 'code', 'name', 'city', '日期', '时间', '编码', '名称'];

/**
 * 经度列名正则 —— 「前缀 + lon/lng/longitude/经度」。
 *
 * 捕获组 1 是**语义前缀**（`from` / `to` / `start` / 空），
 * 靠它把 `from_lon` 和 `from_lat` 配成一对，而不是把所有经度列混成一组。
 */
const LON_KEY_RE = /^(.*?)[_-]?(lon|lng|longitude|经度)$/i;
/** 纬度列名正则 */
const LAT_KEY_RE = /^(.*?)[_-]?(lat|latitude|纬度)$/i;

/** 一行数据 */
type Row = Record<string, unknown>;

/** 判断字符串是否为「纯数字」（允许负号、小数、科学计数） */
function isNumericText(raw: string): boolean {
  const t = raw.trim();
  if (t === '') return false;
  return /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t);
}

/** 列名是否「像编号 / 名称」而非数值（这些列不自动转数字） */
function looksLikeTextColumn(header: string): boolean {
  const lower = header.toLowerCase();
  return NON_NUMERIC_HINTS.some((hint) => lower.includes(hint.toLowerCase()));
}

/** 读坐标系参数（非法值静默回落，不抛错） */
function readCrs(raw: unknown, fallback: CrsCode): CrsCode {
  return parseCrs(raw) ?? fallback;
}

// ─────────────────────────── 表格提取 ───────────────────────────

/** 候选分隔符（按常见程度排序） */
const DELIMITERS = [',', '\t', '|'] as const;

/**
 * 按指定分隔符切分一行，**支持双引号包裹**。
 *
 * 引号内的分隔符不算分隔（`"广州,南站"` 是一个单元格），
 * `""` 是转义的双引号。这是 CSV 的标准行为。
 */
function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === delim && !inQuotes) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/** 去掉 markdown 表格单元格首尾的 `|` */
function trimPipeRow(cells: string[]): string[] {
  let out = cells;
  if (out.length > 0 && out[0].trim() === '') out = out.slice(1);
  if (out.length > 0 && out[out.length - 1].trim() === '') out = out.slice(0, -1);
  return out;
}

/** markdown 表格的分隔线行（`|---|---|` / `| :--- | ---: |`） */
function isMarkdownDivider(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

/** 表格区块 */
interface TableBlock {
  /** 连续行数 —— 越长越可能是真表格 */
  lines: number;
  /** 分隔符数量 —— 同样长时，列多的更像表格 */
  width: number;
  /** 解析出的行（首行 = 表头） */
  rows: string[][];
}

/**
 * 从一段混杂文本里找出表格区块。
 *
 * 策略：按行扫描，对每种分隔符找「连续 ≥2 行、分隔符数量相同」的区块，
 * 取**连续行数最长**的；行数相同取列更多的。
 *
 * 为什么要「连续且数量相同」：口语说明文字里也可能有逗号，
 * 但它们不会连续多行保持相同的逗号数量。表格会。
 */
function findTableBlock(text: string): TableBlock | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');

  let best: TableBlock | null = null;

  for (const delim of DELIMITERS) {
    // 每行按该分隔符切分后的单元格（分隔符数量 = 单元格数 - 1）
    const split = lines.map((l) => {
      const cells = splitLine(l, delim);
      return delim === '|' ? trimPipeRow(cells) : cells;
    });
    const counts = split.map((c) => c.length - 1);

    let start = 0;
    while (start < lines.length) {
      if (counts[start] < 1) {
        start++;
        continue;
      }
      // 向后扩展：单元格数相同才连续
      let end = start;
      while (end + 1 < lines.length && counts[end + 1] === counts[start]) end++;

      const len = end - start + 1;
      if (len >= 2) {
        let rows = split.slice(start, end + 1);
        // markdown 表格：第二行如果是分隔线就丢掉
        if (delim === '|' && rows.length > 2 && isMarkdownDivider(rows[1])) {
          rows = [rows[0], ...rows.slice(2)];
        }
        const candidate: TableBlock = { lines: len, width: counts[start], rows };
        if (
          !best ||
          candidate.lines > best.lines ||
          (candidate.lines === best.lines && candidate.width > best.width)
        ) {
          best = candidate;
        }
      }
      start = end + 1;
    }
  }

  return best;
}

/** 把表格区块（字符串矩阵）变成行数组 */
function blockToRows(block: TableBlock | null): Row[] {
  if (!block) return [];
  const [headerCells, ...dataCells] = block.rows;
  if (!headerCells || dataCells.length === 0) return [];

  const headers = headerCells.map((h) => h.trim().replace(/^"|"$/g, ''));
  return dataCells.map((cells) => {
    const obj: Row = {};
    headers.forEach((h, i) => {
      if (h === '') return;
      obj[h] = (cells[i] ?? '').trim().replace(/^"|"$/g, '');
    });
    return obj;
  });
}

// ─────────────────────────── 输入规整 ───────────────────────────

/** GeoJSON FeatureCollection → 行数组 */
function featureCollectionToRows(input: unknown): Row[] | null {
  const rec = input as { type?: unknown; features?: unknown };
  if (rec.type !== 'FeatureCollection' || !Array.isArray(rec.features)) return null;

  return rec.features
    .map((f) => {
      if (f === null || typeof f !== 'object') return null;
      const feat = f as { geometry?: { coordinates?: unknown }; properties?: unknown };
      const coords = feat.geometry?.coordinates;
      const props =
        feat.properties && typeof feat.properties === 'object' && !Array.isArray(feat.properties)
          ? (feat.properties as Row)
          : {};
      if (Array.isArray(coords) && coords.length >= 2) {
        return { ...props, lon: coords[0], lat: coords[1] };
      }
      return { ...props };
    })
    .filter((r): r is Row => r !== null);
}

/**
 * 剥掉 markdown 代码围栏，返回**围栏内的正文**。
 *
 * 其他 AI 生成的文本常把数据包在 ```csv … ``` 里，而且围栏前后可能还有
 * 口语说明文字（"数据如下：" / "希望对你有帮助"）。
 *
 * 所以要**在全文里找围栏**，不是只判断开头：
 * - 有成对围栏 → 取第一对之间的内容（多段围栏取第一段）
 * - 只有开头围栏没闭合 → 取其后全部
 * - 完全没有围栏 → 原样返回
 */
function stripCodeFence(raw: string): string {
  const t = raw.trim();
  const openRe = /```[a-zA-Z0-9_+-]*[ \t]*\r?\n/;
  const m = openRe.exec(t);
  if (!m) return t;

  const after = t.slice(m.index + m[0].length);
  const closeIdx = after.indexOf('```');
  return (closeIdx >= 0 ? after.slice(0, closeIdx) : after).trim();
}

/**
 * 把任意上游输入规整成行数组。
 *
 * 依次尝试：数组 → 对象（拆 data/rows/result/GeoJSON）→ 字符串
 * （剥代码围栏 → JSON → 混杂文本里提取表格）。全部失败返回 null。
 */
function normalizeToRows(input: unknown): Row[] | null {
  if (input === null || input === undefined) return null;

  // 1) 数组 —— 上游已是行数组
  if (Array.isArray(input)) {
    const rows = input.filter(
      (r): r is Row => r !== null && typeof r === 'object' && !Array.isArray(r),
    );
    return rows.length > 0 ? rows : null;
  }

  // 2) 对象 —— GeoJSON / 包装一层
  if (typeof input === 'object') {
    const fc = featureCollectionToRows(input);
    if (fc) return fc.length > 0 ? fc : null;

    const rec = input as Record<string, unknown>;
    for (const key of ['data', 'rows', 'result'] as const) {
      if (key in rec) {
        const inner = normalizeToRows(rec[key]);
        if (inner) return inner;
      }
    }
    // 单个对象 → 当作单行
    return [rec];
  }

  // 3) 字符串
  if (typeof input === 'string') {
    const full = input.trim();
    if (full === '') return null;

    // 先试整段是不是 JSON（上游直接给了 JSON 字符串）
    if (full.startsWith('[') || full.startsWith('{')) {
      const rows = tryParseJson(full);
      if (rows) return rows;
    }

    // 再试代码围栏里的内容（围栏前后常有口语说明文字）
    const fenced = stripCodeFence(full);
    if (fenced !== full) {
      if (fenced.startsWith('[') || fenced.startsWith('{')) {
        const rows = tryParseJson(fenced);
        if (rows) return rows;
      }
      const rows = blockToRows(findTableBlock(fenced));
      if (rows.length > 0) return rows;
    }

    // 最后在全文里找表格区块
    const block = findTableBlock(full);
    if (!block) return null;
    const rows = blockToRows(block);
    return rows.length > 0 ? rows : null;
  }

  return null;
}

/** 尝试把一段文本当 JSON 解析成行数组；失败返回 null（不抛错） */
function tryParseJson(text: string): Row[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return normalizeToRows(parsed);
  } catch {
    return null;
  }
}

// ─────────────────────────── 数值化 + CRS ───────────────────────────

/** 坐标值是否合法（有限数且在经度范围内） */
function isValidCoord(v: unknown): v is number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  return v >= -180 && v <= 180;
}

/** 纬度范围比经度窄，单独判 */
function isValidLat(v: number): boolean {
  return v >= -90 && v <= 90;
}

/**
 * 数值化 + 坐标转换。
 *
 * 1. 所有「看起来是数字」的单元格转 number（排除列名含 id/name/city 等的列）
 * 2. 按语义前缀配对经纬度列（`from_lon` ↔ `from_lat`），逐对做 CRS 转换
 */
function typeAndTransform(
  rows: Row[],
  sourceCrs: CrsCode,
  targetCrs: CrsCode,
): Row[] {
  // 收集所有出现过的列名
  const headers = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) headers.add(k);

  // 坐标列按前缀配对：前缀 → { lon?, lat? }
  const groups = new Map<string, { lon?: string; lat?: string }>();
  for (const h of headers) {
    const lonMatch = LON_KEY_RE.exec(h);
    if (lonMatch) {
      const g = groups.get(lonMatch[1].toLowerCase()) ?? {};
      g.lon = h;
      groups.set(lonMatch[1].toLowerCase(), g);
      continue;
    }
    const latMatch = LAT_KEY_RE.exec(h);
    if (latMatch) {
      const g = groups.get(latMatch[1].toLowerCase()) ?? {};
      g.lat = h;
      groups.set(latMatch[1].toLowerCase(), g);
    }
  }
  /** 真正能配成对的坐标列组 */
  const coordPairs = [...groups.values()].filter(
    (g): g is { lon: string; lat: string } => !!g.lon && !!g.lat,
  );
  const coordKeys = new Set<string>(coordPairs.flatMap((p) => [p.lon, p.lat]));

  const needTransform = sourceCrs !== targetCrs;

  return rows.map((row) => {
    const out: Row = { ...row };

    // 1) 数值化
    for (const [k, v] of Object.entries(out)) {
      if (typeof v !== 'string') continue;
      const t = v.trim();
      if (t === '') continue; // 空串保持空串，不转 0
      // 坐标列必须转数字（否则无法做 CRS 转换）；其余列按列名排除规则
      if (!coordKeys.has(k) && looksLikeTextColumn(k)) continue;
      if (!isNumericText(t)) continue;
      out[k] = Number(t);
    }

    // 2) CRS 转换 —— 同坐标系时完全不动（零运算、零精度损失）
    if (needTransform) {
      for (const { lon: lonKey, lat: latKey } of coordPairs) {
        const lon = out[lonKey];
        const lat = out[latKey];
        if (!isValidCoord(lon) || !isValidCoord(lat) || !isValidLat(lat)) continue;
        const [tLon, tLat] = transformPoint(lon, lat, sourceCrs, targetCrs);
        out[lonKey] = tLon;
        out[latKey] = tLat;
      }
    }

    return out;
  });
}

// ─────────────────────────── 入口 ───────────────────────────

/** 格式转换节点 */
export async function executeConvertNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const input = inputs.input;
  if (input === undefined || input === null || input === '') return null;

  const rows = normalizeToRows(input);
  if (!rows) return null;

  const sourceCrs = readCrs(node.params.sourceCrs, DEFAULT_CRS);
  const targetCrs = readCrs(node.params.targetCrs, sourceCrs);

  return typeAndTransform(rows, sourceCrs, targetCrs);
}
