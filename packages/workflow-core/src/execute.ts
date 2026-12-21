import type { ExecutionContext, ExecutionResult, WorkflowGraph, WorkflowNode } from './types';
import {
  executeDataNode,
  executeTransformNode,
  executeOutputNode,
  executeImageNode,
  executeFileNode,
  executeMapNode,
  executeMapDataNode,
  executeConvertNode,
  executeFilterNode,
  executeAggregateNode,
  executeExportFileNode,
  // 新增
  executeTextNode,
  executeSensorNode,
  executeTemplateNode,
  executeMergeNode,
  executeStatisticsNode,
  executeSpatialNode,
  executeReportNode,
  executeTextGenNode,
  executeImageAiNode,
  executeSpatialAiNode,
  executePredictNode,
  executeViewNode,
  executeExportPptNode,
} from './executors';

export function topologicalSort(graph: WorkflowGraph): string[] {
  const indegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const node of graph.nodes) { if (!indegree.has(node.id)) indegree.set(node.id, 0); }
  for (const edge of graph.edges) {
    if (!indegree.has(edge.source) || !indegree.has(edge.target)) continue;
    const list = adj.get(edge.source) ?? [];
    list.push(edge.target);
    adj.set(edge.source, list);
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  }
  const queue: string[] = [];
  for (const [id, deg] of indegree.entries()) { if (deg === 0) queue.push(id); }
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of adj.get(id) ?? []) {
      const d = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, d);
      if (d === 0) queue.push(next);
    }
  }
  if (order.length !== graph.nodes.length) {
    const visited = new Set(order);
    const cyclic = graph.nodes.map((n) => n.id).filter((id) => !visited.has(id));
    throw new Error(`工作流图中存在环，无法拓扑排序。环中节点: ${cyclic.join(', ')}`);
  }
  return order;
}

function collectInputs(nodeId: string, graph: WorkflowGraph, outputs: Record<string, unknown>): Record<string, unknown> {
  const upstream = graph.edges.filter((e) => e.target === nodeId).map((e) => e.source).filter((id) => outputs[id] !== undefined && outputs[id] !== null);
  if (upstream.length === 0) return {};
  if (upstream.length === 1) return { input: outputs[upstream[0]] };
  const merged: Record<string, unknown> = { input: outputs[upstream[0]] };
  for (const id of upstream) { merged[id] = outputs[id]; }
  return merged;
}

async function executeNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
  ctx: ExecutionContext,
): Promise<unknown> {
  const depCtx = { lm: ctx.lm, image: ctx.image, export: ctx.export, signal: ctx.signal };
  switch (node.type) {
    // ── 数据源 / 转换 ──
    case 'data': return executeDataNode(node, inputs);
    case 'text': return executeTextNode(node, inputs);
    case 'sensor': return executeSensorNode(node, inputs);
    case 'transform': return executeTransformNode(node, inputs);
    case 'template': return executeTemplateNode(node, inputs);
    case 'filter': return executeFilterNode(node, inputs);
    case 'aggregate': return executeAggregateNode(node, inputs);
    case 'statistics': return executeStatisticsNode(node, inputs);
    case 'convert': return executeConvertNode(node, inputs);
    case 'spatial': return executeSpatialNode(node, inputs);
    case 'merge': return executeMergeNode(node, inputs);
    // ── AI ──
    case 'text-gen': return executeTextGenNode(node, inputs, depCtx);
    case 'image-ai': return executeImageAiNode(node, inputs, depCtx);
    case 'spatial-ai': return executeSpatialAiNode(node, inputs, depCtx);
    case 'predict': return executePredictNode(node, inputs);
    // ── 视图（仅透传，UI 层渲染） ──
    case 'chart':
    case 'table':
    case '3d-viewer':
      return executeViewNode(node, inputs);
    // ── 资产 / 输出 ──
    case 'image': return executeImageNode(node, inputs);
    case 'file': return executeFileNode(node, inputs);
    case 'map-data': {
      const upstreamNodes = ctx.graph.edges
        .filter((edge) => edge.target === node.id)
        .map((edge) => ctx.graph.nodes.find((candidate) => candidate.id === edge.source))
        .filter((candidate): candidate is WorkflowNode => Boolean(candidate));
      return executeMapDataNode(node, inputs, {
        ...depCtx,
        upstreamTypes: upstreamNodes.map((upstream) => upstream.type),
        upstreamTitles: upstreamNodes.map((upstream) => upstream.title),
      });
    }
    case 'map': return executeMapNode(node, inputs);
    case 'output': return executeOutputNode(node, inputs);
    case 'report': return executeReportNode(node, inputs);
    // ── 导出 ──
    case 'export-file': case 'export-json': return executeExportFileNode(node, inputs);
    case 'export-ppt': return executeExportPptNode(node, inputs, depCtx, ctx);
    default: throw new Error(`未知节点类型: ${node.type}`);
  }
}

export async function execute(ctx: ExecutionContext): Promise<ExecutionResult> {
  const start = performance.now();
  const logs: ExecutionResult['logs'] = [];
  if (ctx.graph.nodes.length === 0) return { outputs: {}, logs, durationMs: performance.now() - start };
  let order: string[];
  try { order = topologicalSort(ctx.graph); }
  catch (err) {
    const msg = err instanceof Error ? err.message : '拓扑排序失败';
    logs.push({ nodeId: ctx.graph.id, level: 'error', message: msg, ts: Date.now() });
    return { outputs: {}, logs, durationMs: performance.now() - start };
  }
  const nodeMap = new Map<string, WorkflowNode>();
  const outputs: Record<string, unknown> = {};
  const statuses = new Map<string, 'success' | 'error' | 'skipped'>();
  for (const node of ctx.graph.nodes) { nodeMap.set(node.id, node); outputs[node.id] = null; }
  for (const nodeId of order) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;
    if (ctx.signal?.aborted) { logs.push({ nodeId, level: 'warn', message: `${node.type}::${node.title} 已跳过（执行被中止）`, ts: Date.now() }); continue; }
    // 上报 start
    ctx.onProgress?.({ nodeId, status: 'running', ts: Date.now() });
    const failedDependencies = ctx.graph.edges
      .filter((edge) => edge.target === nodeId && statuses.get(edge.source) !== 'success')
      .map((edge) => nodeMap.get(edge.source)?.title ?? edge.source);
    if (failedDependencies.length > 0) {
      const message = `上游节点未成功，已跳过：${failedDependencies.join('、')}`;
      logs.push({ nodeId, level: 'error', message, ts: Date.now() });
      statuses.set(nodeId, 'skipped');
      ctx.onProgress?.({ nodeId, status: 'error', error: message, ts: Date.now() });
      continue;
    }
    const inputs = collectInputs(nodeId, ctx.graph, outputs);
    try {
      const nodeContext = { ...ctx, inputs: { ...ctx.inputs, ...outputs } };
      const result = await executeNode(node, inputs, nodeContext);
      outputs[nodeId] = result;
      statuses.set(nodeId, 'success');
      logs.push({ nodeId, level: 'info', message: `${node.type}::${node.title} 完成`, ts: Date.now() });
      ctx.onProgress?.({ nodeId, status: 'success', output: result, ts: Date.now() });
    } catch (err) {
      const message = err instanceof Error ? err.message : '未知错误';
      logs.push({ nodeId, level: 'error', message: `${node.type}::${node.title} 失败: ${message}`, ts: Date.now() });
      outputs[nodeId] = null;
      statuses.set(nodeId, 'error');
      ctx.onProgress?.({ nodeId, status: 'error', error: message, ts: Date.now() });
    }
  }
  return { outputs, logs, durationMs: performance.now() - start };
}
