import { BrowserRouter } from "react-router-dom";
import { Suspense } from "react";
import { AppRouter } from "@/router";
import { WorkspaceCloseGuard } from "@/components/shell";

export default function App() {
  return (
    <BrowserRouter>
      <Suspense
        fallback={
          <main className="route-loading" role="status">
            <span className="route-loading__mark" aria-hidden />
            <span>正在打开工作区…</span>
          </main>
        }
      >
        <AppRouter />
      </Suspense>
      {/* 全局关闭守卫：Ctrl+S 保存 + 窗口关闭拦截 + 未保存确认框。
          必须放在 App 层 —— 用户可能在 /app/home 等非工作区路由关闭窗口。 */}
      <WorkspaceCloseGuard />
    </BrowserRouter>
  );
}
