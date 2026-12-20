import { useCallback, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import { saveProjectGraph, saveProjectThumbnail } from '@tongqu/data-core';
import { renderThumbnailToDataUrl } from '@tongqu/workflow-ui';
import { serializeGraph } from '@/lib/workflowSerialize';

interface UseWorkflowPersistenceOptions {
  /** 当前项目 ID；为 null 时所有写入 no-op。 */
  projectId: string | undefined;
  /** 指向当前 graph 值的 ref — 用于在 callback 闭包中读取最新值。 */
  graphRef: MutableRefObject<WorkflowGraph>;
}

interface UseWorkflowPersistenceReturn {
  /**
   * 标记有未保存改动 —— **只置脏，不序列化、不落库、不调度任何定时器**。
   *
   * 这是性能关键：pan / 拖拽路径上每次 graph 变更都调它，必须是 O(1) 的
   * 纯布尔 state 更新，零全图 `JSON.stringify`。
   */
  markDirty: () => void;
  /**
   * 显式保存：序列化**一次** + 落库 graph + 生成并落库缩略图，成功后清脏。
   *
   * @returns 是否保存成功（失败时保持脏，标签栏圆点继续提示用户）
   */
  save: () => Promise<boolean>;
  /** 标记当前内容为已保存（初始加载 / 模板注入用）。 */
  markSaved: () => void;
  /** 是否有未落库的改动 —— 标签栏据此显示圆点。 */
  isDirty: boolean;
}

/**
 * 工作流持久化 —— **ComfyUI 式「未保存」模型**。
 *
 * 设计：
 * - 改动只留内存：`markDirty()` 只翻一个布尔 state，**不做任何序列化**、
 *   不落库、不调度定时器。旧实现每次改动都跑一遍全图 `JSON.stringify`
 *   （节点带图片 base64 / GeoJSON 时是数百 KB），这是 pan 卡顿的根因之一。
 * - **显式保存才落库**：`save()` 里做整个保存流程中唯一的一次全图序列化，
 *   随后一并写 graph_data 与缩略图，成功后清脏。
 * - **卸载不落库**：纯 ComfyUI 语义下没有隐式保存 —— 关闭标签 / 关闭窗口
 *   的路径由 `WorkspaceCloseGuard` 的确认框接管（保存 / 不保存 / 取消）。
 *
 * 注意：本 hook 不直接管理 graph state。调用方把它接进自己的 `updateGraph`
 * callback 里（典型用法见 WorkspaceProject）。
 */
export function useWorkflowPersistence({
  projectId,
  graphRef,
}: UseWorkflowPersistenceOptions): UseWorkflowPersistenceReturn {
  const [isDirty, setIsDirty] = useState(false);
  /** 每次 markDirty 自增 —— save() 用它判断「保存期间是否又有新改动」。 */
  const changeSeqRef = useRef(0);
  /** 最近一次落库的缩略图 data URL —— 相同则跳过重复写入。 */
  const lastThumbRef = useRef<string | null>(null);
  /** 进行中的保存（用于防重入）。 */
  const inFlightRef = useRef<{ seq: number; promise: Promise<boolean> } | null>(
    null,
  );

  const markDirty = useCallback(() => {
    changeSeqRef.current += 1;
    setIsDirty(true);
  }, []);

  const markSaved = useCallback(() => {
    setIsDirty(false);
  }, []);

  const save = useCallback(async (): Promise<boolean> => {
    if (!projectId) return false;
    const inflight = inFlightRef.current;
    // 防重入：同一批改动已在保存中 → 复用同一个 promise，避免并发重复落库
    if (inflight && inflight.seq === changeSeqRef.current) return inflight.promise;

    const seq = changeSeqRef.current;
    const promise = runSave(
      projectId,
      graphRef,
      lastThumbRef,
      seq,
      changeSeqRef,
      setIsDirty,
    );
    inFlightRef.current = { seq, promise };
    try {
      return await promise;
    } finally {
      if (inFlightRef.current?.promise === promise) inFlightRef.current = null;
    }
  }, [projectId, graphRef]);

  return { markDirty, save, markSaved, isDirty };
}

/**
 * 顶层 named async 函数：执行一次完整保存。
 *
 * 提取到模块顶层而不是写成 hook 内联闭包，便于单测直接断言行为，
 * 也让 v8 provider 能跟踪到函数名。
 *
 * @param projectId 项目 id
 * @param graphRef 指向最新 graph 的 ref
 * @param lastThumbRef 最近一次落库的缩略图（用于去重）
 * @param seq 本次保存开始时的改动序号
 * @param changeSeqRef 当前改动序号 ref
 * @param setIsDirty 脏标记 setter
 * @returns 是否保存成功
 */
async function runSave(
  projectId: string,
  graphRef: MutableRefObject<WorkflowGraph>,
  lastThumbRef: MutableRefObject<string | null>,
  seq: number,
  changeSeqRef: MutableRefObject<number>,
  setIsDirty: (dirty: boolean) => void,
): Promise<boolean> {
  try {
    // ★ 整个保存流程里唯一一次全图序列化
    await saveProjectGraph(projectId, serializeGraph(graphRef.current));
  } catch (e) {
    // graph 没落库 → 保持脏，用户还能看到圆点提示并重试
    console.warn('[workspace] 保存图失败:', e);
    return false;
  }

  try {
    // 缩略图与 graph 一起更新（不再单独防抖调度）
    const dataUrl = renderThumbnailToDataUrl(graphRef.current);
    if (dataUrl && dataUrl !== lastThumbRef.current) {
      lastThumbRef.current = dataUrl;
      await saveProjectThumbnail(projectId, dataUrl);
    }
  } catch (e) {
    // 缩略图只是列表页的预览，失败不影响「graph 已落库」这个事实
    console.warn('[workspace] 保存缩略图失败:', e);
  }

  // 保存期间又有新改动 → 保持脏，让用户再存一次
  if (changeSeqRef.current === seq) setIsDirty(false);
  return true;
}
