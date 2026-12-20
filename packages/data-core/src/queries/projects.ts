import { nanoid } from 'nanoid';
import { db } from '../db';
import type { Project, NewProject } from '../schema';

/** 不含 graphData 的列表模型；工作流 JSON 可能包含大型 GeoJSON / 图片内容。 */
export type ProjectSummary = Pick<
  Project,
  'id' | 'name' | 'status' | 'thumbnailHue' | 'thumbnailData' | 'createdAt' | 'updatedAt' | 'openedAt'
>;

function toProjectSummary(row: Project): ProjectSummary {
  const value = row as Project & Record<string, unknown>;
  return {
    id: value.id,
    name: value.name,
    status: value.status,
    thumbnailHue: value.thumbnailHue ?? value.thumbnail_hue,
    thumbnailData: value.thumbnailData ?? value.thumbnail_data ?? null,
    createdAt: value.createdAt ?? value.created_at ?? null,
    updatedAt: value.updatedAt ?? value.updated_at ?? null,
    openedAt: value.openedAt ?? value.opened_at ?? null,
  } as ProjectSummary;
}

function randomHue(): number {
  // 蓝紫范围（200-340），避开暖色让卡片视觉一致
  return Math.floor(200 + Math.random() * 140);
}

export async function getRecentProjects(
  ownerId: string,
  limit = 3,
): Promise<Project[]> {
  return db.select<Project>(
    `SELECT id, name, owner_id, status, thumbnail_hue, thumbnail_data, created_at, updated_at, opened_at, graph_data
     FROM projects
     WHERE owner_id = ? AND status = ?
     ORDER BY opened_at DESC
     LIMIT ?`,
    [ownerId, 'active', limit],
  );
}

/** 最近访问的项目列表不含 graph_data，避免把大型 GeoJSON/base64 一起读进首页。 */
export async function getRecentProjectSummaries(
  ownerId: string,
  limit = 3,
): Promise<ProjectSummary[]> {
  const rows = await db.select<Project>(
    `SELECT id, name, owner_id, status, thumbnail_hue, thumbnail_data, created_at, updated_at, opened_at
     FROM projects
     WHERE owner_id = ? AND status = ?
     ORDER BY opened_at DESC
     LIMIT ?`,
    [ownerId, 'active', limit],
  );
  return rows.map(toProjectSummary);
}

/** 全部工作流列表只加载轻量元数据，不读取每个 graph_data。 */
export async function getActiveProjectSummaries(
  ownerId: string,
): Promise<ProjectSummary[]> {
  const rows = await db.select<Project>(
    `SELECT id, name, status, thumbnail_hue, thumbnail_data, created_at, updated_at, opened_at
     FROM projects
     WHERE owner_id = ? AND status = ?
     ORDER BY opened_at DESC`,
    [ownerId, 'active'],
  );
  return rows.map(toProjectSummary);
}

export async function getActiveProjects(ownerId: string): Promise<Project[]> {
  return db.select<Project>(
    `SELECT id, name, owner_id, status, thumbnail_hue, thumbnail_data, created_at, updated_at, opened_at, graph_data
     FROM projects
     WHERE owner_id = ? AND status = ?
     ORDER BY opened_at DESC`,
    [ownerId, 'active'],
  );
}

export async function getProjectById(id: string): Promise<Project | null> {
  const rows = await db.select<Project>(
    `SELECT id, name, owner_id, status, thumbnail_hue, thumbnail_data, created_at, updated_at, opened_at, graph_data
     FROM projects WHERE id = ? LIMIT 1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  // web 侧 IndexedDB 存储保留 snake_case 键（保持 db.web.ts 简单），
  // 这里转 camelCase 以匹配 Project 类型。
  return {
    id: row.id,
    name: row.name,
    ownerId: (row as Record<string, unknown>).ownerId ?? (row as Record<string, unknown>).owner_id,
    status: row.status,
    thumbnailHue: (row as Record<string, unknown>).thumbnailHue ?? (row as Record<string, unknown>).thumbnail_hue,
    thumbnailData: (row as Record<string, unknown>).thumbnailData ?? (row as Record<string, unknown>).thumbnail_data ?? null,
    createdAt: (row as Record<string, unknown>).createdAt ?? (row as Record<string, unknown>).created_at,
    updatedAt: (row as Record<string, unknown>).updatedAt ?? (row as Record<string, unknown>).updated_at,
    openedAt: (row as Record<string, unknown>).openedAt ?? (row as Record<string, unknown>).opened_at,
    graphData: (row as Record<string, unknown>).graphData ?? (row as Record<string, unknown>).graph_data ?? null,
  } as Project;
}

export async function createProject(input: {
  ownerId: string;
  name: string;
}): Promise<Project> {
  const values: NewProject = {
    id: nanoid(),
    name: input.name.trim(),
    ownerId: input.ownerId,
    thumbnailHue: randomHue(),
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
    openedAt: new Date(),
  };
  await db.execute(
    `INSERT INTO projects (id, name, owner_id, status, thumbnail_hue, created_at, updated_at, opened_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      values.id,
      values.name,
      values.ownerId,
      values.status,
      values.thumbnailHue,
      values.createdAt?.getTime() ?? null,
      values.updatedAt?.getTime() ?? null,
      values.openedAt?.getTime() ?? null,
    ],
  );
  const created = await getProjectById(values.id!);
  if (!created) throw new Error('Failed to create project');
  return created;
}

export async function renameProject(id: string, name: string): Promise<void> {
  await db.execute(
    `UPDATE projects SET name = ?, updated_at = ? WHERE id = ?`,
    [name.trim(), Date.now(), id],
  );
}

export async function archiveProject(id: string): Promise<void> {
  await db.execute(
    `UPDATE projects SET status = 'archived', updated_at = ? WHERE id = ?`,
    [Date.now(), id],
  );
}

export async function touchProject(id: string): Promise<void> {
  await db.execute(
    `UPDATE projects SET opened_at = ? WHERE id = ?`,
    [Date.now(), id],
  );
}

/** 保存工作流图（JSON 字符串），同时更新 updated_at。 */
export async function saveProjectGraph(
  projectId: string,
  graphData: string,
): Promise<void> {
  await db.execute(
    `UPDATE projects SET graph_data = ?, updated_at = ? WHERE id = ?`,
    [graphData, Date.now(), projectId],
  );
}

/** 保存工作流缩略图（PNG data URL），同时更新 updated_at。 */
export async function saveProjectThumbnail(
  projectId: string,
  dataUrl: string,
): Promise<void> {
  await db.execute(
    `UPDATE projects SET thumbnail_data = ?, updated_at = ? WHERE id = ?`,
    [dataUrl, Date.now(), projectId],
  );
}
