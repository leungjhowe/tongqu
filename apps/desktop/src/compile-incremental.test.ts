/**
 * 增量编译 —— 让「把飞线调粗一点」作用在**已有图**上。
 *
 * ## 为什么需要
 *
 * 原来的 `CompileRequest` 只有 `naturalLanguage`，编译器**看不到画布上有什么**，
 * 每次都从零生成一张新图。用户说「把飞线调粗一点」，
 * 结果是生成一个全新工作流，**画布上原有的 CSV 数据节点直接丢**。
 *
 * 这里全部用 mock `LLMProvider`，**不真实调网络**。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createLLMCompiler,
  buildIncrementalPrompt,
  type LLMProvider,
  type LLMRequest,
} from '@tongqu/ai-core';
import type { WorkflowGraph } from '@tongqu/workflow-core';

const CSV_CONTENT =
  'from_city,to_city,from_lon,from_lat,to_lon,to_lat,daily_vehicles\n' +
  '广州,深圳,113.2644,23.1291,114.0579,22.5431,82000\n' +
  '广州,东莞,113.2644,23.1291,113.7518,23.0207,71000';

const EXISTING: WorkflowGraph = {
  id: 'g1',
  name: '广州车辆出入飞线',
  nodes: [
    {
      id: 'n1',
      type: 'text',
      title: '车辆出入数据',
      params: { content: CSV_CONTENT, width: 325, height: 325 },
      position: { x: 0, y: 0 },
    },
    {
      id: 'n2',
      type: 'convert',
      title: '格式转换',
      params: { from: 'csv', to: 'json', width: 325, height: 325 },
      position: { x: 360, y: 0 },
    },
    {
      id: 'n3',
      type: 'map',
      title: '地图视图',
      params: { layers: [], width: 520, height: 520 },
      position: { x: 720, y: 0 },
    },
  ],
  edges: [
    { id: 'e1', source: 'n1', target: 'n2' },
    { id: 'e2', source: 'n2', target: 'n3' },
  ],
};

/** 造一个 mock provider，捕获请求并返回指定内容 */
function makeMock(content: string) {
  const captured: LLMRequest[] = [];
  const provider: LLMProvider = {
    async complete(req) {
      captured.push(req);
      return { content };
    },
  };
  return { provider, captured };
}

describe('buildIncrementalPrompt — 增量 prompt 构造', () => {
  it('包含现有节点的 id 和 CSV 原文（不截断）', () => {
    const prompt = buildIncrementalPrompt(EXISTING);
    expect(prompt).toContain('"n1"');
    expect(prompt).toContain('"n3"');
    expect(prompt).toContain('广州,深圳,113.2644');
    expect(prompt).toContain('修改');
  });

  it('包含「保持 id」「保持 position」「原样保留 content」的指示', () => {
    const prompt = buildIncrementalPrompt(EXISTING);
    expect(prompt).toContain('保持原有节点 id 不变');
    expect(prompt).toContain('保持原有 position 不变');
    expect(prompt).toContain('原样保留');
  });

  it('包含边的引用关系', () => {
    const prompt = buildIncrementalPrompt(EXISTING);
    expect(prompt).toContain('"source": "n1"');
    expect(prompt).toContain('"target": "n3"');
  });
});

describe('createLLMCompiler — 增量编译', () => {
  beforeEach(() => {
    localStorage.setItem('tps-ai-provider-api-keys', JSON.stringify({ openai: 'sk-test' }));
  });
  afterEach(() => {
    localStorage.removeItem('tps-ai-provider-api-keys');
  });

  it('传了 existingGraph → system prompt 里含现有图', async () => {
    const { provider, captured } = makeMock(
      JSON.stringify({ name: 'x', nodes: [{ id: 'n3', type: 'map', params: { maxWidth: 14 } }], edges: [] }),
    );
    const compiler = createLLMCompiler(provider);
    await compiler.compile({
      naturalLanguage: '把飞线调粗一点',
      existingGraph: EXISTING,
    });
    const system = captured[0].messages[0].content;
    expect(system).toContain('"n1"');
    expect(system).toContain('广州,深圳,113.2644');
    expect(system).toContain('修改');
  });

  it('不传 existingGraph → prompt 里不含现有图（回归保护）', async () => {
    const { provider, captured } = makeMock(
      JSON.stringify({ name: 'x', nodes: [{ id: 'n1', type: 'text', params: {} }], edges: [] }),
    );
    const compiler = createLLMCompiler(provider);
    await compiler.compile({ naturalLanguage: '做一个飞线工作流' });
    const system = captured[0].messages[0].content;
    expect(system).not.toContain('广州,深圳,113.2644');
    expect(system).not.toContain('修改');
  });

  it('LLM 改了 map 的 maxWidth → 结果里该值生效', async () => {
    const { provider } = makeMock(
      JSON.stringify({
        name: '广州车辆出入飞线',
        nodes: [
          { id: 'n1', type: 'text', title: '车辆出入数据', params: { content: CSV_CONTENT }, position: { x: 0, y: 0 } },
          { id: 'n2', type: 'convert', title: '格式转换', params: { from: 'csv', to: 'json' }, position: { x: 360, y: 0 } },
          { id: 'n3', type: 'map', title: '地图视图', params: { maxWidth: 14, color: '蓝' }, position: { x: 720, y: 0 } },
        ],
        edges: [
          { id: 'e1', source: 'n1', target: 'n2' },
          { id: 'e2', source: 'n2', target: 'n3' },
        ],
      }),
    );
    const compiler = createLLMCompiler(provider);
    const res = await compiler.compile({
      naturalLanguage: '把飞线调粗一点，换成蓝色',
      existingGraph: EXISTING,
    });
    const map = res.graph.nodes.find((n) => n.id === 'n3')!;
    expect(map.params.maxWidth).toBe(14);
    expect(map.params.color).toBe('蓝');
  });

  it('LLM 返回的 CSV content 原样保留', async () => {
    const { provider } = makeMock(
      JSON.stringify({
        name: 'x',
        nodes: [
          { id: 'n1', type: 'text', params: { content: CSV_CONTENT } },
          { id: 'n3', type: 'map', params: { maxWidth: 14 } },
        ],
        edges: [],
      }),
    );
    const compiler = createLLMCompiler(provider);
    const res = await compiler.compile({
      naturalLanguage: '把飞线调粗一点',
      existingGraph: EXISTING,
    });
    const n1 = res.graph.nodes.find((n) => n.id === 'n1')!;
    expect(n1.params.content).toBe(CSV_CONTENT);
  });

  it('无 key + 传 existingGraph → 返回原图，不发 fetch', async () => {
    localStorage.removeItem('tps-ai-provider-api-keys');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { provider } = makeMock('不该被调用');
    const compiler = createLLMCompiler(provider);
    const res = await compiler.compile({
      naturalLanguage: '把飞线调粗一点',
      existingGraph: EXISTING,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    // 原图必须完整保留
    expect(res.graph.nodes).toHaveLength(3);
    expect(res.graph.nodes.find((n) => n.id === 'n1')!.params.content).toBe(CSV_CONTENT);
    expect(res.fromLLM).toBe(false);
    expect(res.explanation).toContain('保留原图');
    fetchSpy.mockRestore();
  });

  it('无 key + 不传 existingGraph → 老行为（fallback 模板）', async () => {
    localStorage.removeItem('tps-ai-provider-api-keys');
    const { provider } = makeMock('不该被调用');
    const compiler = createLLMCompiler(provider);
    const res = await compiler.compile({ naturalLanguage: '生成地图' });
    expect(res.fromLLM).toBe(false);
    expect(res.graph.nodes.length).toBeGreaterThan(0);
  });
});
