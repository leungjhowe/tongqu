import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  getActiveProjectSummaries,
  renameProject,
  archiveProject,
  type Project,
  type ProjectSummary,
} from "@tongqu/data-core";
import { useAuthStore } from "@/stores/authStore";
import { useUIStore } from "@/stores/uiStore";
import { useWorkspaceTabsStore } from "@/stores/workspaceTabsStore";
import { Archive, ArrowUpRight, CheckCheck, FilePlus2, FolderKanban, LayoutGrid, List, Loader2, PanelsTopLeft, Pencil, Search, X } from "lucide-react";
import NewProjectModal from "./NewProjectModal";
import AiPromptCapsule from "./AiPromptCapsule";
import "@/styles/home.scss";

gsap.registerPlugin(useGSAP);

function relativeTime(iso: Date | number | string | null): string {
  if (iso == null) return "未知";
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "未知";
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400 / 7)} 周前`;
  const d = new Date(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export default function WorkspacePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const initialPrompt = (location.state as { initialPrompt?: unknown } | null)?.initialPrompt;
  const user = useAuthStore((s) => s.user);
  const setActiveNav = useUIStore((s) => s.setActiveNav);
  const openTab = useWorkspaceTabsStore((s) => s.openTab);
  const renameTab = useWorkspaceTabsStore((s) => s.renameTab);
  const requestCloseTab = useWorkspaceTabsStore((s) => s.requestCloseTab);
  const tabs = useWorkspaceTabsStore((s) => s.tabs);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const cancelRenameOnBlur = useRef(false);
  const pageRef = useRef<HTMLElement>(null);
  const [view, setView] = useState<"list" | "grid">("list");
  const [sort, setSort] = useState("opened");
  const [busyId, setBusyId] = useState<string | null>(null);

  useGSAP(() => {
    if (loading || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.from(".tq-project-collection", { opacity: 0, y: 7, duration: 0.24, ease: "power2.out" });
  }, { scope: pageRef, dependencies: [loading], revertOnUpdate: true });

  const reload = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const list = await getActiveProjectSummaries(user.id);
      setProjects(list);
    } catch (error) {
      console.error("[workspace-list] 工作流加载失败:", error);
      setLoadError("工作流列表暂时无法读取，请检查本地数据后重试。");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
  }, [user?.id]);

  const handleArchive = async (id: string) => {
    if (!confirm("归档该项目？")) return;
    setActionError(null);
    // 归档会把项目从活动列表移走，不能先归档再弹「关闭未保存工作流」确认框。
    // 让用户先显式保存，再归档，避免取消关闭后项目已从列表消失。
    if (tabs.some((tab) => tab.projectId === id && tab.dirty)) {
      setActionError("这个工作流有未保存改动。请先在顶部标签栏保存，再归档。");
      return;
    }
    setBusyId(id);
    try {
      await archiveProject(id);
      requestCloseTab(id);
      await reload();
    } catch (error) {
      console.error("[workspace-list] 归档失败:", error);
      setActionError("归档失败，请检查本地数据后重试。");
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameConfirm = async (id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) {
      setEditingId(null);
      setEditingName("");
      return;
    }
    setActionError(null);
    setBusyId(id);
    try {
      await renameProject(id, trimmed);
      // 标签栏已打开该项目时同步名字
      renameTab(id, trimmed);
      setEditingId(null);
      setEditingName("");
      await reload();
    } catch (error) {
      console.error("[workspace-list] 重命名失败:", error);
      setActionError("重命名失败，请检查本地数据后重试。");
    } finally {
      setBusyId(null);
    }
  };

  const handleCreated = async (project: Project) => {
    setModalOpen(false);
    await reload();
    openTab(project.id, project.name);
    setActiveNav("workspace");
    navigate(`/app/workspace/${project.id}`, {
      replace: true,
      state: typeof initialPrompt === "string" ? { initialPrompt } : undefined,
    });
  };

  const handlePromptSubmit = (prompt: string) => {
    setActiveNav("workspace");
    navigate("/app/workspace", {
      replace: true,
      state: { initialPrompt: prompt },
    });
  };

  const handleOpen = (project: ProjectSummary) => {
    openTab(project.id, project.name);
    setActiveNav("workspace");
    navigate(`/app/workspace/${project.id}`, {
      state: typeof initialPrompt === "string" && initialPrompt.trim()
        ? { initialPrompt }
        : undefined,
    });
  };

  const filtered = projects.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name, "zh-CN");
    const value = (project: ProjectSummary) => new Date((sort === "saved" ? project.updatedAt : project.openedAt) ?? 0).getTime() || 0;
    return value(b) - value(a);
  });

  if (!user) return null;

  return (
    <main className="tq-home-page" ref={pageRef}>
      <div className="tq-home-content tq-workspace-content">
        <header className="tq-page-heading">
          <div>

            <h1>工作流项目</h1>
            <p className="tq-page-lead">管理、打开或归档你的分析项目。</p>
          </div>
          <div className="tq-actions">
            <button type="button" className="ui-button ui-button--secondary" onClick={() => { setActiveNav("templates"); navigate("/app/templates"); }}><PanelsTopLeft size={16} aria-hidden />浏览场景模板</button>
            <button type="button" className="ui-button ui-button--primary" onClick={() => setModalOpen(true)}><FilePlus2 size={16} aria-hidden />新建工作流</button>
          </div>
        </header>

        {typeof initialPrompt === "string" && initialPrompt.trim() && (
          <section className="tq-pending-prompt" aria-live="polite">
            <span className="tq-dialog-symbol"><CheckCheck size={21} aria-hidden /></span>
            <div><h2>任务描述已准备好</h2><p>{initialPrompt}</p><span>打开下方已有项目，或新建项目，继续生成流程草案。</span></div>
            <button type="button" className="ui-button ui-button--primary" onClick={() => setModalOpen(true)}>新建项目并生成草案</button>
          </section>
        )}

        {actionError && <section role="alert" className="tq-message tq-message--error"><p>{actionError}</p><button type="button" className="ui-button ui-button--ghost" onClick={() => setActionError(null)}>知道了</button></section>}

        <section className="tq-project-library" aria-labelledby="project-library-heading">
          <div className="tq-library-toolbar">
            <div className="tq-library-title"><h2 id="project-library-heading">全部工作流</h2>{!loading && !loadError && <span className="tq-count">{projects.length}</span>}</div>
            <div className="tq-library-tools">
              <label className="tq-search-field"><Search size={16} aria-hidden /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索工作流名称" aria-label="搜索工作流" />{query && <button type="button" aria-label="清除搜索" onClick={() => setQuery("")}><X size={14} aria-hidden /></button>}</label>
              <select className="ui-select tq-sort-select" value={sort} aria-label="工作流排序" onChange={(e) => setSort(e.target.value)}><option value="opened">最近打开</option><option value="saved">最近保存</option><option value="name">名称排序</option></select>
              <div className="tq-view-switch" role="group" aria-label="工作流显示方式">
                <button type="button" aria-label="列表视图" title="列表视图" aria-pressed={view === "list"} onClick={() => setView("list")}><List size={16} aria-hidden /></button>
                <button type="button" aria-label="网格视图" title="网格视图" aria-pressed={view === "grid"} onClick={() => setView("grid")}><LayoutGrid size={16} aria-hidden /></button>
              </div>
            </div>
          </div>

          {loadError ? (
            <section role="alert" className="tq-library-empty"><FolderKanban size={30} strokeWidth={1.3} aria-hidden /><h3>工作流列表加载失败</h3><p>{loadError}</p><button type="button" className="ui-button ui-button--secondary" onClick={() => void reload()}>重试</button></section>
          ) : loading ? (
            <div className="tq-library-loading" aria-label="正在加载工作流" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="tq-library-skeleton" />)}</div>
          ) : filtered.length === 0 ? (
            <div className="tq-library-empty">
              {query.trim() ? <Search size={30} strokeWidth={1.3} aria-hidden /> : <FolderKanban size={32} strokeWidth={1.3} aria-hidden />}
              <h3>{query.trim() ? "没有匹配的工作流" : "这里将收纳你的分析任务"}</h3>
              <p>{query.trim() ? `没有找到与“${query.trim()}”匹配的工作流。试试其他名称。` : "还没有工作流。新建空白画布，或从场景模板开始。"}</p>
              <div className="tq-actions">{query.trim() ? <button type="button" className="ui-button ui-button--secondary" onClick={() => setQuery("")}>清除搜索</button> : <button type="button" className="ui-button ui-button--secondary" onClick={() => { setActiveNav("templates"); navigate("/app/templates"); }}>浏览场景模板</button>}<button type="button" className="ui-button ui-button--primary" onClick={() => setModalOpen(true)}><FilePlus2 size={16} aria-hidden />新建工作流</button></div>
            </div>
          ) : (
            <div className={`tq-project-collection tq-project-collection--${view}`}>
              {view === "list" && <div className="tq-library-columns" aria-hidden="true"><span>项目名称</span><span>最近打开</span><span>最近保存</span><span>操作</span></div>}
              {filtered.map((p) => {
                const isEditing = editingId === p.id;
                const tab = tabs.find((item) => item.projectId === p.id);
                return (
                  <article key={p.id} className="tq-library-project" aria-label={p.name} aria-busy={busyId === p.id}>
                    <div className="tq-library-identity">
                      <button type="button" className="tq-library-art-button" aria-label={`打开工作流：${p.name}`} onClick={() => handleOpen(p)}><span className={`tq-project-art ${p.thumbnailData ? "tq-project-art--image" : ""}`} aria-hidden="true">{p.thumbnailData ? <img src={p.thumbnailData} alt="" loading="lazy" draggable={false} /> : <FolderKanban size={23} strokeWidth={1.4} />}</span></button>
                      <div className="tq-library-project-name">
                        {isEditing ? <input autoFocus value={editingName} onChange={(e) => setEditingName(e.target.value)} onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            cancelRenameOnBlur.current = true;
                            void handleRenameConfirm(p.id, editingName);
                          } else if (e.key === "Escape") {
                            cancelRenameOnBlur.current = true;
                            setEditingId(null);
                            setEditingName("");
                          }
                        }} onBlur={() => {
                          if (cancelRenameOnBlur.current) { cancelRenameOnBlur.current = false; return; }
                          void handleRenameConfirm(p.id, editingName);
                        }} aria-label="项目名称" className="ui-input tq-rename-input" disabled={busyId === p.id} /> : <button type="button" className="tq-library-name-button" onClick={() => handleOpen(p)} title={p.name}>{p.name}<ArrowUpRight size={14} aria-hidden /></button>}
                        <span className="tq-library-project-subtitle">工作流{tab && <span className={`tq-open-label ${tab.dirty ? "tq-open-label--dirty" : ""}`}>{tab.dirty ? "有未保存改动" : "已在标签页打开"}</span>}</span>
                      </div>
                    </div>
                    <span className="tq-library-time"><span>最近打开</span>{p.openedAt ? relativeTime(p.openedAt) : "尚未打开"}</span>
                    <span className="tq-library-time"><span>最近保存</span>{p.updatedAt ? relativeTime(p.updatedAt) : "尚无保存记录"}</span>
                    <div className="tq-library-project-actions">
                      {busyId === p.id && <Loader2 size={14} className="tq-spin" aria-label="正在处理" />}
                      <button type="button" className="ui-icon-button" title="重命名" aria-label="重命名" disabled={busyId === p.id} onClick={() => { cancelRenameOnBlur.current = false; setEditingId(p.id); setEditingName(p.name); }}><Pencil size={15} aria-hidden /></button>
                      <button type="button" className="ui-icon-button tq-archive-button" title="归档" aria-label="归档" disabled={busyId === p.id} onClick={() => void handleArchive(p.id)}><Archive size={15} aria-hidden /></button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {!loading && !loadError && filtered.length > 0 && <div className="tq-library-footer">{query.trim() ? `找到 ${filtered.length} 个匹配的工作流` : `${projects.length} 个工作流项目`}<span>归档的项目将从此列表移除</span></div>}
        </section>

        <section className="tq-workspace-assistant" aria-labelledby="workspace-assistant-heading">
          <div><p className="tq-eyebrow tq-eyebrow--muted">AI 辅助搭建</p><h2 id="workspace-assistant-heading">从问题描述生成流程</h2><p>先描述任务，再选择承载草案的项目。运行前请确认数据字段、坐标系和分析口径。</p></div>
          <AiPromptCapsule compact onSubmit={handlePromptSubmit} />
        </section>
      </div>
      <NewProjectModal open={modalOpen} onClose={() => setModalOpen(false)} onCreated={handleCreated} />
    </main>
  );
}
