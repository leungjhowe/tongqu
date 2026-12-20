/**
 * 坐标系转换（WGS84 ↔ GCJ-02）单元测试。
 *
 * ## 为什么这组测试重要
 *
 * 业务数据（GPS 采集、车辆 OD）几乎全是 WGS84，而底图默认是高德（GCJ-02）。
 * 两套坐标系在广州一带差约 **600 米** —— 不转换的话，
 * 高速公路路口这种精度要求下，画出来的位置就是错的。
 *
 * 测试用**已知标准点**校验，而不是「转换后再转换回来看是否相等」——
 * 后者会让一个有系统性偏差的实现也能通过。
 */
import { describe, it, expect } from 'vitest';
import {
  parseCrs,
  wgs84ToGcj02,
  gcj02ToWgs84,
  transformPoint,
  transformCoords,
  estimateOffsetMeters,
  DEFAULT_CRS,
  CRS_LABELS,
} from '@tongqu/shared';

describe('parseCrs — 宽松解析坐标系标识', () => {
  it('标准写法', () => {
    expect(parseCrs('wgs84')).toBe('wgs84');
    expect(parseCrs('gcj02')).toBe('gcj02');
  });

  it('大小写不敏感', () => {
    expect(parseCrs('WGS84')).toBe('wgs84');
    expect(parseCrs('GCJ-02')).toBe('gcj02');
  });

  it('常见别名', () => {
    expect(parseCrs('gps')).toBe('wgs84');
    expect(parseCrs('EPSG:4326')).toBe('wgs84');
    expect(parseCrs('mars')).toBe('gcj02');
    expect(parseCrs('火星')).toBe('gcj02');
    expect(parseCrs('高德')).toBe('gcj02');
    expect(parseCrs('amap')).toBe('gcj02');
  });

  it('非法值返回 null（不抛错）', () => {
    expect(parseCrs('随便写的')).toBeNull();
    expect(parseCrs('')).toBeNull();
    expect(parseCrs('   ')).toBeNull();
    expect(parseCrs(123)).toBeNull();
    expect(parseCrs(null)).toBeNull();
    expect(parseCrs(undefined)).toBeNull();
  });

  it('默认值是 wgs84（业务数据绝大多数是 GPS 原始坐标）', () => {
    expect(DEFAULT_CRS).toBe('wgs84');
  });
});

describe('wgs84ToGcj02 — 正向转换', () => {
  it('北京天安门：偏移约 +0.0062 经度 / +0.0014 纬度', () => {
    // 期望值来自**独立参考实现**（维基百科 GCJ-02 算法的直接翻译），
    // 不是从本实现反推的 —— 否则有系统性偏差的实现也能自证通过。
    const [lon, lat] = wgs84ToGcj02(116.3912, 39.9075);
    expect(lon).toBeCloseTo(116.397441, 5);
    expect(lat).toBeCloseTo(39.908901, 5);
  });

  it('广州天河：偏移约 +0.0053 经度 / -0.0027 纬度', () => {
    const [lon, lat] = wgs84ToGcj02(113.2644, 23.1291);
    expect(lon).toBeCloseTo(113.269730, 5);
    expect(lat).toBeCloseTo(23.126423, 5);
  });

  it('与独立参考实现在多个城市上逐点一致', () => {
    // 参考实现（维基百科算法的直接翻译）—— 与被测实现完全独立
    const refWgs2Gcj = (lon: number, lat: number): [number, number] => {
      const PI = Math.PI;
      const A = 6378245.0;
      const EE = 0.00669342162296594323;
      const tLat = (x: number, y: number): number => {
        let r = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
        r += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
        r += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
        r += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
        return r;
      };
      const tLon = (x: number, y: number): number => {
        let r = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
        r += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
        r += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
        r += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
        return r;
      };
      let dLat = tLat(lon - 105.0, lat - 35.0);
      let dLon = tLon(lon - 105.0, lat - 35.0);
      const radLat = (lat / 180.0) * PI;
      let magic = Math.sin(radLat);
      magic = 1 - EE * magic * magic;
      const sqrtMagic = Math.sqrt(magic);
      dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
      dLon = (dLon * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
      return [lon + dLon, lat + dLat];
    };

    const points: Array<[number, number]> = [
      [116.3912, 39.9075],  // 北京
      [113.2644, 23.1291],  // 广州
      [114.0579, 22.5431],  // 深圳
      [121.4737, 31.2304],  // 上海
      [113.7518, 23.0207],  // 东莞
      [113.1214, 23.0215],  // 佛山
      [114.4162, 23.1115],  // 惠州
      [113.5975, 24.8104],  // 韶关
      [112.4653, 23.0472],  // 肇庆
    ];
    for (const [lon, lat] of points) {
      const mine = wgs84ToGcj02(lon, lat);
      const ref = refWgs2Gcj(lon, lat);
      expect(mine[0]).toBeCloseTo(ref[0], 9);
      expect(mine[1]).toBeCloseTo(ref[1], 9);
    }
  });

  it('境外坐标不偏移', () => {
    // 纽约
    const [lon, lat] = wgs84ToGcj02(-74.006, 40.7128);
    expect(lon).toBeCloseTo(-74.006, 6);
    expect(lat).toBeCloseTo(40.7128, 6);
  });

  it('非法输入原样返回（不产生 NaN）', () => {
    expect(wgs84ToGcj02(NaN, 39)).toEqual([NaN, 39]);
    expect(wgs84ToGcj02(116, Infinity)).toEqual([116, Infinity]);
  });

  it('深圳/上海也应有偏移', () => {
    const [szLon] = wgs84ToGcj02(114.0579, 22.5431);
    expect(szLon).toBeGreaterThan(114.0579);
    const [shLon] = wgs84ToGcj02(121.4737, 31.2304);
    expect(shLon).toBeGreaterThan(121.4737);
  });
});

describe('gcj02ToWgs84 — 反向转换', () => {
  it('天安门：由 GCJ-02 还原回原始 WGS84', () => {
    const [lon, lat] = gcj02ToWgs84(116.397441, 39.908901);
    expect(lon).toBeCloseTo(116.3912, 6);
    expect(lat).toBeCloseTo(39.9075, 6);
  });

  it('往返一致性：wgs → gcj → wgs 误差小于 1e-6 度（约 0.1 米）', () => {
    const [lon, lat] = wgs84ToGcj02(113.2644, 23.1291);
    const [backLon, backLat] = gcj02ToWgs84(lon, lat);
    expect(backLon).toBeCloseTo(113.2644, 6);
    expect(backLat).toBeCloseTo(23.1291, 6);
  });

  it('境外坐标不偏移', () => {
    const [lon, lat] = gcj02ToWgs84(-74.006, 40.7128);
    expect(lon).toBeCloseTo(-74.006, 6);
    expect(lat).toBeCloseTo(40.7128, 6);
  });
});

describe('transformPoint — 按源→目标转换', () => {
  it('同坐标系是恒等（零运算）', () => {
    const result = transformPoint(113.2644, 23.1291, 'wgs84', 'wgs84');
    expect(result[0]).toBe(113.2644);
    expect(result[1]).toBe(23.1291);
  });

  it('wgs84 → gcj02', () => {
    const [lon, lat] = transformPoint(113.2644, 23.1291, 'wgs84', 'gcj02');
    expect(lon).toBeCloseTo(113.2697, 3);
    expect(lat).toBeCloseTo(23.1264, 3);
  });

  it('gcj02 → wgs84 是反向', () => {
    const g = wgs84ToGcj02(113.2644, 23.1291);
    const back = transformPoint(g[0], g[1], 'gcj02', 'wgs84');
    expect(back[0]).toBeCloseTo(113.2644, 6);
    expect(back[1]).toBeCloseTo(23.1291, 6);
  });
});

describe('transformCoords — 批量转换', () => {
  it('同坐标系原样返回新数组', () => {
    const input = [[113.26, 23.12], [114.05, 22.54]];
    const out = transformCoords(input, 'wgs84', 'wgs84');
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });

  it('跨坐标系逐点转换', () => {
    const input = [[113.2644, 23.1291], [114.0579, 22.5431]];
    const out = transformCoords(input, 'wgs84', 'gcj02');
    expect(out).toHaveLength(2);
    expect(out[0][0]).toBeCloseTo(113.2697, 3);
    expect(out[1][0]).toBeCloseTo(114.0633, 3);
  });

  it('空数组 / 非数组安全', () => {
    expect(transformCoords([], 'wgs84', 'gcj02')).toEqual([]);
    expect(transformCoords(null as never, 'wgs84', 'gcj02')).toEqual([]);
  });
});

describe('estimateOffsetMeters — 偏移量估算', () => {
  it('广州一带 WGS84→GCJ-02 约 600 米', () => {
    const m = estimateOffsetMeters(113.2644, 23.1291, 'wgs84', 'gcj02');
    expect(m).toBeGreaterThan(500);
    expect(m).toBeLessThan(750);
  });

  it('同坐标系偏移为 0', () => {
    expect(estimateOffsetMeters(113.2644, 23.1291, 'wgs84', 'wgs84')).toBe(0);
  });

  it('境外偏移为 0（不加密）', () => {
    expect(estimateOffsetMeters(-74.006, 40.7128, 'wgs84', 'gcj02')).toBe(0);
  });
});

describe('CRS_LABELS — UI 展示名', () => {
  it('两个坐标系都有中文说明', () => {
    expect(CRS_LABELS.wgs84).toContain('WGS84');
    expect(CRS_LABELS.gcj02).toContain('GCJ-02');
    expect(CRS_LABELS.gcj02).toContain('火星');
  });
});
