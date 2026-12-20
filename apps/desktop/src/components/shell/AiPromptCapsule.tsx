import { type KeyboardEvent, useId, useRef, useState } from "react";
import { AutoTextarea } from "@tongqu/ui";
import { ArrowUp, CornerDownLeft, Loader2 } from "lucide-react";
import "@/styles/home.scss";

interface AiPromptCapsuleProps {
  onSubmit: (prompt: string) => void | Promise<void>;
  compact?: boolean;
}

const examples = [
  { label: "城市出行流向", prompt: "分析广州到周边城市的日均出行量，制作流向地图并汇总主要目的地。" },
  { label: "公交站点覆盖", prompt: "基于公交站点与居住区数据，分析公交服务覆盖范围，识别服务不足的区域并汇总结果。" },
  { label: "路段流量对比", prompt: "对比各路段早晚高峰的交通流量，找出差异较大的路段，并生成图表和分析摘要。" },
];

export default function AiPromptCapsule({ onSubmit, compact = false }: AiPromptCapsuleProps) {
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const errorId = useId();

  const submit = async () => {
    const v = value.trim();
    if (!v || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(v);
      setValue("");
    } catch (cause) {
      console.error("[prompt] 打开草案失败:", cause);
      setError("未能打开流程草案，请重试。你的描述已保留。");
    } finally {
      setSubmitting(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <div className={`tq-prompt ${compact ? "tq-prompt--compact" : ""}`} ref={composerRef}>
      {!compact && <div className="tq-prompt-examples" aria-label="任务描述示例"><span>示例</span>{examples.map((example) => <button key={example.label} type="button" disabled={submitting} onClick={() => {
        setValue(example.prompt);
        setError(null);
        composerRef.current?.querySelector("textarea")?.focus();
      }}>{example.label}<ArrowUp size={11} aria-hidden /></button>)}</div>}
      <div className="tq-prompt-field" aria-busy={submitting}>
        <AutoTextarea minRows={compact ? 2 : 3} maxRows={compact ? 4 : 6} value={value} onChange={(e) => { setValue(e.target.value); if (error) setError(null); }} onKeyDown={onKeyDown}
          placeholder="例如：分析广州到周边城市的日均出行量，制作流向地图并汇总主要目的地。"
          aria-label="AI 提示词输入" aria-describedby={error ? `${helpId} ${errorId}` : helpId} aria-invalid={!!error} disabled={submitting} className="tq-prompt-textarea" />
        <div className="tq-prompt-footer">
          <span id={helpId} className="tq-prompt-shortcut"><CornerDownLeft size={13} aria-hidden /><span>Enter 生成草案 <span className="tq-prompt-shortcut-detail">· Shift+Enter 换行</span></span></span>
          <button type="button" onClick={() => void submit()} disabled={!value.trim() || submitting} title="生成工作流草案" aria-label="生成工作流草案" className="ui-button ui-button--primary tq-prompt-submit">{submitting ? "正在打开…" : "生成草案"}{submitting ? <Loader2 size={15} className="tq-spin" aria-hidden /> : <ArrowUp size={16} aria-hidden />}</button>
        </div>
      </div>
      {error && <p id={errorId} className="tq-field-error" role="alert">{error}</p>}
    </div>
  );
}
