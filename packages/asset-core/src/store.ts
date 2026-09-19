/**
 * IndexedDB-backed AssetStore（同时支持 Tauri webview）。
 * 不依赖任何 ORM，使用原生 IDB API，简单可靠。
 */

import type { Asset, AssetFilter, AssetKind, AssetStore } from './types';

const DB_NAME = 'tongqu';
const STORE = 'assets';
const VERSION = 2; // 与 data-core 的版本协调

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('[asset-core] IndexedDB 不可用'));
  }
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      // 兼容旧版本
      if (e.oldVersion < 2) {
        if (!db.objectStoreNames.contains(STORE)) {
          const s = db.createObjectStore(STORE, { keyPath: 'id' });
          s.createIndex('kind', 'kind', { unique: false });
          s.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('[asset-core] IDB open 失败'));
    req.onblocked = () => reject(new Error('[asset-core] IDB open 被其它 tab 阻塞'));
  });
  return dbPromise;
}

function matchFilter(asset: Asset, filter?: AssetFilter): boolean {
  if (!filter) return true;
  if (filter.kind && asset.kind !== filter.kind) return false;
  if (filter.tag && !(asset.tags ?? []).includes(filter.tag)) return false;
  if (filter.query) {
    const q = filter.query.toLowerCase();
    const inName = asset.name.toLowerCase().includes(q);
    const inDesc = asset.description?.toLowerCase().includes(q) ?? false;
    const inTags = (asset.tags ?? []).some((t) => t.toLowerCase().includes(q));
    if (!inName && !inDesc && !inTags) return false;
  }
  return true;
}

function genId(): string {
  // 简单唯一 ID — 时间戳 + 随机
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createIdbAssetStore(): AssetStore {
  return {
    async list(filter) {
      const db = await openDB();
      return new Promise<Asset[]>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const store = tx.objectStore(STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = (req.result as Asset[])
            .filter((a) => matchFilter(a, filter))
            .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
          resolve(rows);
        };
        req.onerror = () => reject(req.error ?? new Error('list 失败'));
      });
    },

    async get(id) {
      const db = await openDB();
      return new Promise<Asset | null>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(id);
        req.onsuccess = () => resolve((req.result as Asset | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('get 失败'));
      });
    },

    async put(input) {
      const db = await openDB();
      const now = new Date().toISOString();
      const existing = await this.get(input.id);
      const asset: Asset = {
        ...input,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      return new Promise<Asset>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        const req = tx.objectStore(STORE).put(asset);
        req.onsuccess = () => resolve(asset);
        req.onerror = () => reject(req.error ?? new Error('put 失败'));
      });
    },

    async remove(id) {
      const db = await openDB();
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        const req = tx.objectStore(STORE).delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error ?? new Error('remove 失败'));
      });
    },
  };
}

/** 默认 store 单例（应用全局共享） */
let _defaultStore: AssetStore | null = null;
export function getDefaultAssetStore(): AssetStore {
  if (!_defaultStore) _defaultStore = createIdbAssetStore();
  return _defaultStore;
}

/** 便捷构造函数 — 供桌面端在需要时换实现 */
export function createAsset(input: {
  kind: AssetKind;
  name: string;
  payload: unknown;
  description?: string;
  tags?: string[];
}): Omit<Asset, 'createdAt' | 'updatedAt'> {
  return {
    id: genId(),
    kind: input.kind,
    name: input.name,
    description: input.description,
    tags: input.tags,
    payload: input.payload,
  };
}