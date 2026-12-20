/**
 * 参数类型保持编解码测试。
 *
 * 回归背景：NodeDetailPanel 早期无条件把编辑后的值写成字符串
 * （`onChange({ ...params, [k]: v })`），导致数组/对象/数字参数永久变字符串，
 * executor 拿到 `"[]"` 后 `conditions.map(...)` 直接 TypeError。
 * 本套测试锁死"按原类型回转"的行为。
 */
import { describe, it, expect } from 'vitest';
import {
  detectKind,
  formatValue,
  parseValue,
  parseNewValue,
  kindLabel,
  NEW_PARAM_TYPE_OPTIONS,
} from './paramCodec';

describe('detectKind', () => {
  it('识别基础类型', () => {
    expect(detectKind('')).toBe('string');
    expect(detectKind('abc')).toBe('string');
    expect(detectKind(0)).toBe('number');
    expect(detectKind(10)).toBe('number');
    expect(detectKind(true)).toBe('boolean');
    expect(detectKind(false)).toBe('boolean');
    expect(detectKind([])).toBe('array');
    expect(detectKind({})).toBe('object');
  });

  it('null / undefined 归为 nullish', () => {
    expect(detectKind(null)).toBe('nullish');
    expect(detectKind(undefined)).toBe('nullish');
  });

  it('数组优先于 object（typeof [] === object）', () => {
    expect(detectKind([1, 2])).toBe('array');
    expect(detectKind({ a: 1 })).toBe('object');
  });
});

describe('formatValue', () => {
  it('字符串原样返回（不加引号）', () => {
    expect(formatValue('abc')).toBe('abc');
    expect(formatValue('')).toBe('');
  });

  it('数字 / 布尔转字符串', () => {
    expect(formatValue(10)).toBe('10');
    expect(formatValue(0)).toBe('0');
    expect(formatValue(true)).toBe('true');
  });

  it('数组 / 对象用 JSON.stringify（不能用 String()）', () => {
    expect(formatValue([])).toBe('[]');
    expect(formatValue([1, 2])).toBe('[1,2]');
    expect(formatValue({ a: 1 })).toBe('{"a":1}');
    // 关键回归：对象不能显示成 [object Object]
    expect(formatValue({ a: 1 })).not.toBe('[object Object]');
  });

  it('null / undefined', () => {
    expect(formatValue(null)).toBe('null');
    expect(formatValue(undefined)).toBe('');
  });
});

describe('parseValue — number 往返', () => {
  it('count: 10 → "20" → number 20', () => {
    const original = 10;
    const kind = detectKind(original);
    const result = parseValue('20', kind);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(20);
      expect(typeof result.value).toBe('number');
    }
  });

  it('支持小数 / 负数 / 0 / 前后空白', () => {
    for (const [input, expected] of [
      ['3.14', 3.14],
      ['-5', -5],
      ['0', 0],
      ['  42  ', 42],
    ] as const) {
      const r = parseValue(input, 'number');
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.value).toBe(expected);
    }
  });

  it('非法 number 被拒绝（NaN / Infinity / 空串 / 非数字）', () => {
    for (const bad of ['abc', '', '   ', 'NaN', 'Infinity', '1e999', '12abc']) {
      const r = parseValue(bad, 'number');
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain('已恢复原值');
    }
  });
});

describe('parseValue — array 往返', () => {
  it('conditions: [] → JSON 数组 → 真数组', () => {
    const original: unknown[] = [];
    const kind = detectKind(original);
    expect(kind).toBe('array');

    const input = '[{"field":"a","op":"eq","value":1}]';
    const r = parseValue(input, kind);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Array.isArray(r.value)).toBe(true);
      expect(r.value).toEqual([{ field: 'a', op: 'eq', value: 1 }]);
    }
  });

  it('metrics 7 元素数组往返保持数组', () => {
    const original = ['count', 'sum', 'avg', 'min', 'max', 'median', 'std'];
    const r = parseValue(JSON.stringify(original), detectKind(original));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Array.isArray(r.value)).toBe(true);
      expect(r.value).toEqual(original);
    }
  });

  it('非法 JSON 被拒绝且返回中文提示', () => {
    const r = parseValue('[1, 2', 'array');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('JSON 格式有误，已恢复原值');
  });

  it('原为数组却输入对象 → 拒绝（防止 executor 拿到错类型）', () => {
    const r = parseValue('{"a":1}', 'array');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('已恢复原值');
  });

  it('原为数组却输入标量 → 拒绝', () => {
    const r = parseValue('123', 'array');
    expect(r.ok).toBe(false);
  });

  it('空串被拒绝', () => {
    const r = parseValue('   ', 'array');
    expect(r.ok).toBe(false);
  });
});

describe('parseValue — object 往返', () => {
  it('variables: {} → JSON 对象 → 真对象', () => {
    const original = {};
    const r = parseValue('{"name":"张三","city":"东莞"}', detectKind(original));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Array.isArray(r.value)).toBe(false);
      expect(typeof r.value).toBe('object');
      expect(r.value).toEqual({ name: '张三', city: '东莞' });
    }
  });

  it('非法 JSON 被拒绝', () => {
    const r = parseValue('{a:1}', 'object');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('JSON 格式有误，已恢复原值');
  });

  it('原为对象却输入数组 → 拒绝', () => {
    const r = parseValue('[1,2]', 'object');
    expect(r.ok).toBe(false);
  });
});

describe('parseValue — boolean 往返', () => {
  it('true / false 往返', () => {
    const t = parseValue('true', 'boolean');
    expect(t.ok).toBe(true);
    if (t.ok) expect(t.value).toBe(true);

    const f = parseValue('false', 'boolean');
    expect(f.ok).toBe(true);
    if (f.ok) expect(f.value).toBe(false);
  });

  it('大小写不敏感 + 容忍空白', () => {
    for (const [input, expected] of [
      ['TRUE', true],
      ['False', false],
      ['  true  ', true],
    ] as const) {
      const r = parseValue(input, 'boolean');
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.value).toBe(expected);
    }
  });

  it('非法布尔被拒绝', () => {
    for (const bad of ['1', '0', 'yes', 'abc', '']) {
      const r = parseValue(bad, 'boolean');
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain('已恢复原值');
    }
  });
});

describe('parseValue — string 保持 string', () => {
  it('内容形如数字也不被误转', () => {
    const r = parseValue('123', 'string');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBe('123');
      expect(typeof r.value).toBe('string');
    }
  });

  it('内容形如 JSON 也不被误转', () => {
    const r = parseValue('[1,2]', 'string');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBe('[1,2]');
      expect(typeof r.value).toBe('string');
    }
  });

  it('内容形如 true 也不被误转', () => {
    const r = parseValue('true', 'string');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBe('true');
      expect(typeof r.value).toBe('string');
    }
  });

  it('nullish 原类型一律保留字符串', () => {
    for (const kind of ['nullish'] as const) {
      const r = parseValue('123', kind);
      expect(r.ok).toBe(true);
      if (r.ok) expect(typeof r.value).toBe('string');
    }
  });
});

describe('parseValue — 完整往返一致性', () => {
  it('formatValue → parseValue 还原同类型同值', () => {
    const samples: unknown[] = [
      'abc',
      '',
      0,
      42,
      -3.5,
      true,
      false,
      [],
      [1, 2, 3],
      [{ field: 'a', op: 'eq', value: 1 }],
      {},
      { a: 1, b: 'x' },
    ];
    for (const original of samples) {
      const kind = detectKind(original);
      const text = formatValue(original);
      const r = parseValue(text, kind);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.value).toEqual(original);
        // 类型也必须一致
        expect(detectKind(r.value)).toBe(kind);
      }
    }
  });
});

describe('parseNewValue — 新增参数行', () => {
  it('默认 string：原样保留', () => {
    const r = parseNewValue('123', 'string');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBe('123');
      expect(typeof r.value).toBe('string');
    }
  });

  it('number', () => {
    const r = parseNewValue('42', 'number');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBe(42);
  });

  it('number 非法被拒绝', () => {
    expect(parseNewValue('abc', 'number').ok).toBe(false);
    expect(parseNewValue('', 'number').ok).toBe(false);
  });

  it('boolean', () => {
    expect(parseNewValue('true', 'boolean')).toEqual({ ok: true, value: true });
    expect(parseNewValue('false', 'boolean')).toEqual({ ok: true, value: false });
    expect(parseNewValue('yes', 'boolean').ok).toBe(false);
  });

  it('json 接受数组与对象', () => {
    const arr = parseNewValue('[1,2]', 'json');
    expect(arr.ok).toBe(true);
    if (arr.ok) expect(arr.value).toEqual([1, 2]);

    const obj = parseNewValue('{"a":1}', 'json');
    expect(obj.ok).toBe(true);
    if (obj.ok) expect(obj.value).toEqual({ a: 1 });
  });

  it('json 拒绝标量（新增时必须是容器）', () => {
    for (const scalar of ['123', '"abc"', 'true', 'null']) {
      const r = parseNewValue(scalar, 'json');
      expect(r.ok).toBe(false);
    }
  });

  it('json 非法格式被拒绝', () => {
    const r = parseNewValue('[1,2', 'json');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('JSON 格式有误');
  });
});

describe('kindLabel / 选项', () => {
  it('所有类型都有中文标签', () => {
    for (const k of ['string', 'number', 'boolean', 'array', 'object', 'nullish'] as const) {
      expect(kindLabel(k)).toMatch(/[\u4e00-\u9fa5]/);
    }
  });

  it('新增参数类型选项含 4 种且默认 string 在首位', () => {
    expect(NEW_PARAM_TYPE_OPTIONS).toHaveLength(4);
    expect(NEW_PARAM_TYPE_OPTIONS[0]?.value).toBe('string');
  });
});

describe('executor 兼容性回归', () => {
  it('filter.conditions 保持数组（filter.ts 会 .map 它）', () => {
    const original: unknown[] = [];
    const r = parseValue('[{"field":"a","op":"eq","value":1}]', detectKind(original));
    expect(r.ok).toBe(true);
    if (r.ok) {
      // 必须是真数组，否则 filter.ts 的 conditions.map 抛 TypeError
      expect(Array.isArray(r.value)).toBe(true);
      const conds = r.value as Array<{ field: string; op: string; value: unknown }>;
      expect(conds.map((c) => c.field)).toEqual(['a']);
    }
  });

  it('aggregate.groupBy 保持数组（aggregate.ts 会 .map 它）', () => {
    const r = parseValue('["city","type"]', 'array');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Array.isArray(r.value)).toBe(true);
      expect((r.value as string[]).map((g) => g)).toEqual(['city', 'type']);
    }
  });

  it('sensor.count 保持数字（sensor.ts 走 Math.min/max(Number())）', () => {
    const r = parseValue('20', detectKind(10));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(typeof r.value).toBe('number');
      expect(Math.min(Math.max(Number(r.value), 1), 1000)).toBe(20);
    }
  });

  it('map.layers 保持数组（map.ts 直接当 MapLayerSpec[] 用）', () => {
    const r = parseValue('[]', detectKind([]));
    expect(r.ok).toBe(true);
    if (r.ok) expect(Array.isArray(r.value)).toBe(true);
  });
});
