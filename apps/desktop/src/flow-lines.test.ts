/**
 * workflow-core 飞线数据解析测试（纯函数）。
 *
 * 重点覆盖：`convert.csvToJson` 产出值全是字符串 —— 经纬度不 Number()
 * 就会让 OpenLayers 静默画不出任何东西。
 */
import { describe, it, expect } from 'vitest';
import {
  extractFlowLines,
  coerceRows,
  computeFlowView,
  executeMapNode,
} from '@tongqu/workflow-core';

describe('extractFlowLines', () => {
  /** convert.csvToJson 的真实产出形态：值全是字符串 */
  const csvRows = [
    {
      from_city: '广州',
      to_city: '深圳',
      from_lon: '113.2644',
      from_lat: '23.1291',
      to_lon: '114.0579',
      to_lat: '22.5431',
      daily_vehicles: '82000',
    },
    {
      from_city: '广州',
      to_city: '佛山',
      from_lon: '113.2644',
      from_lat: '23.1291',
      to_lon: '113.1214',
      to_lat: '23.0215',
      daily_vehicles: '64000',
    },
  ];

  it('非数组 → 空数组', () => {
    expect(extractFlowLines(null)).toEqual([]);
    expect(extractFlowLines(undefined)).toEqual([]);
    expect(extractFlowLines('x')).toEqual([]);
    expect(extractFlowLines({})).toEqual([]);
  });

  it('字符串经纬度 → 转换成数字', () => {
    const lines = extractFlowLines(csvRows);
    expect(lines).toHaveLength(2);
    expect(lines[0].from).toEqual([113.2644, 23.1291]);
    expect(lines[0].to).toEqual([114.0579, 22.5431]);
    expect(lines[0].value).toBe(82000);
    expect(typeof lines[0].from[0]).toBe('number');
  });

  it('数字经纬度同样接受', () => {
    const lines = extractFlowLines([
      {
        from_city: '广州',
        to_city: '深圳',
        from_lon: 113.2644,
        from_lat: 23.1291,
        to_lon: 114.0579,
        to_lat: 22.5431,
        daily_vehicles: 82000,
      },
    ]);
    expect(lines[0].from).toEqual([113.2644, 23.1291]);
    expect(lines[0].value).toBe(82000);
  });

  it('读出城市名', () => {
    const lines = extractFlowLines(csvRows);
    expect(lines[0].fromName).toBe('广州');
    expect(lines[0].toName).toBe('深圳');
  });

  it('非法行跳过，其余保留（不整体抛错）', () => {
    const lines = extractFlowLines([
      csvRows[0],
      { from_city: '坏数据' }, // 缺经纬度
      csvRows[1],
    ]);
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => l.toName)).toEqual(['深圳', '佛山']);
  });

  it('跳过坐标越界的行', () => {
    const lines = extractFlowLines([
      { ...csvRows[0], from_lon: '999' },
      { ...csvRows[0], to_lat: '-100' },
      csvRows[1],
    ]);
    expect(lines).toHaveLength(1);
  });

  it('跳过起终点重合的行', () => {
    const lines = extractFlowLines([
      { ...csvRows[0], to_lon: csvRows[0].from_lon, to_lat: csvRows[0].from_lat },
    ]);
    expect(lines).toEqual([]);
  });

  it('跳过非对象元素', () => {
    expect(extractFlowLines([null, 1, 'x', [], csvRows[0]])).toHaveLength(1);
  });

  it('流量缺失 → 0', () => {
    const lines = extractFlowLines([{ ...csvRows[0], daily_vehicles: undefined }]);
    expect(lines[0].value).toBe(0);
  });

  it('流量非法字符串 → 0', () => {
    const lines = extractFlowLines([{ ...csvRows[0], daily_vehicles: 'abc' }]);
    expect(lines[0].value).toBe(0);
  });

  it('空字符串字段视为缺失（不是 0）', () => {
    const lines = extractFlowLines([{ ...csvRows[0], from_lon: '' }]);
    expect(lines).toEqual([]);
  });

  it('驼峰字段名同样识别', () => {
    const lines = extractFlowLines([
      {
        fromCity: '广州',
        toCity: '深圳',
        fromLon: '113.2644',
        fromLat: '23.1291',
        toLon: '114.0579',
        toLat: '22.5431',
        dailyVehicles: '82000',
      },
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0].value).toBe(82000);
  });
});

describe('coerceRows', () => {
  it('null / undefined → null', () => {
    expect(coerceRows(null)).toBeNull();
    expect(coerceRows(undefined)).toBeNull();
  });

  it('数组原样返回', () => {
    const rows = [{ a: 1 }];
    expect(coerceRows(rows)).toBe(rows);
  });

  it('CSV 文本 → 行数组（值全是字符串）', () => {
    const rows = coerceRows('a,b\n1,2\n3,4');
    expect(rows).toEqual([
      { a: '1', b: '2' },
      { a: '3', b: '4' },
    ]);
  });

  it('JSON 数组字符串 → 解析', () => {
    expect(coerceRows('[{"a":1}]')).toEqual([{ a: 1 }]);
  });

  it('JSON 对象字符串 → 单行', () => {
    expect(coerceRows('{"a":1}')).toEqual([{ a: 1 }]);
  });

  it('非法 JSON 字符串 → 落到 CSV 分支（不抛错）', () => {
    // 以 [ 开头但不是合法 JSON
    expect(coerceRows('[1,2\n3,4')).toEqual([{ '[1': '3', '2': '4' }]);
  });

  it('{data: [...]} 包装 → 拆一层', () => {
    expect(coerceRows({ data: [{ a: 1 }] })).toEqual([{ a: 1 }]);
  });

  it('{result: [...]} 包装 → 拆一层', () => {
    expect(coerceRows({ result: [{ a: 1 }] })).toEqual([{ a: 1 }]);
  });

  it('{rows: [...]} 包装 → 拆一层', () => {
    expect(coerceRows({ rows: [{ a: 1 }] })).toEqual([{ a: 1 }]);
  });

  it('单个对象 → 当作单行', () => {
    expect(coerceRows({ a: 1 })).toEqual([{ a: 1 }]);
  });

  it('空字符串 → null', () => {
    expect(coerceRows('   ')).toBeNull();
  });

  it('只有表头的 CSV → 空数组', () => {
    expect(coerceRows('a,b')).toEqual([]);
  });

  it('数字 / 布尔 → null', () => {
    expect(coerceRows(42)).toBeNull();
    expect(coerceRows(true)).toBeNull();
  });
});

describe('computeFlowView', () => {
  const mk = (from: [number, number], to: [number, number]) => ({
    fromName: '',
    toName: '',
    from,
    to,
    value: 1,
  });

  it('空数组 → null', () => {
    expect(computeFlowView([])).toBeNull();
  });

  it('中心是包围盒中点', () => {
    const view = computeFlowView([
      mk([113, 23], [114, 22]),
    ]);
    expect(view?.center).toEqual([113.5, 22.5]);
  });

  it('多条线的包围盒覆盖全部端点', () => {
    const view = computeFlowView([
      mk([113, 23], [114, 22]),
      mk([112, 24], [115, 21]),
    ]);
    expect(view?.center).toEqual([113.5, 22.5]);
  });

  it('跨度越大缩放越小', () => {
    const near = computeFlowView([mk([113.2, 23.1], [113.3, 23.2])]);
    const far = computeFlowView([mk([100, 20], [120, 40])]);
    expect(near!.zoom).toBeGreaterThan(far!.zoom);
  });

  it('缩放夹在合法范围内', () => {
    const tiny = computeFlowView([mk([113.2, 23.1], [113.2001, 23.1001])]);
    const huge = computeFlowView([mk([-170, -80], [170, 80])]);
    expect(tiny!.zoom).toBeLessThanOrEqual(16);
    expect(tiny!.zoom).toBeGreaterThanOrEqual(3);
    expect(huge!.zoom).toBeGreaterThanOrEqual(3);
  });

  it('全部端点重合（span=0）→ zoom 12，不出现 Infinity', () => {
    const view = computeFlowView([mk([113, 23], [113, 23])]);
    expect(view?.zoom).toBe(12);
    expect(Number.isFinite(view!.zoom)).toBe(true);
  });
});

describe('executeMapNode 飞线集成', () => {
  const csvText = [
    'from_city,to_city,from_lon,from_lat,to_lon,to_lat,daily_vehicles',
    '广州,深圳,113.2644,23.1291,114.0579,22.5431,82000',
    '广州,东莞,113.2644,23.1291,113.7518,23.0207,71000',
    '广州,佛山,113.2644,23.1291,113.1214,23.0215,64000',
  ].join('\n');

  /** 模拟 convert 节点的产出 */
  const convertedRows = csvText
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => {
      const v = line.split(',');
      return {
        from_city: v[0],
        to_city: v[1],
        from_lon: v[2],
        from_lat: v[3],
        to_lon: v[4],
        to_lat: v[5],
        daily_vehicles: v[6],
      };
    });

  const mapNode = {
    id: 'map-1',
    type: 'map' as const,
    title: '地图视图',
    params: { layers: [], center: [116.4, 39.9] as [number, number], zoom: 10 },
    position: { x: 0, y: 0 },
  };

  it('上游是对象数组 → 派生飞线图层', async () => {
    const result = await executeMapNode(mapNode, { input: convertedRows });
    expect(result?.layers).toHaveLength(1);
    const layer = result!.layers[0];
    expect(layer.kind).toBe('line');
    expect(layer.source).toBe('inline');
    expect(layer.visible).toBe(true);
    const lines = (layer.options as { lines: unknown[] }).lines;
    expect(lines).toHaveLength(3);
  });

  it('上游是 CSV 文本（跳过 convert 直接连）→ 同样派生飞线', async () => {
    const result = await executeMapNode(mapNode, { input: csvText });
    expect(result?.layers).toHaveLength(1);
    const lines = (result!.layers[0].options as { lines: unknown[] }).lines;
    expect(lines).toHaveLength(3);
  });

  it('上游是 GeoJSON 文本 → 生成可渲染的 GeoJSON 图层', async () => {
    const geojson = JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { name: '越秀区' },
        geometry: { type: 'Polygon', coordinates: [[[113.25, 23.15], [113.28, 23.15], [113.28, 23.12], [113.25, 23.12], [113.25, 23.15]]] },
      }],
    });
    const result = await executeMapNode(mapNode, { input: geojson });
    expect(result?.layers).toHaveLength(1);
    expect(result?.layers[0]).toMatchObject({
      kind: 'flow',
      source: 'geojson',
      options: { featureCount: 1, text: geojson },
    });
  });

  it('视野以数据为准（不留在 params 的北京）', async () => {
    const result = await executeMapNode(mapNode, { input: convertedRows });
    // 广州在 113.26 / 23.13，北京是 116.4 / 39.9
    expect(result!.center[0]).toBeGreaterThan(112);
    expect(result!.center[0]).toBeLessThan(116);
    expect(result!.center[1]).toBeGreaterThan(22);
    expect(result!.center[1]).toBeLessThan(24);
  });

  it('无上游输入 → 行为与旧实现一致（透传 params）', async () => {
    const result = await executeMapNode(mapNode, {});
    expect(result).toEqual({
      layers: [],
      center: [116.4, 39.9],
      zoom: 10,
    });
  });

  it('上游数据无法解析出飞线 → 回落 params', async () => {
    const result = await executeMapNode(mapNode, { input: [{ foo: 'bar' }] });
    expect(result?.layers).toEqual([]);
    expect(result?.center).toEqual([116.4, 39.9]);
  });

  it('params.layers 里已有同 id 飞线层 → 覆盖而不是叠加', async () => {
    const stale = {
      id: 'flow-map-1',
      kind: 'line' as const,
      name: '旧飞线',
      visible: true,
      source: 'inline' as const,
      options: { lines: [{ fromName: '旧', toName: '旧', from: [1, 2], to: [3, 4], value: 1 }] },
    };
    const node = { ...mapNode, params: { ...mapNode.params, layers: [stale] } };
    const result = await executeMapNode(node, { input: convertedRows });
    expect(result?.layers).toHaveLength(1);
    const lines = (result!.layers[0].options as { lines: unknown[] }).lines;
    expect(lines).toHaveLength(3);
  });

  it('params.layers 里的其他图层保留', async () => {
    const other = {
      id: 'geo-1',
      kind: 'flow' as const,
      name: 'GeoJSON 层',
      visible: true,
      source: 'geojson' as const,
      options: { text: '{}' },
    };
    const node = { ...mapNode, params: { ...mapNode.params, layers: [other] } };
    const result = await executeMapNode(node, { input: convertedRows });
    expect(result?.layers).toHaveLength(2);
    expect(result!.layers.map((l) => l.id)).toEqual(['geo-1', 'flow-map-1']);
  });

  it('飞线图层 id 与节点 id 绑定', async () => {
    const result = await executeMapNode(mapNode, { input: convertedRows });
    expect(result!.layers[0].id).toBe('flow-map-1');
  });

  it('params.layerName 可自定义图层名', async () => {
    const node = { ...mapNode, params: { ...mapNode.params, layerName: '广佛肇城际车流' } };
    const result = await executeMapNode(node, { input: convertedRows });
    expect(result!.layers[0].name).toBe('广佛肇城际车流');
  });

  it('节点 id 为空时飞线图层 id 仍稳定可生成', async () => {
    const node = { ...mapNode, id: '' };
    const result = await executeMapNode(node, { input: convertedRows });
    expect(result!.layers[0].id).toBe('flow-');
  });
});
