import { ArrowRight, FilePlus2 } from "lucide-react";
import type { ProjectSummary } from "@tongqu/data-core";
import ProjectCapsule from "./ProjectCapsule";
import "@/styles/home.scss";

interface ProjectRailProps {
  projects: ProjectSummary[];
  onOpen: (id: string) => void;
  onNew: () => void;
  onAll: () => void;
  onTemplates: () => void;
}

export default function ProjectRail({ projects, onOpen, onNew, onAll, onTemplates }: ProjectRailProps) {
  const recent = projects.slice(0, 4);
  return (
    <section className="tq-recents" aria-labelledby="recent-workflows-heading">
      <div className="tq-recents__heading">
        <div><h2 id="recent-workflows-heading">最近工作流</h2></div>
        {recent.length > 0 && <button type="button" className="tq-recents__all" onClick={onAll}>全部工作流<ArrowRight size={15} aria-hidden /></button>}
      </div>
      {recent.length === 0 ? (
        <div className="tq-empty">
          <span className="tq-empty__glyph"><FilePlus2 size={18} aria-hidden /></span>
          <div><h3>这里还没有工作流</h3><p>从空白画布开始，或用一个规划场景模板作为起点。</p></div>
          <div className="tq-empty__actions">
            <button type="button" className="tq-inline-link" onClick={onTemplates}>浏览模板<ArrowRight size={14} aria-hidden /></button>
            <button type="button" className="ui-button ui-button--primary ui-button--sm" onClick={onNew}>新建工作流<ArrowRight size={14} aria-hidden /></button>
          </div>
        </div>
      ) : (
        <div className="tq-recents__list">
          {recent.map((project) => <ProjectCapsule key={project.id} project={project} onOpen={onOpen} />)}
        </div>
      )}
    </section>
  );
}
