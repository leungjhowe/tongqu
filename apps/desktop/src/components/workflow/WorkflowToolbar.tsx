import { useState, useRef, useEffect } from "react";
import { Plus, Search, Archive, Layout, History, Type, Download, Image, FileText, Map, Filter, BarChart3, ArrowRightLeft, FileDown, Table } from "lucide-react";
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
}

const NODE_TYPES: NodeTypeDef[] = [
  { type: "data", title: "文本节点", icon: Type, description: "纯文本数据" },
  { type: "text", title: "AI 文本", icon: Type, description: "AI 生成文本" },
  { type: "image", title: "图片节点", icon: Image, description: "上传/预览图片" },
  { type: "file", title: "文件节点", icon: FileText, description: "Excel/PPT/CAD" },
  { type: "map-data", title: "地图数据", icon: Map, description: "GeoJSON/瓦片" },
  { type: "convert", title: "格式转换", icon: ArrowRightLeft, description: "CSV/JSON 互转" },
  { type: "filter", title: "数据过滤", icon: Filter, description: "条件筛选" },
  { type: "aggregate", title: "数据聚合", icon: BarChart3, description: "分组统计" },
  { type: "export-file", title: "文件导出", icon: FileDown, description: "导出数据" },
  { type: "map", title: "地图视图", icon: Map, description: "可视化地图" },
  { type: "chart", title: "图表视图", icon: BarChart3, description: "数据图表" },
  { type: "table", title: "表格视图", icon: Table, description: "数据表格" },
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

/** 左侧胶囊工具栏单项 — 用 onMouseEnter/Leave + close delay，
 *  避免鼠标从按钮移到 flyout 时 flyout 闪烁消失 */
function ToolItem({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Plus;
  label: string;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<number | null>(null);

  // 关闭时给 150ms 缓冲，让鼠标有时间从按钮滑到 flyout
  const onEnter = () => {
    if (closeTimer.current) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setOpen(true);
  };
  const onLeave = () => {
    closeTimer.current = window.setTimeout(() => {
      setOpen(false);
      closeTimer.current = null;
    }, 150);
  };

  useEffect(() => {
    return () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
    };
  }, []);

  return (
    <div
      className="relative flex items-center justify-center"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      <button
        type="button"
        title={label}
        className="flex items-center justify-center w-7 h-7 rounded-[var(--capsule-radius)] bg-[hsl(var(--capsule-bg)/0.7)] border border-[hsl(var(--capsule-border))] text-muted-foreground hover:text-foreground hover:bg-[hsl(var(--capsule-bg-hover)/0.85)] hover:shadow-[0_0_8px_hsl(var(--capsule-glow))] transition-all duration-base"
      >
        <Icon className="w-3.5 h-3.5" />
      </button>

      {/* 标签 — 悬停时在右侧显示（仅无 children 时显示 tooltip） */}
      {open && !children && (
        <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 pointer-events-none z-tooltip">
          <span className="whitespace-nowrap px-2 py-1 rounded text-caption bg-popover text-popover-foreground border border-border shadow-elevation-2">
            {label}
          </span>
        </div>
      )}

      {/* 子元素（flyout）— 有 children 时在右侧展开 */}
      {children && open && (
        <div
          className="absolute left-full ml-2 top-0 z-floating"
          // 让 flyout 自身也参与 enter/leave（否则移上去会关闭）
          onMouseEnter={onEnter}
          onMouseLeave={onLeave}
        >
          {children}
        </div>
      )}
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
  return (
    <div className="min-w-[160px] py-1 rounded-md border border-border bg-card text-card-foreground shadow-elevation-2">
      <div className="px-3 py-1.5 text-caption font-medium text-muted-foreground uppercase tracking-wider">
        节点类型
      </div>
      {types.map((t) => (
        <button
          key={t.type}
          type="button"
          onClick={() => onSelect(t.type)}
          className="w-full flex items-center gap-2 px-3 py-1.5 text-body text-foreground hover:bg-secondary hover:text-foreground transition-colors duration-base"
        >
          <t.icon className="w-4 h-4 text-muted-foreground shrink-0" />
          <div className="flex flex-col items-start">
            <span>{t.title}</span>
            <span className="text-micro text-muted-foreground">
              {t.description}
            </span>
          </div>
        </button>
      ))}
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
  return (
    /* 胶囊工具栏 — 浮在画布上方，圆角高矩形 */
    <div className="flex flex-col items-center gap-2.5 py-4 px-2 rounded-2xl bg-card/80 backdrop-blur-md border border-border shadow-elevation-2">
      {/* 新增节点 — hover 显示节点类型列表 */}
      <ToolItem key="add" icon={Plus} label="新增节点">
        <NodeTypeList
          types={NODE_TYPES}
          onSelect={(type) => {
            onAddNode(type);
          }}
        />
      </ToolItem>

      {/* 分隔线 */}
      <div className="w-5 h-px bg-border my-0.5" />

      {/* 节点搜索 — hover 显示搜索面板 */}
      <ToolItem key="search" icon={Search} label="节点搜索">
        <SearchPanel
          nodes={nodes}
          onSelectNode={onSelectNode}
        />
      </ToolItem>

      {/* 其他菜单项（占位） */}
      <ToolItem key="assets" icon={Archive} label="资产" />
      <ToolItem key="templates" icon={Layout} label="模板" />

      {/* 历史 — hover 显示历史面板 */}
      <ToolItem key="history" icon={History} label="历史">
        <HistoryPanel
          history={history}
          onRestore={onRestoreHistory}
          onClear={onClearHistory}
        />
      </ToolItem>

      {/* 导出 — hover 显示导出选项 */}
      <ToolItem key="export" icon={Download} label="导出">
        <ExportFlyout graphName={graphName} onExport={onExport} />
      </ToolItem>
    </div>
  );
}
