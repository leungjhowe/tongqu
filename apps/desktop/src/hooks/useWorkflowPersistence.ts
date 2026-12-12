import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import { saveProjectGraph, saveProjectThumbnail } from '@tongqu/data-core';
import { renderThumbnailToDataUrl } from '@tongqu/workflow-ui';
import { serializeGraph, EMPTY_GRAPH } from '@/lib/workflowSerialize';

/** 防抖保存 graph_data 间隔（毫秒）。 */
const SAVE_DEBOUNCE_MS = 1500;
/** 缩略图防抖间隔（毫秒） — 比 graph 更久，避免频繁 canvas 渲染。 */
const THUMB_DEBOUNCE_MS = 2500;

interface UseWorkflowPersistenceOptions {
  /** 当前项目 ID；为 null 时所有写入 no-op。 */
  projectId: string | undefined;
  /** 指向当前 graph 值的 ref — 用于在 callback 闭包中读取最新值。 */
  graphRef: MutableRefObject<WorkflowGraph>;
}

interface UseWorkflowPersistenceReturn {
  /** 防抖调度一次 graph_data 写入。 */
  persistGraph: (next: WorkflowGraph) => void;
  /** 标记某个 graph 为已保存状态（跳过后续 persistGraph 的"无变化"检测）。 */
  markSaved: (graph: WorkflowGraph) => void;
  /** 主动调度一次缩略图生成。 */
  scheduleThumbnail: (next: WorkflowGraph) => void;
  /**
   * 是否有未落库的改动 —— 标签栏据此显示圆点。
   *
   * 「脏」= graph 当前序列化结果与最近一次落库的内容不同。
   * 防抖窗口内的改动也算脏（此时还没写进数据库）。
   */
  isDirty: boolean;
}

/**
 * 工作流持久化：graph_data + 缩略图防抖写入。
 *
 * 设计：
 * - `persistGraph` / `scheduleThumbnail` 是防抖写入入口
 * - `lastSavedRef` / `lastThumbRef` 防止无变化时重复写入
 * - 卸载时 flush 待保存的 graph（关闭页面前最后时刻的修改不丢）
 * - `markSaved` 用于初始加载 / 模板注入时立刻标记，避免被误判为"有变化"再存一次
 *
 * 注意：本 hook 不直接管理 graph state。调用方拿到 `persistGraph` 后，
 * 把它接到自己的 `updateGraph` callback 里（典型用法见 WorkspaceProject）。
 */
export function useWorkflowPersistence({
  projectId,
  graphRef,
}: UseWorkflowPersistenceOptions): UseWorkflowPersistenceReturn {
  const lastSavedRef = useRef<string>(serializeGraph(EMPTY_GRAPH));
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastThumbRef = useRef<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  /** 标记 graph 已被持久化（用于初始化 / 模板注入）。 */
  const markSaved = useCallback((graph: WorkflowGraph) => {
    lastSavedRef.current = serializeGraph(graph);
    setIsDirty(false);
  }, []);

  /** 防抖生成并保存缩略图。 */
  const scheduleThumbnail = useCallback(
    (next: WorkflowGraph) => {
      if (!projectId) return;
      if (thumbTimerRef.current) clearTimeout(thumbTimerRef.current);
      thumbTimerRef.current = setTimeout(
        runThumbnailSave,
        THUMB_DEBOUNCE_MS,
        projectId,
        next,
        lastThumbRef,
        thumbTimerRef,
      );
    },
    [projectId],
  );

  /** 防抖保存 graph_data 到数据库。 */
  const persistGraph = useCallback(
    (next: WorkflowGraph) => {
      if (!projectId) return;
      const serialized = serializeGraph(next);
      if (serialized === lastSavedRef.current) return; // 无变化

      // 有改动 → 立刻置脏（不等防抖落地），标签栏圆点即时反馈
      setIsDirty(true);

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(
        runGraphSave,
        SAVE_DEBOUNCE_MS,
        projectId,
        graphRef,
        lastSavedRef,
        saveTimerRef,
        setIsDirty,
      );

      scheduleThumbnail(next);
    },
    [projectId, graphRef, scheduleThumbnail],
  );

  /** 卸载前 flush 待保存数据（避免最后时刻的改动丢失）。 */
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        flushOnUnmount(projectId, graphRef, lastSavedRef);
      }
      if (thumbTimerRef.current) {
        clearTimeout(thumbTimerRef.current);
        thumbTimerRef.current = null;
      }
    };
  }, [projectId, graphRef]);

  return { persistGraph, markSaved, scheduleThumbnail, isDirty };
}

/**
 * 顶层 named callback：被 setTimeout 调用。
 * 提取到模块顶层以便 v8 provider 跟踪 FNDA（内联闭包不被跟踪）。
 */
function runGraphSave(
  projectId: string,
  graphRef: MutableRefObject<WorkflowGraph>,
  lastSavedRef: MutableRefObject<string>,
  saveTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>,
  setIsDirty: (dirty: boolean) => void,
): void {
  saveTimerRef.current = null;
  const latest = serializeGraph(graphRef.current);
  if (latest === lastSavedRef.current) return;
  lastSavedRef.current = latest;
  // 落库成功后清脏 —— 失败时保持脏，用户还能看到圆点提示
  void saveProjectGraph(projectId, latest)
    .then(() => setIsDirty(false))
    .catch((e) => {
      console.warn('[workspace] 保存图失败:', e);
    });
}

/**
 * 顶层 named callback：被 setTimeout 调用。
 * 提取到模块顶层以便 v8 provider 跟踪 FNDA。
 */
function runThumbnailSave(
  projectId: string,
  next: WorkflowGraph,
  lastThumbRef: MutableRefObject<string | null>,
  thumbTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>,
): void {
  thumbTimerRef.current = null;
  const dataUrl = renderThumbnailToDataUrl(next);
  if (!dataUrl) return;
  if (dataUrl === lastThumbRef.current) return;
  lastThumbRef.current = dataUrl;
  void saveProjectThumbnail(projectId, dataUrl).catch((e) => {
    console.warn('[workspace] 保存缩略图失败:', e);
  });
}

/**
 * 顶层 named callback：unmount 时同步 flush。
 */
function flushOnUnmount(
  projectId: string | undefined,
  graphRef: MutableRefObject<WorkflowGraph>,
  lastSavedRef: MutableRefObject<string>,
): void {
  if (!projectId) return;
  const latest = serializeGraph(graphRef.current);
  if (latest === lastSavedRef.current) return;
  lastSavedRef.current = latest;
  void saveProjectGraph(projectId, latest).catch((e) => {
    console.warn('[workspace] unmount flush 保存失败:', e);
  });
}