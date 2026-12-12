import { Layers, Users } from "lucide-react";
import type { WorkflowTemplate } from "@/types/template";
import { CATEGORY_LABELS } from "@/types/template";

interface TemplateCardProps {
  template: WorkflowTemplate;
  onUse: (template: WorkflowTemplate) => void;
}

export default function TemplateCard({ template, onUse }: TemplateCardProps) {
  const bg = `hsl(${template.thumbnailHue} 70% 35%)`;

  return (
    <div className="group relative flex flex-col w-full rounded-xl overflow-hidden border border-border bg-card transition-all duration-base hover:border-primary/50 hover:shadow-glow-primary hover:-translate-y-0.5">
      {/* 顶部色块 */}
      <div
        className="relative h-28 flex items-center justify-center group-hover:brightness-110 transition-[filter] duration-slow"
        style={{ background: bg }}
        aria-hidden
      >
        <Layers className="w-10 h-10 text-white/80 group-hover:scale-110 transition-transform duration-slow" />
      </div>

      {/* 信息区 */}
      <div className="flex flex-col gap-2 px-4 py-3 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-body font-medium text-foreground line-clamp-1">
            {template.name}
          </h3>
          <span className="shrink-0 text-micro text-muted-foreground px-1.5 py-0.5 rounded bg-secondary border border-border">
            {CATEGORY_LABELS[template.category]}
          </span>
        </div>

        <p className="text-micro text-muted-foreground line-clamp-2 leading-relaxed">
          {template.description}
        </p>

        {/* 标签 */}
        <div className="flex flex-wrap gap-1">
          {template.tags.map((tag) => (
            <span
              key={tag}
              className="text-[11px] text-muted-foreground px-1.5 py-0.5 rounded bg-secondary/60 border border-border-strong/60"
            >
              {tag}
            </span>
          ))}
        </div>

        {/* 底部：使用次数 + 按钮 */}
        <div className="mt-auto pt-2 flex items-center justify-between border-t border-border/60">
          <span className="flex items-center gap-1 text-micro text-muted-foreground">
            <Users className="w-3 h-3" aria-hidden />
            {template.usageCount} 次使用
          </span>
          <button
            type="button"
            onClick={() => onUse(template)}
            className="inline-flex items-center gap-1 h-7 px-3 rounded-md text-micro bg-primary text-primary-foreground hover:bg-primary-hover transition-colors duration-fast"
          >
            使用模板
          </button>
        </div>
      </div>
    </div>
  );
}
