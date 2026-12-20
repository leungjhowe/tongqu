/**
 * workflow-core executor 测试 — 业务核心逻辑覆盖
 *
 * 注：packages/* 通过 alias 加载（vitest 不计入 coverage）
 * 测试纯函数 executor，无需 React 环境
 */
import { describe, it, expect } from 'vitest';
import type { WorkflowNode } from '@tongqu/workflow-core';
import {
  executeStatisticsNode,
  executeFilterNode,
  executeAggregateNode,
  executeConvertNode,
  executeSpatialNode,
  executeTransformNode,
  executeMergeNode,
  executeReportNode,
  executeTextNode,
  executeSensorNode,
  executeImageNode,
  executeViewNode,
  executeTemplateNode,
} from '@tongqu/workflow-core';

function makeNode(overrides: Partial<WorkflowNode> = {}): WorkflowNode {
  return {
    id: 'n1',
    type: 'text',
    title: '测试节点',
    params: {},
    position: { x: 0, y: 0 },
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/*  statistics 节点                                                   */
/* ------------------------------------------------------------------ */
describe('executeStatisticsNode', () => {
  it('非数组输入 → 返回零值对象', async () => {
    const node = makeNode({ type: 'statistics' });
    const result = await executeStatisticsNode(node, { input: 'not array' });
    expect(result).toEqual({
      count: 0, sum: 0, avg: 0, min: 0, max: 0, median: 0, std: 0,
    });
  });

  it('数值数组 → 计算 count / sum / avg / min / max / median / std', async () => {
    const node = makeNode({ type: 'statistics' });
    const result = await executeStatisticsNode(node, { input: [1, 2, 3, 4, 5] });
    expect(result.count).toBe(5);
    expect(result.sum).toBe(15);
    expect(result.avg).toBe(3);
    expect(result.min).toBe(1);
    expect(result.max).toBe(5);
    expect(result.median).toBe(3);
    expect(result.std).toBeCloseTo(1.4142, 3);
  });

  it('对象数组 + field 提取 → 从指定字段提取数值', async () => {
    const node = makeNode({
      type: 'statistics',
      params: { field: 'value' },
    });
    const data = [
      { name: 'a', value: 10 },
      { name: 'b', value: 20 },
      { name: 'c', value: 30 },
    ];
    const result = await executeStatisticsNode(node, { input: data });
    expect(result.sum).toBe(60);
    expect(result.avg).toBe(20);
  });

  it('自定义 metrics → 只计算指定指标', async () => {
    const node = makeNode({
      type: 'statistics',
      params: { metrics: ['count', 'max'] },
    });
    const result = await executeStatisticsNode(node, { input: [1, 2, 3] });
    expect(result.count).toBe(3);
    expect(result.max).toBe(3);
    expect(result.avg).toBeUndefined();
  });

  it('空数组 + metrics → count=0 / 其他 null', async () => {
    const node = makeNode({ type: 'statistics' });
    const result = await executeStatisticsNode(node, { input: [] });
    expect(result.count).toBe(0);
    expect(result.sum).toBe(0);
    expect(result.median).toBe(0);
  });

  it('偶数个数 median → 取中间两个的平均', async () => {
    const node = makeNode({ type: 'statistics' });
    const result = await executeStatisticsNode(node, { input: [1, 2, 3, 4] });
    expect(result.median).toBe(2.5);
  });

  it('未知 metric → 返回 null', async () => {
    const node = makeNode({
      type: 'statistics',
      params: { metrics: ['unknown_metric'] },
    });
    const result = await executeStatisticsNode(node, { input: [1, 2, 3] });
    expect(result.unknown_metric).toBeNull();
  });

  it('NaN 值被过滤（field 提取时）', async () => {
    const node = makeNode({
      type: 'statistics',
      params: { field: 'value' },
    });
    const data = [
      { value: 10 },
      { value: 'not-a-number' as unknown as number },
      { value: 20 },
    ];
    const result = await executeStatisticsNode(node, { input: data });
    expect(result.count).toBe(2);
    expect(result.sum).toBe(30);
  });
});

/* ------------------------------------------------------------------ */
/*  filter 节点                                                       */
/* ------------------------------------------------------------------ */
describe('executeFilterNode', () => {
  const data = [
    { name: 'a', age: 20, city: 'Beijing' },
    { name: 'b', age: 30, city: 'Shanghai' },
    { name: 'c', age: 40, city: 'Beijing' },
  ];

  it('非数组输入 → 原样返回', async () => {
    const node = makeNode({ type: 'filter' });
    const result = await executeFilterNode(node, { input: 'string' });
    expect(result).toBe('string');
  });

  it('空 conditions → 返回所有项', async () => {
    const node = makeNode({ type: 'filter' });
    const result = await executeFilterNode(node, { input: data });
    expect(result).toEqual(data);
  });

  it('eq 操作符 + AND 逻辑', async () => {
    const node = makeNode({
      type: 'filter',
      params: {
        conditions: [{ field: 'city', op: 'eq', value: 'Beijing' }],
      },
    });
    const result = await executeFilterNode(node, { input: data }) as typeof data;
    expect(result).toHaveLength(2);
    expect(result.map((d) => d.name)).toEqual(['a', 'c']);
  });

  it('gt + lt 数值范围 + AND', async () => {
    const node = makeNode({
      type: 'filter',
      params: {
        conditions: [
          { field: 'age', op: 'gt', value: 20 },
          { field: 'age', op: 'lt', value: 40 },
        ],
        logic: 'and',
      },
    });
    const result = await executeFilterNode(node, { input: data }) as typeof data;
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe('b');
  });

  it('OR 逻辑', async () => {
    const node = makeNode({
      type: 'filter',
      params: {
        conditions: [
          { field: 'city', op: 'eq', value: 'Beijing' },
          { field: 'name', op: 'eq', value: 'b' },
        ],
        logic: 'or',
      },
    });
    const result = await executeFilterNode(node, { input: data }) as typeof data;
    expect(result).toHaveLength(3);
  });

  it('in 操作符（字符串包含）', async () => {
    const node = makeNode({
      type: 'filter',
      params: {
        conditions: [{ field: 'city', op: 'in', value: 'jing' }],
      },
    });
    const result = await executeFilterNode(node, { input: data }) as typeof data;
    expect(result).toHaveLength(2);
  });

  it('未知 op → 默认 true（保留该项）', async () => {
    const node = makeNode({
      type: 'filter',
      params: {
        conditions: [{ field: 'city', op: 'unknown_op', value: 'X' }],
      },
    });
    const result = await executeFilterNode(node, { input: data });
    expect(result).toEqual(data);
  });
});

/* ------------------------------------------------------------------ */
/*  aggregate 节点                                                    */
/* ------------------------------------------------------------------ */
describe('executeAggregateNode', () => {
  it('非数组输入 → 原样返回', async () => {
    const node = makeNode({ type: 'aggregate' });
    const result = await executeAggregateNode(node, { input: 'data' });
    expect(result).toBe('data');
  });

  it('全局聚合（无 groupBy）→ 返回 1 行结果', async () => {
    const node = makeNode({
      type: 'aggregate',
      params: {
        aggregations: [{ field: 'value', func: 'sum', alias: 'total' }],
      },
    });
    const data = [{ value: 10 }, { value: 20 }, { value: 30 }];
    const result = await executeAggregateNode(node, { input: data }) as Array<Record<string, unknown>>;
    expect(result).toHaveLength(1);
    expect(result[0]?.total).toBe(60);
  });

  it('分组聚合（groupBy 字段）', async () => {
    const node = makeNode({
      type: 'aggregate',
      params: {
        groupBy: ['city'],
        aggregations: [{ field: 'amount', func: 'sum', alias: 'total' }],
      },
    });
    const data = [
      { city: 'BJ', amount: 10 },
      { city: 'BJ', amount: 20 },
      { city: 'SH', amount: 30 },
    ];
    const result = await executeAggregateNode(node, { input: data }) as Array<Record<string, unknown>>;
    expect(result).toHaveLength(2);
    const bj = result.find((r) => r.city === 'BJ');
    const sh = result.find((r) => r.city === 'SH');
    expect(bj?.total).toBe(30);
    expect(sh?.total).toBe(30);
  });

  it('agg func=count → 统计行数', async () => {
    const node = makeNode({
      type: 'aggregate',
      params: {
        aggregations: [{ field: 'x', func: 'count', alias: 'cnt' }],
      },
    });
    const data = [{ x: 1 }, { x: 2 }, { x: 3 }, { x: 4 }];
    const result = await executeAggregateNode(node, { input: data }) as Array<Record<string, unknown>>;
    expect(result[0]?.cnt).toBe(4);
  });

  it('agg func=avg → 平均值', async () => {
    const node = makeNode({
      type: 'aggregate',
      params: {
        aggregations: [{ field: 'value', func: 'avg', alias: 'mean' }],
      },
    });
    const data = [{ value: 10 }, { value: 20 }, { value: 30 }];
    const result = await executeAggregateNode(node, { input: data }) as Array<Record<string, unknown>>;
    expect(result[0]?.mean).toBe(20);
  });

  it('agg func=min / max + 全正数 → min 不被硬编码的 0 拉低', async () => {
    const node = makeNode({
      type: 'aggregate',
      params: {
        aggregations: [
          { field: 'value', func: 'min', alias: 'lo' },
          { field: 'value', func: 'max', alias: 'hi' },
        ],
      },
    });
    const data = [{ value: 10 }, { value: 20 }, { value: 30 }];
    const result = await executeAggregateNode(node, { input: data }) as Array<Record<string, unknown>>;
    expect(result[0]?.lo).toBe(10);
    expect(result[0]?.hi).toBe(30);
  });

  it('agg func=min / max + 全负数 → max 不被硬编码的 0 拉高', async () => {
    const node = makeNode({
      type: 'aggregate',
      params: {
        aggregations: [
          { field: 'value', func: 'min', alias: 'lo' },
          { field: 'value', func: 'max', alias: 'hi' },
        ],
      },
    });
    const data = [{ value: -10 }, { value: -20 }];
    const result = await executeAggregateNode(node, { input: data }) as Array<Record<string, unknown>>;
    expect(result[0]?.lo).toBe(-20);
    expect(result[0]?.hi).toBe(-10);
  });

  it('agg func=min / max + 空数组 → 兜底 0（不是 ±Infinity）', async () => {
    const node = makeNode({
      type: 'aggregate',
      params: {
        aggregations: [
          { field: 'value', func: 'min', alias: 'lo' },
          { field: 'value', func: 'max', alias: 'hi' },
        ],
      },
    });
    const result = await executeAggregateNode(node, { input: [] }) as Array<Record<string, unknown>>;
    expect(result[0]?.lo).toBe(0);
    expect(result[0]?.hi).toBe(0);
  });

  it('未知 agg func → 默认返回 0', async () => {
    const node = makeNode({
      type: 'aggregate',
      params: {
        aggregations: [{ field: 'x', func: 'unknown_func', alias: 'result' }],
      },
    });
    const data = [{ x: 1 }];
    const result = await executeAggregateNode(node, { input: data }) as Array<Record<string, unknown>>;
    expect(result[0]?.result).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/*  convert 节点（自动识别格式 + 坐标系声明）                          */
/* ------------------------------------------------------------------ */
describe('executeConvertNode', () => {
  it('null 输入 → 返回 null', async () => {
    const node = makeNode({ type: 'convert', params: {} });
    expect(await executeConvertNode(node, { input: null })).toBeNull();
  });

  it('CSV → 行数组（数值列自动转 number）', async () => {
    const node = makeNode({ type: 'convert', params: {} });
    const csv = 'name,age\nAlice,30\nBob,25';
    const result = await executeConvertNode(node, { input: csv }) as Array<Record<string, unknown>>;
    expect(result).toEqual([
      { name: 'Alice', age: 30 },
      { name: 'Bob', age: 25 },
    ]);
  });

  it('行数组输入 → 原样规整（不声明格式也能用）', async () => {
    const node = makeNode({ type: 'convert', params: {} });
    const data = [{ name: 'Alice', age: 30 }];
    const result = await executeConvertNode(node, { input: data });
    expect(result).toEqual([{ name: 'Alice', age: 30 }]);
  });

  it('认不出表格的文本 → null（不抛错）', async () => {
    const node = makeNode({ type: 'convert', params: {} });
    expect(await executeConvertNode(node, { input: 'passthrough' })).toBeNull();
  });

  it('只有表头没有数据行 → null', async () => {
    const node = makeNode({ type: 'convert', params: {} });
    const result = await executeConvertNode(node, { input: 'a,b,c' });
    expect(result).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/*  spatial 节点                                                      */
/* ------------------------------------------------------------------ */
describe('executeSpatialNode', () => {
  const featureCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [100, 30] },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [110, 35] },
      },
    ],
  };

  it('非 GeoJSON 输入 → 原样返回', async () => {
    const node = makeNode({ type: 'spatial' });
    const result = await executeSpatialNode(node, { input: 'not geojson' });
    expect(result).toBe('not geojson');
  });

  it('null 输入 → 返回 null', async () => {
    const node = makeNode({ type: 'spatial' });
    expect(await executeSpatialNode(node, { input: null })).toBeNull();
  });

  it('operation=bbox → 返回边界框 [minX, minY, maxX, maxY]', async () => {
    const node = makeNode({
      type: 'spatial',
      params: { operation: 'bbox' },
    });
    const result = await executeSpatialNode(node, { input: featureCollection });
    expect(result).toEqual([100, 30, 110, 35]);
  });

  it('operation=centroid → 返回质心 [lng, lat]', async () => {
    const node = makeNode({
      type: 'spatial',
      params: { operation: 'centroid' },
    });
    const result = await executeSpatialNode(node, { input: featureCollection });
    expect(result).toEqual([105, 32.5]);
  });

  it('operation=count → 返回 feature 数', async () => {
    const node = makeNode({
      type: 'spatial',
      params: { operation: 'count' },
    });
    const result = await executeSpatialNode(node, { input: featureCollection });
    expect(result).toBe(2);
  });

  it('operation=feature-count（语义别名）', async () => {
    const node = makeNode({
      type: 'spatial',
      params: { operation: 'feature-count' },
    });
    const result = await executeSpatialNode(node, { input: featureCollection });
    expect(result).toBe(2);
  });

  it('空 features → 返回 null', async () => {
    const node = makeNode({
      type: 'spatial',
      params: { operation: 'bbox' },
    });
    const empty = { type: 'FeatureCollection', features: [] };
    expect(await executeSpatialNode(node, { input: empty })).toBeNull();
  });

  it('未知 operation → 原样返回', async () => {
    const node = makeNode({
      type: 'spatial',
      params: { operation: 'unknown_op' },
    });
    const result = await executeSpatialNode(node, { input: featureCollection });
    expect(result).toBe(featureCollection);
  });
});

/* ------------------------------------------------------------------ */
/*  merge / transform 节点                                            */
/* ------------------------------------------------------------------ */
describe('executeMergeNode', () => {
  it('默认 mode=array → 打包为数组', async () => {
    const node = makeNode({ type: 'merge' });
    const result = await executeMergeNode(node, {
      a: { x: 1 },
      b: { y: 2 },
    });
    expect(result).toEqual([{ x: 1 }, { y: 2 }]);
  });

  it('mode=concat → 仅当所有输入是数组时拼接', async () => {
    const node = makeNode({ type: 'merge', params: { mode: 'concat' } });
    const result = await executeMergeNode(node, {
      a: [1, 2],
      b: [3, 4],
    });
    expect(result).toEqual([1, 2, 3, 4]);
  });

  it('mode=concat + 非数组 → fallback array 模式', async () => {
    const node = makeNode({ type: 'merge', params: { mode: 'concat' } });
    const result = await executeMergeNode(node, {
      a: [1, 2],
      b: 'not-array',
    });
    expect(result).toEqual([[1, 2], 'not-array']);
  });

  it('mode=zip → 多输入按 index 对齐打包', async () => {
    const node = makeNode({ type: 'merge', params: { mode: 'zip' } });
    const result = await executeMergeNode(node, {
      a: [1, 2, 3],
      b: ['x', 'y', 'z'],
    }) as Array<Record<string, unknown>>;
    expect(result).toEqual([
      { input0: 1, input1: 'x' },
      { input0: 2, input1: 'y' },
      { input0: 3, input1: 'z' },
    ]);
  });

  it('过滤 null/undefined 上游', async () => {
    const node = makeNode({ type: 'merge' });
    const result = await executeMergeNode(node, {
      a: 1,
      b: null,
      c: 2,
      d: undefined,
    });
    expect(result).toEqual([1, 2]);
  });
});

describe('executeTransformNode', () => {
  it('operation=uppercase → 文本大写', async () => {
    const node = makeNode({
      type: 'transform',
      params: { operation: 'uppercase' },
    });
    expect(await executeTransformNode(node, { input: 'hello' })).toBe('HELLO');
  });

  it('operation=lowercase → 文本小写', async () => {
    const node = makeNode({
      type: 'transform',
      params: { operation: 'lowercase' },
    });
    expect(await executeTransformNode(node, { input: 'WORLD' })).toBe('world');
  });

  it('operation=json-parse → 解析 JSON', async () => {
    const node = makeNode({
      type: 'transform',
      params: { operation: 'json-parse' },
    });
    expect(await executeTransformNode(node, { input: '{"a":1}' })).toEqual({ a: 1 });
  });

  it('operation=json-stringify → 序列化 JSON', async () => {
    const node = makeNode({
      type: 'transform',
      params: { operation: 'json-stringify' },
    });
    expect(await executeTransformNode(node, { input: { a: 1 } })).toBe('{\n  "a": 1\n}');
  });

  it('operation=extract + pattern → 正则提取', async () => {
    const node = makeNode({
      type: 'transform',
      params: { operation: 'extract', pattern: '\\d+' },
    });
    expect(await executeTransformNode(node, { input: 'abc123def' })).toBe('123');
  });

  it('operation=extract + 无匹配 → 返回空字符串', async () => {
    const node = makeNode({
      type: 'transform',
      params: { operation: 'extract', pattern: '\\d+' },
    });
    expect(await executeTransformNode(node, { input: 'no digits' })).toBe('');
  });

  it('operation=template + {{input}} → 模板替换', async () => {
    const node = makeNode({
      type: 'transform',
      params: { operation: 'template', template: 'Hello {{input}}!' },
    });
    expect(await executeTransformNode(node, { input: 'world' })).toBe('Hello world!');
  });

  it('未知 operation → 透传 input', async () => {
    const node = makeNode({
      type: 'transform',
      params: { operation: 'unknown_op' },
    });
    expect(await executeTransformNode(node, { input: 'passthrough' })).toBe('passthrough');
  });

  it('operation=extract + 缺 pattern → 抛错', async () => {
    const node = makeNode({
      type: 'transform',
      params: { operation: 'extract' },
    });
    await expect(executeTransformNode(node, { input: 'x' })).rejects.toThrow(/pattern/);
  });
});

/* ------------------------------------------------------------------ */
/*  简单透传 executor（smoke test）                                   */
/* ------------------------------------------------------------------ */
describe('透传 executor', () => {
  it('executeTextNode → 透传 input', async () => {
    const node = makeNode({ type: 'text' });
    expect(await executeTextNode(node, { input: 'hello' })).toBe('hello');
  });

  it('executeImageNode + data URL → 返回图片输出', async () => {
    const node = makeNode({
      type: 'image',
      params: { src: 'data:image/png;base64,AAAA' },
    });
    const result = await executeImageNode(node, {});
    expect(result).toEqual({
      src: 'data:image/png;base64,AAAA',
      mimeType: 'image/png',
      width: 0,
      height: 0,
      thumbnail: 'data:image/png;base64,AAAA',
    });
  });

  it('executeImageNode + 无 src + 无 input → 返回 null', async () => {
    const node = makeNode({ type: 'image' });
    expect(await executeImageNode(node, {})).toBeNull();
  });

  it('executeImageNode + 非 URL src + 上游 input 是对象 → 透传', async () => {
    const node = makeNode({
      type: 'image',
      params: { src: 'passthrough-key' },
    });
    const upstream = { src: 'data:image/png;base64,BBBB', mimeType: 'image/png' };
    const result = await executeImageNode(node, { input: upstream });
    expect(result).toBe(upstream);
  });

  it('executeViewNode → 包装为 view 结果', async () => {
    const node = makeNode({ type: 'chart' });
    const result = await executeViewNode(node, { input: [{ x: 1 }] });
    expect(result).toEqual({ type: 'view', viewType: 'chart', data: [{ x: 1 }] });
  });

  it('executeViewNode + 无 input → data=null', async () => {
    const node = makeNode({ type: 'table' });
    const result = await executeViewNode(node, {});
    expect(result.data).toBeNull();
  });

  it('executeSensorNode → 生成模拟时序', async () => {
    const node = makeNode({
      id: 'sensor-1',
      type: 'sensor',
      params: { scenario: 'temperature', count: 5, intervalMs: 1000 },
    });
    const result = await executeSensorNode(node, {});
    expect(result.unit).toBe('°C');
    expect(result.series).toHaveLength(5);
    expect(result.series[0]).toHaveProperty('t');
    expect(result.series[0]).toHaveProperty('v');
  });

  it('executeSensorNode + default scenario → 任意数值', async () => {
    const node = makeNode({
      id: 'sensor-2',
      type: 'sensor',
      params: { count: 3 },
    });
    const result = await executeSensorNode(node, {});
    expect(result.unit).toBe('');
    expect(result.series).toHaveLength(3);
  });

  it('executeSensorNode + count 超过 1000 → 限制到 1000', async () => {
    const node = makeNode({
      id: 'sensor-3',
      type: 'sensor',
      params: { count: 5000 },
    });
    const result = await executeSensorNode(node, {});
    expect(result.series).toHaveLength(1000);
  });

  it('executeTemplateNode + {{input}} → 替换为输入', async () => {
    const node = makeNode({
      type: 'template',
      params: { template: 'Hello {{input}}!' },
    });
    expect(await executeTemplateNode(node, { input: 'world' })).toBe('Hello world!');
  });

  it('executeTemplateNode + {{var.x}} → 从 variables 取值', async () => {
    const node = makeNode({
      type: 'template',
      params: {
        template: '{{var.name}} said {{input}}',
        variables: { name: 'Alice' },
      },
    });
    expect(await executeTemplateNode(node, { input: 'hi' })).toBe('Alice said hi');
  });

  it('executeTemplateNode + 未知占位符 → 保持原样', async () => {
    const node = makeNode({
      type: 'template',
      params: { template: '{{unknown}}' },
    });
    expect(await executeTemplateNode(node, { input: 'x' })).toBe('{{unknown}}');
  });

  it('executeReportNode + 多输入 → Markdown 报告', async () => {
    const node = makeNode({
      id: 'r1',
      type: 'report',
      params: { title: '测试报告' },
    });
    const result = await executeReportNode(node, {
      data: [{ x: 1 }],
      text: 'hello',
    });
    expect(result).toContain('# 测试报告');
    expect(result).toContain('生成时间:');
    expect(result).toContain('## Sections');
    expect(result).toContain('### data');
    expect(result).toContain('### text');
    expect(result).toContain('hello');
  });

  it('executeReportNode + collectInputs 形状（input 别名 + nodeId）→ 不重复生成 section', async () => {
    // execute.ts 的 collectInputs 在多上游时会把第一个上游同时写进 `input`
    // 和它自己的 nodeId key。report 必须跳过 `input` 别名，否则第一个上游出两个 section。
    const node = makeNode({ id: 'r1', type: 'report' });
    const result = await executeReportNode(node, {
      input: 'A 的内容',
      upA: 'A 的内容',
      upB: 'B 的内容',
    });
    expect(result).toContain('输入源: 2');
    expect(result).toContain('### upA');
    expect(result).toContain('### upB');
    expect(result).not.toContain('### input');
  });

  it('executeReportNode + null 输入 → 跳过', async () => {
    const node = makeNode({ id: 'r1', type: 'report' });
    const result = await executeReportNode(node, {
      valid: 'data',
      skip: null,
    });
    expect(result).toContain('### valid');
    expect(result).not.toContain('### skip');
  });
});