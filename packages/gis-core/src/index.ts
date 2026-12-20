export * from './types';
export {
  createMap,
  DEFAULT_CENTER,
  DEFAULT_ZOOM,
  fromLonLat,
  toLonLat,
} from './map';
export type { ManagedMap, CreateMapOptions } from './map';
// 飞线弧线几何 + 流量映射（纯函数，无 OpenLayers 依赖，可直接单测）
export {
  buildArcCoords,
  flowToWidth,
  flowColor,
  flowRange,
  normalizeFlowLines,
  DEFAULT_ARC_SEGMENTS,
  ARC_CURVATURE,
  MIN_FLOW_WIDTH,
  MAX_FLOW_WIDTH,
  FLOW_COLOR_LOW,
  FLOW_COLOR_HIGH,
} from './arc';
export type { FlowLine, LonLat } from './arc';
// 飞线样式解析（宽松 params → 规范样式，非法值静默回落默认）
export {
  resolveFlowStyle,
  withAlpha,
  DEFAULT_FLOW_STYLE,
  WIDTH_BOUNDS,
  CURVATURE_BOUNDS,
  SEGMENTS_BOUNDS,
  LABEL_SIZE_BOUNDS,
} from './flowStyle';
export type { FlowStyle } from './flowStyle';
