import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ArrowRight, FilePlus2, Loader2, X } from "lucide-react";
import { createProject, type Project } from "@tongqu/data-core";
import { useAuthStore } from "@/stores/authStore";
import "@/styles/home.scss";

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project) => void;
  initialName?: string;
}

export default function NewProjectModal({ open, onClose, onCreated, initialName = "" }: NewProjectModalProps) {
  const [name, setName] = useState(initialName);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const descriptionId = useId();
  const errorId = useId();
  const user = useAuthStore((s) => s.user);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setName(initialName);
      setSubmitting(false);
      setError(null);
      if (!dialog.open) dialog.showModal();
      inputRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
    return () => { if (dialog.open) dialog.close(); };
  }, [open, initialName]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !user || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const project = await createProject({ ownerId: user.id, name: trimmed });
      onCreated(project);
    } catch (cause) {
      console.error("[new-project] 创建工作流失败:", cause);
      setError("创建失败，请检查本地数据后重试。");
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <dialog ref={dialogRef} aria-labelledby={`${fieldId}-title`} aria-describedby={descriptionId} className="tq-project-dialog"
      onCancel={(e) => { e.preventDefault(); if (!submitting) onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}>
      <form className="tq-project-dialog-body" onSubmit={(e) => void submit(e)} aria-busy={submitting}>
        <header className="tq-dialog-heading">
          <span className="tq-dialog-symbol"><FilePlus2 size={22} strokeWidth={1.5} aria-hidden /></span>
          <button type="button" className="ui-icon-button" aria-label="关闭新建项目" title="关闭" onClick={onClose} disabled={submitting}><X size={18} aria-hidden /></button>
        </header>
        <h2 id={`${fieldId}-title`}>新建项目</h2>
        <p id={descriptionId}>给这项分析一个名字，进入空白工作流画布。</p>
        <div className="tq-dialog-field">
          <label htmlFor={fieldId}>项目名称<span className="tq-required-note">必填</span></label>
          <input ref={inputRef} id={fieldId} type="text" value={name} onChange={(e) => { setName(e.target.value); if (error) setError(null); }} placeholder="项目名称" aria-label="项目名称" aria-invalid={!!error} aria-describedby={error ? errorId : undefined} className="ui-input" disabled={submitting} autoComplete="off" required />
          {error && <p id={errorId} role="alert" className="tq-field-error">{error}</p>}
        </div>
        <footer className="tq-dialog-footer">
          <button type="button" className="ui-button ui-button--ghost" onClick={onClose} disabled={submitting}>取消</button>
          <button type="submit" className="ui-button ui-button--primary" disabled={!name.trim() || submitting}>{submitting ? "创建中…" : "创建"}{submitting ? <Loader2 className="tq-spin" size={16} aria-hidden /> : <ArrowRight size={16} aria-hidden />}</button>
        </footer>
      </form>
    </dialog>
  );
}
