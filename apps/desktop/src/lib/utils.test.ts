import { describe, it, expect } from 'vitest';
import { cn } from './utils';

describe('lib/utils.cn', () => {
  it('拼接多个 class', () => {
    expect(cn('a', 'b')).toBe('a b');
  });

  it('过滤 falsy（undefined / false / null）', () => {
    expect(cn('a', undefined, 'b', false, null)).toBe('a b');
  });

  it('tailwind-merge 冲突合并 — 后者覆盖前者', () => {
    // tailwind-merge 知道 px-2 vs px-4 冲突
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });

  it('接受对象形式（条件 class）', () => {
    expect(cn('base', { active: true, disabled: false })).toBe('base active');
  });

  it('空参数返回空字符串', () => {
    expect(cn()).toBe('');
  });
});