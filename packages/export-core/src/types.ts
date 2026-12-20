import type { WorkflowGraph } from '@tongqu/workflow-core';

// 重新导出 WorkflowGraph，方便外部从 export-core 统一引入
export type { WorkflowGraph } from '@tongqu/workflow-core';

/** 导出格式。 */
export type ExportFormat = 'json' | 'png' | 'pdf' | 'ppt' | 'both';

/** 导出选项。 */
export interface ExportOptions {
  graph: WorkflowGraph;
  format: ExportFormat;
  /** 文件名前缀（不含扩展名），默认取 graph.name 或 'workflow'。 */
  fileName?: string;
  /** 已有的 PNG data URL（png / both 格式可选传入）。如不传则内部生成。 */
  pngDataUrl?: string;
  /** 已运行节点的结果，用于生成成果型演示文稿。 */
  nodeOutputs?: Record<string, unknown>;
  /** PPT 标题页标题。 */
  title?: string;
}

/** 导出结果。 */
export interface ExportResult {
  success: boolean;
  /** 导出的文件路径（Tauri 桌面端）或文件名（web 下载）。 */
  filePath?: string;
  error?: string;
}

/** JSON 导出文件的顶层结构（含元数据）。 */
export interface WorkflowExportJson {
  version: '1.0';
  exportedAt: string;
  graph: WorkflowGraph;
}
