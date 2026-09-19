import { useState } from 'react';
import { X, Search } from 'lucide-react';
import AssetCard from './AssetCard';
import type { Asset } from '@/types/asset';

interface AssetPickerProps {
  assets: Asset[];
  onSelect: (asset: Asset) => void;
  onClose: () => void;
}

export default function AssetPicker({ assets, onSelect, onClose }: AssetPickerProps) {
  const [query, setQuery] = useState('');

  const filtered = query.trim()
    ? assets.filter(
        (a) =>
          a.name.toLowerCase().includes(query.toLowerCase()) ||
          a.tags.some((t) => t.toLowerCase().includes(query.toLowerCase())),
      )
    : assets;

  return (
    <div
      className="absolute left-0 bottom-full mb-2 w-[380px] rounded-xl border border-border bg-card shadow-elevation-3 z-50 overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      {/* header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="text-caption-medium text-foreground">选择素材</span>
        <button
          type="button"
          onClick={onClose}
          className="w-6 h-6 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* search */}
      <div className="px-3 py-2 border-b border-border">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/60" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索素材..."
            className="w-full h-8 pl-8 pr-3 rounded-md bg-secondary/40 border border-border/60 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary"
          />
        </div>
      </div>

      {/* grid */}
      <div className="p-2 max-h-[360px] overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground/60">
            {query.trim() ? '无匹配素材' : '暂无素材'}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {filtered.map((a) => (
              <AssetCard
                key={a.id}
                asset={a}
                readOnly
                onSelect={() => onSelect(a)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
