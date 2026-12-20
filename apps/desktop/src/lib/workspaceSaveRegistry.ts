/**
 * 工作区保存回调注册表。
 *
 * ## 为什么需要它
 *
 * graph state 留在每个 `WorkspaceProject` 实例的 hooks 里（keep-alive 架构），
 * 而「保存」这个动作的触发方有三类，**全都不在那个实例里**：
 *
 * 1. 标签栏上的保存按钮（`WorkspaceTabBar`，全局组件）
 * 2. 标签关闭确认框（`WorkspaceCloseGuard`，全局守卫）
 * 3. **应用窗口关闭**确认框 —— 要能保存**后台**标签，且必须真正 `await`
 *    保存完成后再关窗
 *
 * DOM 全局事件（`CustomEvent`）是 fire-and-forget：发出去就返回，调用方拿不到
 * 「保存成功了吗」，而关窗流程必须等结果；而且每个实例都会收到事件，还得自己
 * 按 projectId 过滤。注册表是同步、类型安全、可 await 的，标签卸载时回调自动
 * 注销，不会误调已销毁的实例。
 *
 * ## 为什么是模块级 Map 而不是 zustand state
 *
 * 保存回调是**函数**，放进 zustand state 没有任何订阅价值（没有 UI 需要渲染
 * 它），反而每次注册/注销都会触发全量订阅者重渲染。模块级 Map 零重渲染开销。
 */

/** 保存指定项目的 graph —— graph state 留在对应的 WorkspaceProject 实例里。 */
export type WorkspaceSaver = () => Promise<boolean>;

/** projectId → 保存回调。标签卸载时通过返回的注销函数移除。 */
const savers = new Map<string, WorkspaceSaver>();

/**
 * 注册 projectId → 保存回调。
 *
 * @param projectId 项目 id
 * @param saver 保存回调，返回是否保存成功
 * @returns 注销函数（组件卸载时调用）
 */
export function registerWorkspaceSaver(
  projectId: string,
  saver: WorkspaceSaver,
): () => void {
  savers.set(projectId, saver);
  return () => {
    // 只删自己注册的那一个 —— 避免实例重挂载时把新注册的回调误删
    if (savers.get(projectId) === saver) savers.delete(projectId);
  };
}

/** 取出已注册的保存回调（未注册返回 undefined）。 */
export function getWorkspaceSaver(projectId: string): WorkspaceSaver | undefined {
  return savers.get(projectId);
}

/**
 * 保存指定项目。
 *
 * @param projectId 项目 id
 * @returns 是否保存成功；回调未注册（实例已卸载）或保存失败都返回 false
 */
export async function saveWorkspace(projectId: string): Promise<boolean> {
  const saver = savers.get(projectId);
  if (!saver) return false;
  try {
    return await saver();
  } catch (e) {
    // saver 内部已经兜住落库错误并返回 false，这里只防回调本身抛异常
    console.warn('[workspace] 保存回调异常:', e);
    return false;
  }
}

/** 仅供测试使用：清空注册表，避免跨用例污染。 */
export function clearWorkspaceSavers(): void {
  savers.clear();
}
