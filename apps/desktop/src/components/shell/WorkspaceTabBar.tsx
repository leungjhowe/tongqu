import { useEffect, useRef } from "react";
import { Plus, X } from "lucide-react";
import { useWorkspaceTabsStore } from "@/stores/workspaceTabsStore";

interface WorkspaceTabBarProps {
  /** 点击「+」时触发 —— 由 WorkspaceHost 打开新建项目弹窗 */
  onNewTab: () => void;
}

/**
 * 顶部多工作流标签栏（ComfyUI 逻辑）。
 *
 * 能力：
 * - 多工作流同时打开在内存，切标签不丢状态（keep-alive 由 WorkspaceHost 负责）
 * - `×` 按钮与**鼠标中键**关闭标签
 * - `+` 新建工作流
 * - 未保存改动显示圆点
 * - 标签过多时横向滚动，激活标签自动滚入视口
 * - 双击标签关闭其它标签（浏览器惯例）
 *
 * 标签顺序按打开时间固定 —— 点击不重排，避免「点一下标签就跳位」。
 */
export default function WorkspaceTabBar({ onNewTab }: WorkspaceTabBarProps) {
  const tabs = useWorkspaceTabsStore((s) => s.tabs);
  const activeId = useWorkspaceTabsStore((s) => s.activeId);
  const setActive = useWorkspaceTabsStore((s) => s.setActive);
  const closeTab = useWorkspaceTabsStore((s) => s.closeTab);
  const closeOthers = useWorkspaceTabsStore((s) => s.closeOthers);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef<HTMLDivElement | null>(null);

  // 激活标签滚入视口（标签多到溢出时才有意义）
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [activeId]);

  // 横向滚轮 —— 鼠标在标签栏上滚轮时横向滚动，而不是被页面吃掉
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0 || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      className="flex items-center gap-1 h-9 px-2 bg-card border-b border-border shrink-0"
      role="tablist"
      aria-label="已打开的工作流"
    >
      <div
        ref={scrollerRef}
        className="flex items-center gap-1 flex-1 min-w-0 overflow-x-auto [&::-webkit-scrollbar]:h-0"
      >
        {tabs.map((tab) => {
          const isActive = tab.projectId === activeId;
          return (
            <div
              key={tab.projectId}
              ref={isActive ? activeTabRef : null}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              title={tab.name}
              onClick={() => setActive(tab.projectId)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setActive(tab.projectId);
                }
              }}
              // 中键关闭（浏览器标签页惯例）
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  closeTab(tab.projectId);
                }
              }}
              onDoubleClick={() => closeOthers(tab.projectId)}
              className={`group flex items-center gap-1.5 h-7 px-2.5 rounded-md shrink-0 max-w-[200px] cursor-pointer select-none border transition-colors duration-fast ${
                isActive
                  ? "bg-secondary border-border text-foreground"
                  : "bg-transparent border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/50"
              }`}
            >
              {/* 未保存改动圆点 */}
              {tab.dirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
                  aria-label="有未保存的改动"
                  title="有未保存的改动"
                />
              )}
              <span className="text-caption truncate">{tab.name}</span>
              <button
                type="button"
                aria-label={`关闭 ${tab.name}`}
                title="关闭（也可按鼠标中键）"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.projectId);
                }}
                className="w-4 h-4 rounded flex items-center justify-center shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-destructive/20 hover:text-destructive transition-opacity duration-fast"
              >
                <X className="w-3 h-3" aria-hidden />
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onNewTab}
        aria-label="新建工作流"
        title="新建工作流"
        className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 text-muted-foreground hover:text-primary hover:bg-secondary/50 transition-colors duration-fast"
      >
        <Plus className="w-4 h-4" aria-hidden />
      </button>
    </div>
  );
}
