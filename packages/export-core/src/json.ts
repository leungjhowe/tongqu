/**
 * 工作流 JSON 导出。
 */

import type { WorkflowGraph, ExportResult, WorkflowExportJson } from './types';
import { timestampForFile } from './utils';
import { writeFileWithFallback } from './tauri';

/** JSON 导出文件的版本号。 */
const EXPORT_VERSION = '1.0' as const;

/** 构造带元数据的导出对象。 */
export function buildExportObject(
  graph: WorkflowGraph,
): WorkflowExportJson {
  return {
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    graph,
  };
}

/** 导出工作流为 JSON 文件。 */
export async function exportWorkflowJson(
  graph: WorkflowGraph,
  fileName?: string,
): Promise<ExportResult> {
  const safeName = sanitizeFileName(fileName || graph.name || 'workflow');
  const fullName = `${safeName}_${timestampForFile()}.json`;

  const payload = buildExportObject(graph);
  // 格式化输出（2 空格），便于阅读与 diff
  const jsonText = JSON.stringify(payload, null, 2);

  return writeFileWithFallback(jsonText, fullName, [
    { name: 'JSON', extensions: ['json'] },
    { name: 'All Files', extensions: ['*'] },
  ]);
}

/** 清理文件名中的非法字符（\/:*?"<>|）。 */
function sanitizeFileName(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');
  return cleaned.length > 0 ? cleaned : 'workflow';
}
