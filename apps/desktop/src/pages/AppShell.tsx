import { Outlet, useLocation } from "react-router-dom";
import { ChevronRight, PanelLeft } from "lucide-react";
import { NAV_ITEMS } from "@tongqu/shared";
import { Header } from "@/components/shell";
import WorkspaceHost from "@/components/shell/WorkspaceHost";

export default function AppShell() {
  const { pathname } = useLocation();
  const isWorkspace = pathname.startsWith("/app/workspace/") || pathname.startsWith("/app/lite/");
  const isWorkspaceMap = pathname.startsWith("/app/map");
  const active = NAV_ITEMS.find((item) => pathname.startsWith(`/app/${item.key}`));
  return (
    <div className="app-shell" data-workspace={isWorkspace || undefined} data-editor-visible={pathname.startsWith("/app/workspace/") && pathname !== "/app/workspace"} data-editor-preserved={pathname.startsWith("/app/map")}>
      <a href="#app-content" className="skip-link">跳到主要内容</a>
      <Header />
      <div className="app-shell__viewport">
        {!isWorkspace && !isWorkspaceMap && <div className="app-contextbar"><PanelLeft size={14} aria-hidden /><span>工作空间</span><ChevronRight size={12} aria-hidden /><span className="app-contextbar__current">{active?.label ?? "工作流"}</span></div>}
        <div id="app-content" className="app-shell__content relative" tabIndex={-1}>
          {(pathname.startsWith('/app/workspace') || pathname.startsWith('/app/map')) && <div className="workspace-keepalive absolute inset-0 z-0" style={{ visibility: pathname.startsWith('/app/workspace/') && pathname !== '/app/workspace' ? 'visible' : 'hidden', pointerEvents: pathname.startsWith('/app/workspace/') && pathname !== '/app/workspace' ? 'auto' : 'none' }} aria-hidden={!(pathname.startsWith('/app/workspace/') && pathname !== '/app/workspace')}><WorkspaceHost /></div>}
          {pathname.startsWith('/app/map') || pathname === '/app/workspace' ? <div className="absolute inset-0 z-10 bg-background"><Outlet /></div> : !pathname.startsWith('/app/workspace/') ? <Outlet /> : null}
        </div>
      </div>
    </div>
  );
}
