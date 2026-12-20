/**
 * chart / table 视图节点的数据提取与字段推断测试。
 *
 * 覆盖：
 * - 从 view.ts 的 `{type:'view', viewType, data}` 包装对象里取出真实数据
 * - x/y 字段自动推断
 * - 空态分支（output undefined → 尚未运行；data 空数组 → 无数据）
 * - 表格列解析 / 分页
 */
import { describe, it, expect } from 'vitest';
import {
  extractRows,
  inferFields,
  resolveChartFields,
  resolveChartKind,
  buildSeriesData,
  resolveColumns,
  resolvePageSize,
  calcPageCount,
  clampPage,
  slicePage,
  formatCell,
  isNumericCell,
  toNumber,
  toCategory,
  emptyText,
} from '@tongqu/workflow-ui';

/** 模拟 view.ts 的 executeViewNode 产出 */
function viewOutput(viewType: string, data: unknown) {
  return { type: 'view', viewType, data };
}

describe('extractRows — 数据提取', () => {
  it('从 {type:view, viewType:chart, data} 里正确取出 data', () => {
    const out = viewOutput('chart', [{ name: 'A', value: 10 }]);
    const r = extractRows(out);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows).toEqual([{ name: 'A', value: 10 }]);
    }
  });

  it('table 同理', () => {
    const out = viewOutput('table', [{ a: 1 }, { a: 2 }]);
    const r = extractRows(out);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rows).toHaveLength(2);
  });

  it('output 为 undefined → 尚未运行', () => {
    const r = extractRows(undefined);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('not-run');
      expect(emptyText(r.reason)).toBe('尚未运行');
    }
  });

  it('output 为 null → 尚未运行', () => {
    const r = extractRows(null);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('not-run');
  });

  it('data 为空数组 → 无数据', () => {
    const r = extractRows(viewOutput('chart', []));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('no-data');
      expect(emptyText(r.reason)).toBe('无数据');
    }
  });

  it('data 为 null → 无数据', () => {
    const r = extractRows(viewOutput('chart', null));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('no-data');
  });

  it('data 是纯数组（标量）→ 包装成 {value}', () => {
    const r = extractRows(viewOutput('chart', [1, 2, 3]));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows).toEqual([{ value: 1 }, { value: 2 }, { value: 3 }]);
    }
  });

  it('data 是单个对象（如 statistics 产出）→ 当单行', () => {
    const r = extractRows(viewOutput('chart', { count: 3, sum: 60, avg: 20 }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0]).toEqual({ count: 3, sum: 60, avg: 20 });
    }
  });

  it('data 是标量 → 包装成单行', () => {
    const r = extractRows(viewOutput('chart', 42));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rows).toEqual([{ value: 42 }]);
  });

  it('未包装的裸数组也能处理（兼容）', () => {
    const r = extractRows([{ a: 1 }]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rows).toEqual([{ a: 1 }]);
  });

  it('数组元素是数组时包装成 {value}', () => {
    const r = extractRows(viewOutput('chart', [[1, 2]]));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rows).toEqual([{ value: [1, 2] }]);
  });
});

describe('inferFields — 字段自动推断', () => {
  it('第一个非数值字段做类目，第一个数值字段做数值', () => {
    const rows = [
      { city: '东莞', count: 10 },
      { city: '深圳', count: 20 },
    ];
    const f = inferFields(rows);
    expect(f.category).toBe('city');
    expect(f.numeric).toBe('count');
  });

  it('字段顺序颠倒也能正确推断', () => {
    const rows = [{ count: 10, city: '东莞' }];
    const f = inferFields(rows);
    expect(f.category).toBe('city');
    expect(f.numeric).toBe('count');
  });

  it('数字字符串算数值列', () => {
    const rows = [{ name: 'A', v: '10' }, { name: 'B', v: '20' }];
    const f = inferFields(rows);
    expect(f.category).toBe('name');
    expect(f.numeric).toBe('v');
  });

  it('全是数值列时拿第一列当类目', () => {
    const rows = [{ a: 1, b: 2 }];
    const f = inferFields(rows);
    // a 当类目，b 当数值（不与类目同列）
    expect(f.category).toBe('a');
    expect(f.numeric).toBe('b');
  });

  it('只有一个数值列时类目与数值同列', () => {
    const rows = [{ a: 1 }];
    const f = inferFields(rows);
    expect(f.category).toBe('a');
    expect(f.numeric).toBe('a');
  });

  it('无任何数值列 → numeric 为 null', () => {
    const rows = [{ a: 'x' }, { a: 'y' }];
    const f = inferFields(rows);
    expect(f.numeric).toBeNull();
    expect(f.category).toBe('a');
  });

  it('空数组 → 两者都 null', () => {
    expect(inferFields([])).toEqual({ category: null, numeric: null });
  });

  it('含 null/空串不影响数值判定', () => {
    const rows = [{ name: 'A', v: 10 }, { name: 'B', v: null }];
    const f = inferFields(rows);
    expect(f.numeric).toBe('v');
  });
});

describe('resolveChartFields — 显式参数优先', () => {
  const rows = [{ city: '东莞', count: 10, pop: 100 }];

  it('params.x / params.y 显式指定时优先', () => {
    const f = resolveChartFields(rows, { x: 'city', y: 'pop' });
    expect(f.category).toBe('city');
    expect(f.numeric).toBe('pop');
  });

  it('为空时回落自动推断', () => {
    const f = resolveChartFields(rows, { x: '', y: '' });
    expect(f.category).toBe('city');
    expect(f.numeric).toBe('count');
  });

  it('参数缺失时回落自动推断', () => {
    const f = resolveChartFields(rows, {});
    expect(f.category).toBe('city');
    expect(f.numeric).toBe('count');
  });

  it('指定的字段不存在 → 回落推断（避免空图）', () => {
    const f = resolveChartFields(rows, { x: '不存在', y: '也没有' });
    expect(f.category).toBe('city');
    expect(f.numeric).toBe('count');
  });

  it('非字符串参数被忽略', () => {
    const f = resolveChartFields(rows, { x: 123, y: null });
    expect(f.category).toBe('city');
    expect(f.numeric).toBe('count');
  });
});

describe('resolveChartKind', () => {
  it('读取合法类型', () => {
    for (const k of ['bar', 'line', 'pie', 'scatter']) {
      expect(resolveChartKind({ type: k })).toBe(k);
    }
  });

  it('缺失 / 非法 → bar', () => {
    expect(resolveChartKind({})).toBe('bar');
    expect(resolveChartKind({ type: 'radar' })).toBe('bar');
    expect(resolveChartKind({ type: 123 })).toBe('bar');
  });

  it('大小写与空白容忍', () => {
    expect(resolveChartKind({ type: ' LINE ' })).toBe('line');
  });
});

describe('buildSeriesData', () => {
  const rows = [{ city: '东莞', count: 10 }, { city: '深圳', count: 20 }];
  const fields = { category: 'city', numeric: 'count' };

  it('bar / line / pie 生成 {name, value}', () => {
    for (const kind of ['bar', 'line', 'pie'] as const) {
      const d = buildSeriesData(rows, fields, kind);
      expect(d).toEqual([
        { name: '东莞', value: 10 },
        { name: '深圳', value: 20 },
      ]);
    }
  });

  it('scatter 生成 [x, y] 且类目必须是数字', () => {
    const numericRows = [{ x: 1, y: 10 }, { x: 2, y: 20 }];
    const d = buildSeriesData(numericRows, { category: 'x', numeric: 'y' }, 'scatter');
    expect(d).toEqual([[1, 10], [2, 20]]);
  });

  it('scatter 类目非数字时丢弃该点', () => {
    const d = buildSeriesData(rows, fields, 'scatter');
    expect(d).toEqual([]);
  });

  it('无数值列 → 空数组', () => {
    expect(buildSeriesData(rows, { category: 'city', numeric: null }, 'bar')).toEqual([]);
  });

  it('非数字 y 值转 null（不静默变 0）', () => {
    const d = buildSeriesData([{ city: 'A', count: 'abc' }], fields, 'bar');
    expect(d).toEqual([{ name: 'A', value: null }]);
  });
});

describe('resolveColumns — 表格列', () => {
  const rows = [{ a: 1, b: 2 }, { a: 3, b: 4 }];

  it('params.columns 为空 → 取所有字段', () => {
    expect(resolveColumns(rows, {})).toEqual(['a', 'b']);
    expect(resolveColumns(rows, { columns: [] })).toEqual(['a', 'b']);
  });

  it('params.columns 显式指定且存在', () => {
    expect(resolveColumns(rows, { columns: ['b'] })).toEqual(['b']);
  });

  it('params.columns 指向不存在字段 → 回落所有字段', () => {
    expect(resolveColumns(rows, { columns: ['zzz'] })).toEqual(['a', 'b']);
  });

  it('过滤掉不存在的字段，保留存在的', () => {
    expect(resolveColumns(rows, { columns: ['a', 'zzz'] })).toEqual(['a']);
  });

  it('合并多行的字段（行字段不一致时）', () => {
    const mixed = [{ a: 1 }, { b: 2 }];
    expect(resolveColumns(mixed, {})).toEqual(['a', 'b']);
  });

  it('非字符串 / 非数组被忽略', () => {
    expect(resolveColumns(rows, { columns: 'a' })).toEqual(['a', 'b']);
    expect(resolveColumns(rows, { columns: [123, null] })).toEqual(['a', 'b']);
  });
});

describe('resolvePageSize / 分页', () => {
  it('默认 10', () => {
    expect(resolvePageSize({})).toBe(10);
    expect(resolvePageSize({ pageSize: 'abc' })).toBe(10);
  });

  it('读取合法值', () => {
    expect(resolvePageSize({ pageSize: 5 })).toBe(5);
    expect(resolvePageSize({ pageSize: '25' })).toBe(25);
  });

  it('夹取到 1-500', () => {
    expect(resolvePageSize({ pageSize: 0 })).toBe(1);
    expect(resolvePageSize({ pageSize: -5 })).toBe(1);
    expect(resolvePageSize({ pageSize: 9999 })).toBe(500);
  });

  it('calcPageCount', () => {
    expect(calcPageCount(0, 10)).toBe(1);
    expect(calcPageCount(10, 10)).toBe(1);
    expect(calcPageCount(11, 10)).toBe(2);
    expect(calcPageCount(25, 10)).toBe(3);
  });

  it('clampPage', () => {
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(2, 3)).toBe(2);
    expect(clampPage(9, 3)).toBe(3);
    expect(clampPage(NaN, 3)).toBe(1);
  });

  it('slicePage', () => {
    const rows = Array.from({ length: 25 }, (_, i) => i);
    expect(slicePage(rows, 1, 10)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(slicePage(rows, 3, 10)).toEqual([20, 21, 22, 23, 24]);
    expect(slicePage(rows, 9, 10)).toEqual([]);
  });
});

describe('formatCell / isNumericCell', () => {
  it('字符串原样', () => {
    expect(formatCell('abc')).toBe('abc');
  });

  it('数字 / 布尔转字符串', () => {
    expect(formatCell(10)).toBe('10');
    expect(formatCell(true)).toBe('true');
  });

  it('对象用 JSON（不是 [object Object]）', () => {
    expect(formatCell({ a: 1 })).toBe('{"a":1}');
    expect(formatCell({ a: 1 })).not.toBe('[object Object]');
  });

  it('null / undefined', () => {
    expect(formatCell(null)).toBe('null');
    expect(formatCell(undefined)).toBe('');
  });

  it('数字单元格判定（用于右对齐）', () => {
    expect(isNumericCell(10)).toBe(true);
    expect(isNumericCell('10')).toBe(true);
    expect(isNumericCell('abc')).toBe(false);
    expect(isNumericCell('')).toBe(false);
    expect(isNumericCell(null)).toBe(false);
    expect(isNumericCell({})).toBe(false);
  });
});

describe('toNumber / toCategory', () => {
  it('toNumber', () => {
    expect(toNumber(10)).toBe(10);
    expect(toNumber('10')).toBe(10);
    expect(toNumber('  3.5 ')).toBe(3.5);
    expect(toNumber('abc')).toBeNull();
    expect(toNumber('')).toBeNull();
    expect(toNumber(null)).toBeNull();
    expect(toNumber(NaN)).toBeNull();
  });

  it('toCategory', () => {
    expect(toCategory('abc')).toBe('abc');
    expect(toCategory(10)).toBe('10');
    expect(toCategory(null)).toBe('');
    expect(toCategory({ a: 1 })).toBe('{"a":1}');
  });
});

describe('端到端 — view.ts 产出 → 图表数据', () => {
  it('sensor → statistics → chart 链路', () => {
    // statistics 节点产出 {count, sum, avg, ...}
    const statsOutput = { count: 3, sum: 60, avg: 20, min: 10, max: 30 };
    const wrapped = viewOutput('chart', statsOutput);

    const extracted = extractRows(wrapped);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    const fields = resolveChartFields(extracted.rows, { type: 'bar' });
    expect(fields.numeric).not.toBeNull();

    const kind = resolveChartKind({ type: 'bar' });
    const series = buildSeriesData(extracted.rows, fields, kind);
    expect(series.length).toBeGreaterThan(0);
  });

  it('filter → table 链路', () => {
    const rows = [
      { city: '东莞', count: 10 },
      { city: '深圳', count: 20 },
    ];
    const extracted = extractRows(viewOutput('table', rows));
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    expect(resolveColumns(extracted.rows, {})).toEqual(['city', 'count']);
    expect(slicePage(extracted.rows, 1, 10)).toHaveLength(2);
  });

  it('未 Run 的 chart 节点走"尚未运行"', () => {
    const r = extractRows(undefined);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(emptyText(r.reason)).toBe('尚未运行');
  });
});
