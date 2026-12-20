import type { ReactNode } from "react";
import type { NavKey } from "@tongqu/shared";

interface NavCapsuleProps { navKey: NavKey; label: string; icon: ReactNode; active: boolean; onSelect: (key: NavKey) => void; }

export default function NavCapsule({ navKey, label, icon, active, onSelect }: NavCapsuleProps) {
  return (
    <button type="button" className="app-nav__item" data-route={navKey} data-active={active || undefined} aria-current={active ? "page" : undefined} onClick={() => onSelect(navKey)} title={label}>
      {icon}<span>{label}</span>
    </button>
  );
}
