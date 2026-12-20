import { Outlet, useLocation } from "react-router-dom";
import { ChevronRight, PanelLeft } from "lucide-react";
import { NAV_ITEMS } from "@tongqu/shared";
import { Header } from "@/components/shell";

export default function AppShell() {
  const { pathname } = useLocation();
  const isWorkspace = pathname.startsWith("/app/workspace/") || pathname.startsWith("/app/lite/");
  const active = NAV_ITEMS.find((item) => pathname.startsWith(`/app/${item.key}`));
  return (
    <div className="app-shell" data-workspace={isWorkspace || undefined}>
      <a href="#app-content" className="skip-link">跳到主要内容</a>
      <Header />
      <div className="app-shell__viewport">
        {!isWorkspace && <div className="app-contextbar"><PanelLeft size={14} aria-hidden /><span>工作空间</span><ChevronRight size={12} aria-hidden /><span className="app-contextbar__current">{active?.label ?? "工作流"}</span></div>}
        <div id="app-content" className="app-shell__content" tabIndex={-1}><Outlet /></div>
      </div>
    </div>
  );
}
