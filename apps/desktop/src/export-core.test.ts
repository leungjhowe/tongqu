import { describe, it, expect, vi } from 'vitest';
import {
  isTauri,
  downloadBlob,
  timestampForFile,
  dataUrlToBlob,
} from '@tongqu/export-core';

describe('@tongqu/export-core/utils', () => {
  describe('isTauri', () => {
    it('无 __TAURI_INTERNALS__ → false', () => {
      expect(isTauri()).toBe(false);
    });

    it('有 __TAURI_INTERNALS__ → true', () => {
      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
      try {
        expect(isTauri()).toBe(true);
      } finally {
        delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
      }
    });
  });

  describe('downloadBlob', () => {
    it('创建 <a> 元素并点击下载', () => {
      const blob = new Blob(['hello'], { type: 'text/plain' });
      const createElementSpy = vi.spyOn(document, 'createElement');
      const clickSpy = vi.fn();
      // 重写 a.click 让它只是 spy
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = clickSpy;

      try {
        downloadBlob(blob, 'test.txt');
        expect(createElementSpy).toHaveBeenCalledWith('a');
        expect(clickSpy).toHaveBeenCalledTimes(1);
      } finally {
        HTMLAnchorElement.prototype.click = origClick;
        createElementSpy.mockRestore();
      }
    });
  });

  describe('timestampForFile', () => {
    it('格式 YYYYMMDD-HHmmss', () => {
      const d = new Date(2025, 0, 5, 14, 30, 45); // 2025-01-05 14:30:45
      expect(timestampForFile(d)).toBe('20250105-143045');
    });

    it('单位数补 0', () => {
      const d = new Date(2025, 8, 9, 1, 2, 3); // 2025-09-09 01:02:03
      expect(timestampForFile(d)).toBe('20250909-010203');
    });

    it('默认参数取当前时间', () => {
      const result = timestampForFile();
      expect(result).toMatch(/^\d{8}-\d{6}$/);
    });
  });

  describe('dataUrlToBlob', () => {
    it('PNG data URL → image/png Blob', () => {
      // 1x1 红色 PNG
      const dataUrl =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const blob = dataUrlToBlob(dataUrl);
      expect(blob.type).toBe('image/png');
      expect(blob.size).toBeGreaterThan(0);
    });

    it('JPEG data URL → image/jpeg Blob', () => {
      const dataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAr/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL+AB//Z';
      const blob = dataUrlToBlob(dataUrl);
      expect(blob.type).toBe('image/jpeg');
    });

    it('无 mime → 空字符串（浏览器默认）', () => {
      const dataUrl = 'data:;base64,aGVsbG8=';
      const blob = dataUrlToBlob(dataUrl);
      expect(blob.type).toBe('');
    });
  });
});