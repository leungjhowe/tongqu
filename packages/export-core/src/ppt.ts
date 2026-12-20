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
import type { ExportResult, ExportOptions } from './types';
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

const RESULT_NODE_TYPES = new Set(['report', 'statistics', 'aggregate', 'predict', 'spatial', 'spatial-ai', 'chart', 'table', 'map', 'output', 'text-gen']);

function stringifyOutput(value: unknown, maxLength = 7000): string {
  if (typeof value === 'string') return value.slice(0, maxLength);
  try {
    const text = JSON.stringify(value, null, 2) ?? String(value);
    return text.length > maxLength ? `${text.slice(0, maxLength)}\n…（内容已截断）` : text;
  } catch {
    return String(value).slice(0, maxLength);
  }
}

function outputLines(value: unknown, maxLines = 22): string[] {
  return stringifyOutput(value).split(/\r?\n/).slice(0, maxLines);
}

/** 缩略图 dataURL 拆 base64 部分（pptxgenjs 需要）。 */
function dataUrlToBase64(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}

/** 把 graph 渲染成 PPTX 文件。 */
export async function exportWorkflowPpt(opts: ExportOptions): Promise<ExportResult> {
  const { graph, fileName, pngDataUrl, nodeOutputs = {}, title } = opts;
  const safeName = sanitizeFileName(fileName || graph.name || 'workflow');
  const fullName = `${safeName}_${timestampForFile()}.pptx`;

  try {
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 inches
    pres.title = title || graph.name || '交通分析成果';
    pres.subject = '交通规划工作流分析成果';
    pres.author = 'Tongqu';

    const TITLE_OPTS = { x: 0.5, y: 0.5, w: 12.33, h: 1.0, fontSize: 36, bold: true, color: '1F2937' };
    const SUB_OPTS = { x: 0.5, y: 1.5, w: 12.33, h: 0.5, fontSize: 18, color: '6B7280' };
    const BODY_OPTS = { x: 0.5, y: 2.5, w: 12.33, h: 4.0, fontSize: 14, color: '374151' };

    // ---- 1. 标题页 ----
    const cover = pres.addSlide();
    cover.background = { color: 'F9FAFB' };
    cover.addText(title || graph.name || '交通分析成果', TITLE_OPTS);
    cover.addText(
      `Generated: ${new Date().toLocaleString()}  |  Nodes: ${graph.nodes.length}  |  Edges: ${graph.edges.length}`,
      SUB_OPTS,
    );
    cover.addText(
      [
        { text: '交通规划分析成果汇报\n\n', options: { fontSize: 20, bold: true, color: '111827' } },
        { text: `工作流：${graph.name || '未命名工作流'}\n`, options: { fontSize: 14, color: '4B5563' } },
        { text: `分析步骤：${graph.nodes.filter((n) => !n.type.startsWith('export-')).length}\n`, options: { fontSize: 14, color: '4B5563' } },
        { text: `已生成结果：${graph.nodes.filter((n) => nodeOutputs[n.id] !== undefined && nodeOutputs[n.id] !== null).length} 个节点\n`, options: { fontSize: 14, color: '4B5563' } },
        { text: `生成时间：${new Date().toLocaleString()}\n`, options: { fontSize: 14, color: '4B5563' } },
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

    // ---- 3. 规划分析成果 ----
    const resultNodes = graph.nodes.filter((node) =>
      RESULT_NODE_TYPES.has(node.type) && nodeOutputs[node.id] !== undefined && nodeOutputs[node.id] !== null,
    );
    for (const node of resultNodes) {
      const output = nodeOutputs[node.id];
      const slide = pres.addSlide();
      slide.background = { color: 'FFFFFF' };
      slide.addText(node.title || node.type, TITLE_OPTS);
      const lines = outputLines(output);
      slide.addText(lines.join('\n'), {
        x: 0.65,
        y: 1.75,
        w: 12.0,
        h: 5.2,
        fontFace: 'Aptos',
        fontSize: 15,
        color: '374151',
        breakLine: false,
        valign: 'top',
        paraSpaceAfter: 8,
        bullet: false,
        fit: 'shrink',
      });
    }

    // ---- 4. 工作流方法与节点说明 ----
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
          ...Object.entries(n.params ?? {}).filter(([key]) => !['content', 'data', 'rows', 'file', 'geojson'].includes(key)).map(([k, v]) => ({
            text: `\n  ${k}: ${stringifyOutput(v, 80)}`,
            options: { fontSize: 12, color: '4B5563', fontFace: 'Courier New' as const },
          })),
        ],
        BODY_OPTS,
      );
    });

    // ---- 5. 边连接页 ----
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
