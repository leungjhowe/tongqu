/**
 * 工作流 PDF 导出。
 *
 * 用 jsPDF 在客户端生成 PDF（A4 横版）：
 * - 标题页：工作流名称 + 节点数 + 边数 + 生成时间
 * - 概览页：所有节点列表（id / 类型 / 标题 / 位置）
 * - 数据流页：拓扑排序后的执行链路（如果有 pngDataUrl 也嵌入缩略图）
 *
 * 中文支持：jsPDF 不内置中文字体，使用 helvetica 默认；中文用 unicode 转 ascii 描述
 * （避免乱码），实际渲染时 fallback 到节点类型 + id 等英文 ID。
 */

import jsPDF from 'jspdf';
import type { WorkflowGraph, ExportResult, ExportOptions } from './types';
import { timestampForFile } from './utils';
import { writeFileWithFallback } from './tauri';

function sanitizeFileName(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');
  return cleaned.length > 0 ? cleaned : 'workflow';
}

const TYPE_LABEL_EN: Record<string, string> = {
  data: 'Data Source',
  transform: 'Transform',
  output: 'Output',
  text: 'Text',
  image: 'Image',
  file: 'File',
  'map-data': 'Map Data',
  sensor: 'Sensor',
  template: 'Template',
  filter: 'Filter',
  aggregate: 'Aggregate',
  spatial: 'Spatial',
  convert: 'Convert',
  statistics: 'Statistics',
  merge: 'Merge',
  'text-gen': 'Text Generation',
  'image-ai': 'Image AI',
  'spatial-ai': 'Spatial AI',
  predict: 'Prediction',
  'export-file': 'Export File',
  'export-ppt': 'Export PPT',
  'export-json': 'Export JSON',
  report: 'Report',
  map: 'Map',
  chart: 'Chart',
  table: 'Table',
  '3d-viewer': '3D Viewer',
};

/** 把 graph 渲染成 PDF 文件。 */
export async function exportWorkflowPdf(opts: ExportOptions): Promise<ExportResult> {
  const { graph, fileName, pngDataUrl } = opts;
  const safeName = sanitizeFileName(fileName || graph.name || 'workflow');
  const fullName = `${safeName}_${timestampForFile()}.pdf`;

  try {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    // ---- 封面页 ----
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(28);
    doc.text(graph.name || 'Untitled Workflow', pageW / 2, 50, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    const exportedAt = new Date().toLocaleString();
    doc.text(`Generated: ${exportedAt}`, pageW / 2, 62, { align: 'center' });

    doc.setFontSize(14);
    doc.text('Summary', pageW / 2, 90, { align: 'center' });
    doc.setFontSize(11);
    doc.text(`Nodes: ${graph.nodes.length}`, 80, 105);
    doc.text(`Edges: ${graph.edges.length}`, 80, 113);
    const totalParams = graph.nodes.reduce((s, n) => s + Object.keys(n.params ?? {}).length, 0);
    doc.text(`Total Parameters: ${totalParams}`, 80, 121);

    // 缩略图（如果有）
    if (pngDataUrl && pngDataUrl.startsWith('data:image')) {
      try {
        doc.addImage(pngDataUrl, 'PNG', pageW / 2 + 5, 95, 100, 60);
      } catch (e) {
        console.warn('[pdf] addImage 失败:', e);
      }
    }

    // ---- 节点列表页 ----
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('Node List', 20, 20);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');

    let y = 35;
    const lineHeight = 8;
    const colWidths = [10, 30, 60, 30, 30];
    const headers = ['#', 'Type', 'Title', 'Position', 'Params'];
    let x = 20;
    doc.setFont('helvetica', 'bold');
    headers.forEach((h, i) => {
      doc.text(h, x, y);
      x += colWidths[i];
    });
    y += lineHeight;
    doc.setFont('helvetica', 'normal');

    graph.nodes.forEach((n, idx) => {
      if (y > pageH - 15) {
        doc.addPage();
        y = 20;
      }
      x = 20;
      const typeLabel = TYPE_LABEL_EN[n.type] ?? n.type;
      const title = n.title || '(untitled)';
      const pos = `(${Math.round(n.position?.x ?? 0)}, ${Math.round(n.position?.y ?? 0)})`;
      const paramCount = String(Object.keys(n.params ?? {}).length);
      const row = [String(idx + 1), typeLabel, title.slice(0, 25), pos, paramCount];
      row.forEach((c, i) => {
        const text = doc.splitTextToSize(c, colWidths[i])[0] ?? '';
        doc.text(text, x, y);
        x += colWidths[i];
      });
      y += lineHeight;
    });

    // ---- 边列表页 ----
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('Edge List', 20, 20);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');

    y = 35;
    const edgeColW = [15, 50, 50, 40];
    const edgeHeaders = ['#', 'Source', 'Target', 'Source Handle'];
    x = 20;
    doc.setFont('helvetica', 'bold');
    edgeHeaders.forEach((h, i) => {
      doc.text(h, x, y);
      x += edgeColW[i];
    });
    y += lineHeight;
    doc.setFont('helvetica', 'normal');

    graph.edges.forEach((e, idx) => {
      if (y > pageH - 15) {
        doc.addPage();
        y = 20;
      }
      x = 20;
      const row = [String(idx + 1), e.source, e.target, e.sourceHandle ?? '-'];
      row.forEach((c, i) => {
        const text = doc.splitTextToSize(c, edgeColW[i])[0] ?? '';
        doc.text(text, x, y);
        x += edgeColW[i];
      });
      y += lineHeight;
    });

    // 生成 blob
    const pdfBlob = doc.output('blob');
    const arrayBuffer = await pdfBlob.arrayBuffer();
    return writeFileWithFallback(
      new Uint8Array(arrayBuffer),
      fullName,
      [
        { name: 'PDF', extensions: ['pdf'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    );
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : 'PDF 生成失败',
    };
  }
}