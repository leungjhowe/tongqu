/**
 * 节点专属参数指引的纯函数测试。
 *
 * 这些提示是「让用户知道该填什么」的关键 —— 填错坐标系会让位置偏 600 米，
 * 填错枚举值则会让参数静默失效。
 */
import { describe, it, expect } from 'vitest';
import {
  getNodeFieldHints,
  getFieldValue,
  getCrsWarning,
} from '@/components/workflow/nodeFieldHints';

describe('getNodeFieldHints — 节点专属提示', () => {
  it('convert 节点只有坐标系两个字段', () => {
    const hints = getNodeFieldHints('convert');
    expect(hints).not.toBeNull();
    expect(hints!.summary).toContain('坐标');
    const keys = hints!.fields.map((f) => f.key);
    // 用户明确要求「只需要源坐标系和目标坐标系」
    expect(keys).toEqual(['sourceCrs', 'targetCrs']);
    // 旧版字段不再提示
    expect(keys).not.toContain('from');
    expect(keys).not.toContain('to');
    expect(keys).not.toContain('lonFields');
    expect(keys).not.toContain('latFields');
    expect(keys).not.toContain('valueFields');
  });

  it('convert 节点关闭「添加参数」', () => {
    expect(getNodeFieldHints('convert')!.allowAddParam).toBe(false);
  });

  it('convert 节点隐藏存量数据里的旧键', () => {
    const hidden = getNodeFieldHints('convert')!.hiddenKeys ?? [];
    for (const k of ['from', 'to', 'lonFields', 'latFields', 'valueFields']) {
      expect(hidden).toContain(k);
    }
  });

  it('map 节点仍可「添加参数」（样式参数是开放的）', () => {
    const hints = getNodeFieldHints('map')!;
    expect(hints.allowAddParam).not.toBe(false);
  });

  it('map 节点有样式参数说明', () => {
    const hints = getNodeFieldHints('map');
    expect(hints).not.toBeNull();
    const keys = hints!.fields.map((f) => f.key);
    expect(keys).toContain('sourceCrs');
    expect(keys).toContain('autoFit');
    expect(keys).toContain('color');
    expect(keys).toContain('maxWidth');
    expect(keys).toContain('curvature');
    expect(keys).toContain('showLabels');
  });

  it('没有专属提示的节点 → null', () => {
    expect(getNodeFieldHints('text')).toBeNull();
    expect(getNodeFieldHints('chart')).toBeNull();
    expect(getNodeFieldHints('sensor')).toBeNull();
  });

  it('每个字段都有中文标题和说明', () => {
    for (const type of ['convert', 'map'] as const) {
      const hints = getNodeFieldHints(type)!;
      for (const f of hints.fields) {
        expect(f.title.length).toBeGreaterThan(0);
        expect(f.description.length).toBeGreaterThan(0);
      }
    }
  });

  it('坐标系字段提供 wgs84 / gcj02 两个选项', () => {
    const hints = getNodeFieldHints('convert')!;
    const crsField = hints.fields.find((f) => f.key === 'sourceCrs')!;
    expect(crsField.options).toBeDefined();
    expect(crsField.options!.map((o) => o.value)).toEqual(['wgs84', 'gcj02']);
  });

  it('convert 不再有格式字段（格式自动识别）', () => {
    const hints = getNodeFieldHints('convert')!;
    expect(hints.fields.find((f) => f.key === 'from')).toBeUndefined();
    expect(hints.fields.find((f) => f.key === 'to')).toBeUndefined();
  });
});

describe('getFieldValue — 当前值的字符串化', () => {
  it('number / boolean / string 都取字符串形式', () => {
    expect(getFieldValue({ zoom: 12 }, 'zoom')).toBe('12');
    expect(getFieldValue({ autoFit: false }, 'autoFit')).toBe('false');
    expect(getFieldValue({ color: '蓝' }, 'color')).toBe('蓝');
  });

  it('缺失 / null → 空字符串', () => {
    expect(getFieldValue({}, 'zoom')).toBe('');
    expect(getFieldValue({ zoom: null }, 'zoom')).toBe('');
  });
});

describe('getCrsWarning — 坐标系与底图的匹配提示', () => {
  it('WGS84 数据 + 高德底图 → 提示会偏移约 600 米', () => {
    const w = getCrsWarning({ sourceCrs: 'wgs84' }, 'gaode');
    expect(w).not.toBeNull();
    expect(w).toContain('600');
  });

  it('GCJ-02 数据 + OSM 底图 → 提示会自动反算', () => {
    const w = getCrsWarning({ sourceCrs: 'gcj02' }, 'osm');
    expect(w).not.toBeNull();
    expect(w).toContain('反算');
  });

  it('坐标系与底图一致 → 不提示', () => {
    expect(getCrsWarning({ sourceCrs: 'gcj02' }, 'gaode')).toBeNull();
    expect(getCrsWarning({ sourceCrs: 'wgs84' }, 'osm')).toBeNull();
  });

  it('没声明 sourceCrs → 不提示（用默认行为即可）', () => {
    expect(getCrsWarning({}, 'gaode')).toBeNull();
  });

  it('非法值 → 不提示（不制造噪音）', () => {
    expect(getCrsWarning({ sourceCrs: '瞎写的' }, 'gaode')).toBeNull();
    expect(getCrsWarning({ sourceCrs: 123 }, 'gaode')).toBeNull();
  });

  it('默认底图是高德', () => {
    expect(getCrsWarning({ sourceCrs: 'wgs84' })).not.toBeNull();
  });
});
