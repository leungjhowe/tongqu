import { useEffect, useRef, useState } from 'react';
import { X, Search, Package } from 'lucide-react';
import AssetCard from './AssetCard';
import type { Asset } from '@/types/asset';
import '@/styles/resources.scss';

interface AssetPickerProps {
  assets: Asset[];
  onSelect: (asset: Asset) => void;
  onClose: () => void;
}

export default function AssetPicker({ assets, onSelect, onClose }: AssetPickerProps) {
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const q = query.trim().toLowerCase();
  const filtered = assets.filter(a => !q || a.name.toLowerCase().includes(q) || a.tags.some(t => t.toLowerCase().includes(q)));
  useEffect(() => { searchRef.current?.focus(); }, []);

  return (
    <section role="dialog" aria-label="选择素材" className="resource-picker" onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <header className="resource-picker__header"><h3>选择素材</h3><button type="button" onClick={onClose} className="ui-icon-button" aria-label="关闭素材选择器"><X size={16} aria-hidden /></button></header>
      <div className="resource-picker__search"><label className="resource-search"><Search size={15} aria-hidden /><input ref={searchRef} type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索名称或标签…" aria-label="搜索素材" /></label></div>
      <div className="resource-picker__results">{filtered.length === 0 ? <div className="resource-picker__empty"><Package size={25} strokeWidth={1.5} aria-hidden /><strong>{q ? '没有匹配的素材' : '资源库还是空的'}</strong><p>{q ? '试试其他名称或标签。' : '先到资产页上传文件，再添加到节点。'}</p></div> : <div className="resource-picker__grid">{filtered.map(asset => <AssetCard key={asset.id} asset={asset} readOnly onSelect={() => onSelect(asset)} />)}</div>}</div>
      <footer className="resource-picker__footer">选择素材，将其添加到当前节点</footer>
    </section>
  );
}
