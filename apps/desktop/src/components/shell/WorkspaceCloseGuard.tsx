import { useCallback, useEffect, useState } from "react";
import { useWorkspaceTabsStore } from "@/stores/workspaceTabsStore";
import { saveWorkspace } from "@/lib/workspaceSaveRegistry";
import UnsavedChangesModal from "./UnsavedChangesModal";

/** 是否运行在 Tauri 桌面端（与 data-core 的判据保持一致）。 */
function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && !!(window as any).__TAURI_INTERNALS__;
}

/**
 * 全局关闭守卫 —— 接管三件事：
 *
 * 1. **Ctrl+S / Cmd+S**：保存当前激活标签
 * 2. **Tauri 窗口关闭拦截**：有 dirty 标签时先弹确认框
 * 3. **渲染确认框**并接线「保存 / 不保存 / 取消」
 *
 * ## 为什么放在 App 层而不是 WorkspaceHost
 *
 * 用户可能在 `/app/home` / `/app/map` / `/app/assets` 关闭窗口 —— 这些路由下
 * `WorkspaceHost` 根本不在 DOM 里，但标签（及它们的未保存改动）仍然存在。
 * 守卫必须是全局的。
 *
 * ## 为什么 Ctrl+S 只在这里监听一次
 *
 * keep-alive 下多个 `WorkspaceProject` 实例同时在 DOM 里，每个实例都挂监听
 * 的话一次按键会被处理 N 次。放在守卫里按 `activeId` 精确定位，只存一次。
 */
export default function WorkspaceCloseGuard() {
  const tabs = useWorkspaceTabsStore((s) => s.tabs);
  const activeId = useWorkspaceTabsStore((s) => s.activeId);
  const closeRequest = useWorkspaceTabsStore((s) => s.closeRequest);
  const [busy, setBusy] = useState(false);

  /* ---------------- Ctrl+S / Cmd+S 显式保存 ---------------- */
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() !== "s") return;
      e.preventDefault();
      const { activeId: current, tabs: list } = useWorkspaceTabsStore.getState();
      if (!current) return;
      const target = list.find((t) => t.projectId === current);
      // 没有未保存改动就不重复落库
      if (!target?.dirty) return;
      void saveWorkspace(current);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  /* ---------------- Tauri 窗口关闭拦截 ---------------- */
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;

    void (async () => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const un = await getCurrentWindow().onCloseRequested((event) => {
          const dirtyIds = useWorkspaceTabsStore
            .getState()
            .tabs.filter((t) => t.dirty)
            .map((t) => t.projectId);
          // 没有未保存改动 → 不拦截，让 Tauri 正常关窗
          if (dirtyIds.length === 0) return;
          // 有改动 → 拦下来，弹确认框（确认框里选「保存 / 不保存」后
          // 调 destroy() 真正关窗）
          event.preventDefault();
          useWorkspaceTabsStore
            .getState()
            .setCloseRequest({ kind: "window", dirtyIds });
        });
        if (disposed) {
          un();
          return;
        }
        unlisten = un;
      } catch (e) {
        // 监听注册失败不能阻塞应用 —— 退化为「关窗不确认」
        console.warn("[workspace] 注册窗口关闭拦截失败:", e);
      }
    })();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  /** 真正执行关闭动作（按 closeRequest.kind 分派）。 */
  const performClose = useCallback(async () => {
    const store = useWorkspaceTabsStore.getState();
    const req = store.closeRequest;
    if (!req) return;
    if (req.kind === "tab") {
      store.closeTab(req.projectId);
      store.cancelCloseRequest();
      return;
    }
    if (req.kind === "others") {
      store.closeOthers(req.keepId);
      store.cancelCloseRequest();
      return;
    }
    // window：先销毁窗口（destroy 之前不能清 closeRequest，否则窗口还开着但状态已丢）
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().destroy();
    } catch (e) {
      console.warn("[workspace] 关闭窗口失败:", e);
    }
    store.cancelCloseRequest();
  }, []);

  /** 「保存」：全部脏标签保存成功才继续关闭；失败则保持弹窗让用户重试。 */
  const handleSave = useCallback(async () => {
    const req = useWorkspaceTabsStore.getState().closeRequest;
    if (!req || busy) return;
    const ids =
      req.kind === "tab" ? [req.projectId] : req.dirtyIds;
    setBusy(true);
    try {
      const results = await Promise.all(ids.map((pid) => saveWorkspace(pid)));
      if (results.some((ok) => !ok)) {
        // 保存失败 → 不关，保留弹窗，用户可重试或选「不保存」
        console.warn("[workspace] 保存未全部成功，已取消关闭");
        return;
      }
      await performClose();
    } finally {
      setBusy(false);
    }
  }, [busy, performClose]);

  /** 「不保存」：丢弃改动直接关闭。 */
  const handleDiscard = useCallback(() => {
    if (busy) return;
    void performClose();
  }, [busy, performClose]);

  /** 「取消」：什么都不做。 */
  const handleCancel = useCallback(() => {
    if (busy) return;
    useWorkspaceTabsStore.getState().cancelCloseRequest();
  }, [busy]);

  /* ---------------- 确认框文案 ---------------- */
  let title = "";
  let description = "";
  let dirtyNames: string[] = [];
  if (closeRequest) {
    if (closeRequest.kind === "tab") {
      const name =
        tabs.find((t) => t.projectId === closeRequest.projectId)?.name ??
        closeRequest.projectId;
      title = `关闭「${name}」`;
      description = "该工作流有未保存的改动，关闭后将丢失。要先保存吗？";
    } else if (closeRequest.kind === "others") {
      title = "关闭其它工作流";
      description = "以下工作流有未保存的改动，关闭后将丢失。要先保存吗？";
      dirtyNames = closeRequest.dirtyIds.map(
        (pid) => tabs.find((t) => t.projectId === pid)?.name ?? pid,
      );
    } else {
      title = "关闭应用";
      description = "以下工作流有未保存的改动，关闭后将丢失。要先保存吗？";
      dirtyNames = closeRequest.dirtyIds.map(
        (pid) => tabs.find((t) => t.projectId === pid)?.name ?? pid,
      );
    }
  }

  return (
    <UnsavedChangesModal
      open={!!closeRequest}
      title={title}
      description={description}
      dirtyNames={dirtyNames}
      busy={busy}
      onSave={() => void handleSave()}
      onDiscard={handleDiscard}
      onCancel={handleCancel}
    />
  );
}
