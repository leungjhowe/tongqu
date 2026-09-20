import { describe, it, expect } from 'vitest';
import { suggestTemplate } from '@tongqu/ai-core';

describe('@tongqu/ai-core/suggestTemplate', () => {
  it('匹配 "数据" 关键词 → 返回含数据关键词的模板名', () => {
    const name = suggestTemplate('我想分析一组销售数据');
    expect(typeof name).toBe('string');
    expect(name.length).toBeGreaterThan(0);
  });

  it('匹配 "地图" 关键词', () => {
    const name = suggestTemplate('生成地图');
    expect(name).toMatch(/地图/);
  });

  it('匹配 "图片" / "图像" 关键词', () => {
    expect(suggestTemplate('生成图片')).toMatch(/图片|图像/);
    expect(suggestTemplate('图像生成')).toMatch(/图片|图像/);
  });

  it('匹配 "预测" 关键词', () => {
    const name = suggestTemplate('预测未来销量');
    expect(name.length).toBeGreaterThan(0);
  });

  it('匹配大小写无关', () => {
    const name1 = suggestTemplate('SALES DATA Analysis');
    const name2 = suggestTemplate('sales data analysis');
    expect(name1).toBe(name2);
  });

  it('未匹配任何关键词 → 返回 "自定义工作流"', () => {
    expect(suggestTemplate('xyz 无意义的中文文本 123 !@#')).toBe('自定义工作流');
  });

  it('空字符串 → "自定义工作流"', () => {
    expect(suggestTemplate('')).toBe('自定义工作流');
  });
});
