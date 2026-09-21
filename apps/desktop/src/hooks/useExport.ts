import { useCallback } from 'react';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import {
  exportWorkflowJson,
  exportWorkflowPng,
  exportWorkflowPdf,
  exportWorkflowPpt,
  type ExportFormat,
} from '@tongqu/export-core';
import { renderThumbnailToDataUrl } from '@tongqu/workflow-ui';

/** PNG 缩略图默认尺寸 — 兼顾清晰度与体积 */
const DEFAULT_PNG_WIDTH = 1280;
const DEFAULT_PNG_HEIGHT = 800;

interface UseExportOptions {
  /** 当前要导出的工作流图 */
  graph: WorkflowGraph;
  /** 导出文件名前缀（默认 graph.name || 'workflow'） */
  fileName?: string;
  /** PNG 缩略图尺寸（默认 1280x800） */
  pngSize?: { width: number; height: number };
}

export interface UseExportReturn {
  /** 按指定 format 触发导出 — json / png / pdf / ppt / both */
  handleExport: (format: ExportFormat) => Promise<void>;
}

/**
 * 工作流导出 hook — 封装 4 种格式的导出逻辑。
 *
 * 设计：
 * - format 是单次导出格式（json/png/pdf/ppt）或 'both'（json + png 同时导出）
 * - 所有失败路径统一走 console.warn，避免阻塞 UI
 * - pdf/ppt 复用同一张缩略图（避免重复渲染）
 */
export function useExport({ graph, fileName, pngSize }: UseExportOptions): UseExportReturn {
  const handleExport = useCallback(
    async (format: ExportFormat) => {
      const name = fileName || graph.name || 'workflow';
      const width = pngSize?.width ?? DEFAULT_PNG_WIDTH;
      const height = pngSize?.height ?? DEFAULT_PNG_HEIGHT;

      try {
        // json / both
        if (format === 'json' || format === 'both') {
          const res = await exportWorkflowJson(graph, name);
          if (!res.success) console.warn('[export] JSON 导出失败:', res.error);
        }

        // png / both
        if (format === 'png' || format === 'both') {
          const dataUrl = renderThumbnailToDataUrl(graph, width, height);
          if (dataUrl) {
            const res = await exportWorkflowPng(dataUrl, name);
            if (!res.success) console.warn('[export] PNG 导出失败:', res.error);
          } else {
            console.warn('[export] PNG 渲染失败');
          }
        }

        // pdf / ppt — 共享同一张缩略图
        if (format === 'pdf' || format === 'ppt') {
          const dataUrl = renderThumbnailToDataUrl(graph, width, height);
          const opts = { graph, format, fileName: name, pngDataUrl: dataUrl ?? undefined };
          const res =
            format === 'pdf' ? await exportWorkflowPdf(opts) : await exportWorkflowPpt(opts);
          if (!res.success) console.warn(`[export] ${format.toUpperCase()} 导出失败:`, res.error);
        }
      } catch (err) {
        console.warn('[export] 导出异常:', err);
      }
    },
    [graph, fileName, pngSize?.width, pngSize?.height],
  );

  return { handleExport };
}