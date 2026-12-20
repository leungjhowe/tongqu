import type { ExecutionContext, WorkflowNode } from '../types';

/**
 * 执行 export-ppt 节点。
 * 把当前图 + 已运行节点输出打包成 PPT，调 ctx.export.exportPpt() 真实导出。
 */
export async function executeExportPptNode(
  node: WorkflowNode,
  inputs: Record<string, unknown>,
  ctx: Pick<ExecutionContext, 'export'>,
  fullCtx: ExecutionContext,
): Promise<{ fileName: string; size: number } | null> {
  if (!ctx.export) {
    throw new Error(
      `export-ppt 节点 "${node.title}" 需要 export 注入，但 ctx.export 未提供。`,
    );
  }
  if (typeof window === 'undefined') {
    // SSR / Tauri 之外：跳过下载
    return null;
  }

  const result = await ctx.export.exportPpt({
    graph: fullCtx.graph,
    // execute() 按拓扑顺序将已完成节点的产出注入 fullCtx.inputs，
    // 让 PPT 渲染器能生成成果页。
    nodeOutputs: { ...fullCtx.inputs, ...inputs, _root: inputs.input ?? null },
    title: (node.params.title as string) ?? fullCtx.graph.name,
    pngDataUrl: typeof node.params.pngDataUrl === 'string' ? node.params.pngDataUrl : undefined,
  });
  return result;
}
