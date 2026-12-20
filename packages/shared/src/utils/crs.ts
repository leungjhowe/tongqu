/**
 * 坐标系转换 —— 纯函数，无依赖，可脱离地图直接单测。
 *
 * ## 为什么需要这个模块
 *
 * 地图节点的底图有两个来源，它们的坐标系**不一样**：
 *
 * | 底图 | 瓦片坐标系 | 说明 |
 * |---|---|---|
 * | 高德（`gaode`，本项目默认） | **GCJ-02**（火星坐标） | 国测局加密，中国大陆 |
 * | OSM（`osm`） | **WGS84** | 国际标准，未加密 |
 *
 * 而业务数据（交通 GPS、车辆 OD、桩号里程）几乎全是 **WGS84** —— 采集设备用 GPS 原始坐标。
 *
 * 两套坐标系在广州一带相差约 **600 米**。直接画会看到「点在路上，但差了几百米」，
 * 高速路口这种精度要求下就是错的。
 *
 * ## 契约
 *
 * - **数据侧**：节点参数显式声明 `sourceCrs`，默认 `wgs84`
 * - **地图侧**：底图决定 `targetCrs`，高德 → `gcj02`，OSM → `wgs84`
 * - 转换只在 `sourceCrs !== targetCrs` 时发生，`wgs84 → wgs84` 是恒等（零成本）
 *
 * ## 为什么不放 gis-core
 *
 * 坐标转换是**数据语义**，不属于渲染。gis-core 只管把给定的经纬度画出来；
 * workflow-core 负责把业务数据翻译成 gis-core 的输入；
 * 但 WGS84→GCJ02 的数学定义两边都要用，所以放最底层的 shared。
 */

/** 支持的坐标系 */
export type CrsCode = 'wgs84' | 'gcj02';

/** 各坐标系的展示名（UI 用） */
export const CRS_LABELS: Record<CrsCode, string> = {
  wgs84: 'WGS84（GPS 原始坐标）',
  gcj02: 'GCJ-02（火星坐标，高德/腾讯底图）',
};

/** 坐标系的简称（紧凑场景用） */
export const CRS_SHORT_LABELS: Record<CrsCode, string> = {
  wgs84: 'WGS84',
  gcj02: 'GCJ-02',
};

/** 默认坐标系 —— 业务数据（GPS 采集）绝大多数是 WGS84 */
export const DEFAULT_CRS: CrsCode = 'wgs84';

/**
 * 宽松解析坐标系标识。
 *
 * 接受：'wgs84' / 'WGS84' / 'wgs-84' / 'epsg:4326' / 'gps' / '4326'
 *       'gcj02' / 'gcj-02' / 'gcj' / 'mars' / '火星' / '高德' / 'amap'
 *
 * 解析不出来返回 null（调用方决定回落策略），**不抛错** ——
 * 用户在参数面板填错一个字段不该让整张地图空白。
 */
export function parseCrs(raw: unknown): CrsCode | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim().toLowerCase().replace(/[\s_]/g, '');
  if (t === '') return null;

  if (
    t === 'wgs84' ||
    t === 'wgs-84' ||
    t === 'epsg:4326' ||
    t === 'epsg4326' ||
    t === '4326' ||
    t === 'gps' ||
    t === 'gps84' ||
    t === '84'
  ) {
    return 'wgs84';
  }

  if (
    t === 'gcj02' ||
    t === 'gcj-02' ||
    t === 'gcj' ||
    t === 'mars' ||
    t === 'marscoord' ||
    t === '火星' ||
    t === '火星坐标' ||
    t === '高德' ||
    t === '高德坐标' ||
    t === '腾讯' ||
    t === 'amap' ||
    t === 'tencent'
  ) {
    return 'gcj02';
  }

  return null;
}

/** 地球长半轴（克拉索夫斯基椭球，与国家大地坐标系一致） */
const AXIS = 6378245.0;
/** 偏心率平方 */
const ECCENTRICITY_SQ = 0.00669342162296594323;
const PI = Math.PI;

/** 计算纬度偏移（标准 GCJ-02 算法） */
function transformLat(x: number, y: number): number {
  let ret =
    -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

/** 计算经度偏移（标准 GCJ-02 算法） */
function transformLon(x: number, y: number): number {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

/**
 * 判断是否在中国境外 —— 境外不做 GCJ-02 偏移。
 *
 * 粗略矩形判定（标准做法）：不在以下范围内就认为在境外。
 * 中国大陆大致范围：经度 73.66°~135.05°，纬度 3.86°~53.55°。
 *
 * 注意这个框**包含**港澳台和部分海域，是有意为之 ——
 * 境外坐标不该被加密。
 */
function outOfChina(lon: number, lat: number): boolean {
  return lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

/**
 * WGS84 → GCJ-02 单点转换。
 *
 * 境外坐标原样返回（不加密）。
 */
export function wgs84ToGcj02(lon: number, lat: number): [number, number] {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return [lon, lat];
  if (outOfChina(lon, lat)) return [lon, lat];

  let dLat = transformLat(lon - 105.0, lat - 35.0);
  let dLon = transformLon(lon - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - ECCENTRICITY_SQ * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((AXIS * (1 - ECCENTRICITY_SQ)) / (magic * sqrtMagic)) * PI);
  dLon = (dLon * 180.0) / ((AXIS / sqrtMagic) * Math.cos(radLat) * PI);
  return [lon + dLon, lat + dLat];
}

/**
 * GCJ-02 → WGS84 反向转换。
 *
 * 用**迭代法**而不是解析逆函数：GCJ-02 的正变换没有闭式逆，
 * 固定点迭代 `lon' = lon - (f(lon') - lon)` 收敛极快（3~4 次即可到毫米级）。
 *
 * 为什么要反向：用户在地图上手工框选出的坐标（高德底图）是 GCJ-02，
 * 存回业务库时要还原成 WGS84。
 */
export function gcj02ToWgs84(lon: number, lat: number): [number, number] {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return [lon, lat];
  if (outOfChina(lon, lat)) return [lon, lat];

  let wgsLon = lon;
  let wgsLat = lat;
  // 迭代 8 次 —— 精度约 1e-9 度（约 0.1 毫米），远超业务需求
  for (let i = 0; i < 8; i++) {
    const [gLon, gLat] = wgs84ToGcj02(wgsLon, wgsLat);
    const dLon = gLon - lon;
    const dLat = gLat - lat;
    wgsLon -= dLon;
    wgsLat -= dLat;
    if (Math.abs(dLon) < 1e-9 && Math.abs(dLat) < 1e-9) break;
  }
  return [wgsLon, wgsLat];
}

/**
 * 按源 → 目标坐标系转换单个点。
 *
 * 同坐标系是**恒等**（直接返回原值，不做任何运算 ——
 * 保证 WGS84→WGS84 路径零精度损失、零性能开销）。
 */
export function transformPoint(
  lon: number,
  lat: number,
  from: CrsCode,
  to: CrsCode,
): [number, number] {
  if (from === to) return [lon, lat];
  if (from === 'wgs84' && to === 'gcj02') return wgs84ToGcj02(lon, lat);
  if (from === 'gcj02' && to === 'wgs84') return gcj02ToWgs84(lon, lat);
  return [lon, lat];
}

/**
 * 按源 → 目标坐标系转换坐标数组。
 *
 * @param coords 坐标数组，形如 `[[lon, lat], ...]`
 * @param from 源坐标系
 * @param to 目标坐标系
 * @returns 新数组；输入不是数组或为空时原样返回
 */
export function transformCoords(
  coords: readonly (readonly number[])[],
  from: CrsCode,
  to: CrsCode,
): Array<[number, number]> {
  if (!Array.isArray(coords) || coords.length === 0) return [];
  if (from === to) return coords.map((c) => [c[0], c[1]] as [number, number]);
  return coords.map((c) => transformPoint(c[0], c[1], from, to));
}

/**
 * 估算两个坐标点在给定坐标系下的地面距离（米）。
 *
 * 用于两件事：
 * 1. 校验坐标系是否配对 —— WGS84 与 GCJ-02 的同一地点差约 600 米，
 *    如果用户配错了底图/数据坐标系，肉眼能看出来
 * 2. 界面上提示「坐标偏移约 XXX 米」
 */
export function estimateOffsetMeters(
  lon: number,
  lat: number,
  from: CrsCode,
  to: CrsCode,
): number {
  if (from === to) return 0;
  const [tLon, tLat] = transformPoint(lon, lat, from, to);
  const mPerDegLat = 110574;
  const mPerDegLon = 111320 * Math.cos((lat * PI) / 180);
  return Math.hypot((tLon - lon) * mPerDegLon, (tLat - lat) * mPerDegLat);
}
