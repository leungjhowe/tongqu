import type { WorkflowNode } from '@tongqu/workflow-core';

/**
 * GenericNode 的图标 / 配色 / 标签表。
 *
 * key 是 **NodeType**（'sensor' / 'filter' / 'chart' …），不是节点标题。
 * 单独抽成无 React 依赖的模块，便于单测直接校验查表结果。
 */
const GENERIC_ICONS: Record<string, { icon: string; color: string; label: string }> = {
  sensor: { icon: '📡', color: '#ef4444', label: '传感器' },
  template: { icon: '📋', color: '#64748b', label: '模板' },
  filter: { icon: '🔍', color: '#ec4899', label: '过滤' },
  aggregate: { icon: '📊', color: '#ec4899', label: '聚合' },
  spatial: { icon: '🗺️', color: '#059669', label: '空间运算' },
  convert: { icon: '🔄', color: '#14b8a6', label: '格式转换' },
  statistics: { icon: '📈', color: '#f97316', label: '统计' },
  merge: { icon: '🔗', color: '#8b5cf6', label: '合并' },
  'image-ai': { icon: '👁️', color: '#f59e0b', label: '图像识别' },
  'spatial-ai': { icon: '🧠', color: '#059669', label: '空间分析AI' },
  predict: { icon: '🔮', color: '#7c3aed', label: '预测模型' },
  'export-file': { icon: '💾', color: '#22c55e', label: '文件导出' },
  'export-ppt': { icon: '📑', color: '#22c55e', label: 'PPT导出' },
  'export-json': { icon: '📤', color: '#22c55e', label: 'JSON导出' },
  report: { icon: '📄', color: '#22c55e', label: '报告生成' },
  chart: { icon: '📉', color: '#8b5cf6', label: '图表' },
  table: { icon: '📋', color: '#6366f1', label: '表格' },
  '3d-viewer': { icon: '🌍', color: '#10b981', label: '3D视图' },
};

/** 未知类型的兜底外观 */
export const GENERIC_ICON_FALLBACK = {
  icon: '⚙️',
  color: '#64748b',
  label: '节点',
} as const;

export interface GenericNodeMeta {
  icon: string;
  color: string;
  label: string;
}

/**
 * 按节点 **type** 查 GenericNode 的图标 / 配色 / 标签。
 *
 * 必须用 type 而非 title：title 是用户可改的中文标题（如"传感器"），
 * 而 GENERIC_ICONS 的 key 是 NodeType（'sensor'）。历史实现误用 title 查表，
 * 导致所有 GenericNode 永远落到 ⚙️ 兜底，彩色 emoji 一个都显示不出来。
 */
export function getGenericNodeMeta(
  type: WorkflowNode['type'] | undefined,
): GenericNodeMeta {
  if (!type) return GENERIC_ICON_FALLBACK;
  return GENERIC_ICONS[type] ?? GENERIC_ICON_FALLBACK;
}

/** 所有已配置图标的 NodeType（供测试与文档使用） */
export const GENERIC_ICON_TYPES = Object.keys(GENERIC_ICONS);
