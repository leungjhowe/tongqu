import { createPortal } from "react-dom";
import TemplatesPage from "@/pages/TemplatesPage";
import { useState, useRef, useEffect, useId } from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  Search,
  Archive,
  Layout,
  History,
  Type,
  Download,
  Image,
  FileText,
  Map,
  Filter,
  BarChart3,
  ArrowRightLeft,
  FileDown,
  Table,
  Sparkles,
  BrainCircuit,
  ScanSearch,
  TrendingUp,
  Compass,
  Sigma,
  GitMerge,
  LayoutTemplate,
  Activity,
  Replace,
  FileOutput,
  Presentation,
  Braces,
  Box,
  Copy,
  X,
} from "lucide-react";
import type { WorkflowNode } from "@tongqu/workflow-core";
import SearchPanel from "./SearchPanel";
import HistoryPanel from "./HistoryPanel";
import type { HistoryEntry } from "./HistoryPanel";
import ExportFlyout from "./ExportFlyout";
import type { ExportFormat } from "@tongqu/export-core";

/** 可添加的节点类型定义 */
interface NodeTypeDef {
  type: WorkflowNode["type"];
  title: string;
  icon: typeof Type;
  description: string;
  /** 所属分组（用于在 flyout 里加小标题，不影响 onSelect 契约） */
  group: string;
}

/** Node type choices retain the graph type contract and are grouped by task. */
const NODE_TYPES: NodeTypeDef[] = [
  // ── 数据源 ──
  { type: "data", title: "文本节点", icon: Type, description: "纯文本数据", group: "数据源" },
  { type: "text", title: "文本别名", icon: Copy, description: "data 节点别名", group: "数据源" },
  { type: "image", title: "图片节点", icon: Image, description: "上传/预览图片", group: "数据源" },
  { type: "file", title: "文件节点", icon: FileText, description: "Excel/PPT/CAD", group: "数据源" },
  { type: "map-data", title: "地图数据", icon: Map, description: "GeoJSON/瓦片", group: "数据源" },
  { type: "sensor", title: "传感器", icon: Activity, description: "IoT 模拟时序", group: "数据源" },
  { type: "template", title: "模板渲染", icon: LayoutTemplate, description: "占位符填充", group: "数据源" },

  // ── 处理 ──
  { type: "convert", title: "格式转换", icon: ArrowRightLeft, description: "CSV/JSON 互转", group: "处理" },
  { type: "transform", title: "数据变换", icon: Replace, description: "大小写/解析/提取", group: "处理" },
  { type: "filter", title: "数据过滤", icon: Filter, description: "条件筛选", group: "处理" },
  { type: "aggregate", title: "数据聚合", icon: BarChart3, description: "分组统计", group: "处理" },
  { type: "statistics", title: "描述统计", icon: Sigma, description: "均值/中位/标准差", group: "处理" },
  { type: "spatial", title: "空间运算", icon: Compass, description: "bbox/质心/计数", group: "处理" },
  { type: "merge", title: "数据合并", icon: GitMerge, description: "多路输入合一", group: "处理" },

  // ── AI ──
  { type: "text-gen", title: "AI 文本", icon: Sparkles, description: "调用 LLM 生成文本", group: "AI" },
  { type: "image-ai", title: "AI 图像", icon: BrainCircuit, description: "暂未实现", group: "AI" },
  { type: "spatial-ai", title: "AI 空间", icon: ScanSearch, description: "暂未实现", group: "AI" },
  { type: "predict", title: "趋势预测", icon: TrendingUp, description: "线性外推/滑动平均", group: "AI" },

  // ── 输出 ──
  { type: "output", title: "结果输出", icon: FileOutput, description: "附带节点元数据", group: "输出" },
  { type: "report", title: "报告生成", icon: FileText, description: "汇总为 Markdown", group: "输出" },
  { type: "export-file", title: "文件导出", icon: FileDown, description: "导出数据", group: "输出" },
  { type: "export-ppt", title: "PPT 导出", icon: Presentation, description: "导出为 PPTX", group: "输出" },
  { type: "export-json", title: "JSON 导出", icon: Braces, description: "导出为 JSON", group: "输出" },

  // ── 视图 ──
  { type: "map", title: "地图视图", icon: Map, description: "可视化地图", group: "视图" },
  { type: "chart", title: "图表视图", icon: BarChart3, description: "数据图表", group: "视图" },
  { type: "table", title: "表格视图", icon: Table, description: "数据表格", group: "视图" },
  { type: "3d-viewer", title: "3D 视图", icon: Box, description: "三维场景预览", group: "视图" },
];

export interface WorkflowToolbarProps {
  onAddNode: (type: WorkflowNode["type"]) => void;
  /** 当前画布上的所有节点 — 给搜索面板用 */
  nodes: WorkflowNode[];
  /** 选中节点后回调（父组件负责 focus + 飞到该节点） */
  onSelectNode: (nodeId: string) => void;
  /** 操作历史 */
  history: HistoryEntry[];
  /** 恢复历史条目 */
  onRestoreHistory: (entry: HistoryEntry) => void;
  /** 清空历史 */
  onClearHistory: () => void;
  /** 当前工作流图 — 给导出用 */
  graphName?: string;
  /** 触发导出 */
  onExport?: (format: ExportFormat) => void;
}

/** Hover is a convenience; click and keyboard remain complete entry points. */
function ToolItem({
  icon: Icon, label, active, onOpen, onClose, onAction, children,
}: {
  icon: typeof Plus;
  label: string;
  active?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
  onAction?: () => void;
  children?: React.ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const flyoutId = useId();
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  useEffect(() => () => cancelClose(), []);
  useEffect(() => {
    if (!active) return;
    const outside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onClose?.();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [active, onClose]);

  return (
    <div ref={rootRef} className="workflow-tool"
      onMouseEnter={() => { cancelClose(); onOpen?.(); }}
      onMouseLeave={() => {
        cancelClose();
        closeTimer.current = setTimeout(() => {
          if (!rootRef.current?.contains(document.activeElement)) onClose?.();
        }, 180);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onClose?.();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose?.();
          rootRef.current?.querySelector("button")?.focus();
        }
      }}>
      <button type="button" title={label} aria-label={label}
        aria-expanded={children ? !!active : undefined}
        aria-controls={children && active ? flyoutId : undefined}
        onClick={() => { if (onAction) onAction(); else onOpen?.(); }}
        className="ui-icon-button workflow-tool__button" data-active={!!active}>
        <Icon className="h-4 w-4" aria-hidden />
        <span className="workflow-tool__label" aria-hidden="true">{label === "导出工作流" ? "导出" : label.replace(/^(新增|节点|操作|打开|浏览)/, '')}</span>
      </button>
      {children && active && <div id={flyoutId} className="workflow-tool__flyout">{children}</div>}
    </div>
  );
}

/** 新增节点 flyout 中的类型列表 */
function NodeTypeList({
  types,
  onSelect,
}: {
  types: NodeTypeDef[];
  onSelect: (type: WorkflowNode["type"]) => void;
}) {
  const groups = types.reduce<Array<{ group: string; items: NodeTypeDef[] }>>(
    (acc, def) => {
      const existing = acc.find((g) => g.group === def.group);
      if (existing) {
        existing.items.push(def);
      } else {
        acc.push({ group: def.group, items: [def] });
      }
      return acc;
    },
    [],
  );

  return (
    <div className="workflow-flyout ui-panel w-[min(320px,calc(100vw-5rem))]">
      <div className="workflow-flyout__header">
        <span className="workflow-flyout__heading">添加节点</span>
        <span className="workflow-flyout__meta">{types.length} 种</span>
      </div>
      <div className="workflow-flyout__list">{groups.map(({ group, items }) => (
        <div key={group}>
          <div className="workflow-flyout__group">
            {group}
          </div>
          {items.map((t) => (
            <button
              key={t.type}
              type="button"
              onClick={() => onSelect(t.type)}
              className="workflow-flyout__row"
            >
              <t.icon className="w-4 h-4 text-muted-foreground shrink-0" />
              <div className="flex flex-col items-start">
                <span>{t.title}</span>
                <span className="workflow-flyout__meta">
                  {t.description}
                </span>
              </div>
            </button>
          ))}
        </div>
      ))}</div>
    </div>
  );
}

export default function WorkflowToolbar({
  onAddNode,
  nodes,
  onSelectNode,
  history,
  onRestoreHistory,
  onClearHistory,
  graphName,
  onExport,
}: WorkflowToolbarProps) {
  const navigate = useNavigate();
  const [open, setOpen] = useState<string | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const close = () => setOpen(null);
  const menu = (name: string) => ({ active: open === name, onOpen: () => setOpen(name), onClose: close });
  return (
    <div className="workflow-tool-dock" role="group" aria-label="工作流工具">
      <ToolItem icon={Plus} label="新增节点" {...menu("add")}>
        <NodeTypeList types={NODE_TYPES} onSelect={(type) => { onAddNode(type); close(); }} />
      </ToolItem>
      <div className="workflow-tool-dock__divider" aria-hidden />
      <ToolItem icon={Search} label="节点搜索" {...menu("search")}>
        <SearchPanel nodes={nodes} onSelectNode={onSelectNode} onClose={close} />
      </ToolItem>
      <ToolItem icon={History} label="操作历史" {...menu("history")}>
        <HistoryPanel history={history} onRestore={(entry) => { onRestoreHistory(entry); close(); }} onClear={onClearHistory} />
      </ToolItem>
      <div className="workflow-tool-dock__divider" aria-hidden />
      <ToolItem icon={Archive} label="打开资产库" onAction={() => navigate("/app/assets")} />
      <ToolItem icon={Layout} label="浏览工作流模板" onAction={() => { close(); setTemplatesOpen(true); }} />
      {templatesOpen && createPortal(
        <aside className="workflow-template-drawer" data-workspace-overlay="true" aria-label="选择工作流模板" onKeyDown={event => { if (event.key === "Escape") setTemplatesOpen(false); }}>
          <header className="workflow-template-drawer__header"><div><strong>工作流模板</strong><p>选择模板，新建独立工作流</p></div><button type="button" className="ui-icon-button" aria-label="关闭模板面板" onClick={() => setTemplatesOpen(false)}><X size={16} /></button></header>
          <div className="workflow-template-drawer__body"><TemplatesPage embedded onUsed={() => setTemplatesOpen(false)} /></div>
        </aside>, document.body)}
      <ToolItem icon={Download} label="导出工作流" {...menu("export")}>
        <ExportFlyout graphName={graphName} onExport={(format) => { onExport?.(format); close(); }} />
      </ToolItem>
    </div>
  );
}
