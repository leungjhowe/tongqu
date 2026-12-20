import { useCallback } from 'react';
import type { WorkflowGraph } from '@tongqu/workflow-core';

const DEFAULT_NODE_X_STEP = 360; // 节点默认水平间距（px）
const DEFAULT_NODE_Y = 0;
const EXPLANATION_PREVIEW_MAX = 50; // history description 截断长度

interface UseCompiledGraphOptions {
  /** 写入新 graph 的回调（WorkspaceProject 的 setState） */
  updateGraph: (next: WorkflowGraph) => void;
  /** 写入 history 记录的回调 */
  pushHistory: (type: 'compile', description: string) => void;
  /** 节点默认水平间距（默认 360） */
  nodeStepX?: number;
}

export interface UseCompiledGraphReturn {
  /** 把 AI 编译结果落盘：补齐 position → updateGraph → pushHistory */
  compileGraph: (
    compiledGraph: WorkflowGraph,
    explanation: string,
    previousGraph?: WorkflowGraph,
  ) => void;
}

/**
 * 两个节点的画布位置是否视为「同一个位置」。
 *
 * 用位置配对是为了识别「LLM 换了 id 但改的是同一个节点」的情况 ——
 * 位置一致 + 类型一致，基本可以确定是同一个节点。
 *
 * 容差 40px：LLM 回传的坐标可能有小幅偏差（它是从 JSON 里抄的）。
 */
function samePosition(
  a: { x?: number; y?: number } | undefined,
  b: { x?: number; y?: number } | undefined,
): boolean {
  if (!a || !b) return false;
  if (typeof a.x !== 'number' || typeof b.x !== 'number') return false;
  if (typeof a.y !== 'number' || typeof b.y !== 'number') return false;
  return Math.abs(a.x - b.x) <= 40 && Math.abs(a.y - b.y) <= 40;
}

/**
 * 全局 Chat Bar（自然语言编译）回调 hook。
 *
 * 设计：
 * - 编译后的节点可能没有 position（LLM 没指定），强制布局保证可读
 * - 强制布局规则：缺失 position 的节点水平 i * stepX 排列
 * - history 记录截断 explanation 到 50 字避免撑爆侧栏
 *
 * ## 增量模式：LLM 漏掉的节点要补回来
 *
 * 增量编译时（用户说「把飞线调粗一点」），LLM 被要求输出**完整的修改后图**，
 * 但它可能漏掉某些节点 —— 比如只回了 map 节点，忘了数据节点。
 *
 * 直接 `updateGraph(compiledGraph)` 会**静默删掉**用户原有的节点，
 * 数据丢了且没有任何提示。
 *
 * 所以传 `previousGraph` 时：
 * - 按 id 匹配，把 LLM 漏掉的原有节点按原样补回
 * - position 也按 id 从 previousGraph 继承
 * - history 里说明「AI 漏了 N 个节点，已保留」
 */
export function useCompiledGraph({
  updateGraph,
  pushHistory,
  nodeStepX,
}: UseCompiledGraphOptions): UseCompiledGraphReturn {
  const compileGraph = useCallback(
    (
      compiledGraph: WorkflowGraph,
      explanation: string,
      previousGraph?: WorkflowGraph,
    ) => {
      const step = nodeStepX ?? DEFAULT_NODE_X_STEP;

      // ── 增量模式：把 LLM 漏掉的节点补回来，同时消除「重复节点」 ──
      //
      // ★ 两个陷阱（都是真浏览器验证撞出来的）：
      //
      // 1. LLM 可能**漏节点** —— 只回传了它改过的节点，其余要补回
      // 2. LLM 可能**换 id** —— 回传 `n3` 而原图是 `p7mXicix6...`
      //
      // 如果只按 id 匹配，陷阱 2 会让原节点被当成「漏掉的」补回来，
      // 结果**同一位置出现两个 map 节点**。
      //
      // 所以配对规则是：**先按 id 配对，剩下的按「类型 + 位置」配对**
      // （同一位置的同类节点视为同一个，只是 id 被 LLM 改了）。
      let merged = compiledGraph;
      let restoredCount = 0;
      let renamedCount = 0;

      if (previousGraph && previousGraph.nodes.length > 0) {
        const prevNodes = previousGraph.nodes;
        const prevById = new Map(prevNodes.map((n) => [n.id, n]));

        // LLM 返回的节点 → 对应的原节点
        const matchedPrevIds = new Set<string>();
        const reconciled: typeof compiledGraph.nodes = [];
        // LLM 的 id → 还原后的 id（边的 source/target 要按这个改写）
        const idRemap = new Map<string, string>();

        // 按类型分组 —— 配对必须在同类型内进行
        const prevByType = new Map<string, typeof prevNodes>();
        for (const p of prevNodes) {
          const list = prevByType.get(p.type) ?? [];
          list.push(p);
          prevByType.set(p.type, list);
        }
        // 每种类型已配对的原节点数量（用于索引配对）
        const matchedIndexByType = new Map<string, number>();

        for (const node of compiledGraph.nodes) {
          // 1) id 精确匹配 —— 最可靠
          if (prevById.has(node.id)) {
            matchedPrevIds.add(node.id);
            reconciled.push(node);
            continue;
          }

          const sameType = prevByType.get(node.type) ?? [];

          // 2) 位置匹配 —— LLM 换了 id 但没动 position
          const byPosition = sameType.find(
            (p) => !matchedPrevIds.has(p.id) && samePosition(p.position, node.position),
          );
          if (byPosition) {
            matchedPrevIds.add(byPosition.id);
            renamedCount += 1;
            // **沿用原 id** —— id 变了会丢执行结果和对话历史
            idRemap.set(node.id, byPosition.id);
            reconciled.push({ ...node, id: byPosition.id });
            continue;
          }

          // 3) 类型 + 出现顺序匹配 —— 最后的兜底
          //
          // 位置不可靠：LLM 可能把 position 改成任意值（真浏览器验证里
          // 原图 map 在 {930, 20}，LLM 回的是 {720, 0}，差 210px）。
          //
          // 但**节点类型和顺序**是稳定的 —— 原图的第 k 个 map 节点
          // 对应修改后第 k 个 map 节点。按索引配对能保证：
          // - 节点**数量**永远正确（不会凭空多出重复节点）
          // - LLM 新增的节点保留自己的 id（多出来的算新增）
          const matchedIdx = matchedIndexByType.get(node.type) ?? 0;
          const candidate = sameType[matchedIdx];
          // ★ 无论配没配上，索引都要前进 ——
          // 否则同类型的第二个节点会又配到同一个原节点，产生重复。
          matchedIndexByType.set(node.type, matchedIdx + 1);
          if (candidate && !matchedPrevIds.has(candidate.id)) {
            matchedPrevIds.add(candidate.id);
            renamedCount += 1;
            idRemap.set(node.id, candidate.id);
            reconciled.push({ ...node, id: candidate.id });
            continue;
          }
          // 同类型已全部配完 → LLM 新增的节点，保留自己的 id
          reconciled.push(node);
        }

        // LLM 完全没提到的原节点 → 补回
        const missing = prevNodes.filter((n) => !matchedPrevIds.has(n.id));
        restoredCount = missing.length;

        if (missing.length > 0 || renamedCount > 0) {
          const mergedNodes = [
            ...reconciled,
            ...missing.map((n) => ({
              ...n,
              position: n.position ?? prevById.get(n.id)?.position,
            })),
          ];

          // ★ 边的 source / target 也要跟着 id 还原一起改
          // LLM 用的是它自己的节点 id（如 x3），而我们把节点 id 还原成了原来的
          // （n3）—— 不改的话边会指向不存在的节点。
          const remappedEdges = compiledGraph.edges.map((e) => ({
            ...e,
            source: idRemap.get(e.source) ?? e.source,
            target: idRemap.get(e.target) ?? e.target,
          }));

          const mergedIds = new Set(mergedNodes.map((n) => n.id));

          // 边也要补：指向被补回节点的边。
          // ★ 判定「这条边已经存在」要按 **source→target 配对**，不能只看 id ——
          // LLM 可能给同一条边换了 id（xe1 vs e1），只比 id 会把边补成两条。
          const existingPairs = new Set(
            remappedEdges.map((e) => `${e.source}->${e.target}`),
          );
          const missingEdges = previousGraph.edges.filter(
            (e) =>
              !existingPairs.has(`${e.source}->${e.target}`) &&
              mergedIds.has(e.source) &&
              mergedIds.has(e.target),
          );

          merged = {
            ...compiledGraph,
            nodes: mergedNodes,
            edges: [...remappedEdges, ...missingEdges],
          };
        }
      }

      const nodesWithLayout = merged.nodes.map((n, i) => ({
        ...n,
        position: n.position ?? { x: i * step, y: DEFAULT_NODE_Y },
      }));
      const next: WorkflowGraph = {
        ...merged,
        nodes: nodesWithLayout,
      };
      updateGraph(next);

      const notes: string[] = [];
      if (restoredCount > 0) notes.push(`AI 漏了 ${restoredCount} 个节点，已保留`);
      if (renamedCount > 0) notes.push(`AI 改了 ${renamedCount} 个节点的 id，已还原`);
      const restoredNote = notes.length > 0 ? `（${notes.join('；')}）` : '';
      pushHistory(
        'compile',
        `AI 编译：${explanation.slice(0, EXPLANATION_PREVIEW_MAX)}${restoredNote}`,
      );
    },
    [updateGraph, pushHistory, nodeStepX],
  );

  return { compileGraph };
}
