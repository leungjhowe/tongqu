import { useEffect, useMemo, useState } from 'react';
import { uiAssetStore as assetDb, type UIAsset } from '@tongqu/asset-core';
import {
  Search,
  Upload,
  LayoutGrid,
  List,
  Image as ImageIcon,
  Film,
  FileText,
  Database,
  Package,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import AssetCard from '@/components/assets/AssetCard';
import UploadModal from '@/components/assets/UploadModal';
import type { Asset, AssetType } from '@/types/asset';

type ViewMode = 'grid' | 'list';
type FilterType = 'all' | AssetType;

const FILTERS: { key: FilterType; label: string; icon?: typeof ImageIcon }[] = [
  { key: 'all', label: '全部' },
  { key: 'image', label: '图片', icon: ImageIcon },
  { key: 'video', label: '视频', icon: Film },
  { key: 'document', label: '文档', icon: FileText },
  { key: 'dataset', label: '数据集', icon: Database },
];

const PLACEHOLDER_IMAGES = [
  'https://images.unsplash.com/photo-1544551763-46a013bb70d5?w=400&h=250&fit=crop',
  'https://images.unsplash.com/photo-1494515843206-f3117d3f51b7?w=400&h=250&fit=crop',
  'https://images.unsplash.com/photo-1518709268805-4e9042af2176?w=400&h=250&fit=crop',
  'https://images.unsplash.com/photo-1486325212027-8081e485255e?w=400&h=250&fit=crop',
  'https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=400&h=250&fit=crop',
  'https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=400&h=250&fit=crop',
];

const MOCK_ASSETS: Asset[] = [
  {
    id: 'asset-1',
    name: '深圳北站周边路网.png',
    type: 'image',
    size: 1_842_000,
    thumbnailUrl: PLACEHOLDER_IMAGES[0],
    url: PLACEHOLDER_IMAGES[0],
    createdAt: new Date(Date.now() - 1000 * 60 * 32),
    tags: ['路网', '深圳'],
  },
  {
    id: 'asset-2',
    name: '晚高峰车流.mp4',
    type: 'video',
    size: 48_200_000,
    thumbnailUrl: PLACEHOLDER_IMAGES[1],
    url: '',
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 5),
    tags: ['车流', '视频'],
  },
  {
    id: 'asset-3',
    name: '2024 年交通量统计.xlsx',
    type: 'dataset',
    size: 856_000,
    url: '',
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 2),
    tags: ['交通量', '统计'],
  },
  {
    id: 'asset-4',
    name: '项目可行性报告.pdf',
    type: 'document',
    size: 3_240_000,
    url: '',
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7),
    tags: ['报告', '可行性'],
  },
  {
    id: 'asset-5',
    name: '东莞大道断面.jpg',
    type: 'image',
    size: 2_180_000,
    thumbnailUrl: PLACEHOLDER_IMAGES[2],
    url: PLACEHOLDER_IMAGES[2],
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 48),
    tags: ['断面', '东莞'],
  },
  {
    id: 'asset-6',
    name: '信号配时方案.png',
    type: 'image',
    size: 920_000,
    thumbnailUrl: PLACEHOLDER_IMAGES[3],
    url: PLACEHOLDER_IMAGES[3],
    createdAt: new Date(Date.now() - 1000 * 60 * 90),
    tags: ['信号', '配时'],
  },
  {
    id: 'asset-7',
    name: '交叉口渠化设计.dwg',
    type: 'document',
    size: 5_600_000,
    url: '',
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 14),
    tags: ['渠化', '交叉口'],
  },
  {
    id: 'asset-8',
    name: '公交刷卡数据.parquet',
    type: 'dataset',
    size: 128_400_000,
    url: '',
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 30),
    tags: ['公交', '刷卡'],
  },
];

/** 首次访问：把 MOCK_ASSETS 写入 IndexedDB 并返回。 */
async function seedDefaultAssets(): Promise<UIAsset[]> {
  const out: UIAsset[] = [];
  for (const m of MOCK_ASSETS) {
    try {
      const a = await assetDb.put({
        name: m.name,
        type: m.type,
        size: m.size,
        url: m.url,
        thumbnailUrl: m.thumbnailUrl,
        createdAt: m.createdAt,
        tags: m.tags,
      });
      out.push(a);
    } catch (e) {
      console.warn('[seed] 写入失败：', e);
    }
  }
  return out;
}

export default function AssetsPage() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [view, setView] = useState<ViewMode>('grid');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  /** 从 IndexedDB 加载资产；如果库里空，返回空数组。首次访问会通过 SEED_DEFAULT 钩子恢复示例。 */
  const refresh = async () => {
    setLoading(true);
    try {
      const list = await assetDb.listAll();
      if (list.length === 0) {
        // 首次进入：seed 几个示例资产让用户看到效果
        const seeded = await seedDefaultAssets();
        setAssets(seeded);
      } else {
        setAssets(list);
      }
    } catch (e) {
      console.warn('[AssetsPage] 加载失败：', e);
      setAssets([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const filtered = useMemo(() => {
    let list = assets;
    if (filter !== 'all') list = list.filter((a) => a.type === filter);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }
    return list;
  }, [assets, filter, query]);

  const handleDelete = async (id: string) => {
    try {
      await assetDb.remove(id);
    } catch (e) {
      console.warn('[AssetsPage] 删除失败：', e);
    }
    setAssets((prev) => prev.filter((a) => a.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const handleUploaded = async (uploaded: { name: string; size: number; type: AssetType; thumbnailUrl?: string }[]) => {
    const newAssets: Asset[] = [];
    for (const u of uploaded) {
      try {
        const a = await assetDb.put({
          name: u.name,
          type: u.type,
          size: u.size,
          url: u.thumbnailUrl ?? '',
          thumbnailUrl: u.thumbnailUrl,
          createdAt: new Date(),
          tags: [],
        });
        newAssets.push(a);
      } catch (e) {
        console.warn('[AssetsPage] 上传失败：', e);
      }
    }
    setAssets((prev) => [...newAssets, ...prev]);
  };

  const counts = useMemo(() => {
    const m: Record<FilterType, number> = { all: assets.length, image: 0, video: 0, document: 0, dataset: 0 };
    for (const a of assets) m[a.type]++;
    return m;
  }, [assets]);

  return (
    <main className="relative z-10 flex-1 min-h-0 flex flex-col px-6 py-5 overflow-hidden">
      {/* header */}
      <div className="flex items-center justify-between gap-4 mb-4 shrink-0">
        <div className="flex items-center gap-2">
          <Package className="w-5 h-5 text-primary" />
          <h1 className="text-h1 text-foreground">资产</h1>
          <span className="ml-1 text-micro text-muted-foreground/60">{assets.length} 项</span>
        </div>
        <div className="flex items-center gap-2">
          {/* search */}
          <div className="relative w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/60" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索资产..."
              className="w-full h-9 pl-9 pr-3 rounded-md bg-secondary/40 border border-border/60 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary transition-colors"
            />
          </div>

          {/* view toggle */}
          <div className="flex items-center border border-border rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => setView('grid')}
              className={cn(
                'w-9 h-9 flex items-center justify-center transition-colors',
                view === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-secondary',
              )}
              title="网格视图"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setView('list')}
              className={cn(
                'w-9 h-9 flex items-center justify-center transition-colors',
                view === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-secondary',
              )}
              title="列表视图"
            >
              <List className="w-4 h-4" />
            </button>
          </div>

          {/* upload */}
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 h-9 rounded-md text-button bg-primary text-primary-foreground hover:bg-primary-hover transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>上传</span>
          </button>
        </div>
      </div>

      {/* filter tabs */}
      <div className="flex items-center gap-1 mb-4 shrink-0">
        {FILTERS.map((f) => {
          const Icon = f.icon;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 h-8 rounded-md text-caption-medium transition-colors',
                filter === f.key
                  ? 'bg-primary/15 text-primary border border-primary/30'
                  : 'text-muted-foreground hover:text-foreground hover:bg-secondary border border-transparent',
              )}
            >
              {Icon && <Icon className="w-3.5 h-3.5" />}
              <span>{f.label}</span>
              <span className="text-micro text-muted-foreground/50">{counts[f.key]}</span>
            </button>
          );
        })}
      </div>

      {/* main content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-muted-foreground/60 gap-3">
            <Package className="w-12 h-12" strokeWidth={1.2} />
            <p className="text-body">
              {query.trim() ? '无匹配的资产' : '暂无资产，开始上传吧'}
            </p>
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="mt-1 inline-flex items-center gap-1.5 px-4 h-9 rounded-md text-button bg-primary text-primary-foreground hover:bg-primary-hover transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>上传资产</span>
            </button>
          </div>
        ) : view === 'grid' ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 pb-4">
            {filtered.map((a) => (
              <AssetCard
                key={a.id}
                asset={a}
                selected={selectedId === a.id}
                onSelect={setSelectedId}
                onDelete={handleDelete}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 pb-4">
            {filtered.map((a) => (
              <div
                key={a.id}
                onClick={() => setSelectedId(a.id)}
                className={cn(
                  'flex items-center gap-3 px-3 py-2 rounded-md border cursor-pointer transition-colors',
                  selectedId === a.id
                    ? 'border-primary bg-primary/10'
                    : 'border-border hover:border-ring hover:bg-secondary/30',
                )}
              >
                {/* mini thumb */}
                <div className="w-12 h-8 rounded bg-secondary flex items-center justify-center overflow-hidden shrink-0">
                  {a.thumbnailUrl ? (
                    <img src={a.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <FileText className="w-4 h-4 text-muted-foreground/60" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-caption-medium text-foreground truncate">{a.name}</p>
                  <p className="text-micro text-muted-foreground/60">
                    {a.type === 'image' ? '图片' : a.type === 'video' ? '视频' : a.type === 'document' ? '文档' : '数据集'}
                    {' · '}
                    {(a.size / 1024).toFixed(0)} KB
                    {' · '}
                    {a.createdAt.toLocaleDateString('zh-CN')}
                  </p>
                </div>
                {selectedId === a.id && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(a.id);
                    }}
                    className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground/60 hover:text-destructive hover:bg-secondary"
                  >
                    <span className="text-xs">删除</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={handleUploaded}
      />
    </main>
  );
}
