import { createPortal } from 'react-dom';
import { memo, useCallback, useMemo, useState, useRef, useLayoutEffect, type ReactNode } from 'react';
import { Plus, ChevronDown, ChevronRight, ChevronUp, X, Trash2, Check } from 'lucide-react';
import type { WorkflowNode } from '@tongqu/workflow-core';
import { detectKind, formatValue, parseValue } from './paramCodec';
import type { InlineHints } from './nodeFieldHints';


function ParamOptions({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    const trigger = anchor.current?.parentElement?.querySelector('button');
    if (!trigger) return;
    const update = () => {
      const r = trigger.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 12;
      const height = Math.min(240, Math.max(below, r.top - 12));
      setPosition({ left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(160, r.width) - 8)), top: below >= Math.min(240, r.top - 12) ? r.bottom + 5 : Math.max(8, r.top - height - 5), width: Math.max(160, r.width), maxHeight: height });
    };
    update();
    const outside = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node) && !trigger.contains(e.target as Node)) onClose(); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); trigger.focus(); } };
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [onClose]);
  return <><span ref={anchor} />{position && createPortal(<div ref={menu} data-workspace-overlay="true" role="listbox" aria-label={title} className="nodrag nowheel nopan rounded-lg border border-border/90 bg-popover p-1 text-popover-foreground shadow-elevation-2" style={{ position: 'fixed', zIndex: 'var(--z-dropdown, 40)', ...position, overflowY: 'auto', overscrollBehavior: 'contain' }} onWheel={e => e.stopPropagation()}>{children}</div>, document.body)}</>;
}
/**
 * 节点内联参数编辑器 —— ComfyUI 风格。
 *
 * ## 交互模式（对齐 ComfyUI）
 *
 * ComfyUI 的节点就是「一列参数行」：每行左侧是参数名，右侧是控件，
 * 直接在节点里改，没有弹窗、没有侧栏、没有「打开编辑器」这一步。
 *
 * 这里照搬这个模式：
 * - 节点**选中时**在内容区显示参数行（未选中时保持原来的图标/预览画面）
 * - 每行：参数名 + 控件（枚举用下拉，数字用输入框，布尔用开关，其他用文本框）
 * - 底部有「添加参数」按钮
 *
 * ## 为什么不用浮层
 *
 * 之前把参数编辑做成节点外的浮层（`attachmentAbove`），结果：
 * - 要先把节点选中、浮层才出现 —— 多了一步
 * - 浮层会遮住画布，且节点本身还是看不清自己的参数
 *
 * ComfyUI 的做法是「参数就是节点本体的一部分」，一眼可见、就地编辑。
 *
 * ## 类型保持
 *
 * 数值参数编辑后必须是 number 而不是 string —— 执行器拿到 `"6"` 会崩。
 * 靠 `detectKind` / `parseValue` 按原值类型回转。
 */
interface NodeParamsInlineProps {
  /** 节点（只需要 id / type / title / params —— 用于展示与回调） */
  node: Pick<WorkflowNode, 'id' | 'type' | 'title' | 'params'>;
  /** 参数变更回调 */
  onChange: (next: Record<string, unknown>) => void;
  /** 节点专属字段提示（枚举下拉 + 说明） */
  hints?: InlineHints | null;
  /** 坐标系与底图的冲突提示 */
  crsWarning?: string | null;
}

/** 哪些参数是「结构性」的 —— 不在节点里显示（用户不需要改内部实现参数） */
const HIDDEN_KEYS = new Set([
  'width', 'height', 'id', 'type', 'title', 'position',
  'layers', 'content', 'src', 'template',
]);

/** 值的可编辑形态 */
type FieldKind = 'number' | 'boolean' | 'text';

/**
 * 交互控件统一带的 class —— `nodrag`。
 *
 * ## 为什么必须加
 *
 * React Flow 的节点拖拽走 d3-drag。它在 `mousedown` 时跑一遍 filter
 * （`hasSelector(target, '.nodrag', nodeRoot)`，从 target 往上找祖先），
 * 通过就往 window 上挂 `mousemove.drag` / `mouseup.drag`。
 *
 * 原生 `<select>` 弹出的下拉菜单是**独立的系统窗口**：松开鼠标时
 * `mouseup` 被 OS 弹窗吃掉，window 上的 `mouseup.drag` 永远不来 →
 * 手势一直挂着 → 之后移动鼠标超过 `nodeDragThreshold`（默认 1px）
 * 就立刻 `startDrag()`，节点跟着鼠标走。
 *
 * 浏览器还会在 mousedown 后启动文本选区 / 输入框拖拽选择，同样会跟
 * 节点拖拽抢手势。
 *
 * ## 为什么不用 onMouseDown stopPropagation
 *
 * 拦不住。d3-drag 的监听器挂在**节点根 div** 上，React 合成事件挂在
 * root container 上 —— 事件先到 d3，React 收到时拖拽已经开始了。
 * 只有 `nodrag` class 能让 d3 的 filter 一开始就返回 false。
 *
 * ## 为什么只加在控件上而不是容器上
 *
 * 参数区占了大半张卡片。容器整体禁拖的话，节点几乎就挪不动了 ——
 * 标签文字和空白处仍然应该能拖节点。
 */
const NODRAG = 'nodrag';

function kindOf(value: unknown): FieldKind {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return 'text';
}

function NodeParamsInlineImpl({
  node,
  onChange,
  hints,
  crsWarning,
}: NodeParamsInlineProps) {
  const [adding, setAdding] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [openEnum, setOpenEnum] = useState<string | null>(null);
  /** 说明全文是否展开 */
  const [showHint, setShowHint] = useState(false);

  const params = node.params ?? {};

  /** 提示表要求额外隐藏的键（存量数据里的旧字段） */
  const hiddenKeys = useMemo(
    () => new Set(hints?.hiddenKeys ?? []),
    [hints?.hiddenKeys],
  );

  /** 是否显示「添加参数」—— 默认允许，convert 这类固定参数节点关掉 */
  const allowAdd = hints?.allowAddParam !== false;

  /** 专有字段优先（枚举下拉），其余走通用编辑 */
  const hintByKey = useMemo(() => {
    const m = new Map<string, NonNullable<InlineHints['fields'][number]>>();
    for (const f of hints?.fields ?? []) m.set(f.key, f);
    return m;
  }, [hints]);

  /**
   * 要显示的参数行。
   *
   * 规则：
   * - 专有字段（带 options 的）**总是显示** —— 用户得能设置它，即使当前没值
   * - 其余参数：只在**有值**时显示 —— 避免一排空行占满节点
   * - 内部参数（HIDDEN_KEYS）不显示
   */
  const rows = useMemo(() => {
    const out: Array<{ key: string; value: unknown; hint?: InlineHints['fields'][number] }> = [];
    // 1) 专有字段（带枚举选项的）—— 总是显示
    for (const [key, hint] of hintByKey) {
      if (hint.options || hint.alwaysShow) {
        out.push({ key, value: params[key], hint });
      }
    }
    // 2) 其余已有参数 —— 只显示有值的
    for (const [key, value] of Object.entries(params)) {
      if (hintByKey.has(key)) continue;
      if (HIDDEN_KEYS.has(key)) continue;
      if (hiddenKeys.has(key)) continue;
      if (value === undefined || value === null || value === '') continue;
      out.push({ key, value });
    }
    // 3) 专有字段里没有枚举选项的（如 lonFields —— 自由文本）
    //    只有用户填了值才显示
    for (const [key, hint] of hintByKey) {
      if (hint.options || hint.alwaysShow) continue;
      if (hiddenKeys.has(key)) continue;
      const v = params[key];
      if (v === undefined || v === null || v === '') continue;
      out.push({ key, value: v, hint });
    }
    return out;
  }, [params, hintByKey, hiddenKeys]);

  /** 改一个参数 */
  const setValue = useCallback(
    (key: string, raw: string) => {
      const original = params[key];
      const kind = detectKind(original);
      const result = parseValue(raw, kind);
      if (!result.ok) {
        setErrorMsg(`「${key}」：${result.error}`);
        return;
      }
      setErrorMsg(null);
      onChange({ ...params, [key]: result.value });
    },
    [params, onChange],
  );

  /** 切布尔 */
  const toggleBool = useCallback(
    (key: string) => {
      onChange({ ...params, [key]: !params[key] });
    },
    [params, onChange],
  );

  /** 选枚举 */
  const setEnum = useCallback(
    (key: string, value: string) => {
      const next = { ...params };
      if (value === '') delete next[key];
      else next[key] = value;
      onChange(next);
    },
    [params, onChange],
  );

  /** 删除参数 */
  const removeKey = useCallback(
    (key: string) => {
      const next = { ...params };
      delete next[key];
      onChange(next);
    },
    [params, onChange],
  );

  /** 新增参数 */
  const commitAdd = useCallback(() => {
    const key = newKey.trim();
    if (!key) {
      setErrorMsg('请输入参数名');
      return;
    }
    if (key in params) {
      setErrorMsg(`「${key}」已存在`);
      return;
    }
    let value: unknown = newValue;
    const n = Number(newValue);
    if (newValue.trim() !== '' && Number.isFinite(n)) value = n;
    setErrorMsg(null);
    onChange({ ...params, [key]: value });
    setNewKey('');
    setNewValue('');
    setAdding(false);
  }, [newKey, newValue, params, onChange]);

  const visibleRows = showAll ? rows : rows.slice(0, 6);

  return (
    // nowheel 挂在容器上：参数列表自己要能滚，滚轮不该缩放画布。
    // nodrag 则**只挂在交互控件上**（见 NODRAG），不挂在容器上 ——
    // 参数区占了大半张卡片，容器整体禁拖的话节点就几乎挪不动了。
    // 标签文字和空白处仍然可以拖节点。
    <div
      className="w-full flex flex-col overflow-hidden nowheel"
      data-testid="node-params-inline"
    >
      {/* 说明 —— 默认只显示一行小字，点击展开全文（ComfyUI 的 tooltip 风格） */}
      {hints?.summary && (
        <button
          type="button"
          onClick={() => setShowHint((v) => !v)}
          className={`${NODRAG} text-[10px] text-muted-foreground leading-snug pb-1 shrink-0 text-left hover:text-foreground transition-colors truncate w-full`}
          data-testid="node-params-hint"
          title={hints.summary}
        >
          {hints.summary}
        </button>
      )}
      {showHint && hints?.summary && (
        <p className="text-[10px] text-muted-foreground leading-snug pb-1 shrink-0">
          {hints.summary}
        </p>
      )}

      {crsWarning && (
        <p
          className="text-[10px] text-warning leading-snug pb-1 shrink-0 line-clamp-2"
          data-testid="node-crs-warning"
          title={crsWarning}
        >
          {crsWarning}
        </p>
      )}

      <div className="overflow-y-auto space-y-0.5 min-h-0 max-h-full">
        {visibleRows.map((row) => {
          const { key, value, hint } = row;

          // 枚举 → 下拉
          if (hint?.options) {
            return (
              <div
                key={key}
                className="flex items-center gap-1 group"
                data-testid={`node-param-row-${key}`}
              >
                <label
                  className="text-[10px] text-muted-foreground shrink-0 w-[42%] truncate"
                  title={hint.description}
                >
                  {hint.title}
                </label>
                <div className={`${NODRAG} relative flex-1 min-w-0`}>
                  {/* 保留原生 select 作为表单/无障碍回退；视觉交互使用自绘菜单，避免系统 option 风格失控。 */}
                  <select
                    value={value === undefined || value === null ? '' : String(value)}
                    onChange={(e) => setEnum(key, e.target.value)}
                    className={`${NODRAG} sr-only`}
                    data-testid={`node-param-${key}`}
                    aria-label={hint.title}
                    tabIndex={-1}
                  >
                    <option value="">（未设置）</option>
                    {hint.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <button
                    type="button"
                    className={`${NODRAG} flex h-6 w-full items-center justify-between gap-1 rounded-md border border-border/80 bg-background/80 px-2 text-left text-[10px] text-foreground transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60`}
                    aria-haspopup="listbox"
                    aria-expanded={openEnum === key}
                    aria-label={hint.title}
                    onClick={() => setOpenEnum((current) => current === key ? null : key)}
                  >
                    <span className="min-w-0 truncate">
                      {hint.options.find((o) => o.value === String(value ?? ''))?.label ?? '（未设置）'}
                    </span>
                    {openEnum === key ? <ChevronUp className="h-3 w-3 shrink-0 text-muted-foreground" /> : <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />}
                  </button>
                  {openEnum === key && (
                    <ParamOptions title={hint.title} onClose={() => setOpenEnum(null)}>
                      <button type="button" role="option" aria-selected={!value} className={`${NODRAG} flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[10px] text-muted-foreground hover:bg-secondary hover:text-foreground`} onClick={() => { setEnum(key, ''); setOpenEnum(null); }}>
                        <span className="w-3">{!value && <Check className="h-3 w-3" />}</span>（未设置）
                      </button>
                      {hint.options.map((o) => {
                        const selected = String(value ?? '') === o.value;
                        return <button key={o.value} type="button" role="option" aria-selected={selected} className={`${NODRAG} flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[10px] text-foreground hover:bg-secondary`} onClick={() => { setEnum(key, o.value); setOpenEnum(null); }}>
                          <span className="w-3 text-primary">{selected && <Check className="h-3 w-3" />}</span>{o.label}
                        </button>;
                      })}
                    </ParamOptions>
                  )}
                </div>
              </div>
            );
          }

          // 布尔 → 开关
          if (kindOf(value) === 'boolean') {
            return (
              <div
                key={key}
                className="flex items-center gap-1 group"
                data-testid={`node-param-row-${key}`}
              >
                <label className="text-[10px] text-muted-foreground flex-1 truncate" title={key}>
                  {hint?.title ?? key}
                </label>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(value)}
                  aria-label={key}
                  onClick={() => toggleBool(key)}
                  className={`${NODRAG} relative w-7 h-3.5 rounded-full transition-colors shrink-0 ${
                    value ? 'bg-primary' : 'bg-muted-foreground/30'
                  }`}
                  data-testid={`node-param-${key}`}
                >
                  <span
                    className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-white transition-transform ${
                      value ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            );
          }

          // 数字 → 输入框
          if (kindOf(value) === 'number') {
            return (
              <div
                key={key}
                className="flex items-center gap-1 group"
                data-testid={`node-param-row-${key}`}
              >
                <label className="text-[10px] text-muted-foreground shrink-0 w-[42%] truncate" title={key}>
                  {hint?.title ?? key}
                </label>
                <input
                  type="number"
                  defaultValue={String(value)}
                  onBlur={(e) => {
                    if (e.target.value !== String(value)) setValue(key, e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                  className={`${NODRAG} flex-1 min-w-0 rounded border border-border bg-background px-1 py-0.5 text-[10px] outline-none focus:border-primary`}
                  data-testid={`node-param-${key}`}
                  aria-label={key}
                />
                <button
                  type="button"
                  onClick={() => removeKey(key)}
                  className={`${NODRAG} opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-red-500 shrink-0`}
                  aria-label={`删除 ${key}`}
                >
                  <Trash2 className="w-2.5 h-2.5" />
                </button>
              </div>
            );
          }

          // 文本 → 输入框
          return (
            <div
              key={key}
              className="flex items-center gap-1 group"
              data-testid={`node-param-row-${key}`}
            >
              <label className="text-[10px] text-muted-foreground shrink-0 w-[42%] truncate" title={key}>
                {hint?.title ?? key}
              </label>
              <input
                type="text"
                defaultValue={formatValue(value)}
                onBlur={(e) => {
                  if (e.target.value !== formatValue(value)) setValue(key, e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                className={`${NODRAG} flex-1 min-w-0 rounded border border-border bg-background px-1 py-0.5 text-[10px] outline-none focus:border-primary`}
                data-testid={`node-param-${key}`}
                aria-label={key}
              />
              <button
                type="button"
                onClick={() => removeKey(key)}
                className={`${NODRAG} opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-red-500 shrink-0`}
                aria-label={`删除 ${key}`}
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            </div>
          );
        })}

        {rows.length === 0 && (
          <p className="text-[10px] text-muted-foreground italic">暂无参数</p>
        )}

        {rows.length > 6 && !showAll && (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className={`${NODRAG} text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-0.5`}
            data-testid="node-params-expand"
          >
            <ChevronDown className="w-2.5 h-2.5" />
            还有 {rows.length - 6} 项
          </button>
        )}
        {showAll && rows.length > 6 && (
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className={`${NODRAG} text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-0.5`}
            data-testid="node-params-collapse"
          >
            <ChevronRight className="w-2.5 h-2.5" />
            收起
          </button>
        )}
      </div>

      {errorMsg && (
        <p className="text-[10px] text-destructive shrink-0" data-testid="node-param-error">
          {errorMsg}
        </p>
      )}

      {/* 添加参数 —— hints.allowAddParam === false 时整个区块不渲染
          （convert 节点只有两个坐标系参数，不需要这个入口） */}
      {allowAdd && (
        adding ? (
          <div className="flex items-center gap-1 pt-1 shrink-0" data-testid="node-param-add-form">
            <input
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              placeholder="参数名"
              autoFocus
              className={`${NODRAG} w-[42%] min-w-0 rounded border border-border bg-background px-1 py-0.5 text-[10px] outline-none focus:border-primary font-mono`}
              data-testid="node-param-new-key"
              aria-label="新参数名"
            />
            <input
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              placeholder="值"
              className={`${NODRAG} flex-1 min-w-0 rounded border border-border bg-background px-1 py-0.5 text-[10px] outline-none focus:border-primary`}
              data-testid="node-param-new-value"
              aria-label="新参数值"
            />
            <button
              type="button"
              onClick={commitAdd}
              className={`${NODRAG} px-1.5 py-0.5 rounded bg-primary text-primary-foreground text-[10px] hover:bg-primary-hover shrink-0`}
            >
              添加
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className={`${NODRAG} text-muted-foreground hover:text-foreground shrink-0`}
              aria-label="取消添加"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className={`${NODRAG} flex items-center gap-0.5 text-[10px] text-muted-foreground hover:text-foreground pt-1 shrink-0`}
            data-testid="node-param-add"
          >
            <Plus className="w-2.5 h-2.5" />
            添加参数
          </button>
        )
      )}
    </div>
  );
}

export default memo(NodeParamsInlineImpl);
