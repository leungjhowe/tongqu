import { describe, it, expect } from 'vitest';
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '@tongqu/gis-core';

describe('@tongqu/gis-core/constants', () => {
  it('DEFAULT_CENTER 是合法的经纬度对', () => {
    expect(Array.isArray(DEFAULT_CENTER)).toBe(true);
    expect(DEFAULT_CENTER).toHaveLength(2);
    const [lon, lat] = DEFAULT_CENTER;
    expect(lon).toBeGreaterThanOrEqual(-180);
    expect(lon).toBeLessThanOrEqual(180);
    expect(lat).toBeGreaterThanOrEqual(-90);
    expect(lat).toBeLessThanOrEqual(90);
  });

  it('DEFAULT_CENTER 指向中国大陆（适配中心化瓦片选择）', () => {
    const [lon, lat] = DEFAULT_CENTER;
    // 中国大陆经纬度范围
    expect(lon).toBeGreaterThan(73);
    expect(lon).toBeLessThan(135);
    expect(lat).toBeGreaterThan(18);
    expect(lat).toBeLessThan(54);
  });

  it('DEFAULT_ZOOM 是合理的城市级缩放', () => {
    expect(DEFAULT_ZOOM).toBeGreaterThanOrEqual(3); // 国级
    expect(DEFAULT_ZOOM).toBeLessThanOrEqual(15); // 街道级
  });
});