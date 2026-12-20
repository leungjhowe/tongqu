import { useEffect, useRef } from "react";
import { Plus, Save, X, Workflow } from "lucide-react";
import { useWorkspaceTabsStore } from "@/stores/workspaceTabsStore";
import { saveWorkspace } from "@/lib/workspaceSaveRegistry";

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
 * - 未保存改动显示圆点；右侧保存按钮（仅 dirty 时可点）+ Ctrl+S 保存
 * - 标签过多时横向滚动，激活标签自动滚入视口
 * - 双击标签关闭其它标签（浏览器惯例）
 *
 * 标签顺序按打开时间固定 —— 点击不重排，避免「点一下标签就跳位」。
 */
export default function WorkspaceTabBar({ onNewTab }: WorkspaceTabBarProps) {
  const tabs = useWorkspaceTabsStore((s) => s.tabs);
  const activeId = useWorkspaceTabsStore((s) => s.activeId);
  const setActive = useWorkspaceTabsStore((s) => s.setActive);
  const requestCloseTab = useWorkspaceTabsStore((s) => s.requestCloseTab);
  const requestCloseOthers = useWorkspaceTabsStore((s) => s.requestCloseOthers);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef<HTMLDivElement | null>(null);

  const activeTab = tabs.find((t) => t.projectId === activeId);
  const canSave = !!activeTab?.dirty;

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
      className="workflow-tabs flex items-center shrink-0"
      role="tablist"
      aria-label="已打开的工作流"
    >
      <div
        ref={scrollerRef}
        className="flex min-h-11 flex-1 min-w-0 items-center gap-1.5 overflow-x-auto overflow-y-visible px-1 py-1 [&::-webkit-scrollbar]:h-0"
      >
        {tabs.map((tab) => {
          const isActive = tab.projectId === activeId;
          return (
            <div
              key={tab.projectId}
              ref={isActive ? activeTabRef : null}
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              title={tab.name}
              onClick={() => setActive(tab.projectId)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
                  e.preventDefault();
                  const current = tabs.findIndex((item) => item.projectId === tab.projectId);
                  const index = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1
                    : (current + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
                  const next = tabs[index];
                  if (next) {
                    setActive(next.projectId);
                    (scrollerRef.current?.children[index] as HTMLElement | undefined)?.focus();
                  }
                }
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setActive(tab.projectId);
                }
              }}
              // 中键关闭（浏览器标签页惯例）—— 有未保存改动会先弹确认框
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  requestCloseTab(tab.projectId);
                }
              }}
              onDoubleClick={() => requestCloseOthers(tab.projectId)}
              className={`workflow-tabs__tab group flex min-h-9 items-center gap-2 rounded-md border px-3 shrink-0 max-w-[240px] cursor-pointer select-none transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                isActive
                  ? "bg-secondary border-border text-foreground"
                  : "bg-transparent border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/50"
              }`}
            >
              <Workflow className="workflow-tabs__icon" aria-hidden />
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
                  requestCloseTab(tab.projectId);
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded opacity-100 transition-colors hover:bg-destructive/20 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
              >
                <X className="w-3 h-3" aria-hidden />
              </button>
            </div>
          );
        })}
      </div>

      {/* 保存按钮 —— 仅当前激活标签有未保存改动时可点 */}
      <button
        type="button"
        onClick={() => {
          if (activeId) void saveWorkspace(activeId);
        }}
        disabled={!canSave}
        aria-label="保存"
        title="保存 (Ctrl+S)"
        className={`ui-icon-button ${
          canSave
            ? "text-primary hover:bg-secondary/50"
            : "text-muted-foreground/40 cursor-not-allowed"
        }`}
      >
        <Save className="w-4 h-4" aria-hidden />
      </button>

      <button
        type="button"
        onClick={onNewTab}
        aria-label="新建工作流"
        title="新建工作流"
        className="ui-icon-button"
      >
        <Plus className="w-4 h-4" aria-hidden />
      </button>
    </div>
  );
}
