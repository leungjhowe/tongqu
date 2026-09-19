/**
 * Tauri 桌面端文件写入。
 *
 * - 动态导入 `@tauri-apps/plugin-fs`（仅在 Tauri 环境加载，避免 web 构建报错）；
 * - 优先尝试通过 Tauri 写入用户目录下的 Downloads/文件名；
 * - 失败 fallback 到浏览器下载。
 */

import type { ExportResult } from './types';
import { downloadBlob } from './utils';

/** 把字符串或 Uint8Array 写入指定路径（Tauri 环境）。 */
export async function saveFileToDisk(
  data: string | Uint8Array,
  filePath: string,
): Promise<void> {
  const fs = await import('@tauri-apps/plugin-fs');
  if (typeof data === 'string') {
    // writeTextFile 接受 string
    await fs.writeTextFile(filePath, data);
  } else {
    // writeFile 接受 Uint8Array — 用 .buffer 避免 SharedArrayBuffer 类型问题
    const view = new Uint8Array(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    );
    await fs.writeFile(filePath, view);
  }
}

/** 在 Tauri 环境中尝试写入默认下载位置；失败 fallback 到浏览器下载。 */
export async function writeFileWithFallback(
  data: string | Uint8Array,
  fileName: string,
  _filters?: { name: string; extensions: string[] }[],
): Promise<ExportResult> {
  if (typeof window === 'undefined') {
    return { success: false, error: '非浏览器环境' };
  }

  // 检测 Tauri
  const isTauriEnv = !!(
    window as unknown as { __TAURI_INTERNALS__?: unknown }
  ).__TAURI_INTERNALS__;

  if (isTauriEnv) {
    try {
      // 尝试获取 Tauri 路径 — 动态导入避免 web 构建报错
      const pathMod = await import('@tauri-apps/api/path');
      const downloadsDir = await pathMod.downloadDir();
      const target = await pathMod.join(downloadsDir, fileName);
      await saveFileToDisk(data, target);
      return { success: true, filePath: target };
    } catch (err) {
      // 路径 API 或写入失败 → fallback 到浏览器下载
      console.warn('[export-core] Tauri save failed, fallback to browser:', err);
    }
  }

  // 浏览器 fallback
  try {
    const blob =
      typeof data === 'string'
        ? new Blob([data], { type: 'application/json;charset=utf-8' })
        : new Blob([data as BlobPart]);
    downloadBlob(blob, fileName);
    return { success: true, filePath: fileName };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : '浏览器下载失败',
    };
  }
}
