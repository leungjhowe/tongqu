import type { WorkflowGraph } from "@tongqu/workflow-core";

export type TemplateCategory =
  | "traffic-analysis" // 交通分析
  | "route-planning" // 路线规划
  | "data-transform" // 数据转换
  | "report-generation" // 报告生成
  | "custom"; // 自定义

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  thumbnailHue: number;
  tags: string[];
  /** JSON 字符串化的 WorkflowGraph */
  graphData: string;
  author?: string;
  usageCount: number;
}

/** 分类的中文标签 */
export const CATEGORY_LABELS: Record<TemplateCategory, string> = {
  "traffic-analysis": "交通分析",
  "route-planning": "路线规划",
  "data-transform": "数据转换",
  "report-generation": "报告生成",
  custom: "自定义",
};

/** 分类筛选选项（含"全部"） */
export const CATEGORY_FILTERS: Array<{ key: TemplateCategory | "all"; label: string }> = [
  { key: "all", label: "全部" },
  { key: "traffic-analysis", label: "交通分析" },
  { key: "route-planning", label: "路线规划" },
  { key: "data-transform", label: "数据转换" },
  { key: "report-generation", label: "报告生成" },
];

/** 解析模板的 graphData 为 WorkflowGraph */
export function parseTemplateGraph(template: WorkflowTemplate): WorkflowGraph {
  try {
    return JSON.parse(template.graphData) as WorkflowGraph;
  } catch {
    return { id: "graph", name: template.name, nodes: [], edges: [] };
  }
}
