/**
 * 飞线工作流端到端验证：text(CSV) → convert(csv→json) → map(飞线)。
 *
 * 走真实的 `execute`（拓扑排序 + collectInputs + 各执行器），
 * 不 mock 任何一环 —— 证明这条链真的能跑出可渲染的飞线图层。
 *
 * 图数据内联在测试里（不读 /tmp 下的临时文件），保证换机器 / 清 tmp 后仍可跑。
 */
import { describe, it, expect } from 'vitest';
import { execute, type WorkflowGraph, type ExecutionContext } from '@tongqu/workflow-core';

/** 广州 → 周边 10 城：真实经纬度 + 有量级差异的日均出入车辆数 */
const CSV = [
  'from_city,to_city,from_lon,from_lat,to_lon,to_lat,daily_vehicles',
  '广州,深圳,113.2644,23.1291,114.0579,22.5431,82000',
  '广州,东莞,113.2644,23.1291,113.7518,23.0207,71000',
  '广州,佛山,113.2644,23.1291,113.1214,23.0215,64000',
  '广州,中山,113.2644,23.1291,113.3926,22.517,38000',
  '广州,珠海,113.2644,23.1291,113.5767,22.2707,31000',
  '广州,惠州,113.2644,23.1291,114.4162,23.1115,27000',
  '广州,江门,113.2644,23.1291,113.0819,22.5787,19000',
  '广州,肇庆,113.2644,23.1291,112.4653,23.0472,15000',
  '广州,清远,113.2644,23.1291,113.0562,23.6817,12000',
  '广州,韶关,113.2644,23.1291,113.5975,24.8104,9000',
].join('\n');

const graph: WorkflowGraph = {
  id: 'flyline-e2e',
  name: '广州车辆出入飞线',
  nodes: [
    {
      id: 'n-text',
      type: 'text',
      title: '车辆出入数据',
      params: { content: CSV, width: 325, height: 325 },
      position: { x: 80, y: 120 },
    },
    {
      id: 'n-convert',
      type: 'convert',
      title: '格式转换',
      params: { width: 325, height: 325 },
      position: { x: 505, y: 120 },
    },
    {
      id: 'n-map',
      type: 'map',
      title: '地图视图',
      // 出厂默认 center 是北京 —— 验证执行器会用数据覆盖它
      params: { layers: [], center: [116.4, 39.9], zoom: 10, width: 520, height: 520 },
      position: { x: 930, y: 20 },
    },
  ],
  edges: [
    { id: 'e-1', source: 'n-text', target: 'n-convert' },
    { id: 'e-2', source: 'n-convert', target: 'n-map' },
  ],
};

const ctx: ExecutionContext = { graph, inputs: {} };

describe('飞线工作流端到端', () => {
  it('text → convert → map 跑通，map 产出 10 条飞线', async () => {
    const res = await execute(ctx);

    // 三个节点全部成功
    expect(res.logs.filter((l) => l.level === 'error')).toEqual([]);

    const mapNode = graph.nodes.find((n) => n.type === 'map')!;
    const out = res.outputs[mapNode.id] as {
      layers: Array<{ kind: string; options: { lines: unknown[] } }>;
      center: [number, number];
      zoom: number;
    };

    expect(out.layers).toHaveLength(1);
    expect(out.layers[0].kind).toBe('line');
    expect(out.layers[0].options.lines).toHaveLength(10);

    // 视野落在广东（不是 params 的北京）
    expect(out.center[0]).toBeGreaterThan(112);
    expect(out.center[0]).toBeLessThan(115);
    expect(out.center[1]).toBeGreaterThan(22);
    expect(out.center[1]).toBeLessThan(25);
  });

  it('convert 产出已是 number，map 产出的坐标/流量也全是 number', async () => {
    const res = await execute(ctx);

    const convertNode = graph.nodes.find((n) => n.type === 'convert')!;
    const rows = res.outputs[convertNode.id] as Array<Record<string, unknown>>;
    // convert 已完成数值化（不再需要下游自己 Number()）
    expect(typeof rows[0].from_lon).toBe('number');
    expect(typeof rows[0].daily_vehicles).toBe('number');
    // 城市名仍是 string
    expect(typeof rows[0].from_city).toBe('string');

    const mapNode = graph.nodes.find((n) => n.type === 'map')!;
    const out = res.outputs[mapNode.id] as {
      layers: Array<{ options: { lines: Array<{ from: [number, number]; to: [number, number]; value: number }> } }>;
    };
    for (const l of out.layers[0].options.lines) {
      expect(typeof l.from[0]).toBe('number');
      expect(typeof l.from[1]).toBe('number');
      expect(typeof l.to[0]).toBe('number');
      expect(typeof l.to[1]).toBe('number');
      expect(typeof l.value).toBe('number');
    }
  });

  it('10 条飞线的流量有明显量级差异（9000 ~ 82000）', async () => {
    const res = await execute(ctx);
    const mapNode = graph.nodes.find((n) => n.type === 'map')!;
    const out = res.outputs[mapNode.id] as {
      layers: Array<{ options: { lines: Array<{ value: number; toName: string }> } }>;
    };
    const values = out.layers[0].options.lines.map((l) => l.value);
    expect(Math.min(...values)).toBe(9000);
    expect(Math.max(...values)).toBe(82000);
    expect(new Set(values).size).toBe(10); // 每条都不一样，线宽才有区分度
  });

  it('全部起点都是广州', async () => {
    const res = await execute(ctx);
    const mapNode = graph.nodes.find((n) => n.type === 'map')!;
    const out = res.outputs[mapNode.id] as {
      layers: Array<{ options: { lines: Array<{ fromName: string; from: [number, number] }> } }>;
    };
    for (const l of out.layers[0].options.lines) {
      expect(l.fromName).toBe('广州');
      expect(l.from).toEqual([113.2644, 23.1291]);
    }
  });
});
