import { useCallback, useRef } from "react";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { Save } from "lucide-react";

interface UnsavedChangesModalProps {
  /** 是否显示 */
  open: boolean;
  /** 标题，如「关闭「项目名」」 */
  title: string;
  /** 说明文案 */
  description: string;
  /** 需要列出的脏标签名（窗口关闭 / 关闭其它时非空） */
  dirtyNames?: string[];
  /** 保存中禁用按钮 */
  busy?: boolean;
  /** 保存 → 保存成功后继续关闭 */
  onSave: () => void;
  /** 不保存 → 丢弃改动直接关闭 */
  onDiscard: () => void;
  /** 取消 → 什么都不做 */
  onCancel: () => void;
}

/** 最多列出的标签名数量，超出部分折叠成「等 N 个」。 */
const MAX_LISTED_NAMES = 5;

/**
 * 未保存改动确认框（ComfyUI 语义三选一：保存 / 不保存 / 取消）。
 *
 * 纯展示组件 —— 视觉照抄 `NewProjectModal`（同样的 backdrop / card / 按钮样式），
 * 保持设计系统一致。
 */
export default function UnsavedChangesModal({
  open,
  title,
  description,
  dirtyNames = [],
  busy = false,
  onSave,
  onDiscard,
  onCancel,
}: UnsavedChangesModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => { if (!busy) onCancel(); }, [busy, onCancel]);
  useDialogFocus(open, panelRef, close);

  if (!open) return null;

  const listed = dirtyNames.slice(0, MAX_LISTED_NAMES);
  const rest = dirtyNames.length - listed.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-dialog-title"
      aria-describedby="unsaved-dialog-description"
      className="app-dialog-backdrop unsaved-dialog"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div ref={panelRef} tabIndex={-1} className="unsaved-dialog__panel">
        <div className="unsaved-dialog__eyebrow"><Save size={15} aria-hidden /><span>WORKSPACE / SAVE STATE</span></div>
        <h2 id="unsaved-dialog-title" className="unsaved-dialog__title">{title}</h2>
        <p id="unsaved-dialog-description" className="unsaved-dialog__description">{description}</p>

        {listed.length > 0 && (
          <ul className="unsaved-dialog__list">
            {listed.map((name) => (
              <li
                key={name}
                className="unsaved-dialog__name"
              >
                · {name}
              </li>
            ))}
            {rest > 0 && (
              <li className="unsaved-dialog__more">
                · 等 {rest} 个
              </li>
            )}
          </ul>
        )}

        <div className="unsaved-dialog__actions">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="ui-button ui-button--outline ui-button--sm"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onDiscard}
            disabled={busy}
            className="ui-button ui-button--danger ui-button--sm"
          >
            不保存
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={busy}
            className="ui-button ui-button--primary ui-button--sm"
          >
            {busy ? "保存中..." : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
