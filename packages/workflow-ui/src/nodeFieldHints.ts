/**
 * 节点专属参数提示 —— 纯数据 + 纯函数，可单测。
 *
 * ## 为什么需要
 *
 * 参数面板是**通用 KV 编辑器**：用户能看到 `from` / `to` / `sourceCrs` 这些键，
 * 但不知道该填什么、有什么讲究、哪些值合法。
 *
 * 尤其坐标系：用户填 `sourceCrs: '火星坐标'` 完全合理，
 * 但他不知道这个值必须在某个枚举里 —— 填错只能靠猜。
 *
 * 这里把「这个节点有哪些专有参数、每个参数的合法取值是什么」显式化。
 * 渲染层只负责画，逻辑全在纯函数里，方便单测。
 */
import type { WorkflowNode } from '@tongqu/workflow-core';
import { CRS_LABELS, CRS_SHORT_LABELS, type CrsCode } from '@tongqu/shared';

/** 一个可选参数的说明 */
export interface FieldOption {
  /** 枚举值（写进 params 的值） */
  value: string;
  /** 中文说明 */
  label: string;
}

/** 一个字段的提示信息 */
export interface FieldHint {
  /** params 里的键名 */
  key: string;
  /** 中文标题 */
  title: string;
  /** 说明文字 */
  description: string;
  /** 可选枚举（没有则为自由文本） */
  options?: FieldOption[];
  alwaysShow?: boolean;
}

/** 字段提示（内联编辑器用的形状） */
export interface InlineHints {
  /** 面板顶部的一段总说明 */
  summary?: string;
  /** 字段列表 */
  fields: Array<{
    key: string;
    title: string;
    description: string;
    options?: FieldOption[];
    alwaysShow?: boolean;
  }>;
  /**
   * 是否允许「添加参数」。默认 `true`。
   *
   * convert 节点设 `false` —— 它的参数就两个坐标系，
   * 多出来的「添加参数」按钮只会让人以为还有别的东西要填。
   */
  allowAddParam?: boolean;
  /**
   * 额外要隐藏的键。
   *
   * 存量数据里 convert 节点还留着 `from` / `to` / `lonFields` / `latFields` /
   * `valueFields`（旧版要求用户声明格式和坐标列）。执行器已经不读它们了，
   * 但如果面板照旧显示，用户会以为改了有用 —— 必须藏起来。
   *
   * 不放进全局 `HIDDEN_KEYS`：那些键对别的节点可能有意义。
   */
  hiddenKeys?: readonly string[];
}

/** 某个节点类型的专属提示 */
export interface NodeFieldHints {
  /** 面板顶部的一段总说明 */
  summary?: string;
  /** 字段列表 */
  fields: FieldHint[];
  /** 是否允许「添加参数」（默认 true） */
  allowAddParam?: boolean;
  /** 额外要隐藏的键 */
  hiddenKeys?: readonly string[];
}

const CRS_OPTIONS: FieldOption[] = [
  { value: 'wgs84', label: CRS_LABELS.wgs84 },
  { value: 'gcj02', label: CRS_LABELS.gcj02 },
];

/**
 * 格式转换节点的提示 —— **只有坐标系**。
 *
 * ## 为什么只留两个字段
 *
 * 用户明确要求：「格式转换这里，只需要源坐标系和目标坐标系就可以了」。
 *
 * 格式（CSV / JSON / GeoJSON / markdown 表格 / 混在文字里的表格）执行器
 * 自己识别，经纬度列按列名自动配对 —— 这些都不需要用户声明。
 * **坐标系是唯一无法从数据推断的信息**（WGS84 和 GCJ-02 数值长得一样），
 * 所以只剩它需要用户表态。
 */
const CONVERT_HINTS: NodeFieldHints = {
  summary:
    '数据格式自动识别（CSV / JSON / GeoJSON / 表格，混在文字里也能提取）。' +
    '这里只需声明坐标系：业务数据（GPS 采集）通常是 WGS84，高德底图是 GCJ-02，' +
    '两者在中国境内相差约 600 米，声明清楚系统会自动对齐。',
  fields: [
    {
      key: 'sourceCrs',
      title: '源坐标系',
      description: '输入数据里的坐标是什么坐标系。GPS 设备采集的原始坐标是 WGS84。',
      options: CRS_OPTIONS,
    },
    {
      key: 'targetCrs',
      title: '目标坐标系',
      description:
        '转换后的坐标要是什么坐标系。留空表示与源坐标系相同（不做偏移）。' +
        '地图节点会自动把数据对齐到底图坐标系。',
      options: CRS_OPTIONS,
    },
  ],
  // 参数就两个，不需要「添加参数」
  allowAddParam: false,
  // 旧版要求声明格式和坐标列，执行器已不读，面板也不再显示
  hiddenKeys: ['from', 'to', 'lonFields', 'latFields', 'valueFields'],
};

/**
 * 地图节点的坐标格式契约说明。
 */
const MAP_HINTS: NodeFieldHints = {
  summary:
    '地图节点会自动从上游数据派生飞线图层（数据含经纬度和流量时）。' +
    '样式参数（线宽、颜色、弧度、标签）直接写在参数里即可生效。',
  fields: [
    {
      key: 'sourceCrs',
      title: '数据坐标系',
      description:
        '上游数据的坐标系。GPS 采集的数据是 WGS84；' +
        '高德底图是 GCJ-02，系统会自动转换（差约 600 米）。',
      options: CRS_OPTIONS,
    },
    {
      key: 'autoFit',
      title: '自动对焦',
      description:
        '开启（默认）时地图自动对准数据范围；关闭后完全由 center / zoom 决定。',
      options: [
        { value: 'true', label: '开启（自动对准数据）' },
        { value: 'false', label: '关闭（手动指定视野）' },
      ],
    },
    {
      key: 'color',
      title: '飞线颜色',
      description:
        '固定颜色（覆盖流量渐变）。可用 #rrggbb、rgb() 或中文颜色名（红/蓝/绿/黄/紫…）。' +
        '留空则按流量从 lowColor 渐变到 highColor。',
    },
    {
      key: 'maxWidth',
      title: '最大线宽',
      description: '最高流量对应线的宽度（px，0.5~40）。',
    },
    {
      key: 'minWidth',
      title: '最小线宽',
      description: '最低流量对应线的宽度（px，0.5~40）。',
    },
    {
      key: 'lineWidth',
      title: '统一线宽',
      description: '所有线一样宽（px）。填了它就忽略流量映射。',
    },
    {
      key: 'curvature',
      title: '弧度',
      description: '飞线弯曲程度，0~1。0 是直线，默认 0.22。',
    },
    {
      key: 'showLabels',
      title: '显示城市名',
      description: '是否在终点标注城市名。',
      options: [
        { value: 'true', label: '显示' },
        { value: 'false', label: '不显示' },
      ],
    },
    {
      key: 'showDots',
      title: '显示终点圆点',
      description: '是否用圆点标记飞线终点。',
      options: [
        { value: 'true', label: '显示' },
        { value: 'false', label: '不显示' },
      ],
    },
  ],
};

const MAP_DATA_HINTS: NodeFieldHints = {
  summary:
    '输入自然语言即可生成 GeoJSON。系统会自动补全输出格式、几何类型、坐标顺序和地图渲染约束；行政区名称、层级和范围以用户需求为准。',
  fields: [
    {
      key: 'prompt',
      title: '地图需求',
      description:
        '填写地点、行政区层级或空间对象，例如“显示某城市下一级行政区边界”。系统不会预设城市、区划名称或行政层级，模型必须按你的描述返回标准 GeoJSON。',
      alwaysShow: true,
    },
  ],
  allowAddParam: false,
};

/** 各节点类型的专属提示表 */
const NODE_HINTS: Partial<Record<WorkflowNode['type'], NodeFieldHints>> = {
  convert: CONVERT_HINTS,
  map: MAP_HINTS,
  'map-data': MAP_DATA_HINTS,
};

/**
 * 取某节点的专属提示。
 *
 * 没有专属提示的节点返回 null（面板不显示这一块）。
 */
export function getNodeFieldHints(
  nodeType: WorkflowNode['type'],
): InlineHints | null {
  return NODE_HINTS[nodeType] ?? null;
}

/**
 * 取某字段的当前值（按提示里的枚举格式化成字符串）。
 *
 * 参数面板用字符串展示，但 params 里存的是原始类型
 * （boolean / number / string），这里统一成字符串给下拉框用。
 */
export function getFieldValue(
  params: Record<string, unknown>,
  key: string,
): string {
  const v = params[key];
  if (v === undefined || v === null) return '';
  return String(v);
}

/**
 * 当前坐标系是否与底图冲突（会提示用户）。
 *
 * 高德底图是 GCJ-02 —— 数据是 WGS84 时会偏移约 600 米。
 * 这个提示让用户知道「数字对不上」不是 bug。
 */
export function getCrsWarning(
  params: Record<string, unknown>,
  baseSource: 'osm' | 'gaode' = 'gaode',
): string | null {
  const raw = params['sourceCrs'];
  if (raw === undefined || raw === null) return null;
  const sourceCrs = raw as CrsCode;
  if (typeof sourceCrs !== 'string') return null;
  if (!sourceCrs.startsWith('gcj') && !sourceCrs.startsWith('wgs')) return null;

  const isGcj = sourceCrs.toLowerCase().includes('gcj');
  const baseIsGcj = baseSource === 'gaode';

  if (isGcj && !baseIsGcj) {
    return '当前底图是 OSM（WGS84），但数据是 GCJ-02 坐标，系统会自动反算回 WGS84。';
  }
  if (!isGcj && baseIsGcj) {
    return '当前底图是高德（GCJ-02），数据是 WGS84 坐标，系统会自动转换 —— ' +
      '两者在中国境内相差约 600 米。';
  }
  return null;
}

/** 坐标系简称（紧凑展示） */
export { CRS_SHORT_LABELS };
