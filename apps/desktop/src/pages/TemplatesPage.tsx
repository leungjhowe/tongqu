import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { nanoid } from "nanoid";
import { Search, X, AlertCircle, Loader2 } from "lucide-react";
import "@/styles/resources.scss";
import { createProject, type Project } from "@tongqu/data-core";
import type { WorkflowGraph } from "@tongqu/workflow-core";
import { useAuthStore } from "@/stores/authStore";
import { useUIStore } from "@/stores/uiStore";
import { TEMPLATES } from "@/data/templates";
import {
  CATEGORY_FILTERS,
  parseTemplateGraph,
  type WorkflowTemplate,
  type TemplateCategory,
} from "@/types/template";
import TemplateCard from "@/components/templates/TemplateCard";

/**
 * 重新生成图中所有节点/边的 ID，避免与已有项目冲突。
 * 同时保持边的 source/target 引用一致。
 */
function regenerateGraphIds(graph: WorkflowGraph, projectName: string): WorkflowGraph {
  const idMap = new Map<string, string>();
  const newNodes = graph.nodes.map((node) => {
    const newId = nanoid();
    idMap.set(node.id, newId);
    return { ...node, id: newId };
  });
  const newEdges = graph.edges.map((edge) => {
    const newId = nanoid();
    return {
      ...edge,
      id: newId,
      source: idMap.get(edge.source) ?? edge.source,
      target: idMap.get(edge.target) ?? edge.target,
    };
  });
  return {
    id: nanoid(),
    name: projectName,
    nodes: newNodes,
    edges: newEdges,
  };
}

export default function TemplatesPage({ embedded = false, onUsed }: { embedded?: boolean; onUsed?: () => void } = {}) {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setActiveNav = useUIStore((s) => s.setActiveNav);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<TemplateCategory | "all">("all");
  const [usingId, setUsingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TEMPLATES.filter((t) => {
      const matchCat = activeCategory === "all" || t.category === activeCategory;
      const matchQuery =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q));
      return matchCat && matchQuery;
    });
  }, [query, activeCategory]);

  const handleUse = async (template: WorkflowTemplate) => {
    if (!user || usingId) return;
    setUsingId(template.id);
    setError(null);
    try {
      const project: Project = await createProject({
        ownerId: user.id,
        name: template.name,
      });
      const graph = regenerateGraphIds(parseTemplateGraph(template), template.name);
      setActiveNav("workspace");
      // 通过 state 把初始图传给工作区页，避免 ID 冲突
      navigate(`/app/workspace/${project.id}`, { state: { initialGraph: graph } });
      onUsed?.();
    } catch (e) {
      console.warn("[TemplatesPage] 创建项目失败：", e);
      setError("项目创建失败，模板未被修改。请检查本地存储后重试。");
    } finally {
      setUsingId(null);
    }
  };

  return (
    <main className={`ui-page resource-page ${embedded ? "resource-page--drawer" : ""}`}>
      <div className="ui-page__inner">
        <header className="resource-page-header resource-page-header--templates">
          <div className="resource-page-header__copy"><h1>模板</h1><p className="resource-page-header__description">选择一个工作流模板，创建可独立编辑的项目</p></div>
        </header>

        <section className="resource-template-library" aria-label="工作流模板库" aria-busy={!!usingId}>
          <div className="resource-template-toolbar">
            <div className="resource-tabs" role="group" aria-label="模板分类">
              {CATEGORY_FILTERS.map(f => <button key={f.key} type="button" aria-pressed={activeCategory === f.key} className={activeCategory === f.key ? 'is-active' : ''} onClick={() => setActiveCategory(f.key)}>{f.label}<span>{TEMPLATES.filter(t => f.key === 'all' || t.category === f.key).length}</span></button>)}
            </div>
            <label className="resource-search"><Search size={16} aria-hidden /><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索模板、用途或标签…" aria-label="搜索模板" /></label>
          </div>
          {error && <div className="resource-notice resource-notice--error" role="alert"><AlertCircle size={16} aria-hidden /><span>{error}</span><button type="button" className="ui-icon-button" onClick={() => setError(null)} aria-label="关闭错误提示"><X size={15} aria-hidden /></button></div>}
          {usingId && <div className="resource-notice" role="status"><Loader2 size={16} className="resource-spin" aria-hidden />正在创建“{TEMPLATES.find(t => t.id === usingId)?.name}”项目，请稍候…</div>}
          <div className="resource-template-results"><span aria-live="polite">{filtered.length} 个模板</span></div>
          {filtered.length === 0 ? <div className="resource-empty resource-empty--templates"><div className="resource-empty__icon"><Search size={24} aria-hidden /></div><h2>没有匹配的模板</h2><p>尝试其他关键词，或清除筛选查看全部模板。</p><button type="button" className="ui-button ui-button--secondary" onClick={() => { setQuery(''); setActiveCategory('all'); }}><X size={15} aria-hidden />清除筛选</button></div> : <div className="resource-template-grid">{filtered.map(template => <TemplateCard key={template.id} template={template} onUse={handleUse} busy={usingId === template.id} disabled={!!usingId} />)}</div>}
        </section>
      </div>
    </main>
  );
}
