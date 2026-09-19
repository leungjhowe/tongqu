import { useState, useRef, useEffect, useMemo } from "react";
import { Search, FileText } from "lucide-react";
import type { WorkflowNode } from "@tongqu/workflow-core";

export interface SearchPanelProps {
  nodes: WorkflowNode[];
  onSelectNode: (nodeId: string) => void;
  onClose?: () => void;
}

/** 节点搜索面板 — 实时模糊匹配 title + content，↑↓选择、Enter 确认、Esc 关闭 */
export default function SearchPanel({
  nodes,
  onSelectNode,
  onClose,
}: SearchPanelProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 自动聚焦搜索框
  useEffect(() => {
    // 延迟一帧，等 flyout 动画展开
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  // 实时过滤（title + content 模糊匹配，大小写不敏感）
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter((n) => {
      const title = n.title.toLowerCase();
      const content = (n.params.content as string | undefined)?.toLowerCase() ?? "";
      return title.includes(q) || content.includes(q);
    });
  }, [nodes, query]);

  // query 变化时重置选中位置到首项
  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // 滚动选中项到可视区
  useEffect(() => {
    const el = listRef.current?.children[activeIndex] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const choose = (nodeId: string) => {
    onSelectNode(nodeId);
    onClose?.();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = filtered[activeIndex];
      if (hit) choose(hit.id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose?.();
    }
  };

  return (
    <div
      className="w-[280px] rounded-lg border border-border bg-card shadow-elevation-2 overflow-hidden"
      onKeyDown={handleKeyDown}
    >
      {/* 搜索输入 */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
        <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索节点..."
          aria-label="搜索节点"
          className="flex-1 min-w-0 bg-transparent text-body text-foreground placeholder:text-muted-foreground/50 outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="text-micro text-muted-foreground hover:text-foreground px-1"
            aria-label="清空"
          >
            清空
          </button>
        )}
      </div>

      {/* 结果列表 */}
      <div
        ref={listRef}
        className="max-h-[400px] overflow-y-auto"
        role="listbox"
      >
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center text-micro text-muted-foreground">
            {query ? "没有匹配的节点" : "暂无节点"}
          </div>
        ) : (
          filtered.map((n, i) => {
            const content = (n.params.content as string | undefined) ?? "";
            const preview =
              content.length > 50 ? content.slice(0, 50) + "…" : content;
            const isActive = i === activeIndex;
            return (
              <button
                key={n.id}
                type="button"
                role="option"
                aria-selected={isActive}
                onClick={() => choose(n.id)}
                onMouseEnter={() => setActiveIndex(i)}
                className={
                  "w-full flex items-start gap-2.5 px-3 py-2.5 text-left transition-colors duration-fast " +
                  (isActive
                    ? "bg-secondary text-secondary-foreground"
                    : "text-foreground hover:bg-secondary/50")
                }
              >
                <FileText
                  className={
                    "w-3.5 h-3.5 mt-0.5 shrink-0 " +
                    (isActive ? "text-secondary-foreground/70" : "text-muted-foreground")
                  }
                />
                <div className="flex-1 min-w-0">
                  <div className="text-body truncate">{n.title}</div>
                  {preview && (
                    <div
                      className={
                        "text-micro truncate mt-0.5 " +
                        (isActive
                          ? "text-secondary-foreground/60"
                          : "text-muted-foreground")
                      }
                    >
                      {preview}
                    </div>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* 底部快捷键提示 */}
      <div className="flex items-center justify-between px-3 py-1.5 border-t border-border text-micro text-muted-foreground/60">
        <span>{filtered.length} 个节点</span>
        <span className="flex items-center gap-1.5">
          <kbd className="px-1 py-0.5 rounded border border-border/70 bg-secondary/50 text-[10px] leading-none">↑↓</kbd>
          <span>选择</span>
          <kbd className="px-1 py-0.5 rounded border border-border/70 bg-secondary/50 text-[10px] leading-none">↵</kbd>
          <span>确认</span>
          <kbd className="px-1 py-0.5 rounded border border-border/70 bg-secondary/50 text-[10px] leading-none">Esc</kbd>
          <span>关闭</span>
        </span>
      </div>
    </div>
  );
}
