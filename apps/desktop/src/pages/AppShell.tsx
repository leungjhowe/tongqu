import { Outlet, useLocation } from "react-router-dom";
import { Backdrop, Header } from "@/components/shell";

export default function AppShell() {
  const { pathname } = useLocation();
  const isWorkspace = pathname.startsWith("/app/workspace/");

  return (
    <div className="relative h-screen bg-background text-foreground overflow-hidden">
      {!isWorkspace && <Backdrop />}
      <Header />
      <div className={`absolute inset-0 ${isWorkspace ? '' : 'pt-20'}`}>
        <Outlet />
      </div>
    </div>
  );
}
