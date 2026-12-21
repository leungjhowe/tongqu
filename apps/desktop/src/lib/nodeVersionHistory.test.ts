import { describe, expect, it } from 'vitest';
import type { WorkflowNode } from '@tongqu/workflow-core';
import { appendNodeVersion, createNodeVersion, supportsNodeVersions } from './nodeVersionHistory';

const node: WorkflowNode = { id: 'n1', type: 'text', title: '文本节点', params: { content: '初稿' } };

describe('node version snapshots', () => {
  it('captures prompt, node params and generated output', () => {
    const version = createNodeVersion(node, '帮我改写', { text: '结果' }, 1000);
    expect(version).toMatchObject({ prompt: '帮我改写', params: { content: '初稿' }, output: { text: '结果' }, createdAt: 1000 });
  });

  it('keeps bounded history and coalesces rapid manual edits', () => {
    let current = node;
    for (let i = 0; i < 25; i++) {
      current = appendNodeVersion(current, createNodeVersion({ ...node, params: { content: `v${i}` } }, '', undefined, i * 2000));
    }
    expect(current.versions).toHaveLength(10);
    const coalesced = appendNodeVersion(current, createNodeVersion(node, '', undefined, 48_001), true);
    expect(coalesced).toBe(current);
  });

  it('versions data-producing nodes but excludes display-only views', () => {
    expect(supportsNodeVersions('text')).toBe(true);
    expect(supportsNodeVersions('map-data')).toBe(true);
    expect(supportsNodeVersions('map')).toBe(false);
    expect(supportsNodeVersions('chart')).toBe(false);
  });
});
