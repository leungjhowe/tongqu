import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, LogOut, Settings, User as UserIcon } from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import SettingsModal from "./SettingsModal";

export default function UserMenu() {
  const username = useAuthStore((s) => s.user?.username);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
      const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
      let nextIndex = currentIndex;
      if (event.key === "ArrowDown") nextIndex = (currentIndex + 1 + items.length) % items.length;
      else if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + items.length) % items.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = items.length - 1;
      else return;
      event.preventDefault();
      items[nextIndex]?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleLogout = () => {
    setOpen(false);
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <>
      <div className="user-menu" ref={menuRef} onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
        <button
          ref={triggerRef}
          id={`${menuId}-trigger`}
          type="button"
          className="user-menu__trigger"
          onClick={(event) => { setInstant(event.detail === 0); setOpen((value) => !value); }}
          aria-haspopup="menu"
          aria-controls={menuId}
          aria-expanded={open}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setInstant(true);
              setOpen(true);
            }
          }}
        >
          <span className="user-menu__avatar" aria-hidden="true">{username?.trim().slice(0, 1).toUpperCase() || <UserIcon size={15} />}</span>
          <span className="user-menu__identity"><span className="user-menu__name">{username || "访客"}</span><span className="user-menu__role">工作区账户</span></span>
          <ChevronDown className="user-menu__chevron" size={14} aria-hidden="true" />
        </button>
        {open && (
          <div id={menuId} role="menu" aria-labelledby={`${menuId}-trigger`} className="user-menu__popup" data-instant={instant}>
            <div className="user-menu__summary"><span className="user-menu__summary-label">当前会话</span><strong>{username || "访客"}</strong><span>本地工作区</span></div>
            <div className="user-menu__rule" role="separator" />
            <button
              ref={firstItemRef}
              type="button"
              role="menuitem"
              className="user-menu__item"
              onClick={() => { setOpen(false); setShowSettings(true); }}
            >
              <Settings size={15} aria-hidden="true" />设置
            </button>
            <button type="button" role="menuitem" className="user-menu__item user-menu__item--danger" onClick={handleLogout}>
              <LogOut size={15} aria-hidden="true" />退出登录
            </button>
          </div>
        )}
      </div>
      <SettingsModal open={showSettings} onClose={() => setShowSettings(false)} />
    </>
  );
}
