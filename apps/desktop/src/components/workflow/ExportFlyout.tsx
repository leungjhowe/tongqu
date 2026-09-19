/**
 * 工作流导出 flyout — 选择导出格式（JSON / PNG / 全部）。
 */

import { FileJson, FileImage, Files } from "lucide-react";

interface ExportFlyoutProps {
  graphName?: string;
  onExport?: (format: "json" | "png" | "both") => void;
}

const OPTIONS: {
  format: "json" | "png" | "both";
  label: string;
  desc: string;
  icon: typeof FileJson;
}[] = [
  { format: "json", label: "JSON", desc: "工作流数据（可恢复）", icon: FileJson },
  { format: "png", label: "PNG", desc: "缩略图预览", icon: FileImage },
  { format: "both", label: "全部", desc: "JSON + PNG", icon: Files },
];

export default function ExportFlyout({ onExport }: ExportFlyoutProps) {
  return (
    <div className="min-w-[180px] py-1 rounded-md border border-border bg-card text-card-foreground shadow-elevation-2">
      <div className="px-3 py-1.5 text-caption font-medium text-muted-foreground uppercase tracking-wider">
        导出格式
      </div>
      {OPTIONS.map((opt) => (
        <button
          key={opt.format}
          type="button"
          onClick={() => onExport?.(opt.format)}
          className="w-full flex items-center gap-2 px-3 py-1.5 text-body text-foreground hover:bg-secondary hover:text-foreground transition-colors duration-base"
        >
          <opt.icon className="w-4 h-4 text-muted-foreground shrink-0" />
          <div className="flex flex-col items-start">
            <span>{opt.label}</span>
            <span className="text-micro text-muted-foreground">
              {opt.desc}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}
