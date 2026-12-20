/**
 * 工作流导出 flyout — 选择导出格式（JSON / PNG / PDF / PPT / 全部）。
 */

import { FileJson, FileImage, Files, FileText, Presentation } from "lucide-react";
import type { ExportFormat } from "@tongqu/export-core";

interface ExportFlyoutProps {
  graphName?: string;
  onExport?: (format: ExportFormat) => void;
}

const OPTIONS: {
  format: ExportFormat;
  label: string;
  desc: string;
  icon: typeof FileJson;
}[] = [
  { format: "json", label: "JSON", desc: "工作流数据（可恢复）", icon: FileJson },
  { format: "png", label: "PNG", desc: "缩略图预览", icon: FileImage },
  { format: "pdf", label: "PDF", desc: "节点列表 + 边 + 概览", icon: FileText },
  { format: "ppt", label: "PPT", desc: "多页可演示报告", icon: Presentation },
  { format: "both", label: "全部", desc: "JSON + PNG", icon: Files },
];

export default function ExportFlyout({ graphName, onExport }: ExportFlyoutProps) {
  return (
    <div className="workflow-flyout ui-panel w-[min(280px,calc(100vw-5rem))]">
      <div className="workflow-flyout__header workflow-flyout__heading">
        导出格式
      </div>
      {graphName && <p className="mx-3 mt-2 truncate workflow-flyout__meta" title={graphName}>{graphName}</p>}
      <div className="workflow-flyout__list">{OPTIONS.map((opt) => (
        <button
          key={opt.format}
          type="button"
          onClick={() => onExport?.(opt.format)}
          disabled={!onExport}
          className="workflow-flyout__row"
        >
          <opt.icon className="w-4 h-4 text-muted-foreground shrink-0" />
          <div className="flex flex-col items-start">
            <span>{opt.label}</span>
            <span className="workflow-flyout__meta">
              {opt.desc}
            </span>
          </div>
        </button>
      ))}</div>
    </div>
  );
}