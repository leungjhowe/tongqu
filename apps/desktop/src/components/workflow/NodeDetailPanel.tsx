import { useRef, useEffect, useState } from "react";
import { Button } from "@tongqu/ui";
import type { WorkflowNode } from "@tongqu/workflow-core";
import {
  X,
  ChevronRight,
  Send,
  Pencil,
  Check,
  Plus,
  Trash2,
  SlidersHorizontal,
  MessageSquare,
} from "lucide-react";
import {
  detectKind,
  formatValue,
  parseValue,
  parseNewValue,
  kindLabel,
  NEW_PARAM_TYPE_OPTIONS,
} from "./paramCodec";
import type { NewParamType } from "./paramCodec";
import { getNodeFieldHints, getFieldValue, getCrsWarning } from "./nodeFieldHints";

export interface ChatMessage {
  id: string;
  role: "user" | "ai";
  content: string;
}

export interface NodeDetailPanelProps {
  node: WorkflowNode | null;
  messages: ChatMessage[];
  draft: string;
  onDraftChange: (text: string) => void;
  onSend: (nodeId: string, text: string) => void;
  onClose: () => void;
  /** 更新节点局部字段（title/type/params），由父组件写回 graph state */
  onUpdateNode: (nodeId: string, patch: Partial<WorkflowNode>) => void;
}

/** 节点类型的显示标签与色映射 */
const TYPE_META: Record<
  WorkflowNode["type"],
  { label: string; cls: string }
> = {
  data: { label: "数据", cls: "text-muted-foreground border-border bg-secondary" },
  text: { label: "文本", cls: "text-muted-foreground border-border bg-secondary" },
  "text-gen": { label: "AI文本", cls: "text-muted-foreground border-border bg-secondary" },
  transform: { label: "变换", cls: "text-muted-foreground border-border bg-secondary" },
  output: { label: "输出", cls: "text-muted-foreground border-border bg-secondary" },
  image: { label: "图片", cls: "text-muted-foreground border-border bg-secondary" },
  file: { label: "文件", cls: "text-muted-foreground border-border bg-secondary" },
  "map-data": { label: "地图数据", cls: "text-muted-foreground border-border bg-secondary" },
  sensor: { label: "传感器", cls: "text-muted-foreground border-border bg-secondary" },
  template: { label: "模板", cls: "text-muted-foreground border-border bg-secondary" },
  filter: { label: "过滤", cls: "text-muted-foreground border-border bg-secondary" },
  aggregate: { label: "聚合", cls: "text-muted-foreground border-border bg-secondary" },
  spatial: { label: "空间", cls: "text-muted-foreground border-border bg-secondary" },
  convert: { label: "转换", cls: "text-muted-foreground border-border bg-secondary" },
  statistics: { label: "统计", cls: "text-muted-foreground border-border bg-secondary" },
  merge: { label: "合并", cls: "text-muted-foreground border-border bg-secondary" },
  "image-ai": { label: "图像AI", cls: "text-muted-foreground border-border bg-secondary" },
  "spatial-ai": { label: "空间AI", cls: "text-muted-foreground border-border bg-secondary" },
  predict: { label: "预测", cls: "text-muted-foreground border-border bg-secondary" },
  "export-file": { label: "导出", cls: "text-muted-foreground border-border bg-secondary" },
  "export-ppt": { label: "PPT", cls: "text-muted-foreground border-border bg-secondary" },
  "export-json": { label: "JSON", cls: "text-muted-foreground border-border bg-secondary" },
  report: { label: "报告", cls: "text-muted-foreground border-border bg-secondary" },
  map: { label: "地图", cls: "text-muted-foreground border-border bg-secondary" },
  chart: { label: "图表", cls: "text-muted-foreground border-border bg-secondary" },
  table: { label: "表格", cls: "text-muted-foreground border-border bg-secondary" },
  "3d-viewer": { label: "3D", cls: "text-muted-foreground border-border bg-secondary" },
};

const TYPE_ORDER: WorkflowNode["type"][] = [
  "data", "text", "text-gen", "transform", "output", "image", "file",
  "map-data", "sensor", "template", "filter", "aggregate", "spatial",
  "convert", "statistics", "merge", "image-ai", "spatial-ai", "predict",
  "export-file", "export-ppt", "export-json", "report", "map", "chart",
  "table", "3d-viewer",
];

/* ---------- 可编辑标题 ---------- */
function EditableTitle({
  node,
  onUpdate,
}: {
  node: WorkflowNode;
  onUpdate: (title: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(node.title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  // 外部 title 变化时同步本地 value
  useEffect(() => {
    if (!editing) setValue(node.title);
  }, [node.title, editing]);

  const commit = () => {
    const trimmed = value.trim();
    if (trimmed && trimmed !== node.title) {
      onUpdate(trimmed);
    } else {
      setValue(node.title);
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            setValue(node.title);
            setEditing(false);
          }
        }}
        className="w-full text-h3 text-foreground bg-transparent border-b border-primary outline-none py-0"
        aria-label="节点标题"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className="group flex items-center gap-1.5 text-left min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="编辑标题"
    >
      <h2 className="text-[15px] font-semibold text-foreground truncate">{node.title}</h2>
      <Pencil className="w-3 h-3 text-muted-foreground opacity-60 group-hover:opacity-100 transition-opacity shrink-0" />
    </button>
  );
}

/* ---------- 显式类型选择，避免无意中循环更改执行器 ---------- */
function TypeSelector({
  type,
  onChange,
}: {
  type: WorkflowNode["type"];
  onChange: (next: WorkflowNode["type"]) => void;
}) {
  return (
    <select value={type} onChange={(event) => onChange(event.target.value as WorkflowNode["type"])}
      aria-label="节点类型" className="ui-select self-start !w-auto !min-h-8 !py-1 !text-caption">
      {TYPE_ORDER.map((value) => <option key={value} value={value}>{TYPE_META[value].label}</option>)}
    </select>
  );
}

/* ---------- 可编辑参数表 ---------- */
function EditableParams({
  params,
  onChange,
}: {
  params: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
}) {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [newType, setNewType] = useState<NewParamType>("string");
  /** 类型解析失败时的中文提示（null = 无错误） */
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const entries = Object.entries(params);

  /**
   * 按原值类型写回，避免数组/对象/数字被永久变成字符串。
   * 解析失败时保持原值不变并给出中文提示。
   */
  const updateValue = (k: string, raw: string) => {
    const original = params[k];
    const kind = detectKind(original);
    const result = parseValue(raw, kind);
    if (!result.ok) {
      setErrorMsg(`参数「${k}」：${result.error}`);
      return false;
    }
    setErrorMsg(null);
    onChange({ ...params, [k]: result.value });
    return true;
  };

  const remove = (k: string) => {
    const next = { ...params };
    delete next[k];
    setErrorMsg(null);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-1">
      {entries.length === 0 && !adding && (
        <span className="text-caption text-muted-foreground">无参数</span>
      )}

      {/* 类型解析失败提示 */}
      {errorMsg && (
        <div
          role="alert"
          className="text-micro text-destructive bg-destructive/10 border border-destructive/30 rounded px-2 py-1"
        >
          {errorMsg}
        </div>
      )}

      {entries.map(([k, v]) =>
        editingKey === k ? (
          <KeyValueEditor
            key={k}
            initialKey={k}
            initialValue={formatValue(v)}
            typeHint={kindLabel(detectKind(v))}
            onCommit={(newK, newV) => {
              const trimmedKey = newK.trim();
              // 先按原类型解析值；失败则保持原值、保留编辑态让用户改
              if (trimmedKey === k) {
                if (!updateValue(k, newV)) return;
              } else {
                // 改名：空 key 或撞已有 key 时拒绝，避免静默覆盖别的参数
                if (!trimmedKey) {
                  setErrorMsg('参数名不能为空，已恢复原值');
                  return;
                }
                if (trimmedKey in params) {
                  setErrorMsg(`参数「${trimmedKey}」已存在，已恢复原值`);
                  return;
                }
                // 改名的同时改值：按原类型解析后再换 key
                const result = parseValue(newV, detectKind(v));
                if (!result.ok) {
                  setErrorMsg(`参数「${k}」：${result.error}`);
                  return;
                }
                setErrorMsg(null);
                const next: Record<string, unknown> = {};
                for (const [key, val] of entries) {
                  next[key === k ? trimmedKey : key] = key === k ? result.value : val;
                }
                onChange(next);
              }
              setEditingKey(null);
            }}
            onCancel={() => {
              setErrorMsg(null);
              setEditingKey(null);
            }}
            onDelete={() => {
              remove(k);
              setEditingKey(null);
            }}
          />
        ) : (
          <button
            key={k}
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setEditingKey(k);
            }}
            className="workflow-inspector__kv group flex items-center gap-2 text-left w-full hover:bg-secondary rounded-lg px-2 py-1 transition-colors"
          >
            <span className="text-muted-foreground font-mono shrink-0">{k}</span>
            <ChevronRight className="w-3 h-3 text-muted-foreground/50 shrink-0" />
            <span className="text-foreground font-mono truncate">
              {formatValue(v)}
            </span>
            <Pencil className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 ml-auto shrink-0" />
          </button>
        )
      )}

      {adding ? (
        <KeyValueEditor
          initialKey={newKey}
          initialValue={newValue}
          onCommit={(k, v) => {
            setNewKey(k);
            setNewValue(v);
            // 注意：setState 异步，这里直接用入参避免读到旧值
            const trimmed = k.trim();
            if (!trimmed || trimmed in params) {
              setNewKey("");
              setNewValue("");
              setAdding(false);
              return;
            }
            const result = parseNewValue(v, newType);
            if (!result.ok) {
              setErrorMsg(`新增参数「${trimmed}」：${result.error}`);
              return;
            }
            setErrorMsg(null);
            onChange({ ...params, [trimmed]: result.value });
            setNewKey("");
            setNewValue("");
            setNewType("string");
            setAdding(false);
          }}
          onCancel={() => {
            setNewKey("");
            setNewValue("");
            setNewType("string");
            setErrorMsg(null);
            setAdding(false);
          }}
          onDelete={null}
          placeholder="新参数"
          typeSelector={
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as NewParamType)}
              aria-label="新参数类型"
              className="px-1 py-0.5 text-micro text-muted-foreground bg-background border border-border rounded outline-none focus:border-primary"
            >
              {NEW_PARAM_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          }
        />
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setErrorMsg(null);
            setAdding(true);
          }}
          className="self-start mt-1"
        >
          <Plus className="w-3 h-3 mr-1" />
          添加参数
        </Button>
      )}
    </div>
  );
}

/**
 * 节点专属参数指引。
 *
 * 参数面板本身是通用 KV 编辑器 —— 用户能看到 `sourceCrs` 这个键，
 * 但不知道填什么、哪些值合法。这个组件把该节点的专有参数、
 * 合法取值、以及坐标系与底图的匹配情况显式说出来。
 *
 * 没有专属提示的节点直接不渲染。
 */
function NodeFieldGuide({
  node,
  onChange,
}: {
  node: WorkflowNode;
  onChange: (next: Record<string, unknown>) => void;
}) {
  const hints = getNodeFieldHints(node.type);
  const [expanded, setExpanded] = useState(false);

  if (!hints) return null;

  const crsWarning = getCrsWarning(node.params);

  return (
    <div
      className="mb-3 rounded-lg border border-border bg-transparent text-caption"
      data-testid="node-field-guide"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-1.5 px-2.5 py-2 text-left hover:bg-secondary/60 transition-colors"
        aria-expanded={expanded}
        data-testid="node-field-guide-toggle"
      >
        <ChevronRight
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${expanded ? "rotate-90" : ""}`}
        />
        <span className="font-medium text-foreground">
          {hints.fields.length > 0
            ? `${hints.fields.length} 个专有参数说明`
            : "参数说明"}
        </span>
      </button>

      {expanded && (
        <div className="px-2.5 pb-2.5 space-y-2.5">
          {hints.summary && (
            <p className="text-muted-foreground leading-relaxed">{hints.summary}</p>
          )}

          {crsWarning && (
            <p
              className="rounded px-2 py-1.5 bg-warning/10 text-warning border border-warning/30 leading-relaxed"
              data-testid="node-crs-warning"
            >
              {crsWarning}
            </p>
          )}

          {hints.fields.map((f) => {
            const current = getFieldValue(node.params, f.key);
            return (
              <div key={f.key} className="space-y-1">
                <div className="flex items-baseline gap-1.5">
                  <code className="text-foreground font-mono text-caption">{f.key}</code>
                  <span className="text-muted-foreground">{f.title}</span>
                </div>
                {f.options ? (
                  <select
                    value={current}
                    onChange={(e) => {
                      const v = e.target.value;
                      // 空值 = 删除该键（而不是写成空字符串）
                      const next = { ...node.params };
                      if (v === "") delete next[f.key];
                      else next[f.key] = v;
                      onChange(next);
                    }}
                    className="w-full rounded border border-border bg-background px-2 py-1 text-caption outline-none focus:border-primary"
                    data-testid={`node-field-${f.key}`}
                    aria-label={f.title}
                  >
                    <option value="">（未设置）</option>
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : null}
                <p className="text-muted-foreground leading-relaxed">{f.description}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function KeyValueEditor({
  initialKey,
  initialValue,
  onCommit,
  onCancel,
  onDelete,
  placeholder,
  typeHint,
  typeSelector,
}: {
  initialKey: string;
  initialValue: string;
  onCommit: (k: string, v: string) => void;
  onCancel: () => void;
  onDelete: (() => void) | null;
  placeholder?: string;
  /** 原值类型的中文提示（如"数组"）— 提示用户该按什么格式填 */
  typeHint?: string;
  /** 新增参数行的类型下拉框 */
  typeSelector?: React.ReactNode;
}) {
  const [k, setK] = useState(initialKey);
  const [v, setV] = useState(initialValue);

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-secondary/30 p-2">
      <input
        value={k}
        onChange={(e) => setK(e.target.value)}
        placeholder="key"
        aria-label="参数名"
        className="w-20 px-1 py-0.5 text-micro font-mono text-muted-foreground bg-background border border-border rounded outline-none focus:border-primary"
      />
      <ChevronRight className="w-3 h-3 text-muted-foreground/50 shrink-0" />
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={placeholder ?? "value"}
        aria-label="参数值"
        title={typeHint ? `原类型：${typeHint}` : undefined}
        className="flex-1 px-1 py-0.5 text-micro font-mono text-foreground bg-background border border-border rounded outline-none focus:border-primary min-w-0"
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter") onCommit(k.trim(), v);
          if (e.key === "Escape") onCancel();
        }}
      />
      {typeSelector}
      <button
        type="button"
        onClick={() => onCommit(k.trim(), v)}
        className="shrink-0 w-5 h-5 flex items-center justify-center text-success hover:bg-success/10 rounded transition-colors"
        aria-label="保存"
      >
        <Check className="w-3 h-3" />
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="shrink-0 w-5 h-5 flex items-center justify-center text-muted-foreground hover:bg-secondary rounded transition-colors"
        aria-label="取消"
      >
        <X className="w-3 h-3" />
      </button>
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          className="shrink-0 w-5 h-5 flex items-center justify-center text-destructive hover:bg-destructive/10 rounded transition-colors"
          aria-label="删除"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}

export default function NodeDetailPanel({
  node,
  messages,
  draft,
  onDraftChange,
  onSend,
  onClose,
  onUpdateNode,
}: NodeDetailPanelProps) {
  const listRef = useRef<HTMLDivElement>(null);

  // 新消息时自动滚动到底部
  useEffect(() => {
    listRef.current?.scrollTo({
      top: listRef.current.scrollHeight,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [messages.length]);

  const handleSend = () => {
    const text = draft.trim();
    if (!text || !node) return;
    onSend(node.id, text);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // 未选中节点 — 占位提示
  if (!node) {
    return (
      <aside className="workflow-inspector" aria-label="节点详情">
        <div className="workflow-inspector__header"><span className="text-caption font-semibold">节点详情</span><button type="button" onClick={onClose} className="ui-icon-button" aria-label="关闭面板"><X aria-hidden /></button></div>
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6">
          <SlidersHorizontal size={28} strokeWidth={1.4} className="text-muted-foreground" aria-hidden />
          <p className="text-sm text-muted-foreground text-center leading-relaxed">
            点击画布上的节点
            <br />
            检查参数、重命名或开始对话
          </p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="workflow-inspector" aria-label="节点详情">
      {/* 标题栏 */}
      <div className="workflow-inspector__header">
        <div className="flex flex-col gap-1.5 min-w-0 flex-1">
          <TypeSelector
            type={node.type}
            onChange={(next) => onUpdateNode(node.id, { type: next })}
          />
          <EditableTitle
            node={node}
            onUpdate={(title) => onUpdateNode(node.id, { title })}
          />
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭面板"
          className="ui-icon-button"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 参数区 */}
      <div className="workflow-inspector__params">
        <div className="workflow-inspector__section-title">
          <span className="flex items-center gap-2"><SlidersHorizontal size={14} aria-hidden />节点参数</span>
        </div>
        <NodeFieldGuide
          node={node}
          onChange={(next) => onUpdateNode(node.id, { params: next })}
        />
        <EditableParams
          params={node.params}
          onChange={(next) => onUpdateNode(node.id, { params: next })}
        />
      </div>

      {/* 聊天区 */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="workflow-inspector__section-title px-4 pt-4">
          <span className="flex items-center gap-2"><MessageSquare size={14} aria-hidden />节点对话</span>
        </div>

        {/* 消息列表 */}
        <div
          ref={listRef}
          className="workflow-inspector__messages flex-1 overflow-y-auto px-4 py-3"
        >
          {messages.length === 0 ? (
            <p className="text-micro text-muted-foreground text-center pt-6">
              输入消息开始与节点对话
            </p>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col gap-1 max-w-[90%] ${
                  m.role === "user" ? "self-end items-end" : "self-start items-start"
                }`}
              >
                <span className="text-caption font-medium text-muted-foreground">
                  {m.role === "user" ? "你" : "AI"}
                </span>
                <div
                  className={`rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-secondary text-foreground"
                      : "bg-secondary text-secondary-foreground"
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))
          )}
        </div>

        {/* 输入区 */}
        <div className="workflow-inspector__composer">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => onDraftChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="输入指令..."
              aria-label="节点对话输入"
              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-background text-foreground text-sm placeholder:text-muted-foreground border border-border/70 outline-none focus:border-primary transition-colors duration-base"
            />
            <Button
              type="button"
              variant="primary"
              size="icon"
              disabled={!draft.trim()}
              onClick={handleSend}
              aria-label="发送"
              className="shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </aside>
  );
}
