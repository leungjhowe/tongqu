import { create } from "zustand";

/**
 * 多工作流标签栏状态（ComfyUI 逻辑）。
 *
 * ## 设计要点
 *
 * **标签只存元数据，不存 graph。** graph / 执行状态 / 节点对话 / 操作历史
 * 全部留在各自 `WorkspaceProject` 实例的 hooks 里 —— 标签 store 只负责
 * 「哪些工作流开着、哪个在前台、谁有未保存改动」。
 *
 * 真正的 keep-alive 由 `WorkspaceHost` 实现：它把所有打开的
 * `WorkspaceProject` 同时渲染进 DOM，非激活的用 `visibility: hidden`
 * 隐藏（**不能用 `display: none`** —— React Flow 的 ResizeObserver 会读到
 * 0×0，节点尺寸与视口全乱）。这样切标签既不卸载实例、也不重新加载 graph。
 *
 * ## 存储
 *
 * 标签栏是 session 级 UI 状态，**不进数据库**：
 * - 桌面端 SQLite 与网页端 IndexedDB 两套存储由 data-core 的 `db.ts` 分叉，
 *   标签栏不碰它，省掉一套迁移；
 * - 用 **sessionStorage** 而非内存 —— F5 刷新会清空内存 store，用户开着的
 *   标签会全丢；sessionStorage 跨刷新存活、关窗口即清，正好匹配「一个工作
 *   会话」的语义。
 *
 * 每个标签背后的工作流走 **ComfyUI 式「未保存」模型**：改动只留内存并标记
 * `dirty`，只有显式保存（Ctrl+S / 保存按钮 / 关闭确认框选「保存」）才落库。
 * 关标签 / 关窗口时若有 dirty，会先弹确认框（见 `WorkspaceCloseGuard`）。
 */

/** sessionStorage 键。 */
const STORAGE_KEY = "tps-workspace-tabs";

/** 单个标签的元数据。 */
export interface WorkspaceTab {
  /** 对应 projects.id */
  projectId: string;
  /** 显示名（跟随项目重命名同步） */
  name: string;
  /** 是否有未落库的 graph 改动 */
  dirty: boolean;
  /** 打开时间戳 —— 标签按它排序，保证顺序稳定不跳动 */
  openedAt: number;
}

/**
 * 待用户确认的关闭请求。
 *
 * - `tab`：关闭单个标签
 * - `others`：关闭除 `keepId` 外的全部标签，`dirtyIds` 是其中有未保存改动的
 * - `window`：关闭应用窗口，`dirtyIds` 是**所有**有未保存改动的标签
 */
export type WorkspaceCloseRequest =
  | { kind: "tab"; projectId: string }
  | { kind: "others"; keepId: string; dirtyIds: string[] }
  | { kind: "window"; dirtyIds: string[] };

interface WorkspaceTabsState {
  tabs: WorkspaceTab[];
  /** 当前前台标签的 projectId；null 表示一个都没开 */
  activeId: string | null;
  /**
   * 待用户确认的关闭请求 —— 有未保存改动时才产生。
   *
   * 由 `WorkspaceCloseGuard` 渲染确认框（保存 / 不保存 / 取消）。
   * `null` 表示当前没有待确认的关闭请求。
   */
  closeRequest: WorkspaceCloseRequest | null;

  /**
   * 打开（或激活）一个工作流标签。
   *
   * 已存在则只激活，不改顺序 —— 避免「点一下标签就跳位」。
   *
   * @param projectId 项目 id
   * @param name 项目名（已存在时忽略，沿用 store 里的名字）
   */
  openTab: (projectId: string, name: string) => void;
  /** 关闭标签。返回关闭后应激活的 projectId（null 表示没标签了）。 */
  closeTab: (projectId: string) => string | null;
  /** 激活指定标签（不改变标签顺序）。 */
  setActive: (projectId: string) => void;
  /** 标记某个标签是否有未保存改动。 */
  setDirty: (projectId: string, dirty: boolean) => void;
  /** 同步项目重命名到标签。 */
  renameTab: (projectId: string, name: string) => void;
  /** 关闭除指定标签外的全部标签。 */
  closeOthers: (projectId: string) => void;
  /** 关闭全部标签。 */
  closeAll: () => void;

  /**
   * 请求关闭一个标签。
   *
   * 无未保存改动 → 直接关闭；有改动 → 挂起为 `closeRequest` 等用户确认。
   */
  requestCloseTab: (projectId: string) => void;
  /** 请求关闭除指定标签外的全部标签（有脏标签时挂起为 `closeRequest`）。 */
  requestCloseOthers: (projectId: string) => void;
  /** 直接设置关闭请求（窗口关闭拦截用 —— 它不经过标签栏）。 */
  setCloseRequest: (request: WorkspaceCloseRequest | null) => void;
  /** 取消待确认的关闭请求（用户点「取消」）。 */
  cancelCloseRequest: () => void;
}

/**
 * 从 sessionStorage 读回标签。
 *
 * `dirty` 一律重置为 false —— 刷新后实例重新挂载，防抖保存已经 flush，
 * 内存里的脏标记不再可信。
 *
 * 任何解析失败都静默回退空态：标签栏丢了只是体验降级，不能让应用崩。
 */
function loadFromSession(): { tabs: WorkspaceTab[]; activeId: string | null } {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return { tabs: [], activeId: null };
    const parsed = JSON.parse(raw) as {
      tabs?: unknown;
      activeId?: unknown;
    } | null;
    if (!parsed || !Array.isArray(parsed.tabs)) {
      return { tabs: [], activeId: null };
    }
    const tabs: WorkspaceTab[] = parsed.tabs
      .filter(
        (t): t is { projectId: string; name?: unknown; openedAt?: unknown } =>
          !!t &&
          typeof t === "object" &&
          typeof (t as { projectId?: unknown }).projectId === "string",
      )
      .map((t) => ({
        projectId: t.projectId,
        name: typeof t.name === "string" ? t.name : t.projectId,
        dirty: false,
        openedAt: typeof t.openedAt === "number" ? t.openedAt : 0,
      }));
    const activeId =
      typeof parsed.activeId === "string" &&
      tabs.some((t) => t.projectId === parsed.activeId)
        ? parsed.activeId
        : (tabs[0]?.projectId ?? null);
    return { tabs, activeId };
  } catch {
    return { tabs: [], activeId: null };
  }
}

/** 写回 sessionStorage。配额满等失败静默忽略 —— 只影响刷新后恢复。 */
function saveToSession(tabs: WorkspaceTab[], activeId: string | null): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ tabs, activeId }));
  } catch {
    // ignore
  }
}

/**
 * 关闭标签后该激活谁 —— 优先左邻居，没有则右邻居，都没有则 null。
 *
 * 抽成纯函数便于单测（`workspaceTabsStore.test.ts`）。
 */
export function pickNextActive(
  tabs: WorkspaceTab[],
  closingId: string,
  activeId: string | null,
): string | null {
  if (tabs.length <= 1) return null;
  const idx = tabs.findIndex((t) => t.projectId === closingId);
  if (idx === -1) return activeId;
  // 关的是当前标签 → 交给邻居；关的是后台标签 → 前台保持不动
  if (closingId !== activeId) return activeId;
  const left = tabs[idx - 1];
  const right = tabs[idx + 1];
  return (left ?? right)?.projectId ?? null;
}

export const useWorkspaceTabsStore = create<WorkspaceTabsState>((set, get) => {
  /** set 之后顺手落 sessionStorage —— 标签是 session 级 UI 状态。 */
  const commit = (next: { tabs: WorkspaceTab[]; activeId: string | null }) => {
    set(next);
    saveToSession(next.tabs, next.activeId);
  };

  return {
    ...loadFromSession(),
    closeRequest: null,

    openTab: (projectId, name) => {
      const { tabs, activeId } = get();
      const exists = tabs.some((t) => t.projectId === projectId);
      if (exists) {
        if (activeId === projectId) return;
        commit({ tabs, activeId: projectId });
        return;
      }
      commit({
        tabs: [...tabs, { projectId, name, dirty: false, openedAt: Date.now() }],
        activeId: projectId,
      });
    },

    closeTab: (projectId) => {
      const { tabs, activeId } = get();
      const nextActive = pickNextActive(tabs, projectId, activeId);
      commit({
        tabs: tabs.filter((t) => t.projectId !== projectId),
        activeId: nextActive,
      });
      return nextActive;
    },

    setActive: (projectId) => {
      const { tabs, activeId } = get();
      if (activeId === projectId) return;
      if (!tabs.some((t) => t.projectId === projectId)) return;
      commit({ tabs, activeId: projectId });
    },

    setDirty: (projectId, dirty) => {
      const { tabs, activeId } = get();
      const target = tabs.find((t) => t.projectId === projectId);
      // 无变化直接返回 —— 否则每次 persistGraph 都会触发全量重渲染
      if (!target || target.dirty === dirty) return;
      // dirty 不落 sessionStorage（刷新后一律重置为 false）
      set({
        tabs: tabs.map((t) => (t.projectId === projectId ? { ...t, dirty } : t)),
      });
    },

    renameTab: (projectId, name) => {
      const { tabs, activeId } = get();
      const target = tabs.find((t) => t.projectId === projectId);
      if (!target || target.name === name) return;
      commit({
        tabs: tabs.map((t) => (t.projectId === projectId ? { ...t, name } : t)),
        activeId,
      });
    },

    closeOthers: (projectId) => {
      const { tabs } = get();
      const keep = tabs.find((t) => t.projectId === projectId);
      if (!keep) return;
      commit({ tabs: [keep], activeId: projectId });
    },

    closeAll: () => {
      commit({ tabs: [], activeId: null });
    },

    requestCloseTab: (projectId) => {
      const { tabs } = get();
      const target = tabs.find((t) => t.projectId === projectId);
      if (!target) return;
      // 没有未保存改动 → 直接关，不打扰用户
      if (!target.dirty) {
        get().closeTab(projectId);
        return;
      }
      set({ closeRequest: { kind: "tab", projectId } });
    },

    requestCloseOthers: (projectId) => {
      const { tabs } = get();
      if (!tabs.some((t) => t.projectId === projectId)) return;
      const dirtyIds = tabs
        .filter((t) => t.projectId !== projectId && t.dirty)
        .map((t) => t.projectId);
      if (dirtyIds.length === 0) {
        get().closeOthers(projectId);
        return;
      }
      set({ closeRequest: { kind: "others", keepId: projectId, dirtyIds } });
    },

    setCloseRequest: (request) => {
      set({ closeRequest: request });
    },

    cancelCloseRequest: () => {
      set({ closeRequest: null });
    },
  };
});
