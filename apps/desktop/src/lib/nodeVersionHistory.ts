import type { NodeDataVersion, WorkflowNode } from '@tongqu/workflow-core';

const VERSION_LIMIT = 10;
const COALESCE_MS = 1_200;

export function supportsNodeVersions(type: WorkflowNode['type']): boolean {
  return !['map', 'chart', 'table', '3d-viewer'].includes(type);
}

export function createNodeVersion(
  node: WorkflowNode,
  prompt = '',
  output?: unknown,
  now = Date.now(),
): NodeDataVersion {
  return {
    id: `version-${now}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: now,
    title: node.title,
    params: structuredClone(node.params ?? {}),
    prompt,
    ...(output === undefined ? {} : { output: structuredClone(output) }),
  };
}

/** Add a bounded snapshot; quick consecutive manual edits share one checkpoint. */
export function appendNodeVersion(
  node: WorkflowNode,
  version: NodeDataVersion,
  coalesce = false,
): WorkflowNode {
  const versions = node.versions ?? [];
  const last = versions[versions.length - 1];
  const elapsed = last ? version.createdAt - last.createdAt : Number.POSITIVE_INFINITY;
  if (coalesce && last && elapsed >= 0 && elapsed < COALESCE_MS) return node;
  const fingerprint = (v: NodeDataVersion) => JSON.stringify([v.title, v.params, v.prompt, v.output]);
  if (last && fingerprint(last) === fingerprint(version)) return node;
  return { ...node, versions: [...versions, version].slice(-VERSION_LIMIT) };
}

