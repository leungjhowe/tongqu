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
      className="workflow-asset-picker absolute left-0 bottom-full mb-2 border border-border bg-card shadow-elevation-3 overflow-hidden"
      role="dialog" aria-label="选择素材"
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="text-caption-medium text-foreground">选择素材</span>
        <button
          type="button"
          onClick={onClose} aria-label="关闭素材选择器"
          className="ui-icon-button"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* search */}
      <div className="px-3 py-2 border-b border-border">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索名称或标签…"
            aria-label="搜索素材"
            autoFocus
            className="w-full h-8 pl-8 pr-3 rounded-md bg-secondary/40 border border-border/60 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
          />
        </div>
      </div>

      {/* grid */}
      <div className="p-2 max-h-[320px] overflow-y-auto">
        {loading ? (
          <div className="space-y-2 p-2" role="status" aria-label="正在加载素材">
            {[0, 1, 2].map((item) => <div key={item} className="h-10 rounded-lg bg-secondary animate-pulse" aria-hidden />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            {query.trim() ? '没有匹配素材，试试其他名称或标签' : '暂无素材，可先在资产库导入数据'}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {filtered.map((a) => {
              const Icon = TYPE_ICON[a.type];
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onSelect(a)}
                  className="group flex items-center gap-3 rounded-lg p-2 hover:bg-secondary transition-colors text-left"
                >
                  <div className="h-10 w-12 shrink-0 rounded-md bg-secondary flex items-center justify-center overflow-hidden">
                    {a.thumbnailUrl ? (
                      <img src={a.thumbnailUrl} alt={a.name} className="h-full w-full object-cover" />
                    ) : (
                      <Icon className="w-6 h-6 text-muted-foreground" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="m-0 text-caption text-foreground truncate leading-tight">{a.name}</p>
                    <p className="mb-0 mt-1 text-micro text-muted-foreground truncate">{a.tags.length ? a.tags.join(' · ') : a.type}</p>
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
