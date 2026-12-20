import { ArrowUpRight, FolderKanban } from "lucide-react";
import type { ProjectSummary } from "@tongqu/data-core";
import "@/styles/home.scss";

interface ProjectCapsuleProps {
  project: ProjectSummary;
  onOpen: (id: string) => void;
}

function dateLabel(value: Date | number | string | null): string {
  if (value == null) return "尚未打开";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "尚未打开";
  return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit" }).format(date);
}

export default function ProjectCapsule({ project, onOpen }: ProjectCapsuleProps) {
  const timestamp = project.openedAt ? new Date(project.openedAt) : null;
  const validTime = timestamp && Number.isFinite(timestamp.getTime());
  const timeLabel = validTime
    ? new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(timestamp)
    : "—";

  return (
    <button type="button" onClick={() => onOpen(project.id)} title={`打开工作流：${project.name}`} className="tq-project">
      <span className="tq-project__symbol" aria-hidden="true">
        {project.thumbnailData ? <img src={project.thumbnailData} alt="" loading="lazy" draggable={false} /> : <FolderKanban size={18} strokeWidth={1.5} />}
      </span>
      <span className="tq-project__body">
        <span className="tq-project__name">{project.name}</span>
        <span className="tq-project__meta">工作流 <span>·</span> 最近保存 {dateLabel(project.updatedAt)}</span>
      </span>
      <span className="tq-project__time">{timeLabel}<small>最近访问</small></span>
      <ArrowUpRight className="tq-project__arrow" size={16} aria-hidden />
    </button>
  );
}
