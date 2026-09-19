/**
 * 桌面侧存储：基于 `@tauri-apps/plugin-sql`（底层 rusqlite / sqld）。
 *
 * - 暴露与 `db.web.ts` 一致的接口（`db.select` / `db.execute`），上层无需感知差异；
 * - 实际建表由 Rust 侧 `lib.rs` setup hook 完成（`CREATE TABLE IF NOT EXISTS`），
 *   JS 这边的 `runMigrations` 仅做 lazy connect。
 */

import Database from '@tauri-apps/plugin-sql';

let dbHandle: Database | null = null;
let dbLoading: Promise<Database> | null = null;

async function getDb(): Promise<Database> {
  if (dbHandle) return dbHandle;
  if (!dbLoading) {
    dbLoading = Database.load('sqlite:app.db').then((d) => {
      dbHandle = d;
      return d;
    });
  }
  return dbLoading;
}

export const db = {
  async select<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const d = await getDb();
    const result = await d.select<T>(sql, params);
    return Array.isArray(result) ? result : [result];
  },
  async execute(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rowsAffected: number; lastInsertId?: number }> {
    const d = await getDb();
    return d.execute(sql, params);
  },
};

/**
 * 桌面端建表由 Rust 侧 setup hook 完成，这里做增量迁移：
 * - 早期版本的 projects 表没有 graph_data 列，需要 ALTER TABLE 补上。
 * - 用 `ALTER TABLE ADD COLUMN IF NOT EXISTS`（SQLite 2.2.0+ / rusqlite 底层支持）。
 */
export async function runMigrations(): Promise<void> {
  const d = await getDb();
  try {
    await d.execute(
      `ALTER TABLE projects ADD COLUMN IF NOT EXISTS graph_data text`,
    );
  } catch (e) {
    // 极低版本 SQLite 不支持 IF NOT EXISTS 语法 — 兜底用 pragma 检查
    console.warn('[data-core.desktop] graph_data 列迁移失败，尝试兜底:', e);
    await ensureColumnFallback(d, 'graph_data');
  }
  try {
    await d.execute(
      `ALTER TABLE projects ADD COLUMN IF NOT EXISTS thumbnail_data text`,
    );
  } catch (e) {
    console.warn('[data-core.desktop] thumbnail_data 列迁移失败，尝试兜底:', e);
    await ensureColumnFallback(d, 'thumbnail_data');
  }
}

async function ensureColumnFallback(d: Database, column: string): Promise<void> {
  const result = await d.select<Record<string, unknown>>(
    `PRAGMA table_info(projects)`,
  );
  const cols = (Array.isArray(result) ? result : [result]) as { name: string }[];
  const has = cols.some((c) => c.name === column);
  if (!has) {
    await d.execute(`ALTER TABLE projects ADD COLUMN ${column} text`);
  }
}
