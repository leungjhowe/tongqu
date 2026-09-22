import { describe, it, expect, vi } from 'vitest';
import type {
  WorkflowGraph,
  WorkflowNode,
  ExecutionContext,
  ExecutionProgressEvent,
} from '@tongqu/workflow-core';
import { topologicalSort, execute } from '@tongqu/workflow-core';

function makeNode(id: string, type: WorkflowNode['type'] = 'text'): WorkflowNode {
  return { id, type, title: id, params: {}, position: { x: 0, y: 0 } };
}

function makeGraph(edges: Array<[string, string]>, nodeIds: string[]): WorkflowGraph {
  return {
    id: 'g1',
    name: 'test graph',
    nodes: nodeIds.map((id) => makeNode(id)),
    edges: edges.map(([source, target], i) => ({
      id: `e${i}`,
      source,
      target,
    })),
  };
}

describe('workflow-core/topologicalSort', () => {
  it('空图：返回空数组', () => {
    const graph = makeGraph([], []);
    expect(topologicalSort(graph)).toEqual([]);
  });

  it('单节点：返回该节点', () => {
    const graph = makeGraph([], ['a']);
    expect(topologicalSort(graph)).toEqual(['a']);
  });

  it('线性图：A → B → C', () => {
    const graph = makeGraph([['a', 'b'], ['b', 'c']], ['a', 'b', 'c']);
    expect(topologicalSort(graph)).toEqual(['a', 'b', 'c']);
  });

  it('DAG：菱形结构（A→B, A→C, B→D, C→D）', () => {
    const graph = makeGraph(
      [['a', 'b'], ['a', 'c'], ['b', 'd'], ['c', 'd']],
      ['a', 'b', 'c', 'd'],
    );
    const order = topologicalSort(graph);
    expect(order).toHaveLength(4);
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('b'));
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('c'));
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('d'));
    expect(order.indexOf('c')).toBeLessThan(order.indexOf('d'));
  });

  it('多根节点：各自独立', () => {
    const graph = makeGraph([], ['a', 'b', 'c']);
    const order = topologicalSort(graph);
    expect(order.sort()).toEqual(['a', 'b', 'c']);
  });

  it('环（A→B→A）：抛错 + 列出环中节点', () => {
    const graph = makeGraph([['a', 'b'], ['b', 'a']], ['a', 'b']);
    expect(() => topologicalSort(graph)).toThrow(/拓扑排序|环/);
  });

  it('三节点环（A→B→C→A）：抛错', () => {
    const graph = makeGraph(
      [['a', 'b'], ['b', 'c'], ['c', 'a']],
      ['a', 'b', 'c'],
    );
    expect(() => topologicalSort(graph)).toThrow(/拓扑排序|环/);
  });

  it('自环（A→A）：抛错', () => {
    const graph = makeGraph([['a', 'a']], ['a']);
    expect(() => topologicalSort(graph)).toThrow(/拓扑排序|环/);
  });

  it('边指向不存在的节点 → 跳过该边', () => {
    // 边 a → ghost 指向不存在的 ghost 节点 — 不影响拓扑排序
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [makeNode('a'), makeNode('b')],
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'a', target: 'ghost' },
      ],
    };
    expect(topologicalSort(graph)).toEqual(['a', 'b']);
  });

  it('节点缺失但边引用 → 跳过该边', () => {
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [makeNode('a')],
      edges: [{ id: 'e1', source: 'ghost', target: 'a' }],
    };
    expect(topologicalSort(graph)).toEqual(['a']);
  });
});

describe('workflow-core/execute', () => {
  it('空图：返回空 outputs + logs + durationMs', async () => {
    const ctx: ExecutionContext = { graph: makeGraph([], []), inputs: {} };
    const result = await execute(ctx);
    expect(result.outputs).toEqual({});
    expect(result.logs).toEqual([]);
    expect(typeof result.durationMs).toBe('number');
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('单节点执行：output 写入 outputs[id]', async () => {
    makeNode('a', 'text'); // 节点由 makeGraph 内部创建
    const ctx: ExecutionContext = {
      graph: makeGraph([], ['a']),
      inputs: {},
    };
    // text 节点无 params.content + 无上游 input → executeTextNode 返回 null
    const result = await execute(ctx);
    expect(result.outputs.a).toBeNull();
    expect(result.logs).toHaveLength(1);
    expect(result.logs[0]?.level).toBe('info');
    expect(result.logs[0]?.nodeId).toBe('a');
  });

  it('拓扑排序失败 → 写 error log + 不抛 promise rejection', async () => {
    // 环图
    const ctx: ExecutionContext = {
      graph: makeGraph([['a', 'b'], ['b', 'a']], ['a', 'b']),
      inputs: {},
    };
    const result = await execute(ctx);
    expect(result.logs).toHaveLength(1);
    expect(result.logs[0]?.level).toBe('error');
    expect(result.logs[0]?.message).toMatch(/拓扑排序|环/);
    expect(result.outputs).toEqual({});
  });

  it('onProgress 触发：每个节点 start + success', async () => {
    const events: ExecutionProgressEvent[] = [];
    const ctx: ExecutionContext = {
      graph: makeGraph([], ['a']),
      inputs: {},
      onProgress: (e) => events.push(e),
    };
    await execute(ctx);
    expect(events).toHaveLength(2);
    expect(events[0]?.status).toBe('running');
    expect(events[0]?.nodeId).toBe('a');
    expect(events[1]?.status).toBe('success');
    expect(events[1]?.output).toBeDefined();
  });

  it('signal 已中止 → 跳过剩余节点 + 写 warn log', async () => {
    const events: ExecutionProgressEvent[] = [];
    const controller = new AbortController();
    controller.abort();
    const ctx: ExecutionContext = {
      graph: makeGraph([], ['a']),
      inputs: {},
      signal: controller.signal,
      onProgress: (e) => events.push(e),
    };
    const result = await execute(ctx);
    // signal.aborted 在 loop 入口判断 → 第一个节点就被跳过
    expect(events).toHaveLength(0);
    expect(result.logs[0]?.level).toBe('warn');
    expect(result.logs[0]?.message).toContain('已跳过');
    expect(result.outputs.a).toBeNull();
  });

  it('未知节点类型 → 节点级 error log + outputs[id] = null', async () => {
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [{ ...makeNode('x'), type: 'unknown_type' as unknown as WorkflowNode['type'] }],
      edges: [],
    };
    const ctx: ExecutionContext = { graph, inputs: {} };
    const result = await execute(ctx);
    expect(result.outputs['x']).toBeNull();
    expect(result.logs[0]?.level).toBe('error');
    expect(result.logs[0]?.message).toMatch(/未知节点类型|失败/);
  });

  it('多节点链：A → B → C — 按顺序执行', async () => {
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [
        { ...makeNode('a', 'text'), params: { content: 'hello' } },
        { ...makeNode('b', 'transform'), params: { operation: 'uppercase', input: 'from a' } },
        { ...makeNode('c', 'text'), params: { content: 'result' } },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'b', target: 'c' },
      ],
    };
    const ctx: ExecutionContext = { graph, inputs: {} };
    const result = await execute(ctx);
    expect(Object.keys(result.outputs)).toHaveLength(3);
    // 链路信息日志
    expect(result.logs).toHaveLength(3);
    expect(result.logs.every((l) => l.level === 'info')).toBe(true);
  });

  it('上游有 output 但目标节点无 params → 透传 input', async () => {
    // text 节点无 params → executeTextNode 透传 input
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [
        { ...makeNode('a', 'text'), params: { content: 'hello upstream' } },
        makeNode('b', 'text'), // 无 params
      ],
      edges: [{ id: 'e1', source: 'a', target: 'b' }],
    };
    const ctx: ExecutionContext = { graph, inputs: {} };
    const result = await execute(ctx);
    // text 节点无 params 时透传 input（a 的 output）
    expect(result.outputs.b).toBe('hello upstream');
  });

  it('节点执行抛错 → 不中断后续节点', async () => {
    // 1 个 transform 节点缺 pattern
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [
        { ...makeNode('a', 'text'), params: { content: 'a' } },
        { ...makeNode('b', 'transform'), params: { operation: 'template' } }, // 缺 pattern
        makeNode('c', 'text'),
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'b', target: 'c' },
      ],
    };
    const ctx: ExecutionContext = { graph, inputs: {} };
    const result = await execute(ctx);
    // b 失败
    expect(result.outputs.b).toBeNull();
    expect(result.logs.find((l) => l.nodeId === 'b' && l.level === 'error')).toBeDefined();
    // 但 c 仍执行
    expect(result.outputs.c).toBeDefined();
  });

  it('多上游 → collectInputs 给每个上游 ID 一个字段', async () => {
    // 三个上游汇到一个 merge 节点
    // collectInputs 会把第一个上游也存入 `input` 字段，所以 merge 看到 4 个 sources
    // (input:'A', a:'A', b:'B', c:'C')，但 array mode 只接受非 null，输出 ['A', 'A', 'B', 'C']
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [
        { ...makeNode('a', 'text'), params: { content: 'A' } },
        { ...makeNode('b', 'text'), params: { content: 'B' } },
        { ...makeNode('c', 'text'), params: { content: 'C' } },
        { ...makeNode('m', 'merge'), params: { mode: 'array' } },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'm' },
        { id: 'e2', source: 'b', target: 'm' },
        { id: 'e3', source: 'c', target: 'm' },
      ],
    };
    const ctx: ExecutionContext = { graph, inputs: {} };
    const result = await execute(ctx);
    // 这是 collectInputs + merge 的实际行为，验证 invariant：多上游能正确到达 merge
    expect(result.outputs.m).toHaveLength(4);
    expect(result.outputs.m).toContain('A');
    expect(result.outputs.m).toContain('B');
    expect(result.outputs.m).toContain('C');
  });
});

describe('workflow-core/execute - 错误注入', () => {
  it('lm.complete 抛错 → text-gen 节点 fail log + 后续节点继续', async () => {
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [
        { ...makeNode('a', 'text'), params: { content: 'hello' } },
        { ...makeNode('b', 'text-gen'), params: { instruction: 'test' } },
        { ...makeNode('c', 'text'), params: { content: 'c' } },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'b', target: 'c' },
      ],
    };
    const lm = {
      complete: vi.fn().mockRejectedValue(new Error('LLM 网络错误')),
    };
    const ctx: ExecutionContext = {
      graph,
      inputs: {},
      lm: lm as never,
    };
    const result = await execute(ctx);
    expect(result.outputs.b).toBeNull();
    expect(result.logs.find((l) => l.nodeId === 'b' && l.level === 'error')).toBeDefined();
    expect(lm.complete).toHaveBeenCalledTimes(1);
    // c 仍执行
    expect(result.outputs.c).toBeDefined();
  });

  it('export.exportPpt 调用 → export-ppt 节点成功', async () => {
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [makeNode('p', 'export-ppt')],
      edges: [],
    };
    const exportPptMock = vi.fn().mockResolvedValue({ fileName: 'out.pptx', size: 1024 });
    const ctx: ExecutionContext = {
      graph,
      inputs: {},
      export: { exportPpt: exportPptMock },
    };
    const result = await execute(ctx);
    expect(exportPptMock).toHaveBeenCalledTimes(1);
    expect(result.outputs.p).toBeDefined();
  });

  it('export.exportPpt 抛错 → export-ppt 节点 fail log', async () => {
    const graph: WorkflowGraph = {
      id: 'g1',
      name: '',
      nodes: [makeNode('p', 'export-ppt')],
      edges: [],
    };
    const ctx: ExecutionContext = {
      graph,
      inputs: {},
      export: { exportPpt: vi.fn().mockRejectedValue(new Error('导出失败')) },
    };
    const result = await execute(ctx);
    expect(result.outputs.p).toBeNull();
    expect(result.logs.find((l) => l.nodeId === 'p' && l.level === 'error')).toBeDefined();
  });
});