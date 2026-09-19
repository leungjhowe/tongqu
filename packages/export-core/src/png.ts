/**
 * 工作流 PNG 导出。
 *
 * - 支持传入已有的 data URL（如 ThumbnailGenerator 生成）；
 * - 也可由调用方在 React 组件中用 renderThumbnailToDataUrl 生成后传入。
 */

import type { ExportResult } from './types';
import { timestampForFile, dataUrlToBlob } from './utils';
import { writeFileWithFallback } from './tauri';

/** 导出 PNG data URL 为文件。 */
export async function exportWorkflowPng(
  pngDataUrl: string,
  fileName?: string,
): Promise<ExportResult> {
  if (!pngDataUrl || !pngDataUrl.startsWith('data:')) {
    return { success: false, error: '无效的 PNG data URL' };
  }
  const safeName = sanitizeFileName(fileName || 'workflow');
  const fullName = `${safeName}_${timestampForFile()}.png`;

  const blob = dataUrlToBlob(pngDataUrl);
  return writeFileWithFallback(
    new Uint8Array(await blob.arrayBuffer()),
    fullName,
    [
      { name: 'PNG', extensions: ['png'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  );
}

/** 清理文件名中的非法字符。 */
function sanitizeFileName(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');
  return cleaned.length > 0 ? cleaned : 'workflow';
}
