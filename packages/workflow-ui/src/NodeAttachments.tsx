import { useEffect, useRef, useState, memo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useStoreApi } from '@xyflow/react';
import { Send, ChevronDown, ChevronRight, X, Settings, Square, MessageSquare } from 'lucide-react';
import type { NodeChatMessage } from './WorkflowCanvas';
import AssetPicker from './AssetPicker';
import type { Asset } from './asset-types';
import { uiAssetStore as assetDb } from '@tongqu/asset-core';
import {
  llm,
  getProviderConfigs,
  getProviderApiKey,
  setProviderApiKey,
  setProviderKeyTtl,
  getProviderKeyStatus,
  type ProviderDefinition,
  type ActiveModel,
  type ModelCapability,
  getNodeCapabilities,
  createActiveModelSelection,
} from '@tongqu/ai-core';

/* 临时 mock — 后续由外部注入 */
const SEED_MOCK_ASSETS: Asset[] = [
  { id: 'pa-1', name: '深圳北站路网.png', type: 'image', size: 1_842_000, thumbnailUrl: 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?w=200&h=125&fit=crop', url: '', createdAt: new Date(), tags: ['路网'] },
  { id: 'pa-2', name: '车流视频.mp4', type: 'video', size: 48_200_000, thumbnailUrl: 'https://images.unsplash.com/photo-1494515843206-f3117d3f51b7?w=200&h=125&fit=crop', url: '', createdAt: new Date(), tags: ['车流'] },
  { id: 'pa-3', name: '交通量统计.xlsx', type: 'dataset', size: 856_000, url: '', createdAt: new Date(), tags: ['统计'] },
  { id: 'pa-4', name: '可行性报告.pdf', type: 'document', size: 3_240_000, url: '', createdAt: new Date(), tags: ['报告'] },
  { id: 'pa-5', name: '东莞大道断面.jpg', type: 'image', size: 2_180_000, thumbnailUrl: 'https://images.unsplash.com/photo-1518709268805-4e9042af2176?w=200&h=125&fit=crop', url: '', createdAt: new Date(), tags: ['断面'] },
  { id: 'pa-6', name: '信号配时.png', type: 'image', size: 920_000, thumbnailUrl: 'https://images.unsplash.com/photo-1486325212027-8081e485255e?w=200&h=125&fit=crop', url: '', createdAt: new Date(), tags: ['信号'] },
];

/** 首次启动 seed 示例资产。 */
async function seedIfEmpty(): Promise<void> {
  try {
    const existing = await assetDb.listAll();
    if (existing.length > 0) return;
    for (const m of SEED_MOCK_ASSETS) {
      await assetDb.put({
        id: m.id,
        name: m.name,
        type: m.type,
        size: m.size,
        url: m.url,
        thumbnailUrl: m.thumbnailUrl,
        createdAt: m.createdAt,
        tags: m.tags,
      });
    }
  } catch (e) {
    console.warn('[NodeAttachments] seed 失败：', e);
  }
}

export interface NodeAttachmentProps {
  nodeId: string;
}

export interface NodeAttachmentsProps {
  activeNodeId: string | null;
  portalRoot: HTMLElement | null;
  portalVisible?: boolean;
  dragging?: boolean;
  children?: React.ReactNode;
  childrenAbove?: React.ReactNode;
  className?: string;
}

/**
 * 节点吸附系统 — 用 portal 渲染到 body，屏幕坐标定位，不受画布 transform 影响。
 * 每帧读取节点屏幕位置，输入框大小恒定（不缩放），位置跟随节点下方居中。
 */
export default function NodeAttachments({
  activeNodeId,
  portalRoot,
  portalVisible = true,
  dragging,
  children,
  childrenAbove,
  className = '',
}: NodeAttachmentsProps) {
  const storeApi = useStoreApi();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [abovePos, setAbovePos] = useState<{ x: number; y: number } | null>(null);
  const [visible, setVisible] = useState(false);

  // 上一次已提交的坐标 —— 用 ref 记住，位置没变就不 setState（避免每帧重渲染 portal 子树）
  const lastBelow = useRef<{ x: number; y: number } | null>(null);
  const lastAbove = useRef<{ x: number; y: number } | null>(null);
  const visibleRef = useRef(false);

  // childrenAbove 每次渲染都是新引用，用布尔做 effect 依赖才能保持稳定
  const hasAbove = !!childrenAbove;

  // 事件驱动的定位：只在 viewport transform / 节点位置 / 尺寸真的变化时才测量，
  // 且 below / above 共用同一次 getBoundingClientRect（原来是两个永不停止的 rAF 循环，
  // 每帧各做一次强制同步布局 + 一次无条件 setState）。
  useEffect(() => {
    if (!activeNodeId) {
      setVisible(false);
      visibleRef.current = false;
      setPos(null);
      setAbovePos(null);
      lastBelow.current = null;
      lastAbove.current = null;
      return;
    }

    let raf = 0;
    let retry = 0;
    const MAX_RETRY = 60;

    /** 只读一次布局 —— below / above 共用同一个 rect */
    const measure = (el: Element) => {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;

      // 下方：位置真的变了（0.5px 容差）才 setState
      const below = { x: cx, y: rect.bottom + 24 };
      const lb = lastBelow.current;
      if (!lb || Math.abs(lb.x - below.x) > 0.5 || Math.abs(lb.y - below.y) > 0.5) {
        lastBelow.current = below;
        setPos(below);
      }

      // 上方：只有传了 childrenAbove 才需要算
      if (hasAbove) {
        const above = { x: cx, y: rect.top - 12 };
        const la = lastAbove.current;
        if (!la || Math.abs(la.x - above.x) > 0.5 || Math.abs(la.y - above.y) > 0.5) {
          lastAbove.current = above;
          setAbovePos(above);
        }
      }

      if (!visibleRef.current) {
        visibleRef.current = true;
        setVisible(true);
      }
    };

    /** rAF 节流 —— 同一帧内多次 store 变化只测量一次 */
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const el = portalRoot?.querySelector(`[data-id="${activeNodeId}"]`);
        if (!el) {
          // 节点 DOM 尚未挂载 / 已被移除 —— 短时自恢复轮询（上限 60 帧），
          // 之后交还给事件驱动，避免永久空转
          if (retry++ < MAX_RETRY) schedule();
          return;
        }
        retry = 0;
        measure(el);
      });
    };

    // 事件驱动：viewport transform / 节点位置 / 节点尺寸变化都会触发
    const unsubscribe = storeApi.subscribe(schedule);

    // 布局变化兜底：窗口尺寸 + 画布容器尺寸（store 不会变但屏幕坐标会变）
    window.addEventListener('resize', schedule);
    const pane = portalRoot?.querySelector('.react-flow__pane');
    const ro = pane ? new ResizeObserver(schedule) : null;
    if (pane && ro) ro.observe(pane);

    // 首帧用 rAF（不是同步调用）—— 给节点 DOM 一帧时间挂载，时序与原实现一致
    schedule();

    return () => {
      unsubscribe();
      window.removeEventListener('resize', schedule);
      ro?.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [activeNodeId, portalRoot, storeApi, hasAbove]);

  if (!activeNodeId || !pos || !portalRoot) return null;

  return (
    <>
      {childrenAbove && abovePos && createPortal(
        <div
          className="workspace-keepalive-portal workspace-keepalive-portal--above"
          data-workspace-overlay="true"
          style={{
            position: 'fixed',
            left: abovePos.x,
            top: abovePos.y,
            transform: 'translate(-50%, -100%)',
            zIndex: 'var(--z-floating, 30)',
            pointerEvents: !portalVisible || dragging ? 'none' : 'auto',
            display: dragging ? 'none' : undefined,
            visibility: visible && portalVisible ? 'visible' : 'hidden',
          }}
        >
          <AttachmentContent key={`${activeNodeId}-above`}>{childrenAbove}</AttachmentContent>
        </div>,
        document.body,
      )}
      {createPortal(
        <div
          ref={wrapperRef}
          className={`workspace-keepalive-portal ${className ?? ''}`}
          data-workspace-overlay="true"
          style={{
            position: 'fixed',
            left: pos.x,
            top: pos.y,
            transform: 'translate(-50%, 0)',
            zIndex: 'var(--z-floating, 30)',
            pointerEvents: !portalVisible || dragging ? 'none' : 'auto',
            display: dragging ? 'none' : undefined,
            visibility: visible && portalVisible ? 'visible' : 'hidden',
          }}
        >
          <AttachmentContent key={activeNodeId}>{children}</AttachmentContent>
        </div>,
        document.body,
      )}
    </>
  );
}

/** 记忆化的附件内容 — 只在 activeNodeId 变化时重挂载 */
const AttachmentContent = memo(function AttachmentContent({ children }: { children: React.ReactNode }) {
  return (
    <div className="node-attachment-anim node-attachment-visible pointer-events-auto">
      {children}
    </div>
  );
});

/* ===== API Key 会话时长选项 ===== */
const TTL_OPTIONS = [
  { label: '半小时', value: 0.5 },
  { label: '2小时', value: 2 },
  { label: '12小时', value: 12 },
  { label: '1天', value: 24 },
  { label: '7天', value: 24 * 7 },
  { label: '30天', value: 24 * 30 },
  { label: '从不', value: 0 },
];

/* ===== API Key 设置弹框 ===== */

interface ApiKeyModalProps {
  provider: ProviderDefinition;
  onClose: () => void;
  onSaved: () => void;
}

function ApiKeyModal({ provider, onClose, onSaved }: ApiKeyModalProps) {
  const [key, setKey] = useState(getProviderApiKey(provider.id));
  const [ttl, setTtl] = useState(2); // 默认 2 小时
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSave = () => {
    setProviderApiKey(provider.id, key);
    setProviderKeyTtl(provider.id, ttl);
    onSaved();
  };

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40" />
      <div
        className="relative w-96 rounded-xl bg-card border border-border shadow-elevation-3 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-sm font-medium text-foreground mb-3">
          设置API密钥：{provider.name}
        </h3>

        <p className="text-xs text-muted-foreground mb-4">
          您的密钥将被加密并存储在本地
        </p>

        {/* 会话时长 */}
        <div className="mb-4">
          <label className="text-xs text-muted-foreground mb-2 block">密钥有效期</label>
          <div className="workflow-node-chat__assets flex flex-wrap items-center gap-1.5">
            {TTL_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setTtl(opt.value)}
                className={`px-2.5 py-1 rounded text-xs transition-colors ${
                  ttl === opt.value
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary text-muted-foreground hover:bg-secondary/80'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* API Key 输入 */}
        <div className="mb-4">
          <label className="text-xs text-muted-foreground mb-1.5 block">{provider.name} API Key</label>
          <input
            ref={inputRef}
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="sk-..."
            className="w-full px-3 py-2 rounded-lg bg-secondary text-sm text-foreground border border-border outline-none focus:border-primary transition-colors"
          />
        </div>

        {/* 操作按钮 */}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-xs text-muted-foreground hover:bg-secondary transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-3 py-1.5 rounded-lg text-xs bg-primary text-primary-foreground hover:bg-primary-hover transition-colors"
          >
            保存
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ===== ModelPickerDropdown（portal 渲染到 body，左右两栏布局） ===== */

interface ModelPickerDropdownProps {
  open: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  activeModel: ActiveModel;
  nodeCaps: ModelCapability[];
  selectedProvider: ProviderDefinition | null;
  onSelectProvider: (p: ProviderDefinition | null) => void;
  onSelectModel: (providerId: string, modelId: string) => void;
  onClose: () => void;
  onOpenApiKey: (p: ProviderDefinition) => void;
}

function ModelPickerDropdown({
  open,
  triggerRef,
  activeModel,
  nodeCaps,
  selectedProvider,
  onSelectProvider,
  onSelectModel,
  onClose,
  onOpenApiKey,
}: ModelPickerDropdownProps) {
  const [screenPos, setScreenPos] = useState<{ x: number; y: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [hoveredProvider, setHoveredProvider] = useState<ProviderDefinition | null>(null);

  // 跟踪 trigger 按钮的屏幕位置
  useEffect(() => {
    if (!open) return;
    let running = true;
    let raf = 0;

    const tick = () => {
      if (!running) return;
      const btn = triggerRef.current;
      if (btn) {
        const rect = btn.getBoundingClientRect();
        setScreenPos({ x: rect.left, y: rect.bottom + 4 });
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
    };
  }, [open, triggerRef]);

  // 点击外部关闭
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const raf = requestAnimationFrame(() => {
      document.addEventListener('mousedown', onDown);
    });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, onClose]);

  if (!open || !screenPos) return null;

  const colW = 220;
  // 显示悬停的供应商或选中的供应商
  const displayProvider = selectedProvider?.id === 'relay' ? selectedProvider : hoveredProvider ?? selectedProvider;
  const totalW = displayProvider && displayProvider.id !== 'relay' ? colW * 2 + 1 : colW;
  let left = screenPos.x;
  let top = screenPos.y;
  // 边界：右边界
  if (left + totalW > window.innerWidth - 8) left = window.innerWidth - totalW - 8;
  if (left < 8) left = 8;
  // 节点助手在工作台底部时，面板应向上展开，不能把供应商入口推到视口外。
  const maxPanelHeight = Math.min(320, window.innerHeight - 16);
  if (top + maxPanelHeight > window.innerHeight - 8) {
    top = Math.max(8, screenPos.y - maxPanelHeight - 4);
  }

  return createPortal(
    <div
      ref={panelRef}
      className="workflow-model-picker fixed rounded-xl bg-card border border-border shadow-elevation-3 overflow-hidden"
      style={{ left, top, width: Math.min(totalW, window.innerWidth - 16), zIndex: 'var(--z-dropdown, 40)' }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex">
        {/* 左栏：供应商列表 */}
        <div className="w-[220px] border-r border-border">
          <div className="max-h-80 overflow-y-auto">
            {getProviderConfigs().map((p) => {
              const keyStatus = getProviderKeyStatus(p.id);
              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-2 px-3 py-2 text-xs cursor-pointer transition-colors ${
                    (hoveredProvider?.id === p.id || selectedProvider?.id === p.id || activeModel.providerId === p.id) ? 'bg-primary/10 text-foreground' : 'hover:bg-secondary text-muted-foreground'
                  }`}
                  onClick={() => onSelectProvider(p)}
                  onMouseEnter={() => setHoveredProvider(p)}
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeModel.providerId === p.id ? 'bg-primary' : 'bg-border'}`} />
                  <span className="flex-1 truncate">{p.name}</span>
                  {/* 设置 icon - 所有供应商都显示 */}
                  <div
                    className="shrink-0 flex items-center gap-0.5 px-1 py-0.5 rounded hover:bg-muted-foreground/20 transition-all overflow-hidden group"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenApiKey(p);
                    }}
                    title={keyStatus.hasKey ? '修改API密钥' : '设置API密钥'}
                  >
                    <Settings className="w-3 h-3 shrink-0" />
                    <span className="max-w-0 group-hover:max-w-[100px] transition-all duration-200 whitespace-nowrap overflow-hidden text-[10px]">
                      {keyStatus.hasKey ? '修改API密钥' : '设置API密钥'}
                    </span>
                  </div>
                  <span className="text-[10px] text-muted-foreground/50 shrink-0">{p.models.length}</span>
                  <ChevronRight className="w-3 h-3 text-muted-foreground/50 shrink-0" />
                </div>
              );
            })}
            {/* 中转站入口 */}
            <div className="border-t border-border">
              <div
                className="flex items-center gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-secondary text-muted-foreground"
                onClick={() => onSelectProvider({ id: 'relay', name: '中转站', type: 'openai-compatible', baseUrl: '', models: [] })}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-border" />
                <span className="flex-1">中转站（自定义）</span>
                <ChevronRight className="w-3 h-3 text-muted-foreground/50" />
              </div>
            </div>
          </div>
        </div>

        {/* 右栏：模型列表（悬停或选中供应商时显示） */}
        {displayProvider && displayProvider.id !== 'relay' && (
          <div className="w-[220px]">
            <div className="max-h-80 overflow-y-auto">
              <div
                className="flex items-center gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-secondary border-b border-border"
                onClick={() => { onSelectProvider(null); setHoveredProvider(null); }}
              >
                <ChevronDown className="w-3 h-3 rotate-90 text-muted-foreground" />
                <span className="text-muted-foreground">返回</span>
              </div>
              {displayProvider.models
                .filter((m) => nodeCaps.every((c) => m.capabilities.includes(c)))
                .map((m) => (
                  <div
                    key={m.id}
                    className={`flex items-center gap-2 px-3 py-2 text-xs cursor-pointer transition-colors ${
                      activeModel.modelId === m.id && activeModel.providerId === displayProvider.id
                        ? 'bg-primary/10 text-foreground'
                        : 'hover:bg-secondary text-muted-foreground'
                    }`}
                    onClick={() => onSelectModel(displayProvider.id, m.id)}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeModel.modelId === m.id ? 'bg-primary' : 'bg-border'}`} />
                    <span className="flex-1 truncate">{m.name}</span>
                    <div className="flex gap-0.5 shrink-0">
                      {m.capabilities.includes('image') && <span className="text-[9px] px-1 rounded bg-secondary">图</span>}
                      {m.capabilities.includes('video') && <span className="text-[9px] px-1 rounded bg-secondary">视</span>}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* 右栏：中转站列表 */}
        {displayProvider && displayProvider.id === 'relay' && (
          <div className="w-[220px]">
            <div className="max-h-80 overflow-y-auto">
              <div
                className="flex items-center gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-secondary text-muted-foreground border-b border-border"
                onClick={() => onSelectProvider(null)}
              >
                <ChevronDown className="w-3 h-3 rotate-90" />
                返回
              </div>
              {llm.relays.length === 0 ? (
                <div className="px-3 py-4 text-xs text-muted-foreground/50 text-center">
                  暂无中转站，请在设置中添加
                </div>
              ) : (
                llm.relays.map((r) => (
                  <section key={r.id} className="border-b border-border last:border-b-0" aria-label={r.name}>
                    <div className="px-3 py-2 text-[11px] font-medium text-muted-foreground truncate" title={r.name}>{r.name}</div>
                    {r.models.length === 0 ? (
                      <div className="px-3 pb-2 text-[10px] text-muted-foreground">请先在设置中添加模型</div>
                    ) : r.models.map((model) => {
                      const selected = activeModel.relayId === r.id && activeModel.modelId === model;
                      return <button
                        key={model}
                        type="button"
                        className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors ${selected ? 'bg-primary/10 text-foreground' : 'hover:bg-secondary text-muted-foreground'}`}
                        aria-pressed={selected}
                        onClick={() => onSelectModel(r.id, model)}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${selected ? 'bg-primary' : 'bg-border'}`} />
                        <span className="flex-1 truncate">{model}</span>
                      </button>;
                    })}
                  </section>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/* ===== 文本节点内置提示词模板（一键填充输入框） ===== */

const TEXT_NODE_PRESETS: { label: string; text: string }[] = [
  { label: '生成提示词', text: '请为以上内容生成一段简洁、可直接用于 AI 图片生成的提示词，只输出提示词本身。' },
  { label: '润色', text: '请润色以上内容，使其表达更专业、精炼、自然，直接输出润色后的结果。' },
  { label: '中译英', text: '请将以上内容翻译成地道英文，直接输出译文。' },
  { label: '要点总结', text: '请提取以上内容的要点，用列表直接输出。' },
];

/* ===== AIChatPanel ===== */

export interface AIChatPanelProps {
  /** 节点初始内容（首次加载到本地草稿） */
  content: string;
  messages: NodeChatMessage[];
  draft?: string;
  onDraftChange?: (text: string) => void;
  pending: boolean;
  /** 最近一次请求错误，仅显示为输入区的内联提示。 */
  error?: string;
  onSend: (text: string) => void;
  onAbort?: () => void;
  placeholder?: string;
  nodeType?: string;
  /** 上游传入的图片（连接的其他图片节点） */
  inputImage?: string;
}

export function AIChatPanel({
  content,
  draft: savedDraft,
  onDraftChange,
  messages,
  pending,
  error,
  onSend,
  onAbort,
  placeholder,
  nodeType = 'text',
  inputImage,
}: AIChatPanelProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [showAssetPicker, setShowAssetPicker] = useState(false);
  const [attachments, setAttachments] = useState<Asset[]>([]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // 本地草稿 — 不直接绑定节点内容，发送后清空
  const [localDraft, setLocalDraft] = useState(() => content);
  const draft = savedDraft ?? localDraft;
  const setDraft = (text: string) => { setLocalDraft(text); onDraftChange?.(text); };

  // AssetPicker 资产列表 — 从 uiAssetStore 异步加载
  const [pickerAssets, setPickerAssets] = useState<Asset[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const loadPickerAssets = useCallback(async () => {
    setPickerLoading(true);
    try {
      await seedIfEmpty();
      const list = await assetDb.listAll();
      setPickerAssets(list);
    } catch (e) {
      console.warn('[AIChatPanel] 加载资产失败：', e);
      setPickerAssets([]);
    } finally {
      setPickerLoading(false);
    }
  }, []);
  // AssetPicker 打开时刷新一次
  useEffect(() => {
    if (showAssetPicker) void loadPickerAssets();
  }, [showAssetPicker, loadPickerAssets]);

  const activeModel = llm.getActiveModel();
  const isTextNode = nodeType === 'text' || nodeType === 'text-gen';
  const nodeCaps = getNodeCapabilities(nodeType);
  const [selectedProviderInline, setSelectedProviderInline] = useState<ProviderDefinition | null>(null);
  const [apiKeyProvider, setApiKeyProvider] = useState<ProviderDefinition | null>(null);

  // 获取当前选中模型的供应商密钥状态
  const currentProvider = getProviderConfigs().find((p) => p.id === activeModel.providerId);
  const currentKeyStatus = currentProvider ? getProviderKeyStatus(currentProvider.id) : null;
  const isRelay = !!activeModel.relayId;
  // 输入框是否可用：中转站或有有效 key
  const canInput = isRelay || (!!currentKeyStatus && currentKeyStatus.hasKey && !currentKeyStatus.expired);

  // 输入框 placeholder
  const getInputPlaceholder = () => {
    if (placeholder) return placeholder;
    if (isRelay) return '输入提示词...';
    if (!currentKeyStatus) return '输入提示词...';
    if (!currentKeyStatus.hasKey) return `请先设置 ${currentProvider?.name ?? ''} API Key`;
    if (currentKeyStatus.expired) return `${currentProvider?.name ?? ''} API Key 已过期，请重新设置`;
    return '输入提示词...';
  };

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'auto' });
  }, [messages.length, pending]);

  const handleTogglePicker = () => {
    setShowModelPicker(s => !s);
  };

  const handleClosePicker = useCallback(() => {
    setShowModelPicker(false);
    setSelectedProviderInline(null);
  }, []);

  const handleSelectModel = (providerId: string, modelId: string) => {
    llm.setActiveModel(createActiveModelSelection(providerId, modelId, llm.relays));
    setShowModelPicker(false);
    setSelectedProviderInline(null);
  };

  const handleSelectAsset = (asset: Asset) => {
    setAttachments((prev) => (prev.find((a) => a.id === asset.id) ? prev : [...prev, asset]));
    setShowAssetPicker(false);
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id === id));
  };

  // 发送草稿 — 发送后保留输入内容，方便微调后再次发送
  const handleSend = () => {
    if (!draft.trim()) return;
    onSend(draft);
  };

  return (
    <div className={`workflow-node-chat ${error ? 'workflow-node-chat--error' : ''}`}>
      <div className="workflow-node-chat__label"><MessageSquare size={14} className="text-muted-foreground" aria-hidden />节点助手<span className="ml-auto text-micro font-normal text-muted-foreground">{pending ? '正在生成…' : '基于当前节点与上游内容'}</span></div>
      {/* 输入区；不裁剪向上弹出的资产选择器。 */}
      <div className="relative">
        {/* 引用素材区 — pending 时禁用 */}
        <div className={`px-3 pt-2 ${pending ? 'opacity-40 pointer-events-none' : ''}`}>
          <div className="flex flex-wrap gap-1.5">
            {inputImage && (
              <div className="relative w-12 h-12 rounded-lg border border-primary/40 overflow-hidden" title="上游输入图片">
                <img src={inputImage} alt="上游输入" className="h-full w-full object-cover" />
              </div>
            )}
            {attachments.map((a) => (
              <div key={a.id} className="relative w-12 h-12 rounded-lg border border-border overflow-hidden group" title={a.name}>
                {a.thumbnailUrl ? (
                  <img src={a.thumbnailUrl} alt={a.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="h-full w-full bg-secondary flex items-center justify-center text-[9px] text-muted-foreground truncate px-1">
                    {a.name.replace(/^.*\./, '').toUpperCase()}
                  </div>
                )}
                {!pending && (
                  <button
                    type="button"
                    onClick={() => handleRemoveAttachment(a.id)}
                    aria-label={`移除素材 ${a.name}`}
                    className="absolute inset-0 flex items-center justify-center bg-background/70 text-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
            {/* 新增按钮 */}
            {!pending && (
              <button
                type="button"
                onClick={() => setShowAssetPicker(true)}
                className="workflow-node-chat__add ui-button ui-button--secondary"
                title="添加素材" aria-label="添加素材" aria-expanded={showAssetPicker}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg><span>添加素材</span>
              </button>
            )}
          </div>
        </div>

        {showAssetPicker && !pending && (
          <AssetPicker
            assets={pickerAssets}
            loading={pickerLoading}
            onSelect={handleSelectAsset}
            onClose={() => setShowAssetPicker(false)}
          />
        )}

        {/* textarea — pending 时禁用 */}
        <div className="px-3 py-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={pending ? 'AI 正在回复...' : getInputPlaceholder()}
            disabled={!canInput || pending}
            rows={3}
            aria-label="节点助手指令"
            aria-invalid={!!error}
            className={`w-full rounded-lg border px-2 py-1.5 text-sm bg-transparent outline-none resize-none leading-relaxed ${
              error ? 'border-destructive/70 bg-destructive/5' : 'border-transparent'
            } ${
              canInput && !pending
                ? 'text-foreground placeholder:text-muted-foreground'
                : 'text-muted-foreground cursor-not-allowed placeholder:text-muted-foreground'
            }`}
          />
        </div>

        {error && (
          <div className="workflow-node-chat__error" role="alert" aria-live="polite">
            <span className="workflow-node-chat__error-dot" aria-hidden="true" />
            <span className="workflow-node-chat__error-text">{error}</span>
          </div>
        )}

        {/* 文本节点内置提示词模板 — 一键填充 */}
        {isTextNode && !pending && (
          <div className="flex flex-wrap gap-1 px-3 pb-1.5">
            {TEXT_NODE_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setDraft(p.text)}
                title={p.text}
                className="px-2 py-0.5 rounded-md text-[10px] text-muted-foreground bg-secondary/60 border border-border/60 hover:text-foreground hover:border-primary/40 transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        )}

        {/* footer：模型选择 + 发送/停止 */}
        <div className="flex items-center justify-between px-3 pb-2">
          <button
            ref={triggerRef}
            type="button"
            onClick={handleTogglePicker}
            aria-label="选择节点助手模型" aria-expanded={showModelPicker}
            className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors ${
              pending ? 'text-muted-foreground/40 cursor-not-allowed' : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
            }`}
            disabled={pending}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
            <span>{llm.getCurrentModelLabel()}</span>
            <ChevronDown className="w-3 h-3" />
          </button>

          {pending ? (
            <button
              type="button"
              onClick={() => onAbort?.()}
              className="shrink-0 w-8 h-8 flex items-center justify-center bg-destructive text-destructive-foreground rounded-lg hover:bg-destructive/90 transition-colors"
              title="停止生成" aria-label="停止生成"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSend}
              aria-label="发送节点指令"
              disabled={!canInput || !draft.trim()}
              className="shrink-0 w-8 h-8 flex items-center justify-center bg-primary text-primary-foreground rounded-lg hover:bg-primary-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 模型选择下拉 — portal 渲染到 body */}
      <ModelPickerDropdown
        open={showModelPicker}
        triggerRef={triggerRef}
        activeModel={activeModel}
        nodeCaps={nodeCaps}
        selectedProvider={selectedProviderInline}
        onSelectProvider={setSelectedProviderInline}
        onSelectModel={handleSelectModel}
        onClose={handleClosePicker}
        onOpenApiKey={setApiKeyProvider}
      />

      {/* API Key 设置弹框 — 在 dropdown 外，避免被点击外部关闭 */}
      {apiKeyProvider && (
        <ApiKeyModal
          provider={apiKeyProvider}
          onClose={() => setApiKeyProvider(null)}
          onSaved={() => setApiKeyProvider(null)}
        />
      )}
    </div>
  );
}
