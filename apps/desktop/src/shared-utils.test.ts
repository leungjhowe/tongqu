import { describe, it, expect } from 'vitest';
import { cn, delay, uid } from '@tongqu/shared';

describe('@tongqu/shared/utils', () => {
  describe('cn', () => {
    it('拼接 truthy 字符串，丢掉 false / null / undefined', () => {
      expect(cn('a', 'b', 'c')).toBe('a b c');
      expect(cn('a', false, 'b', null, 'c', undefined)).toBe('a b c');
    });
    it('全部 falsy 返回空字符串', () => {
      expect(cn(false, null, undefined)).toBe('');
    });
    it('空调用返回空字符串', () => {
      expect(cn()).toBe('');
    });
  });

  describe('delay', () => {
    it('至少等待指定 ms 后 resolve', async () => {
      const start = Date.now();
      await delay(50);
      expect(Date.now() - start).toBeGreaterThanOrEqual(45); // 容许 ±5ms
    });
    it('返回 Promise<void>', async () => {
      const result = delay(1);
      expect(result).toBeInstanceOf(Promise);
      await result;
    });
  });

  describe('uid', () => {
    it('默认前缀 id_', () => {
      const id = uid();
      expect(id).toMatch(/^id_[a-z0-9]+/);
    });
    it('自定义前缀', () => {
      const id = uid('node');
      expect(id).toMatch(/^node_[a-z0-9]+/);
    });
    it('连续调用 ID 不同', () => {
      const ids = new Set([uid(), uid(), uid(), uid(), uid()]);
      expect(ids.size).toBe(5);
    });
  });
});
