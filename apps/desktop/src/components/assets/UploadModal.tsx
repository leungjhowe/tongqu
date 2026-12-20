import { useEffect, useRef, useState } from 'react';
import { Upload, X, CheckCircle2, FileText, AlertCircle, Loader2, HardDrive } from 'lucide-react';
import { ASSET_ICONS, formatAssetSize } from './AssetCard';
import type { AssetType } from '@/types/asset';
import '@/styles/resources.scss';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded: (files: UploadedAsset[]) => void | Promise<void>;
}

export interface UploadedAsset {
  name: string;
  size: number;
  type: AssetType;
  url: string;
  thumbnailUrl?: string;
}

interface UploadFile {
  id: string;
  file: File;
  type: AssetType;
  progress: number;
  status: 'reading' | 'ready' | 'saving' | 'error';
  url?: string;
  error?: string;
}

function detectType(file: File): AssetType {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (/\.(csv|xlsx?|json|geojson|parquet)$/i.test(file.name) || /(?:csv|json|excel|spreadsheet)/i.test(file.type)) return 'dataset';
  return 'document';
}

export default function UploadModal({ open, onClose, onUploaded }: UploadModalProps) {
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const readers = useRef(new Map<string, FileReader>());
  const savingRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    if (!open) {
      dialog?.close();
      readers.current.forEach(reader => reader.abort());
      readers.current.clear();
      setFiles([]);
      setIsDragging(false);
    }
  }, [open]);

  useEffect(() => () => {
    readers.current.forEach(reader => reader.abort());
    readers.current.clear();
  }, []);

  const addFiles = (incoming: FileList | File[]) => {
    if (savingRef.current) return;
    const added: UploadFile[] = Array.from(incoming).map(file => ({ id: crypto.randomUUID(), file, type: detectType(file), progress: 0, status: 'reading' }));
    setFiles(prev => [...prev, ...added]);
    for (const entry of added) {
      const reader = new FileReader();
      readers.current.set(entry.id, reader);
      reader.onprogress = event => {
        if (event.lengthComputable) setFiles(prev => prev.map(item => item.id === entry.id ? { ...item, progress: Math.round(event.loaded / event.total * 100) } : item));
      };
      reader.onload = () => {
        readers.current.delete(entry.id);
        setFiles(prev => prev.map(item => item.id === entry.id ? { ...item, url: String(reader.result), progress: 100, status: 'ready' } : item));
      };
      reader.onerror = () => {
        readers.current.delete(entry.id);
        setFiles(prev => prev.map(item => item.id === entry.id ? { ...item, status: 'error', error: '文件读取失败，请移除后重新选择。' } : item));
      };
      reader.readAsDataURL(entry.file);
    }
  };

  const removeFile = (id: string) => {
    readers.current.get(id)?.abort();
    readers.current.delete(id);
    setFiles(prev => prev.filter(file => file.id !== id));
  };

  const readyFiles = files.filter(file => file.url && (file.status === 'ready' || file.status === 'error'));
  const handleConfirm = async () => {
    if (savingRef.current || readyFiles.length === 0) return;
    savingRef.current = true;
    setSaving(true);
    let failed = false;
    for (const item of readyFiles) {
      setFiles(prev => prev.map(file => file.id === item.id ? { ...file, status: 'saving', error: undefined } : file));
      try {
        await onUploaded([{ name: item.file.name, size: item.file.size, type: item.type, url: item.url!, thumbnailUrl: item.type === 'image' ? item.url : undefined }]);
        setFiles(prev => prev.filter(file => file.id !== item.id));
      } catch (e) {
        console.warn('[UploadModal] 保存失败：', e);
        failed = true;
        setFiles(prev => prev.map(file => file.id === item.id ? { ...file, status: 'error', error: '保存失败，请检查设备存储空间后重试。' } : file));
      }
    }
    savingRef.current = false;
    setSaving(false);
    if (!failed && readyFiles.length === files.length) onClose();
  };

  return (
    <dialog ref={dialogRef} className="resource-upload" aria-labelledby="resource-upload-title" onCancel={event => { event.preventDefault(); if (!savingRef.current) onClose(); }} onClick={event => { if (event.target === event.currentTarget && !savingRef.current) onClose(); }}>
      <div className="resource-upload__shell">
        <header className="resource-upload__header"><div><h2 id="resource-upload-title">上传资产</h2><p>将项目素材添加到本地资源库</p></div><button type="button" className="ui-icon-button" disabled={saving} onClick={onClose} aria-label="关闭上传窗口"><X size={18} aria-hidden /></button></header>
        <div className="resource-upload__content">
          <button type="button" autoFocus className={`resource-dropzone ${isDragging ? 'is-dragging' : ''}`} disabled={saving} onClick={() => inputRef.current?.click()} onDragOver={event => { event.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)} onDrop={event => { event.preventDefault(); setIsDragging(false); addFiles(event.dataTransfer.files); }}><span className="resource-dropzone__icon"><Upload size={25} strokeWidth={1.5} aria-hidden /></span><strong>{isDragging ? '松开即可添加文件' : '拖入文件，或点击选择'}</strong><span>图片、视频、文档与数据集 · 支持批量添加</span></button>
          <input ref={inputRef} type="file" multiple hidden aria-label="选择上传文件" onChange={event => { if (event.target.files) addFiles(event.target.files); event.target.value = ''; }} />
          {files.length > 0 && <div className="resource-upload__queue" aria-live="polite"><div className="resource-upload__queue-title"><span>待添加文件</span><span>{files.length} 项</span></div>{files.map(item => {
            const Icon = ASSET_ICONS[item.type] ?? FileText;
            return <div className="resource-upload-file" key={item.id}><span className="resource-upload-file__icon"><Icon size={19} aria-hidden /></span><div className="resource-upload-file__info"><strong title={item.file.name}>{item.file.name}</strong><span>{formatAssetSize(item.file.size)} · {item.status === 'reading' ? `正在读取 ${item.progress}%` : item.status === 'saving' ? '正在保存到本地…' : item.status === 'error' ? '未能添加' : '已就绪'}</span>{item.status === 'reading' && <progress value={item.progress} max={100} aria-label={`${item.file.name} 读取进度`} />}{item.error && <p className="resource-upload-file__error"><AlertCircle size={13} aria-hidden />{item.error}</p>}</div>{item.status === 'ready' ? <CheckCircle2 size={17} className="resource-success" aria-label="读取完成" /> : item.status === 'saving' ? <Loader2 size={17} className="resource-spin" aria-label="正在保存" /> : null}<button type="button" className="ui-icon-button" disabled={saving} onClick={() => removeFile(item.id)} aria-label={`移除文件：${item.file.name}`}><X size={15} aria-hidden /></button></div>;
          })}</div>}
          <p className="resource-upload__privacy"><HardDrive size={14} aria-hidden />文件保存在此设备，不会上传到远程服务器。</p>
        </div>
        <footer className="resource-upload__footer"><button type="button" className="ui-button ui-button--ghost" disabled={saving} onClick={onClose}>取消</button><button type="button" className="ui-button ui-button--primary" onClick={() => void handleConfirm()} disabled={saving || readyFiles.length === 0 || files.some(file => file.status === 'reading')}>{saving ? <Loader2 size={16} className="resource-spin" aria-hidden /> : <Upload size={16} aria-hidden />}{saving ? '正在保存…' : `添加到资产库${readyFiles.length ? ` (${readyFiles.length})` : ''}`}</button></footer>
      </div>
    </dialog>
  );
}
