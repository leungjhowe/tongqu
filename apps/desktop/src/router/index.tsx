import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { lazy } from "react";
import { useAuthStore } from "@/stores/authStore";

const Login = lazy(() => import("@/pages/Login"));
const AppShell = lazy(() => import("@/pages/AppShell"));
const AssetsPage = lazy(() => import("@/pages/AssetsPage"));
const TemplatesPage = lazy(() => import("@/pages/TemplatesPage"));
const MapPage = lazy(() => import("@/pages/MapPage"));
const DashboardHome = lazy(() => import("@/components/shell/DashboardHome"));
const WorkspacePage = lazy(() => import("@/components/shell/WorkspacePage"));
const WorkspaceHost = lazy(() => import("@/components/shell/WorkspaceHost"));
const LiteGraphPage = lazy(() => import("@/pages/LiteGraphPage"));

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

export function AppRouter() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Navigate to="home" replace />} />
          <Route path="home" element={<DashboardHome />} />
          <Route path="workspace" element={<WorkspacePage />} />
          <Route path="workspace/:id" element={<WorkspaceHost />} />
          {/* litegraph 隔离原型：与现有 React Flow 画布并存，验证 pan 手感与节点可画性 */}
          <Route path="lite/:id" element={<LiteGraphPage />} />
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
