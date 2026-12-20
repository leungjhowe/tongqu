import { useState } from 'react';
import { FileText, Film, Image as ImageIcon, Database, Trash2, Play, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Asset, AssetType } from '@/types/asset';
import '@/styles/resources.scss';

interface AssetCardProps {
  asset: Asset;
  selected?: boolean;
  onSelect?: (id: string) => void;
  onDelete?: (id: string) => void;
  readOnly?: boolean;
}

export const ASSET_ICONS = { image: ImageIcon, video: Film, document: FileText, dataset: Database };
export const ASSET_LABELS: Record<AssetType, string> = { image: '图片', video: '视频', document: '文档', dataset: '数据集' };

export function formatAssetSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function formatAssetDate(date: Date): string {
  return new Date(date).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

export default function AssetCard({ asset, selected, onSelect, onDelete, readOnly = false }: AssetCardProps) {
  const [imgError, setImgError] = useState(false);
  const Icon = ASSET_ICONS[asset.type] ?? FileText;
  const extension = asset.name.includes('.') ? asset.name.split('.').pop()?.toUpperCase() : ASSET_LABELS[asset.type];
  const canSelect = !!onSelect;

  return (
    <article className={cn('resource-asset', selected && 'is-selected', readOnly && 'is-readonly')}>
      <button
        type="button"
        className="resource-asset__select"
        disabled={!canSelect}
        onClick={() => onSelect?.(asset.id)}
        aria-label={`选择资产：${asset.name}`}
        aria-pressed={selected}
      >
        <div className="resource-asset__preview">
          {asset.thumbnailUrl && !imgError && (asset.type === 'image' || asset.type === 'video') ? (
            <>
              <img src={asset.thumbnailUrl} alt="" loading="lazy" onError={() => setImgError(true)} />
              {asset.type === 'video' && <span className="resource-asset__play"><Play size={18} aria-hidden /></span>}
            </>
          ) : (
            <div className="resource-asset__file" data-kind={asset.type}>
              <Icon size={32} strokeWidth={1.5} aria-hidden />
              <span>{extension || ASSET_LABELS[asset.type] || '文件'}</span>
            </div>
          )}
          <span className="resource-asset__type"><Icon size={12} aria-hidden />{ASSET_LABELS[asset.type] ?? '文档'}</span>
          {selected && <span className="resource-asset__check"><Check size={14} aria-hidden /></span>}
        </div>
        <div className="resource-asset__body">
          <h3 title={asset.name}>{asset.name}</h3>
          <p>{formatAssetSize(asset.size)}<span>·</span>{formatAssetDate(asset.createdAt)}</p>
          {asset.tags.length > 0 && <div className="resource-asset__tags">{asset.tags.slice(0, 3).map(tag => <span key={tag}>{tag}</span>)}</div>}
        </div>
      </button>
      {!readOnly && onDelete && (
        <button type="button" className="ui-icon-button resource-asset__delete" onClick={() => onDelete(asset.id)} aria-label={`删除资产：${asset.name}`} title="删除资产"><Trash2 size={15} aria-hidden /></button>
      )}
    </article>
  );
}
