import { useLocation, useNavigate } from "react-router-dom";
import { NAV_ITEMS, type NavKey } from "@tongqu/shared";
import { HomeIcon, LayoutIcon, ArchiveIcon, LayersIcon, GlobeIcon } from "lucide-react";
import { useUIStore } from "@/stores/uiStore";
import NavCapsule from "./NavCapsule";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = { HomeIcon, LayoutIcon, ArchiveIcon, LayersIcon, GlobeIcon };
const ROUTE_BY_KEY: Record<NavKey, string> = { home: "/app/home", workspace: "/app/workspace", map: "/app/map", assets: "/app/assets", templates: "/app/templates" };

export default function NavRail() {
  const { pathname } = useLocation();
  const setActiveNav = useUIStore((s) => s.setActiveNav);
  const navigate = useNavigate();
  return (
    <nav className="app-nav" aria-label="主导航">
      {NAV_ITEMS.map((item) => {
        const Icon = ICONS[item.icon] ?? LayersIcon;
        const active = pathname === ROUTE_BY_KEY[item.key] || pathname.startsWith(`${ROUTE_BY_KEY[item.key]}/`) || (item.key === "workspace" && pathname.startsWith("/app/lite/"));
        return <NavCapsule key={item.key} navKey={item.key} label={item.label} icon={<Icon className="app-nav__icon" aria-hidden />} active={active} onSelect={(key) => { setActiveNav(key); navigate(ROUTE_BY_KEY[key]); }} />;
      })}
    </nav>
  );
}
