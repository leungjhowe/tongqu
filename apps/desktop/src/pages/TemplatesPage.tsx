import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { nanoid } from "nanoid";
import { Search } from "lucide-react";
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

export default function TemplatesPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setActiveNav = useUIStore((s) => s.setActiveNav);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<TemplateCategory | "all">("all");
  const [usingId, setUsingId] = useState<string | null>(null);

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
    try {
      const project: Project = await createProject({
        ownerId: user.id,
        name: template.name,
      });
      const graph = regenerateGraphIds(parseTemplateGraph(template), template.name);
      setActiveNav("workspace");
      // 通过 state 把初始图传给工作区页，避免 ID 冲突
      navigate(`/app/workspace/${project.id}`, { state: { initialGraph: graph } });
    } finally {
      setUsingId(null);
    }
  };

  return (
    <main className="relative z-10 flex-1 min-h-0 flex flex-col gap-6 px-6 py-8 overflow-y-auto">
      {/* 顶栏：标题 + 搜索 */}
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-display-lg font-semibold text-foreground">模板市场</h1>
          <p className="text-body text-muted-foreground mt-1">
            选择预置工作流模板，一键创建你的交通规划项目。
          </p>
        </div>
        <div className="relative max-w-md">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索模板..."
            aria-label="搜索模板"
            className="w-full h-10 pl-9 pr-4 rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary transition-colors"
          />
        </div>
      </div>

      {/* 分类筛选 */}
      <div className="flex items-center gap-2 flex-wrap">
        {CATEGORY_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setActiveCategory(f.key)}
            className={
              "h-8 px-3 rounded-full text-micro border transition-colors duration-fast " +
              (activeCategory === f.key
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-secondary text-muted-foreground border-border hover:text-foreground hover:border-primary/50")
            }
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* 模板网格 */}
      {filtered.length === 0 ? (
        <div className="text-sm text-muted-foreground py-8 text-center">
          没有匹配的模板
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {filtered.map((t) => (
            <TemplateCard
              key={t.id}
              template={t}
              onUse={handleUse}
            />
          ))}
        </div>
      )}

      {/* 使用中遮罩（防止重复点击） */}
      {usingId && (
        <div className="fixed inset-0 z-modal flex items-center justify-center bg-background/60 backdrop-blur-sm">
          <div className="px-5 py-3 rounded-lg bg-card border border-border shadow-elevation-2 text-body text-foreground">
            正在创建项目...
          </div>
        </div>
      )}
    </main>
  );
}
