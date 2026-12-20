import type { ID } from '@tongqu/shared/types';
import type { CrsCode } from '@tongqu/shared';
import type { FlowLine } from './arc';

export type LayerKind = 'heatmap' | 'flow' | 'choropleth' | 'base' | 'line';

export interface MapLayerSpec {
  id: ID;
  kind: LayerKind;
  name: string;
  visible: boolean;
  source: 'csv' | 'geojson' | 'wms' | 'wfs' | 'inline';
  options?: Record<string, unknown>;
}

/**
 * 飞线图层的 `options` 形状。
 *
 * 样式字段全部可选 —— 缺省时走 `flowStyle.ts` 的默认值，
 * 用户在节点参数面板里填的宽松参数（支持中英文别名）由
 * `resolveFlowStyle` 归一化。
 */
export interface FlowLayerOptions {
  /** 飞线数据（由 `extractFlowLines` 从上游行数组提取） */
  lines: FlowLine[];
  /** 固定线色（设置后覆盖流量渐变） */
  color?: string;
  /** 低流量端颜色 */
  lowColor?: string;
  /** 高流量端颜色 */
  highColor?: string;
  /** 最小线宽（px） */
  minWidth?: number;
  /** 最大线宽（px） */
  maxWidth?: number;
  /** 弧线弯曲系数 0~1（0 = 直线） */
  curvature?: number;
  /** 弧线采样段数 */
  segments?: number;
  /** 是否显示终点城市名 */
  showLabels?: boolean;
  /** 标签字号（px） */
  labelSize?: number;
  /** 是否显示终点圆点 */
  showDots?: boolean;
  /** 弧线不透明度 0~1 */
  opacity?: number;
  /** 是否显示白色描边 */
  outline?: boolean;
  /** 节点 params 透传下来的样式（优先级低于 options 顶层同名字段） */
  style?: Record<string, unknown>;
  /**
   * 飞线数据的坐标系（默认 `wgs84`）。
   *
   * 地图底图决定目标坐标系（高德 → GCJ-02，OSM → WGS84），
   * 两者不一致时 gis-core 会自动转换 —— 业务数据（GPS 采集）通常是 WGS84，
   * 直接画到高德底图上会偏约 600 米。
   */
  sourceCrs?: CrsCode;
}

export interface MapCapabilities {
  addLayer(spec: MapLayerSpec): void;
  removeLayer(id: ID): void;
  updateLayer(id: ID, patch: Partial<MapLayerSpec>): void;
  setVisibility(id: ID, visible: boolean): void;
  getLayers(): readonly MapLayerSpec[];
}