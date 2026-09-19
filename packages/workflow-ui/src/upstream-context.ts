import type { WorkflowGraph } from '@tongqu/workflow-core';

/** 上游节点输出上下文的分类集合 */
export interface UpstreamContext {
  images: { nodeId: string; title: string; src: string }[];
  texts: { nodeId: string; title: string; content: string }[];
  files: { nodeId: string; title: string; name: string; mimeType: string }[];
  data: { nodeId: string; title: string; value: unknown }[];
  mapLayers: { nodeId: string; title: string; layers: unknown[] }[];
}

/** 空上下文 */
export const EMPTY_UPSTREAM_CONTEXT: UpstreamContext = {
  images: [],
  texts: [],
  files: [],
  data: [],
  mapLayers: [],
};

/**
 * 收集某个节点的所有直接上游输入上下文。
 * 根据上游节点类型提取对应资源。
 */
export function collectUpstreamContext(
  graph: WorkflowGraph,
  nodeId: string,
): UpstreamContext {
  const ctx: UpstreamContext = {
    images: [],
    texts: [],
    files: [],
    data: [],
    mapLayers: [],
  };

  const upstreamEdges = graph.edges.filter((e) => e.target === nodeId);
  for (const edge of upstreamEdges) {
    const upstream = graph.nodes.find((n) => n.id === edge.source);
    if (!upstream) continue;

    switch (upstream.type) {
      case 'image':
      case 'image-ai':
        if (upstream.params.src) {
          ctx.images.push({
            nodeId: upstream.id,
            title: upstream.title,
            src: upstream.params.src as string,
          });
        }
        break;
      case 'text':
      case 'text-gen':
      case 'data':
        if (upstream.params.content) {
          ctx.texts.push({
            nodeId: upstream.id,
            title: upstream.title,
            content: upstream.params.content as string,
          });
        }
        break;
      case 'file':
        if (upstream.params.name) {
          ctx.files.push({
            nodeId: upstream.id,
            title: upstream.title,
            name: upstream.params.name as string,
            mimeType: (upstream.params.mimeType as string) ?? '',
          });
        }
        break;
      case 'map-data':
      case 'map':
        if (Array.isArray(upstream.params.layers)) {
          ctx.mapLayers.push({
            nodeId: upstream.id,
            title: upstream.title,
            layers: upstream.params.layers as unknown[],
          });
        }
        break;
      case 'filter':
      case 'aggregate':
      case 'convert':
      case 'statistics':
      case 'merge':
      case 'spatial':
      case 'sensor':
      case 'predict':
        if (upstream.params.content !== undefined) {
          ctx.data.push({
            nodeId: upstream.id,
            title: upstream.title,
            value: upstream.params.content,
          });
        }
        break;
      default:
        break;
    }
  }
  return ctx;
}

/**
 * 把上游上下文序列化为可注入 AI 的文本描述。
 */
export function contextToPrompt(ctx: UpstreamContext): string {
  const parts: string[] = [];
  if (ctx.texts.length) {
    parts.push(`上游文本输入：\n${ctx.texts.map((t) => `- [${t.title}] ${t.content}`).join('\n')}`);
  }
  if (ctx.data.length) {
    parts.push(`上游数据输入：\n${ctx.data.map((d) => `- [${d.title}] ${JSON.stringify(d.value)}`).join('\n')}`);
  }
  if (ctx.files.length) {
    parts.push(`上游文件输入：\n${ctx.files.map((f) => `- [${f.title}] ${f.name} (${f.mimeType})`).join('\n')}`);
  }
  if (ctx.images.length) {
    parts.push(`上游图片输入：${ctx.images.map((i) => `[${i.title}]`).join('、')}`);
  }
  if (ctx.mapLayers.length) {
    parts.push(`上游地图输入：${ctx.mapLayers.map((m) => `[${m.title}] ${m.layers.length} 个图层`).join('、')}`);
  }
  return parts.join('\n');
}
