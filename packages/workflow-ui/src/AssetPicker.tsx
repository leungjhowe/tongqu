import { useState, useRef, useEffect } from 'react';
import { Search, X, Image as ImageIcon, Film, FileText, Database } from 'lucide-react';
import type { Asset } from './asset-types';

interface AssetPickerProps {
  assets: Asset[];
  onSelect: (asset: Asset) => void;
  onClose: () => void;
  loading?: boolean;
}

const TYPE_ICON = {
  image: ImageIcon,
  video: Film,
  document: FileText,
  dataset: Database,
} as const;

export default function AssetPicker({ assets, onSelect, onClose, loading }: AssetPickerProps) {
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  // close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    // delay so the opening click doesn't immediately close
    const t = setTimeout(() => document.addEventListener('mousedown', handler), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', handler);
    };
  }, [onClose]);

  const filtered = query.trim()
    ? assets.filter(
        (a) =>
          a.name.toLowerCase().includes(query.toLowerCase()) ||
          a.tags.some((t) => t.toLowerCase().includes(query.toLowerCase())),
      )
    : assets;

  return (
    <div
      ref={ref}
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
            autoFocus
            className="w-full h-8 pl-8 pr-3 rounded-md bg-secondary/40 border border-border/60 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary"
          />
        </div>
      </div>

      {/* grid */}
      <div className="p-2 max-h-[320px] overflow-y-auto">
        {loading ? (
          <div className="py-10 text-center text-sm text-muted-foreground/60">
            加载中…
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground/60">
            {query.trim() ? '无匹配素材' : '暂无素材'}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {filtered.map((a) => {
              const Icon = TYPE_ICON[a.type];
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onSelect(a)}
                  className="group relative rounded-md border border-border hover:border-primary/50 hover:bg-secondary/30 transition-colors overflow-hidden text-left"
                >
                  <div className="aspect-video w-full bg-secondary/40 flex items-center justify-center overflow-hidden">
                    {a.thumbnailUrl ? (
                      <img src={a.thumbnailUrl} alt={a.name} className="h-full w-full object-cover" />
                    ) : (
                      <Icon className="w-6 h-6 text-muted-foreground/60" />
                    )}
                  </div>
                  <div className="px-1.5 py-1">
                    <p className="text-[11px] text-foreground truncate leading-tight">{a.name}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
