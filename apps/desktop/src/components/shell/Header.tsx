import { useNavigate } from "react-router-dom";
import { useUIStore } from "@/stores/uiStore";
import Logo from "./Logo";
import NavRail from "./NavRail";
import UserMenu from "./UserMenu";

export default function Header() {
  const setActiveNav = useUIStore((s) => s.setActiveNav);
  const navigate = useNavigate();

  return (
    <header className="absolute top-0 left-0 right-0 z-20 h-20 w-full flex items-center justify-between gap-4 px-6 pointer-events-none">
      <div className="pointer-events-auto">
        <Logo onClick={() => {
          setActiveNav("home");
          navigate("/app/home");
        }} />
      </div>
      <div className="flex-1 flex justify-center pointer-events-auto">
        <NavRail />
      </div>
      <div className="pointer-events-auto">
        <UserMenu />
      </div>
    </header>
  );
}
