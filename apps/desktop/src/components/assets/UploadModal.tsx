import { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, X, FileText, CheckCircle2, Film, Image as ImageIcon, Database } from 'lucide-react';
import type { AssetType } from '@/types/asset';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded: (files: UploadedAsset[]) => void;
}

interface UploadingFile {
  id: string;
  file: File;
  progress: number;
  status: 'pending' | 'uploading' | 'done' | 'error';
  previewUrl?: string;
}

export interface UploadedAsset {
  name: string;
  size: number;
  type: AssetType;
  thumbnailUrl?: string;
}

const FILE_TYPE_MAP: Record<string, AssetType> = {
  'image/': 'image',
  'video/': 'video',
  'application/pdf': 'document',
  'application/vnd.ms-excel': 'dataset',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'dataset',
  'application/msword': 'document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'document',
  'text/csv': 'dataset',
  'application/json': 'dataset',
};

function detectType(file: File): AssetType {
  for (const [prefix, t] of Object.entries(FILE_TYPE_MAP)) {
    if (file.type.startsWith(prefix)) return t;
  }
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (/\.(csv|xlsx?x|json|parquet)$/i.test(file.name)) return 'dataset';
  if (/\.(pdf|docx?|pptx?|txt|md)$/i.test(file.name)) return 'document';
  return 'file' as AssetType;
}

const TYPE_IMAGE_ICON = {
  image: ImageIcon,
  video: Film,
  document: FileText,
  dataset: Database,
} as const;

export default function UploadModal({ open, onClose, onUploaded }: UploadModalProps) {
  const [files, setFiles] = useState<UploadingFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // reset on close
  useEffect(() => {
    if (!open) {
      setFiles([]);
      setIsDragging(false);
    }
  }, [open]);

  if (!open) return null;

  const addFiles = (incoming: FileList | File[]) => {
    const list = Array.from(incoming);
    const mapped: UploadingFile[] = list.map((f) => ({
      id: `uf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file: f,
      progress: 0,
      status: 'pending',
      previewUrl: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined,
    }));
    setFiles((prev) => [...prev, ...mapped]);

    // simulate upload — 300ms per file
    mapped.forEach((uf, i) => {
      setTimeout(() => {
        setFiles((prev) =>
          prev.map((p) => (p.id === uf.id ? { ...p, status: 'uploading' as const } : p)),
        );
        // progress ticks
        let p = 0;
        const tick = setInterval(() => {
          p += 25;
          if (p >= 100) {
            clearInterval(p);
            setFiles((prev) =>
              prev.map((pp) =>
                pp.id === uf.id ? { ...pp, progress: 100, status: 'done' as const } : pp,
              ),
            );
          } else {
            setFiles((prev) =>
              prev.map((pp) => (pp.id === uf.id ? { ...pp, progress: p } : pp)),
            );
          }
        }, 75);
      }, i * 50); // stagger a bit
    });
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  }, []);

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback(() => setIsDragging(false), []);

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const handlePick = () => inputRef.current?.click();

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      addFiles(e.target.files);
      e.target.value = '';
    }
  };

  const allDone = files.length > 0 && files.every((f) => f.status === 'done');

  const handleConfirm = () => {
    const uploaded: UploadedAsset[] = files
      .filter((f) => f.status === 'done')
      .map((f) => ({
        name: f.file.name,
        size: f.file.size,
        type: detectType(f.file),
        thumbnailUrl: f.previewUrl,
      }));
    onUploaded(uploaded);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="上传资产"
      className="fixed inset-0 z-modal flex items-center justify-center bg-background/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-xl border border-border bg-card shadow-elevation-3 flex flex-col max-h-[80vh]">
        {/* header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <h2 className="text-display-md text-foreground">上传资产</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* drop zone */}
        <div className="px-5 pt-4 pb-3">
          <div
            onDrop={onDrop}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onClick={handlePick}
            className={`
              relative rounded-lg border-2 border-dashed transition-colors cursor-pointer
              flex flex-col items-center justify-center gap-2 py-8
              ${isDragging
                ? 'border-primary bg-primary/5'
                : 'border-border hover:border-primary/50 hover:bg-secondary/30'}
            `}
          >
            <Upload className="w-8 h-8 text-muted-foreground/60" />
            <p className="text-body text-foreground">拖拽文件到此处或点击选择</p>
            <p className="text-micro text-muted-foreground/60">支持图片、视频、文档、数据集，可批量上传</p>
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleInputChange}
            />
          </div>
        </div>

        {/* file list */}
        {files.length > 0 && (
          <div className="px-5 pb-2 flex-1 overflow-y-auto min-h-0">
            <div className="flex flex-col gap-1.5">
              {files.map((f) => {
                const Icon =
                  TYPE_IMAGE_ICON[f.file.type.startsWith('image/')
                    ? 'image'
                    : f.file.type.startsWith('video/')
                    ? 'video'
                    : 'document'];
                return (
                  <div
                    key={f.id}
                    className="flex items-center gap-3 px-3 py-2 rounded-md bg-secondary/30 border border-border/60"
                  >
                    <div className="w-8 h-8 rounded bg-secondary flex items-center justify-center text-muted-foreground">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-caption text-foreground truncate">{f.file.name}</p>
                      <p className="text-micro text-muted-foreground/60">
                        {(f.file.size / 1024).toFixed(1)} KB
                      </p>
                      {f.status === 'uploading' && (
                        <div className="mt-1 h-1 rounded-full bg-border overflow-hidden">
                          <div
                            className="h-full bg-primary transition-all duration-100"
                            style={{ width: `${f.progress}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="shrink-0">
                      {f.status === 'done' ? (
                        <CheckCircle2 className="w-4 h-4 text-green-500" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => removeFile(f.id)}
                          className="w-6 h-6 rounded flex items-center justify-center text-muted-foreground/60 hover:text-foreground hover:bg-secondary"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* footer */}
        <div className="px-5 py-3 border-t border-border flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-9 rounded-md text-button text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!allDone}
            className="px-4 h-9 rounded-md text-button bg-primary text-primary-foreground disabled:opacity-40 disabled:cursor-not-allowed transition-colors hover:bg-primary-hover"
          >
            确认添加 {files.length > 0 ? `(${files.length})` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}
