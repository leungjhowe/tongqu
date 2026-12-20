/**
 * 节点执行产出的持久化 —— 纯逻辑（localStorage 读写）+ 可单测。
 *
 * ## 为什么需要
 *
 * 「运行 → 点全屏 → 返回 → 地图节点变回『尚未运行』」这个 bug 的根因是：
 * 执行产出只存在 React state 里（`useWorkflowExecution` 的 `useState`），
 * 一跳转到 `/app/map` 页面组件就卸载，state 蒸发。
 *
 * 返回时组件重新挂载，从数据库重载了 graph_data —— 但数据库**从不存执行产出**
 * （`workflowSerialize.ts` / `useWorkflowPersistence.ts` 都不碰 outputs），
 * 所以 `nodeOutputs` 是空对象，MapNode 拿不到 `output`，显示「尚未运行」。
 *
 * 这里把产出按 projectId 存进 localStorage：
 * - `run()` 成功后写入
 * - 组件挂载时读回恢复
 * - **F5 刷新后也能看到上次运行结果**（不只是全屏返回）
 *
 * ## 为什么用 localStorage 而不是 IndexedDB
 *
 * 数据量小（飞线工作流的 map 产出约 10KB），localStorage 同步读写最简单，
 * 且不会跟 data-core 的 IndexedDB 事务逻辑纠缠。
 *
 * ## 为什么要防 QuotaExceededError
 *
 * 大工作流跑几十个节点，产出可能撑爆 localStorage（典型上限 5~10MB）。
 * 保存失败**绝不能影响主流程** —— 静默降级不写即可。
 */

/** localStorage 键前缀 */
const KEY_PREFIX = 'tps-node-outputs-';

/** 单条产出的大小上限（字节）—— 超过就不存这一条，避免撑爆配额 */
const MAX_ENTRY_BYTES = 2 * 1024 * 1024;

/** localStorage 键 */
export function outputsKey(projectId: string): string {
  return `${KEY_PREFIX}${projectId}`;
}

/**
 * 读回某项目的执行产出。
 *
 * @returns 节点 id → 产出；没有或解析失败返回空对象（**不抛错**）
 */
export function loadNodeOutputs(projectId: string): Record<string, unknown> {
  if (!projectId) return {};
  try {
    const raw = localStorage.getItem(outputsKey(projectId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, unknown>;
  } catch {
    // 解析失败 / localStorage 不可用（隐私模式）→ 当作没有产出
    return {};
  }
}

/**
 * 写入某项目的执行产出。
 *
 * @returns 是否写入成功（配额不足等失败时返回 false，**不抛错**）
 */
export function saveNodeOutputs(
  projectId: string,
  outputs: Record<string, unknown>,
): boolean {
  if (!projectId) return false;
  try {
    const json = JSON.stringify(outputs ?? {});
    // 单条太大 → 不写这一条（避免把整个 quota 吃光）
    if (json.length > MAX_ENTRY_BYTES) return false;
    localStorage.setItem(outputsKey(projectId), json);
    return true;
  } catch {
    // QuotaExceededError 等 → 静默降级
    return false;
  }
}

/**
 * 清掉某项目的执行产出。
 */
export function clearNodeOutputs(projectId: string): void {
  if (!projectId) return;
  try {
    localStorage.removeItem(outputsKey(projectId));
  } catch {
    // ignore
  }
}

/**
 * 剔除已不存在的节点对应的产出。
 *
 * 节点被删除后，它的产出留在 localStorage 里是垃圾 ——
 * 还会让「恢复产出」把 MapNode 的 output 错配到别的节点上。
 *
 * @param outputs 当前产出
 * @param aliveNodeIds 画布上还存在的节点 id
 */
export function pruneNodeOutputs(
  outputs: Record<string, unknown>,
  aliveNodeIds: Iterable<string>,
): Record<string, unknown> {
  const alive = new Set(aliveNodeIds);
  const next: Record<string, unknown> = {};
  for (const [nodeId, value] of Object.entries(outputs ?? {})) {
    if (alive.has(nodeId)) next[nodeId] = value;
  }
  return next;
}
