export { executeDataNode } from './data';
export { executeTransformNode } from './transform';
export { executeOutputNode } from './output';
export { executeImageNode } from './image';
export { executeFileNode } from './file';
export { executeMapNode, executeMapDataNode } from './map';
// 飞线数据解析（纯函数：上游行数据 → 飞线 + 视野）
export { extractFlowLines, coerceRows, computeFlowView } from './flowLines';
export type { FlowLineData, LonLat } from './flowLines';
export { executeConvertNode } from './convert';
export { executeFilterNode } from './filter';
export { executeAggregateNode } from './aggregate';
export { executeExportFileNode } from './export-file';
// 新增 — 补全 27 个 NodeType 的执行器
export { executeTextNode } from './text';
export { executeSensorNode } from './sensor';
export { executeTemplateNode } from './template';
export { executeMergeNode } from './merge';
export { executeStatisticsNode } from './statistics';
export { executeSpatialNode } from './spatial';
export { executeReportNode } from './report';
// AI 节点（text-gen 真接 LLM，其他 graceful 失败）
export { executeTextGenNode } from './text-gen';
export { executeImageAiNode } from './image-ai';
export { executeSpatialAiNode } from './spatial-ai';
export { parseQuery as parseSpatialAiQuery } from './spatial-ai';
export type { SpatialAiQuery, SpatialAiOp } from './spatial-ai';
export { executePredictNode } from './predict';
// 视图节点（chart / table / 3d-viewer）
export { executeViewNode } from './view';
// PPT 导出
export { executeExportPptNode } from './export-ppt';
