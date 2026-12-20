/**
 * 格式转换节点 —— 自动识别格式 + 坐标系声明。
 *
 * ## 契约变更
 *
 * 旧版要求用户声明 `from` / `to`（源格式 / 目标格式）和 `lonFields` / `latFields`
 * （哪些列是经纬度）。用户明确否决了：
 *
 * > 「前面的就是一段文本，可能是用户夹杂什么其他文字很口语的，或者是其他 ai 生成的文本，
 * >  也可能是数据节点，不一定是这种很标准的格式；格式转化这里，只需要源坐标系和目标坐标系就可以了」
 *
 * 所以现在：
 * - **格式自动识别** —— CSV / JSON / GeoJSON / TSV / markdown 表格 / 夹在文字里的表格
 * - **坐标列自动配对** —— 按列名语义前缀（`from_lon` ↔ `from_lat`）
 * - **只有坐标系需要用户声明** —— 那是唯一无法从数据推断的信息
 *
 * ## 覆盖三层
 *
 * 1. **格式识别** —— 各种上游形态都要能提取出行数组
 * 2. **数值化** —— 数字列变 number，编号/名称列保持 string
 * 3. **CRS 转换** —— `sourceCrs` → `targetCrs` 的实际坐标变化
 */
import { describe, it, expect } from 'vitest';
import { executeConvertNode } from '@tongqu/workflow-core';
import type { WorkflowNode } from '@tongqu/workflow-core';

function makeNode(params: Record<string, unknown> = {}): WorkflowNode {
  return {
    id: 'n1',
    type: 'convert',
    title: '格式转换',
    params,
    position: { x: 0, y: 0 },
  } as unknown as WorkflowNode;
}

/** 跑一次并断言拿到行数组 */
async function run(input: unknown, params: Record<string, unknown> = {}) {
  return (await executeConvertNode(makeNode(params), { input })) as Array<
    Record<string, unknown>
  >;
}

const OD_CSV = [
  'from_city,to_city,from_lon,from_lat,to_lon,to_lat,daily_vehicles',
  '广州,深圳,113.2644,23.1291,114.0579,22.5431,82000',
  '广州,东莞,113.2644,23.1291,113.7518,23.0207,71000',
].join('\n');

describe('convert — 格式自动识别', () => {
  it('标准 CSV（回归）', async () => {
    const out = await run(OD_CSV);
    expect(out).toHaveLength(2);
    expect(out[0].from_city).toBe('广州');
    expect(out[0].to_city).toBe('深圳');
  });

  it('★ 前面有口语说明文字，数据夹在中间', async () => {
    const out = await run(`这是我从交委拿到的数据，麻烦画成飞线：
${OD_CSV}
以上，谢谢！`);
    expect(out).toHaveLength(2);
    expect(out[0].from_city).toBe('广州');
    expect(out[0].from_lon).toBeCloseTo(113.2644, 6);
  });

  it('★ CSV 被 ```csv 代码围栏包住（其他 AI 生成的文本）', async () => {
    const out = await run('```csv\nname,val\n广州,1\n```');
    expect(out).toEqual([{ name: '广州', val: 1 }]);
  });

  it('★ 围栏前后都有口语文字', async () => {
    const out = await run('数据如下：\n```csv\nname,val\n广州,1\n```\n希望对你有帮助。');
    expect(out).toEqual([{ name: '广州', val: 1 }]);
  });

  it('★ markdown 表格（含 |---|---| 分隔线）', async () => {
    const out = await run('| name | val |\n|---|---|\n| 广州 | 1 |\n| 深圳 | 2 |');
    expect(out).toEqual([
      { name: '广州', val: 1 },
      { name: '深圳', val: 2 },
    ]);
  });

  it('★ TSV（制表符分隔）', async () => {
    const out = await run('name\tval\n广州\t1');
    expect(out).toEqual([{ name: '广州', val: 1 }]);
  });

  it('★ JSON 字符串', async () => {
    const out = await run('[{"name":"广州","val":1}]');
    expect(out).toEqual([{ name: '广州', val: 1 }]);
  });

  it('★ JSON 被 ```json 围栏包住，且前面有文字', async () => {
    const out = await run('下面是结果：\n```json\n[{"name":"广州"}]\n```');
    expect(out).toEqual([{ name: '广州' }]);
  });

  it('★ GeoJSON FeatureCollection → 摊平成行', async () => {
    const out = await run({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [113.26, 23.12] },
          properties: { name: '广州' },
        },
      ],
    });
    expect(out).toHaveLength(1);
    expect(out[0].lon).toBeCloseTo(113.26, 6);
    expect(out[0].lat).toBeCloseTo(23.12, 6);
    expect(out[0].name).toBe('广州');
  });

  it('★ 直接传行数组（上游是 data 节点 / 其他节点产出）', async () => {
    const out = await run([{ name: '广州', val: 1 }]);
    expect(out).toEqual([{ name: '广州', val: 1 }]);
  });

  it('★ { data: [...] } 包装拆一层', async () => {
    const out = await run({ data: [{ name: '广州' }] });
    expect(out).toEqual([{ name: '广州' }]);
  });

  it('★ 单元格含引号内的逗号（不该被切开）', async () => {
    const out = await run('name,val\n"广州,南站",5');
    expect(out).toEqual([{ name: '广州,南站', val: 5 }]);
  });

  it('★ 完全没有表格的纯口语文本 → null，不抛错', async () => {
    const out = await executeConvertNode(makeNode(), {
      input: '帮我画一下广州到深圳的飞线',
    });
    expect(out).toBeNull();
  });

  it('空输入 → null', async () => {
    expect(await executeConvertNode(makeNode(), { input: null })).toBeNull();
    expect(await executeConvertNode(makeNode(), { input: '' })).toBeNull();
    expect(await executeConvertNode(makeNode(), { input: '   ' })).toBeNull();
    expect(await executeConvertNode(makeNode(), {})).toBeNull();
  });

  it('★ 旧 params（from/to/lonFields/latFields）不影响结果', async () => {
    const withOld = await run(OD_CSV, {
      from: 'csv',
      to: 'json',
      lonFields: 'from_lon,to_lon',
      latFields: 'from_lat,to_lat',
      valueFields: 'daily_vehicles',
    });
    const withoutOld = await run(OD_CSV);
    expect(withOld).toEqual(withoutOld);
  });
});

describe('convert — 数值化', () => {
  it('数值列自动转 number', async () => {
    const out = await run(OD_CSV);
    expect(typeof out[0].from_lon).toBe('number');
    expect(typeof out[0].daily_vehicles).toBe('number');
    expect(out[0].daily_vehicles).toBe(82000);
  });

  it('★ 列名含 city / id / name 的列保持 string（可能是编号）', async () => {
    const out = await run('city,id,name,val\n广州,00123,张三,5');
    expect(typeof out[0].city).toBe('string');
    expect(typeof out[0].id).toBe('string');
    expect(out[0].id).toBe('00123');
    expect(typeof out[0].name).toBe('string');
    expect(typeof out[0].val).toBe('number');
  });

  it('空串保持空串，不转 0', async () => {
    const out = await run('a,b\n,5');
    expect(out[0].a).toBe('');
    expect(out[0].b).toBe(5);
  });

  it('城市名等文本列仍是 string', async () => {
    const out = await run(OD_CSV);
    expect(out[0].from_city).toBe('广州');
    expect(typeof out[0].from_city).toBe('string');
  });
});

describe('convert — CRS 转换', () => {
  it('★ from_lon/from_lat + to_lon/to_lat 两组坐标都转换', async () => {
    const out = await run(OD_CSV, { sourceCrs: 'wgs84', targetCrs: 'gcj02' });
    // 两组都被加密（广州一带经向约 +0.0053，纬向约 -0.0027）
    expect(out[0].from_lon).toBeCloseTo(113.26973, 4);
    expect(out[0].from_lat).toBeCloseTo(23.126423, 4);
    expect(out[0].to_lon).toBeCloseTo(114.063014, 4);
    expect(out[0].to_lat).toBeCloseTo(22.540383, 4);
  });

  it('sourceCrs=gcj02 → targetCrs=wgs84：坐标被还原', async () => {
    const gcjCsv = [
      'from_lon,from_lat,to_lon,to_lat',
      '113.269730,23.126423,114.063014,22.540383',
    ].join('\n');
    const out = await run(gcjCsv, { sourceCrs: 'gcj02', targetCrs: 'wgs84' });
    expect(out[0].from_lon).toBeCloseTo(113.2644, 4);
    expect(out[0].from_lat).toBeCloseTo(23.1291, 4);
    expect(out[0].to_lon).toBeCloseTo(114.0579, 4);
  });

  it('sourceCrs 默认 wgs84 → targetCrs=gcj02：坐标被加密', async () => {
    const out = await run(OD_CSV, { targetCrs: 'gcj02' });
    expect(out[0].from_lon).toBeCloseTo(113.26973, 4);
    expect(out[0].from_lat).toBeCloseTo(23.126423, 4);
  });

  it('★ sourceCrs 与 targetCrs 相同 → 坐标逐位不变（零精度损失）', async () => {
    const out = await run(OD_CSV, { sourceCrs: 'wgs84', targetCrs: 'wgs84' });
    expect(out[0].from_lon).toBe(113.2644);
    expect(out[0].from_lat).toBe(23.1291);
    expect(out[0].to_lon).toBe(114.0579);
    expect(out[0].to_lat).toBe(22.5431);
  });

  it('targetCrs 未声明 → 默认跟 sourceCrs（不转换）', async () => {
    const out = await run(OD_CSV, { sourceCrs: 'gcj02' });
    expect(out[0].from_lon).toBe(113.2644);
  });

  it('非法 CRS 值 → 静默回落默认（不抛错）', async () => {
    const out = await run(OD_CSV, { sourceCrs: '瞎写的', targetCrs: '也是瞎写的' });
    // 两个都回落 wgs84 → 同坐标系，不转换
    expect(out[0].from_lon).toBe(113.2644);
  });

  it('坐标越界 → 保留原值，不转换', async () => {
    const out = await run('lon,lat\n999,999', { sourceCrs: 'wgs84', targetCrs: 'gcj02' });
    expect(out[0].lon).toBe(999);
    expect(out[0].lat).toBe(999);
  });

  it('无前缀的 lon / lat 也能配对', async () => {
    const out = await run('lon,lat\n113.2644,23.1291', {
      sourceCrs: 'wgs84',
      targetCrs: 'gcj02',
    });
    expect(out[0].lon).toBeCloseTo(113.26973, 4);
  });

  it('找不到同前缀纬度列的经度列 → 跳过，不误配', async () => {
    // from_lon 有，to_lat 有，但 from_lat / to_lon 缺失 → 不配对，不转换
    const out = await run('from_lon,to_lat\n113.2644,22.5431', {
      sourceCrs: 'wgs84',
      targetCrs: 'gcj02',
    });
    expect(out[0].from_lon).toBe(113.2644);
  });
});
