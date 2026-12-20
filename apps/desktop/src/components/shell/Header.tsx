import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { HardDrive, Moon, Plus, Sun } from "lucide-react";
import { useUIStore } from "@/stores/uiStore";
import { useTheme } from "@/hooks/useTheme";
import Logo from "./Logo";
import NavRail from "./NavRail";
import UserMenu from "./UserMenu";
import NewProjectModal from "./NewProjectModal";

export default function Header() {
  const setActiveNav = useUIStore((s) => s.setActiveNav);
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const [creating, setCreating] = useState(false);
  const themeLabel = theme === "dark" ? "切换浅色外观" : "切换深色外观";

  return (
    <header className="app-header" aria-label="通衢工作台">
      <Logo onClick={() => { setActiveNav("home"); navigate("/app/home"); }} />
      <button type="button" className="app-header__create" onClick={() => setCreating(true)} title="新建工作流" aria-label="新建工作流"><Plus size={16} aria-hidden /><span>新建工作流</span></button>
      <div className="app-header__section-label" aria-hidden>工作空间</div>
      <NavRail />
      <div className="app-header__foot">
        <div className="app-header__local"><HardDrive size={14} aria-hidden /><span>本地工作空间</span><button type="button" className="app-header__theme" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>{theme === "dark" ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />}</button></div>
        <UserMenu />
      </div>
      <NewProjectModal open={creating} onClose={() => setCreating(false)} onCreated={(project) => { setCreating(false); setActiveNav("workspace"); navigate(`/app/workspace/${project.id}`); }} />
    </header>
  );
}
