/**
 * 工作流 PPTX 导出。
 *
 * 用 pptxgenjs 客户端生成 PPTX（16:9 标准比例）：
 * - 标题页：工作流名称 + 节点数 + 边数 + 生成时间
 * - 概览页：缩略图（如果有 pngDataUrl）
 * - 节点详情页：每页一个节点，展示类型/标题/位置/参数
 * - 边连接页：所有边的连接关系
 */

import PptxGenJS from 'pptxgenjs';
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

/** 缩略图 dataURL 拆 base64 部分（pptxgenjs 需要）。 */
function dataUrlToBase64(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}

/** 把 graph 渲染成 PPTX 文件。 */
export async function exportWorkflowPpt(opts: ExportOptions): Promise<ExportResult> {
  const { graph, fileName, pngDataUrl } = opts;
  const safeName = sanitizeFileName(fileName || graph.name || 'workflow');
  const fullName = `${safeName}_${timestampForFile()}.pptx`;

  try {
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 inches
    pres.title = graph.name || 'Workflow';
    pres.subject = 'Tongqu Workflow Export';
    pres.author = 'Tongqu';

    const TITLE_OPTS = { x: 0.5, y: 0.5, w: 12.33, h: 1.0, fontSize: 36, bold: true, color: '1F2937' };
    const SUB_OPTS = { x: 0.5, y: 1.5, w: 12.33, h: 0.5, fontSize: 18, color: '6B7280' };
    const BODY_OPTS = { x: 0.5, y: 2.5, w: 12.33, h: 4.0, fontSize: 14, color: '374151' };

    // ---- 1. 标题页 ----
    const cover = pres.addSlide();
    cover.background = { color: 'F9FAFB' };
    cover.addText(graph.name || 'Untitled Workflow', TITLE_OPTS);
    cover.addText(
      `Generated: ${new Date().toLocaleString()}  |  Nodes: ${graph.nodes.length}  |  Edges: ${graph.edges.length}`,
      SUB_OPTS,
    );
    cover.addText(
      [
        { text: 'Tongqu Workflow Report\n\n', options: { fontSize: 20, bold: true, color: '111827' } },
        { text: `This presentation summarizes the workflow structure.\n`, options: { fontSize: 14, color: '4B5563' } },
        { text: `Total nodes: ${graph.nodes.length}\n`, options: { fontSize: 14, color: '4B5563' } },
        { text: `Total edges: ${graph.edges.length}\n`, options: { fontSize: 14, color: '4B5563' } },
        { text: `Total parameters: ${graph.nodes.reduce((s, n) => s + Object.keys(n.params ?? {}).length, 0)}\n`, options: { fontSize: 14, color: '4B5563' } },
      ],
      BODY_OPTS,
    );

    // ---- 2. 概览页（含缩略图） ----
    if (pngDataUrl && pngDataUrl.startsWith('data:image')) {
      const overview = pres.addSlide();
      overview.background = { color: 'FFFFFF' };
      overview.addText('Workflow Overview', TITLE_OPTS);
      try {
        overview.addImage({
          data: `image/png;base64,${dataUrlToBase64(pngDataUrl)}`,
          x: 1.5,
          y: 2.0,
          w: 10.0,
          h: 5.0,
          sizing: { type: 'contain', w: 10.0, h: 5.0 },
        });
      } catch (e) {
        console.warn('[ppt] addImage 失败:', e);
        overview.addText('(thumbnail unavailable)', BODY_OPTS);
      }
    }

    // ---- 3. 节点详情页（每节点一页） ----
    graph.nodes.forEach((n, idx) => {
      const slide = pres.addSlide();
      slide.background = { color: 'FFFFFF' };
      slide.addText(`Node ${idx + 1}: ${n.title || n.id}`, TITLE_OPTS);
      const typeLabel = TYPE_LABEL_EN[n.type] ?? n.type;
      slide.addText(
        [
          { text: 'Type: ', options: { bold: true, fontSize: 16 } },
          { text: `${typeLabel}\n`, options: { fontSize: 16 } },
          { text: 'ID: ', options: { bold: true, fontSize: 14 } },
          { text: `${n.id}\n`, options: { fontSize: 14, fontFace: 'Courier New' } },
          { text: 'Position: ', options: { bold: true, fontSize: 14 } },
          {
            text: `(${Math.round(n.position?.x ?? 0)}, ${Math.round(n.position?.y ?? 0)})\n`,
            options: { fontSize: 14 },
          },
          { text: '\nParameters:', options: { bold: true, fontSize: 16, color: '1F2937' } },
          ...Object.entries(n.params ?? {}).map(([k, v]) => ({
            text: `\n  ${k}: ${JSON.stringify(v).slice(0, 80)}`,
            options: { fontSize: 12, color: '4B5563', fontFace: 'Courier New' as const },
          })),
        ],
        BODY_OPTS,
      );
    });

    // ---- 4. 边连接页 ----
    const edgeSlide = pres.addSlide();
    edgeSlide.background = { color: 'FFFFFF' };
    edgeSlide.addText('Edge Connections', TITLE_OPTS);
    const edgeRows = graph.edges.map((e, idx) => [
      String(idx + 1),
      e.source,
      e.target,
      e.sourceHandle ?? '-',
    ]);
    edgeSlide.addTable(
      [
        [
          { text: '#', options: { bold: true } },
          { text: 'Source', options: { bold: true } },
          { text: 'Target', options: { bold: true } },
          { text: 'Source Handle', options: { bold: true } },
        ],
        ...edgeRows.map((row) => row.map((cell) => ({ text: cell }))),
      ],
      {
        x: 0.5,
        y: 2.0,
        w: 12.33,
        fontSize: 12,
        border: { pt: 1, color: 'D1D5DB' },
        rowH: 0.35,
      },
    );

    // 生成 blob
    const result = await pres.write({ outputType: 'blob' });
    const blob = result instanceof Blob ? result : new Blob([result as BlobPart]);
    const arrayBuffer = await blob.arrayBuffer();
    return writeFileWithFallback(
      new Uint8Array(arrayBuffer),
      fullName,
      [
        { name: 'PowerPoint', extensions: ['pptx'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    );
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : 'PPT 生成失败',
    };
  }
}