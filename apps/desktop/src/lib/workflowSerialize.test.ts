import { describe, it, expect } from 'vitest';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import {
  EMPTY_GRAPH,
  serializeGraph,
  parseGraphData,
  nextNodeId,
  nextHistoryId,
} from './workflowSerialize';

describe('workflowSerialize', () => {
  describe('EMPTY_GRAPH', () => {
    it('是合法 WorkflowGraph', () => {
      expect(EMPTY_GRAPH).toEqual({
        id: 'graph',
        name: '',
        nodes: [],
        edges: [],
      });
    });
  });

  describe('serializeGraph', () => {
    it('纯 JSON 字符串输出', () => {
      const g: WorkflowGraph = { id: 'g', name: 'test', nodes: [], edges: [] };
      expect(serializeGraph(g)).toBe('{"id":"g","name":"test","nodes":[],"edges":[]}');
    });

    it('嵌套结构完整序列化', () => {
      const g: WorkflowGraph = {
        id: 'g1',
        name: 'foo',
        nodes: [
          {
            id: 'n1',
            type: 'data',
            position: { x: 1, y: 2 },
            params: { key: 'value' },
            title: '节点 1',
          },
        ],
        edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
      };
      const json = serializeGraph(g);
      const parsed = JSON.parse(json);
      expect(parsed.nodes[0].title).toBe('节点 1');
    });
  });

  describe('parseGraphData', () => {
    const fallback: WorkflowGraph = EMPTY_GRAPH;

    it('null → fallback', () => {
      expect(parseGraphData(null, fallback)).toBe(fallback);
    });
    it('undefined → fallback', () => {
      expect(parseGraphData(undefined, fallback)).toBe(fallback);
    });
    it('空字符串 → fallback', () => {
      expect(parseGraphData('', fallback)).toBe(fallback);
    });
    it('坏 JSON → fallback', () => {
      expect(parseGraphData('{not valid', fallback)).toBe(fallback);
    });
    it('JSON 但不是对象 → fallback', () => {
      expect(parseGraphData('42', fallback)).toBe(fallback);
      expect(parseGraphData('"string"', fallback)).toBe(fallback);
      expect(parseGraphData('[1,2,3]', fallback)).toBe(fallback);
    });
    it('缺 nodes/edges → fallback', () => {
      expect(parseGraphData('{}', fallback)).toBe(fallback);
      expect(parseGraphData('{"nodes":[]}', fallback)).toBe(fallback);
      expect(parseGraphData('{"edges":[]}', fallback)).toBe(fallback);
    });
    it('nodes/edges 不是数组 → fallback', () => {
      expect(parseGraphData('{"nodes":"bad","edges":[]}', fallback)).toBe(fallback);
      expect(parseGraphData('{"nodes":[],"edges":"bad"}', fallback)).toBe(fallback);
    });
    it('合法 graph → 返回解析结果', () => {
      const raw = '{"id":"g","name":"x","nodes":[],"edges":[]}';
      const g = parseGraphData(raw, fallback);
      expect(g.id).toBe('g');
      expect(g.name).toBe('x');
      expect(g.nodes).toEqual([]);
    });
    it('含字段但不是 WorkflowGraph 的对象也通过（type assertion）', () => {
      // parseGraphData 不验证 id/name 是否存在，仅校验 nodes/edges 是数组
      const raw = '{"nodes":[],"edges":[]}';
      const g = parseGraphData(raw, fallback);
      expect(g.nodes).toEqual([]);
      expect(g.edges).toEqual([]);
    });
  });

  describe('nextNodeId / nextHistoryId', () => {
    it('nextNodeId 返回 node- 前缀字符串', () => {
      const id = nextNodeId();
      expect(id).toMatch(/^node-\d+-\d+$/);
    });
    it('nextHistoryId 返回 hist- 前缀字符串', () => {
      const id = nextHistoryId();
      expect(id).toMatch(/^hist-\d+-\d+$/);
    });
    it('连续调用 ID 不同（counter 递增）', () => {
      const ids = new Set([nextNodeId(), nextNodeId(), nextNodeId(), nextNodeId()]);
      expect(ids.size).toBe(4);
    });
  });
});