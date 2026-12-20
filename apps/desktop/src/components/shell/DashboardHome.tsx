import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowUpRight, FilePlus2, MessageSquareText } from "lucide-react";
import SpatialScene from "./SpatialScene";
import { getRecentProjectSummaries, touchProject, type ProjectSummary } from "@tongqu/data-core";
import { useUIStore } from "@/stores/uiStore";
import { useAuthStore } from "@/stores/authStore";
import ProjectRail from "./ProjectRail";
import NewProjectModal from "./NewProjectModal";
import AiPromptCapsule from "./AiPromptCapsule";
import "@/styles/home.scss";

export default function DashboardHome() {
  const setActiveNav = useUIStore((s) => s.setActiveNav);
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const location = useLocation();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const reload = async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true);
    setLoadError(null);
    try {
      setProjects(await getRecentProjectSummaries(user.id, 4));
    } catch (error) {
      console.error("[dashboard] 最近项目加载失败:", error);
      setLoadError("最近打开的工作流暂时无法读取。请检查本地数据后重试。");
    } finally { setLoading(false); }
  };

  useEffect(() => { void reload(); }, [user?.id]);

  const handleOpen = async (id: string) => {
    setOpenError(null);
    try {
      await touchProject(id);
      setActiveNav("workspace");
      navigate(`/app/workspace/${id}`);
    } catch (error) {
      console.error("[dashboard] 打开工作流失败:", error);
      setOpenError("无法打开工作流，请检查本地数据后重试。");
    }
  };

  const handleBrowseTemplates = () => { setActiveNav("templates"); navigate("/app/templates"); };
  const handleCreated = (project: { id: string; name: string }) => {
    setModalOpen(false);
    setActiveNav("workspace");
    navigate(`/app/workspace/${project.id}`);
  };

  if (!user) return null;

  return (
    <main className="tq-home-page tq-overview">
      <div className="tq-home-content">
        <header className="tq-overview__heading">
          <div><p>工作台</p><h2>{user.username}，从这里开始。</h2></div>
          <div className="tq-actions"><button type="button" className="ui-button ui-button--secondary" onClick={handleBrowseTemplates}>浏览模板<ArrowUpRight size={14} aria-hidden /></button><button type="button" className="ui-button ui-button--primary" onClick={() => setModalOpen(true)}><FilePlus2 size={15} aria-hidden />新建工作流</button></div>
        </header>
        <SpatialScene onTemplates={handleBrowseTemplates} />
        <div className="tq-overview__work">
          <div className="tq-overview__recents">
        {openError && <div className="tq-message tq-message--error" role="alert">{openError}<button type="button" className="ui-button ui-button--ghost" onClick={() => setOpenError(null)}>知道了</button></div>}
        {loadError ? (
          <section className="tq-recent-error" role="alert"><div><span>最近工作流</span><p>{loadError}</p></div><button type="button" className="ui-button ui-button--secondary" onClick={() => void reload()}>重试</button></section>
        ) : loading ? (
          <section className="tq-recents" aria-label="正在加载最近工作流" aria-busy="true"><div className="tq-recents__heading"><h2>继续手头的工作</h2></div><div className="tq-recents__skeletons"><i /><i /><i /></div></section>
        ) : (
          <ProjectRail projects={projects} onOpen={handleOpen} onNew={() => setModalOpen(true)} onAll={() => { setActiveNav("workspace"); navigate("/app/workspace"); }} onTemplates={handleBrowseTemplates} />
        )}
          </div>
          <section className="tq-overview__assistant" aria-labelledby="overview-assistant-title">
            <div className="tq-overview__assistant-heading"><MessageSquareText size={16} aria-hidden /><h2 id="overview-assistant-title">从一个问题开始</h2><span>AI 辅助</span></div>
            <p>描述分析任务，搭一份可以继续编辑的流程草案。</p>
            <AiPromptCapsule onSubmit={async (prompt) => {
              setActiveNav("workspace");
              navigate("/app/workspace", { state: { initialPrompt: prompt }, replace: location.pathname === "/app/workspace" });
            }} />
            <p className="tq-overview__assistant-note">运行前，请核对数据字段与分析参数。</p>
          </section>
        </div>
      </div>
      <NewProjectModal open={modalOpen} onClose={() => setModalOpen(false)} onCreated={handleCreated} />
    </main>
  );
}
