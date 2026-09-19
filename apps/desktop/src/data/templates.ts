import type { WorkflowTemplate } from "@/types/template";

/**
 * 模板市场 mock 数据。
 * 每个模板包含完整的 graphData（WorkflowGraph JSON），
 * 创建项目时解析并重新生成节点/边 ID 以避免冲突。
 */

/** 构造图的辅助：生成节点 */
function n(id: string, type: "data" | "transform" | "output", title: string, x: number, y: number, params: Record<string, unknown> = {}) {
  return { id, type, title, params, position: { x, y } };
}
/** 构造图的辅助：生成边 */
function e(id: string, source: string, target: string) {
  return { id, source, target };
}

export const TEMPLATES: WorkflowTemplate[] = [
  {
    id: "tpl-traffic-analysis",
    name: "交通流量分析",
    description: "导入路段流量数据，执行高峰时段识别与拥堵指数计算，输出分析报告。",
    category: "traffic-analysis",
    thumbnailHue: 210,
    tags: ["拥堵分析", "高峰时段", "流量"],
    author: "系统",
    usageCount: 128,
    graphData: JSON.stringify({
      id: "graph-traffic-analysis",
      name: "交通流量分析",
      nodes: [
        n("node-1", "data", "路段流量数据", 80, 200, { source: "csv", content: "导入路段流量 CSV 数据" }),
        n("node-2", "transform", "拥堵分析", 480, 200, { content: "识别高峰时段并计算拥堵指数" }),
        n("node-3", "output", "分析报告", 880, 200, { content: "输出交通流量分析报告" }),
      ],
      edges: [
        e("edge-1", "node-1", "node-2"),
        e("edge-2", "node-2", "node-3"),
      ],
    }),
  },
  {
    id: "tpl-route-planning",
    name: "路线规划工作流",
    description: "基于路网数据与起终点约束，规划最优路线并评估通行时间。",
    category: "route-planning",
    thumbnailHue: 260,
    tags: ["路线规划", "路网", "最优路径"],
    author: "系统",
    usageCount: 95,
    graphData: JSON.stringify({
      id: "graph-route-planning",
      name: "路线规划工作流",
      nodes: [
        n("node-1", "data", "路网数据", 80, 200, { source: "geojson", content: "导入路网 GeoJSON 数据" }),
        n("node-2", "transform", "路径计算", 440, 80, { content: "计算起终点间最优路径" }),
        n("node-3", "transform", "时间评估", 440, 320, { content: "评估各方案通行时间" }),
        n("node-4", "output", "规划方案", 800, 200, { content: "输出路线规划方案" }),
      ],
      edges: [
        e("edge-1", "node-1", "node-2"),
        e("edge-2", "node-1", "node-3"),
        e("edge-3", "node-2", "node-4"),
        e("edge-4", "node-3", "node-4"),
      ],
    }),
  },
  {
    id: "tpl-data-clean",
    name: "数据清洗工作流",
    description: "对原始交通数据进行缺失值填充、异常值过滤与格式标准化。",
    category: "data-transform",
    thumbnailHue: 170,
    tags: ["数据清洗", "标准化", "预处理"],
    author: "系统",
    usageCount: 210,
    graphData: JSON.stringify({
      id: "graph-data-clean",
      name: "数据清洗工作流",
      nodes: [
        n("node-1", "data", "原始数据", 80, 200, { source: "csv", content: "导入原始交通数据" }),
        n("node-2", "transform", "数据清洗", 480, 200, { content: "填充缺失值、过滤异常、标准化格式" }),
        n("node-3", "output", "标准数据", 880, 200, { content: "输出标准化后的数据" }),
      ],
      edges: [
        e("edge-1", "node-1", "node-2"),
        e("edge-2", "node-2", "node-3"),
      ],
    }),
  },
  {
    id: "tpl-report-gen",
    name: "报告自动生成",
    description: "汇总分析结果，生成图表与文字说明，输出完整交通规划报告。",
    category: "report-generation",
    thumbnailHue: 320,
    tags: ["报告", "可视化", "自动"],
    author: "系统",
    usageCount: 73,
    graphData: JSON.stringify({
      id: "graph-report-gen",
      name: "报告自动生成",
      nodes: [
        n("node-1", "data", "分析结果", 80, 200, { content: "导入各项分析结果数据" }),
        n("node-2", "transform", "图表生成", 440, 80, { content: "生成可视化图表" }),
        n("node-3", "transform", "文字撰写", 440, 320, { content: "撰写报告文字说明" }),
        n("node-4", "output", "完整报告", 800, 200, { content: "汇总输出完整规划报告" }),
      ],
      edges: [
        e("edge-1", "node-1", "node-2"),
        e("edge-2", "node-1", "node-3"),
        e("edge-3", "node-2", "node-4"),
        e("edge-4", "node-3", "node-4"),
      ],
    }),
  },
  {
    id: "tpl-empty",
    name: "自定义空工作流",
    description: "从空白画布开始，自由构建你的交通规划工作流。",
    category: "custom",
    thumbnailHue: 40,
    tags: ["空白", "自定义", "起点"],
    author: "系统",
    usageCount: 342,
    graphData: JSON.stringify({
      id: "graph-empty",
      name: "自定义空工作流",
      nodes: [],
      edges: [],
    }),
  },
  {
    id: "tpl-data-fusion",
    name: "多源数据融合",
    description: "融合卡口、GPS、手机信令等多源数据，生成综合交通状态感知。",
    category: "traffic-analysis",
    thumbnailHue: 290,
    tags: ["数据融合", "多源", "感知"],
    author: "系统",
    usageCount: 56,
    graphData: JSON.stringify({
      id: "graph-data-fusion",
      name: "多源数据融合",
      nodes: [
        n("node-1", "data", "卡口数据", 80, 80, { source: "csv", content: "导入卡口过车数据" }),
        n("node-2", "data", "GPS 数据", 80, 320, { source: "csv", content: "导入浮动车 GPS 数据" }),
        n("node-3", "transform", "数据融合", 460, 200, { content: "融合多源数据生成综合感知" }),
        n("node-4", "output", "交通状态", 840, 200, { content: "输出综合交通状态" }),
      ],
      edges: [
        e("edge-1", "node-1", "node-3"),
        e("edge-2", "node-2", "node-3"),
        e("edge-3", "node-3", "node-4"),
      ],
    }),
  },
];
