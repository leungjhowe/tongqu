import { useState } from 'react';
import {
  FileText,
  Film,
  Image as ImageIcon,
  Database,
  Trash2,
  Play,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Asset, AssetType } from '@/types/asset';

interface AssetCardProps {
  asset: Asset;
  selected?: boolean;
  onSelect?: (id: string) => void;
  onDelete?: (id: string) => void;
  readOnly?: boolean;
}

const TYPE_ICON: Record<AssetType, typeof ImageIcon> = {
  image: ImageIcon,
  video: Film,
  document: FileText,
  dataset: Database,
};

const TYPE_LABEL: Record<AssetType, string> = {
  image: '图片',
  video: '视频',
  document: '文档',
  dataset: '数据集',
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(d: Date): string {
  const now = new Date();
  const diff = +now - +d;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

export default function AssetCard({
  asset,
  selected,
  onSelect,
  onDelete,
  readOnly = false,
}: AssetCardProps) {
  const [hovering, setHovering] = useState(false);
  const [imgError, setImgError] = useState(false);
  const Icon = TYPE_ICON[asset.type];

  const handleClick = () => {
    if (!readOnly) onSelect?.(asset.id);
  };

  return (
    <div
      className={cn(
        'group relative rounded-lg border bg-card text-card-foreground transition-all duration-base overflow-hidden',
        selected
          ? 'border-primary ring-2 ring-primary/40'
          : 'border-border hover:border-ring hover:shadow-elevation-1',
        !readOnly && 'cursor-pointer',
      )}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onClick={handleClick}
    >
      {/* 缩略图区 16:10 */}
      <div className="relative aspect-video w-full bg-secondary/40 flex items-center justify-center overflow-hidden">
        {asset.type === 'image' && asset.thumbnailUrl && !imgError ? (
          <img
            src={asset.thumbnailUrl}
            alt={asset.name}
            className="h-full w-full object-cover"
            onError={() => setImgError(true)}
          />
        ) : asset.type === 'video' && asset.thumbnailUrl && !imgError ? (
          <>
            <img
              src={asset.thumbnailUrl}
              alt={asset.name}
              className="h-full w-full object-cover opacity-80"
              onError={() => setImgError(true)}
            />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-10 h-10 rounded-full bg-background/80 backdrop-blur-sm flex items-center justify-center">
                <Play className="w-4 h-4 text-foreground ml-0.5" fill="currentColor" />
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 text-muted-foreground">
            <Icon className="w-8 h-8" strokeWidth={1.5} />
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground/60">
              {TYPE_LABEL[asset.type]}
            </span>
          </div>
        )}

        {/* hover 浮现操作 */}
        {hovering && !readOnly && onDelete && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(asset.id);
            }}
            className="absolute top-1.5 right-1.5 w-7 h-7 rounded-md bg-background/80 backdrop-blur-sm flex items-center justify-center text-muted-foreground hover:text-destructive transition-colors"
            title="删除"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* 底部信息 */}
      <div className="px-2.5 py-2 flex flex-col gap-0.5 min-h-[52px]">
        <p className="text-caption-medium text-foreground truncate leading-tight" title={asset.name}>
          {asset.name}
        </p>
        <p className="text-micro text-muted-foreground/60 leading-tight">
          {formatSize(asset.size)} · {formatDate(asset.createdAt)}
        </p>
      </div>
    </div>
  );
}
