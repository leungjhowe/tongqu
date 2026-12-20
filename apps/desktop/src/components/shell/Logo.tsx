import { APP_NAME } from "@tongqu/shared";
import { Route } from "lucide-react";

interface LogoProps { onClick?: () => void; }

export default function Logo({ onClick }: LogoProps) {
  return (
    <button type="button" className="app-brand" onClick={onClick} aria-label={APP_NAME} title={APP_NAME}>
      <span className="app-brand__mark" aria-hidden><Route size={18} strokeWidth={1.7} /></span>
      <span className="app-brand__lockup"><span className="app-brand__name">通衢</span><span className="app-brand__description">交通分析工作台</span></span>
    </button>
  );
}
