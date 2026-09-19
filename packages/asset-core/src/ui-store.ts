/**
 * UI-friendly IndexedDB AssetStore（与 platform asset-core 的 Store 并存）。
 *
 * 区别：
 * - store.ts (platform): kind ∈ 'layer-style' | 'chart-template' | 'workflow-template' | 'config', payload: unknown
 * - 这里 (ui): type ∈ 'image' | 'video' | 'document' | 'dataset', url/thumbnailUrl/size
 *
 * UI 层的 Asset 字段更面向"素材库"，存储图片/视频/文件本身或 URL，
 * 让 NodeAttachments / AssetsPage 等组件能直接消费。
 */

export type UIAssetType = 'image' | 'video' | 'document' | 'dataset';

export interface UIAsset {
  id: string;
  name: string;
  type: UIAssetType;
  size: number;
  url: string;
  thumbnailUrl?: string;
  createdAt: Date;
  tags: string[];
}

export interface UIAssetFilter {
  type?: UIAssetType | 'all';
  query?: string;
  tag?: string;
}

const DB_NAME = 'tongqu-assets';
const STORE = 'ui_assets';
const VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('[asset-core/ui-store] IndexedDB 不可用'));
  }
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: 'id' });
        s.createIndex('type', 'type', { unique: false });
        s.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('[asset-core/ui-store] IDB open 失败'));
    req.onblocked = () => reject(new Error('[asset-core/ui-store] IDB open 被其它 tab 阻塞'));
  });
  return dbPromise;
}

function genId(): string {
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function matchFilter(a: UIAsset, filter?: UIAssetFilter): boolean {
  if (!filter) return true;
  if (filter.type && filter.type !== 'all' && a.type !== filter.type) return false;
  if (filter.tag && !a.tags.includes(filter.tag)) return false;
  if (filter.query) {
    const q = filter.query.toLowerCase();
    const inName = a.name.toLowerCase().includes(q);
    const inTags = a.tags.some((t) => t.toLowerCase().includes(q));
    if (!inName && !inTags) return false;
  }
  return true;
}

export const uiAssetStore = {
  async listAll(filter?: UIAssetFilter): Promise<UIAsset[]> {
    const db = await openDB();
    return new Promise<UIAsset[]>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => {
        const rows = (req.result as UIAsset[])
          .filter((a) => matchFilter(a, filter))
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
        resolve(rows);
      };
      req.onerror = () => reject(req.error ?? new Error('[ui-store] list 失败'));
    });
  },

  async get(id: string): Promise<UIAsset | null> {
    const db = await openDB();
    return new Promise<UIAsset | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve((req.result as UIAsset | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('[ui-store] get 失败'));
    });
  },

  async put(input: Omit<UIAsset, 'id' | 'createdAt'> & { id?: string; createdAt?: Date }): Promise<UIAsset> {
    const db = await openDB();
    const asset: UIAsset = {
      ...input,
      id: input.id ?? genId(),
      createdAt: input.createdAt ?? new Date(),
    };
    return new Promise<UIAsset>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const req = tx.objectStore(STORE).put(asset);
      req.onsuccess = () => resolve(asset);
      req.onerror = () => reject(req.error ?? new Error('[ui-store] put 失败'));
    });
  },

  async remove(id: string): Promise<void> {
    const db = await openDB();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const req = tx.objectStore(STORE).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('[ui-store] remove 失败'));
    });
  },

  /**
   * 把 File 对象转成 dataURL 存入。
   * 适用于图片/视频/文件上传场景。
   */
  async putFromFile(file: File, type: UIAssetType, tags: string[] = []): Promise<UIAsset> {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error ?? new Error('FileReader 失败'));
      reader.readAsDataURL(file);
    });
    const isImage = type === 'image' || file.type.startsWith('image/');
    return uiAssetStore.put({
      name: file.name,
      type,
      size: file.size,
      url: dataUrl,
      thumbnailUrl: isImage ? dataUrl : undefined,
      tags,
    });
  },
};