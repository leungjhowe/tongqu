/**
 * spatial-ai 节点测试。
 *
 * ## 设计要点
 *
 * LLM **只做翻译**（自然语言 → 结构化查询），**计算全在本地**。
 * 这样结果可复现、可测试 —— 让 LLM 直接算数它会编数字。
 */
import { describe, it, expect } from 'vitest';
import { executeSpatialAiNode, parseSpatialAiQuery } from '@tongqu/workflow-core';
import type { WorkflowNode, ChatCompleter } from '@tongqu/workflow-core';

function makeNode(params: Record<string, unknown>): WorkflowNode {
  return {
    id: 'n1',
    type: 'spatial-ai',
    title: 'AI 空间查询',
    params,
    position: { x: 0, y: 0 },
  } as unknown as WorkflowNode;
}

/** mock LLM：返回指定的回复 */
function makeLm(content: string): ChatCompleter {
  return {
    async complete() {
      return { content };
    },
  };
}

const GEOJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [113.7518, 23.0207] },
      properties: { name: '东莞', population: 1046, district: '莞城' },
    },
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [113.7462, 23.0462] },
      properties: { name: '南城', population: 60, district: '南城' },
    },
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [113.8812, 23.0207] },
      properties: { name: '松山湖', population: 30, district: '松山湖' },
    },
  ],
};

describe('parseSpatialAiQuery — 解析 LLM 的查询描述', () => {
  it('纯 JSON', () => {
    const q = parseSpatialAiQuery('{"op": "count"}');
    expect(q?.op).toBe('count');
  });

  it('代码块包裹', () => {
    const q = parseSpatialAiQuery('```json\n{"op": "bbox"}\n```');
    expect(q?.op).toBe('bbox');
  });

  it('前后有说明文字', () => {
    const q = parseSpatialAiQuery('好的，我选 bbox：\n{"op": "bbox", "reason": "算范围"}');
    expect(q?.op).toBe('bbox');
    expect(q?.reason).toBe('算范围');
  });

  it('非法 op → null', () => {
    expect(parseSpatialAiQuery('{"op": "destroy"}')).toBeNull();
    expect(parseSpatialAiQuery('不是 JSON')).toBeNull();
    expect(parseSpatialAiQuery('')).toBeNull();
  });

  it('where / groupBy / agg 都被解析', () => {
    const q = parseSpatialAiQuery(
      '{"op": "aggregate", "groupBy": "district", "valueField": "population", "agg": "sum"}',
    );
    expect(q?.op).toBe('aggregate');
    expect(q?.groupBy).toBe('district');
    expect(q?.valueField).toBe('population');
    expect(q?.agg).toBe('sum');
  });

  it('非法 agg → undefined（回落默认 sum）', () => {
    const q = parseSpatialAiQuery('{"op": "aggregate", "agg": "median"}');
    expect(q?.agg).toBeUndefined();
  });
});

describe('executeSpatialAiNode — 空间查询执行', () => {
  it('count → 要素数量', async () => {
    const node = makeNode({ prompt: '一共有多少个点？' });
    const out = (await executeSpatialAiNode(node, { input: GEOJSON }, { lm: makeLm('{"op": "count"}') })) as Record<string, unknown>;
    expect(out.op).toBe('count');
    expect(out.result).toBe(3);
    expect(out.featureCount).toBe(3);
  });

  it('bbox → 包围盒', async () => {
    const node = makeNode({ prompt: '范围多大？' });
    const out = (await executeSpatialAiNode(node, { input: GEOJSON }, { lm: makeLm('{"op": "bbox"}') })) as Record<string, unknown>;
    expect(out.result).toEqual([113.7462, 23.0207, 113.8812, 23.0462]);
  });

  it('centroid → 质心', async () => {
    const node = makeNode({ prompt: '中心在哪？' });
    const out = (await executeSpatialAiNode(node, { input: GEOJSON }, { lm: makeLm('{"op": "centroid"}') })) as Record<string, unknown>;
    const r = out.result as number[];
    expect(r).toHaveLength(2);
    expect(r[0]).toBeCloseTo((113.7518 + 113.7462 + 113.8812) / 3, 4);
  });

  it('filter → 按字段过滤', async () => {
    const node = makeNode({ prompt: '人口超过 50 万的' });
    const out = (await executeSpatialAiNode(
      node,
      { input: GEOJSON },
      { lm: makeLm('{"op": "filter", "where": {"population": 1046}}') },
    )) as Record<string, unknown>;
    expect(out.matchedCount).toBe(1);
    const r = out.result as { features: Array<{ properties: { name: string } }> };
    expect(r.features[0].properties.name).toBe('东莞');
  });

  it('aggregate → 按字段分组求和', async () => {
    const node = makeNode({ prompt: '各区人口合计' });
    const out = (await executeSpatialAiNode(
      node,
      { input: GEOJSON },
      { lm: makeLm('{"op": "aggregate", "groupBy": "district", "valueField": "population", "agg": "sum"}') },
    )) as Record<string, unknown>;
    const r = out.result as { groups: Array<{ key: string; value: number }> };
    expect(r.groups).toHaveLength(3);
    expect(r.groups.find((g) => g.key === '莞城')?.value).toBe(1046);
  });

  it('near → 找最近的点（附距离）', async () => {
    const node = makeNode({ prompt: '离东莞市政府最近的' });
    const out = (await executeSpatialAiNode(
      node,
      { input: GEOJSON },
      { lm: makeLm('{"op": "near", "center": [113.7518, 23.0207]}') },
    )) as Record<string, unknown>;
    const r = out.result as { nearest: { properties: { name: string }; distanceMeters: number } };
    expect(r.nearest.properties.name).toBe('东莞');
    expect(r.nearest.distanceMeters).toBeCloseTo(0, 1);
  });

  it('near + radius → 只保留半径内的', async () => {
    const node = makeNode({ prompt: '周边 5 公里' });
    const out = (await executeSpatialAiNode(
      node,
      { input: GEOJSON },
      { lm: makeLm('{"op": "near", "center": [113.7518, 23.0207], "radiusMeters": 5000}') },
    )) as Record<string, unknown>;
    // 东莞(0m) + 南城(2896m) 在 5km 内；松山湖(13258m) 不在
    expect(out.matchedCount).toBe(2);
  });

  it('near + 更小的半径 → 结果变少（半径真的生效）', async () => {
    const node = makeNode({ prompt: '周边 1 公里' });
    const out = (await executeSpatialAiNode(
      node,
      { input: GEOJSON },
      { lm: makeLm('{"op": "near", "center": [113.7518, 23.0207], "radiusMeters": 1000}') },
    )) as Record<string, unknown>;
    expect(out.matchedCount).toBe(1);
  });

  it('all → 返回全部', async () => {
    const node = makeNode({ prompt: '都给我' });
    const out = (await executeSpatialAiNode(node, { input: GEOJSON }, { lm: makeLm('{"op": "all"}') })) as Record<string, unknown>;
    expect(out.matchedCount).toBe(3);
  });

  it('行数组也能当输入（lon/lat 列）', async () => {
    const node = makeNode({ prompt: '统计' });
    const rows = [
      { lon: 113.75, lat: 23.02, name: 'A' },
      { lon: 113.76, lat: 23.03, name: 'B' },
    ];
    const out = (await executeSpatialAiNode(node, { input: rows }, { lm: makeLm('{"op": "count"}') })) as Record<string, unknown>;
    expect(out.result).toBe(2);
  });

  it('没注入 LLM → 明确报错', async () => {
    const node = makeNode({ prompt: 'x' });
    await expect(executeSpatialAiNode(node, { input: GEOJSON }, {})).rejects.toThrow(/LLM/);
  });

  it('上游没有要素 → 明确报错', async () => {
    const node = makeNode({ prompt: 'x' });
    await expect(
      executeSpatialAiNode(node, { input: [] }, { lm: makeLm('{"op": "count"}') }),
    ).rejects.toThrow(/没有可分析的要素/);
  });

  it('没有查询描述 → 明确报错', async () => {
    const node = makeNode({});
    await expect(
      executeSpatialAiNode(node, { input: GEOJSON }, { lm: makeLm('{"op": "count"}') }),
    ).rejects.toThrow(/查询描述/);
  });

  it('LLM 输出无法解析 → 报错（不静默出错结果）', async () => {
    const node = makeNode({ prompt: 'x' });
    await expect(
      executeSpatialAiNode(node, { input: GEOJSON }, { lm: makeLm('我不太懂') }),
    ).rejects.toThrow(/无法理解/);
  });

  it('system prompt 里带上了数据结构（LLM 要基于真实字段名翻译）', async () => {
    let captured = '';
    const lm: ChatCompleter = {
      async complete(req) {
        captured = req.messages[0].content;
        return { content: '{"op": "count"}' };
      },
    };
    const node = makeNode({ prompt: '统计' });
    await executeSpatialAiNode(node, { input: GEOJSON }, { lm });
    expect(captured).toContain('population');
    expect(captured).toContain('district');
    expect(captured).toContain('3');
  });
});
