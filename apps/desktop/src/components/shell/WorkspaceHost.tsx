import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import WorkspaceProject from "@/pages/WorkspaceProject";
import WorkspaceTabBar from "./WorkspaceTabBar";
import NewProjectModal from "./NewProjectModal";
import { useWorkspaceTabsStore } from "@/stores/workspaceTabsStore";
import { getProjectById, type Project } from "@tongqu/data-core";

/**
 * 多工作流宿主 —— 标签栏 + keep-alive 画布容器。
 *
 * ## 为什么不用 `display: none` 隐藏后台标签
 *
 * React Flow 靠 `ResizeObserver` 拿容器尺寸决定节点位置与视口。
 * `display: none` 会让容器变成 0×0，切回来时节点尺寸/视口全乱、
 * 有时整块画布空白。所以后台实例用 `visibility: hidden` +
 * `position: absolute` 叠在同一位置 —— 尺寸仍在、只是看不见，
 * 切回来零延迟、状态零丢失。
 *
 * ## 为什么不用路由切换实现多标签
 *
 * 路由一切换组件就卸载，graph / 执行产出 / 节点对话 / 操作历史全部蒸发，
 * 回来要重新从数据库加载。keep-alive 让 8 个状态 hook 原样保留，
 * 切换是纯 CSS 切换。
 *
 * ## 路由同步
 *
 * URL 仍然是 `/app/workspace/:id` —— 激活标签变化时 `navigate` 同步，
 * 这样刷新页面 / 分享链接 / 浏览器前进后退都还能定位到同一个工作流。
 */
export default function WorkspaceHost() {
  const { id: routeId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const tabs = useWorkspaceTabsStore((s) => s.tabs);
  const activeId = useWorkspaceTabsStore((s) => s.activeId);
  const openTab = useWorkspaceTabsStore((s) => s.openTab);
  const [modalOpen, setModalOpen] = useState(false);

  /**
   * 直接命中 URL 进来（刷新 / 分享链接）时，把路由里的 id 补成标签。
   * store 里已有同名标签则只激活，不会重复添加。
   */
  useEffect(() => {
    if (!routeId) return;
    if (tabs.some((t) => t.projectId === routeId)) {
      if (activeId !== routeId) openTab(routeId, "");
      return;
    }
    let cancelled = false;
    void getProjectById(routeId)
      .then((p: Project | null) => {
        if (cancelled || !p) return;
        openTab(p.id, p.name);
      })
      .catch(() => {
        // 读不到项目就不开标签 —— WorkspaceProject 自己会渲染「项目不存在」
        if (!cancelled) openTab(routeId, routeId);
      });
    return () => {
      cancelled = true;
    };
    // 只在 routeId 变化时跑；tabs / activeId 的变化由下面的同步 effect 负责
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId]);

  /** 激活标签 → URL 同步（保持刷新后能定位） */
  useEffect(() => {
    if (!activeId || activeId === routeId) return;
    navigate(`/app/workspace/${activeId}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  return (
    // pt-20 让出全局 Header（h-20 absolute 浮在顶部）—— 工作区是沉浸式全屏，
    // Header 不占布局流，标签栏必须自己避开，否则被 NavRail 盖住点不到。
    <div className="h-full w-full flex flex-col min-h-0 bg-background pt-20">
      <WorkspaceTabBar onNewTab={() => setModalOpen(true)} />

      {/* keep-alive 容器：所有打开的实例同时在 DOM 里，只有激活的可见 */}
      <div className="relative flex-1 min-h-0">
        {tabs.map((tab) => {
          const isActive = tab.projectId === activeId;
          return (
            <div
              key={tab.projectId}
              className="absolute inset-0"
              // ⚠️ 不能用 display:none —— React Flow 的 ResizeObserver
              //    会读到 0×0，切回来节点尺寸与视口全乱。
              style={{
                visibility: isActive ? "visible" : "hidden",
                // 后台实例不接收指针事件，避免遮挡前台
                pointerEvents: isActive ? "auto" : "none",
              }}
              // 后台实例移出无障碍树（放在属性上，不能放进 style 对象）
              aria-hidden={!isActive}
            >
              <WorkspaceProject projectId={tab.projectId} />
            </div>
          );
        })}

        {tabs.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-body text-muted-foreground">
            没有打开的工作流，点右上角「+」新建一个
          </div>
        )}
      </div>

      <NewProjectModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={(project: Project) => {
          setModalOpen(false);
          openTab(project.id, project.name);
          navigate(`/app/workspace/${project.id}`, { replace: true });
        }}
      />
    </div>
  );
}
