import { useState, useRef, useEffect, useMemo, useId } from "react";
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
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 自动聚焦搜索框
  useEffect(() => {
    // 打开后聚焦搜索框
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
      const content = typeof n.params.content === "string" ? n.params.content.toLowerCase() : "";
      return title.includes(q) || content.includes(q);
    });
  }, [nodes, query]);

  // query 变化时重置选中位置到首项
  useEffect(() => {
    setActiveIndex(0);
  }, [query, nodes.length]);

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
      setActiveIndex((i) => Math.max(0, Math.min(i + 1, filtered.length - 1)));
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
      className="workflow-flyout ui-panel w-[min(360px,calc(100vw-5rem))]"
      onKeyDown={handleKeyDown}
    >
      {/* 搜索输入 */}
      <div className="workflow-flyout__header">
        <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索节点名称或内容…"
          aria-label="搜索节点"
          aria-controls={listId}
          aria-activedescendant={filtered[activeIndex] ? `${listId}-${filtered[activeIndex].id}` : undefined}
          aria-autocomplete="list"
          className="flex-1 min-w-0 min-h-9 bg-transparent text-caption text-foreground placeholder:text-muted-foreground outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => { setQuery(""); inputRef.current?.focus(); }}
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
        id={listId}
        className="workflow-flyout__list"
        role="listbox"
        aria-label="搜索结果"
      >
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center text-micro text-muted-foreground">
            {query ? "没有匹配的节点" : "添加节点后，可在这里快速定位"}
          </div>
        ) : (
          filtered.map((n, i) => {
            const content = typeof n.params.content === "string" ? n.params.content : "";
            const preview =
              content.length > 50 ? content.slice(0, 50) + "…" : content;
            const isActive = i === activeIndex;
            return (
              <button
                key={n.id}
                type="button"
                role="option"
                id={`${listId}-${n.id}`}
                tabIndex={-1}
                aria-selected={isActive}
                onClick={() => choose(n.id)}
                onMouseEnter={() => setActiveIndex(i)}
                className={
                  "workflow-flyout__row " +
                  (isActive
                    ? "bg-secondary text-secondary-foreground"
                    : "text-foreground hover:bg-secondary/50")
                }
              >
                <FileText
                  className={
                    "w-3.5 h-3.5 mt-0.5 shrink-0 " +
                    (isActive ? "text-foreground" : "text-muted-foreground")
                  }
                />
                <div className="flex-1 min-w-0">
                  <div className="text-caption font-medium truncate">{n.title}</div>
                  {preview && (
                    <div
                      className="workflow-flyout__meta truncate mt-0.5"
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
      <div className="workflow-flyout__footer">
        <span>{filtered.length} 个节点</span>
        <span className="flex items-center gap-1.5">
          <kbd>↑↓</kbd>
          <span>选择</span>
          <kbd>↵</kbd>
          <span>确认</span>
          <kbd>Esc</kbd>
          <span>关闭</span>
        </span>
      </div>
    </div>
  );
}
