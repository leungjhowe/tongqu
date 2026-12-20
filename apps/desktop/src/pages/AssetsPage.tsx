import { useCallback, useEffect, useMemo, useState } from 'react';
import { uiAssetStore as assetDb } from '@tongqu/asset-core';
import { Search, Upload, LayoutGrid, List, Package, HardDrive, X, ArrowUpDown, Trash2, ExternalLink, AlertCircle, RefreshCw } from 'lucide-react';
import AssetCard, { ASSET_ICONS, ASSET_LABELS, formatAssetDate, formatAssetSize } from '@/components/assets/AssetCard';
import UploadModal, { type UploadedAsset } from '@/components/assets/UploadModal';
import type { Asset, AssetType } from '@/types/asset';
import '@/styles/resources.scss';

type FilterType = 'all' | AssetType;
const FILTERS: { key: FilterType; label: string }[] = [
  { key: 'all', label: '全部' }, { key: 'image', label: '图片' }, { key: 'video', label: '视频' },
  { key: 'document', label: '文档' }, { key: 'dataset', label: '数据集' },
];

export default function AssetsPage() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [view, setView] = useState<'grid' | 'list'>('list');
  const [sort, setSort] = useState('newest');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setAssets(await assetDb.listAll());
    } catch (e) {
      console.warn('[AssetsPage] 加载失败：', e);
      setError('无法读取本地资产。请重试，并检查本地存储是否可用。');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assets.filter(a => (filter === 'all' || a.type === filter) && (!q || a.name.toLowerCase().includes(q) || a.tags.some(t => t.toLowerCase().includes(q))))
      .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'zh-CN') : sort === 'size' ? b.size - a.size : +new Date(b.createdAt) - +new Date(a.createdAt));
  }, [assets, filter, query, sort]);

  const counts = useMemo(() => {
    const result: Record<FilterType, number> = { all: assets.length, image: 0, video: 0, document: 0, dataset: 0 };
    for (const asset of assets) if (asset.type in result) result[asset.type]++;
    return result;
  }, [assets]);
  const selected = assets.find(a => a.id === selectedId);
  const hasFilters = !!query.trim() || filter !== 'all';
  const clearFilters = () => { setQuery(''); setFilter('all'); };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      await assetDb.remove(id);
      setAssets(prev => prev.filter(a => a.id !== id));
      if (selectedId === id) setSelectedId(null);
    } catch (e) {
      console.warn('[AssetsPage] 删除失败：', e);
      setError('删除失败，资产仍保留在本地。请重试。');
    } finally { setDeletingId(null); }
  };

  const handleUploaded = async (uploaded: UploadedAsset[]) => {
    for (const file of uploaded) {
      const asset = await assetDb.put({ name: file.name, type: file.type, size: file.size, url: file.url, thumbnailUrl: file.thumbnailUrl, createdAt: new Date(), tags: [] });
      setAssets(prev => [asset, ...prev]);
    }
  };

  return (
    <main className="ui-page resource-page">
      <div className="ui-page__inner">
        <header className="resource-page-header">
          <div className="resource-page-header__copy"><h1>资产</h1><p className="resource-page-header__description">管理工作流使用的本地文件</p></div>
          <button type="button" className="ui-button ui-button--primary" onClick={() => setUploadOpen(true)}><Upload size={16} aria-hidden />上传资产</button>
        </header>

        <section className="resource-browser" aria-label="资产浏览器" aria-busy={loading}>
          <div className="resource-browser__topline">
            <div className="resource-tabs" role="group" aria-label="按资产类型筛选">
              {FILTERS.map(f => <button key={f.key} type="button" aria-pressed={filter === f.key} className={filter === f.key ? 'is-active' : ''} onClick={() => setFilter(f.key)}>{f.label}<span>{loading ? '—' : counts[f.key]}</span></button>)}
            </div>
            <span className="resource-local"><HardDrive size={14} aria-hidden />保存在此设备</span>
          </div>
          <div className="resource-browser__tools">
            <label className="resource-search"><Search size={16} aria-hidden /><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索名称或标签…" aria-label="搜索资产名称或标签" /></label>
            <div className="resource-browser__view-tools">
              <label className="resource-sort"><ArrowUpDown size={14} aria-hidden /><span className="resource-sr-only">资产排序</span><select value={sort} onChange={e => setSort(e.target.value)} aria-label="资产排序"><option value="newest">最近添加</option><option value="name">名称顺序</option><option value="size">文件从大到小</option></select></label>
              <div className="resource-view-switch" role="group" aria-label="资产视图">
                <button type="button" aria-label="网格视图" title="网格视图" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid size={16} aria-hidden /></button>
                <button type="button" aria-label="列表视图" title="列表视图" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={16} aria-hidden /></button>
              </div>
            </div>
          </div>

          {error && <div className="resource-notice resource-notice--error" role="alert"><AlertCircle size={16} aria-hidden /><span>{error}</span><button type="button" className="ui-button ui-button--ghost ui-button--sm" onClick={() => void refresh()}><RefreshCw size={14} aria-hidden />重新加载</button></div>}

          <div className="resource-browser__result-line"><span>{hasFilters ? '筛选结果' : '全部资产'} <b>{loading ? '—' : filtered.length}</b></span></div>
          {loading ? (
            <div className="resource-grid resource-loading" role="status" aria-label="正在读取资产"><span className="resource-sr-only">正在读取本地资产…</span>{Array.from({ length: 6 }, (_, i) => <div className="resource-skeleton" key={i}><div /><span /><span /></div>)}</div>
          ) : filtered.length === 0 ? (
            <div className="resource-empty ui-empty"><div className="resource-empty__icon">{hasFilters ? <Search size={28} strokeWidth={1.4} aria-hidden /> : <Package size={30} strokeWidth={1.4} aria-hidden />}</div><h2>{hasFilters ? '没有找到匹配的资产' : error ? '资产暂时无法显示' : '为下一次分析准备素材'}</h2><p>{hasFilters ? '试试其他名称或标签，或清除类型筛选。' : error ? '本地文件未被修改，重新加载后可继续工作。' : '上传交通调查表、路网数据、现场影像或项目文档。文件仅保存在此设备。'}</p><button type="button" className="ui-button ui-button--secondary" onClick={hasFilters ? clearFilters : error ? () => void refresh() : () => setUploadOpen(true)}>{hasFilters ? <X size={16} aria-hidden /> : error ? <RefreshCw size={16} aria-hidden /> : <Upload size={16} aria-hidden />}{hasFilters ? '清除筛选' : error ? '重试加载' : '上传第一个资产'}</button></div>
          ) : view === 'grid' ? (
            <div className="resource-grid">{filtered.map(asset => <AssetCard key={asset.id} asset={asset} selected={selectedId === asset.id} onSelect={setSelectedId} onDelete={id => void handleDelete(id)} />)}</div>
          ) : (
            <div className="resource-table-wrap"><table className="resource-table"><thead><tr><th scope="col">资产名称</th><th scope="col">类型</th><th scope="col">文件大小</th><th scope="col">添加日期</th><th scope="col"><span className="resource-sr-only">操作</span></th></tr></thead><tbody>{filtered.map(asset => {
              const Icon = ASSET_ICONS[asset.type] ?? Package;
              return <tr key={asset.id} className={selectedId === asset.id ? 'is-selected' : ''}><td><button type="button" className="resource-table__name" onClick={() => setSelectedId(asset.id)} aria-pressed={selectedId === asset.id}><span className="resource-table__icon"><Icon size={18} aria-hidden /></span><span title={asset.name}>{asset.name}</span></button></td><td>{ASSET_LABELS[asset.type] ?? '文档'}</td><td>{formatAssetSize(asset.size)}</td><td>{formatAssetDate(asset.createdAt)}</td><td><button type="button" className="ui-icon-button resource-danger" disabled={deletingId === asset.id} onClick={() => void handleDelete(asset.id)} aria-label={`删除资产：${asset.name}`} title="删除资产"><Trash2 size={15} aria-hidden /></button></td></tr>;
            })}</tbody></table></div>
          )}
          <footer className="resource-browser__footer"><span aria-live="polite">{loading ? '读取本地资产…' : `显示 ${filtered.length} / ${assets.length} 项资产`}</span>{selected ? <div className="resource-selection"><span title={selected.name}>已选择：{selected.name}</span>{selected.url && !selected.url.startsWith('blob:') && <a className="ui-button ui-button--ghost ui-button--sm" href={selected.url} download={selected.name}><ExternalLink size={14} aria-hidden />下载原文件</a>}<button type="button" className="ui-icon-button" onClick={() => setSelectedId(null)} aria-label="取消选择"><X size={14} aria-hidden /></button></div> : <span>支持批量上传 · 点击资产查看选择</span>}</footer>
        </section>
      </div>
      <UploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} onUploaded={handleUploaded} />
    </main>
  );
}
