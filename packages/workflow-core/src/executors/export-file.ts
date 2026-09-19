import type { WorkflowNode } from '../types';

/** 文件导出节点：触发下载 */
export async function executeExportFileNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
): Promise<unknown> {
  const format = (node.params.format as string) ?? 'json';
  const fileName = (node.params.fileName as string) ?? 'export';
  const data = inputs.input;

  if (data === undefined || data === null) return null;

  let content: string;
  let mimeType: string;

  switch (format) {
    case 'json':
      content = JSON.stringify(data, null, 2);
      mimeType = 'application/json';
      break;
    case 'csv':
      content = dataToCsv(data);
      mimeType = 'text/csv';
      break;
    default:
      content = String(data);
      mimeType = 'text/plain';
  }

  // 触发下载（浏览器环境）
  if (typeof window !== 'undefined') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return { fileName: `${fileName}.${format}`, size: content.length };
}

function dataToCsv(data: unknown): string {
  if (!Array.isArray(data) || data.length === 0) return '';
  const headers = Object.keys(data[0] as Record<string, unknown>);
  const rows = data.map((item) =>
    headers.map((h) => String((item as Record<string, unknown>)[h] ?? '')).join(','),
  );
  return [headers.join(','), ...rows].join('\n');
}
