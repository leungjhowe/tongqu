import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { useAuthStore } from "@/stores/authStore";
import Login from "@/pages/Login";
import AppShell from "@/pages/AppShell";
import WorkspaceProject from "@/pages/WorkspaceProject";
import AssetsPage from "@/pages/AssetsPage";
import TemplatesPage from "@/pages/TemplatesPage";
import MapPage from "@/pages/MapPage";
import { DashboardHome, WorkspacePage, ComingSoon } from "@/components/shell";

/** 路由守卫：未登录跳 /login */
export function ProtectedRoute({ children }: { children?: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return children ? <>{children}</> : <Outlet />;
}

/** 根路径重定向：已登录进 /app/home，未登录进 /login */
function RootRedirect() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return <Navigate to={isAuthenticated ? "/app/home" : "/login"} replace />;
}

function PlaceholderPage({ title }: { title: string }) {
  return <ComingSoon title={title} />;
}

export function AppRouter() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Navigate to="home" replace />} />
          <Route path="home" element={<DashboardHome />} />
          <Route path="workspace" element={<WorkspacePage />} />
          <Route path="workspace/:id" element={<WorkspaceProject />} />
          <Route path="map" element={<MapPage />} />
          <Route path="assets" element={<AssetsPage />} />
          <Route path="templates" element={<TemplatesPage />} />
        </Route>
      </Route>
      <Route path="/" element={<RootRedirect />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}