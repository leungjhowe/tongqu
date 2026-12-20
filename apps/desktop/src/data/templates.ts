import type { WorkflowTemplate } from "@/types/template";

/**
 * 模板市场 mock 数据。
 * 每个模板包含完整的 graphData（WorkflowGraph JSON），
 * 创建项目时解析并重新生成节点/边 ID 以避免冲突。
 */

/** 构造图的辅助：生成节点 */
function n(id: string, type: import('@tongqu/workflow-core').WorkflowNode['type'], title: string, x: number, y: number, params: Record<string, unknown> = {}) {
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
        n("node-1", "data", "路段流量数据", 80, 200, { source: "csv", content: "时段,路段,流量\n08:00,人民路,1200\n08:30,人民路,1850\n09:00,人民路,1600" }),
        n("node-2", "convert", "识别表格数据", 440, 200, {}),
        n("node-3", "statistics", "流量统计", 800, 80, { field: "流量", metrics: ["count", "sum", "avg", "max"] }),
        n("node-4", "chart", "时段流量图", 800, 340, { type: "line", x: "时段", y: "流量" }),
        n("node-5", "report", "分析摘要", 1160, 200, { title: "路段流量分析摘要" }),
      ],
      edges: [
        e("edge-1", "node-1", "node-2"),
        e("edge-2", "node-2", "node-3"),
        e("edge-3", "node-2", "node-4"),
        e("edge-4", "node-3", "node-5"),
        e("edge-5", "node-4", "node-5"),
      ],
    }),
  },
  {
    id: "tpl-route-planning",
    name: "路网数据核查",
    description: "读取 GeoJSON 路网后检查范围与要素数量，为后续路线规划准备可靠数据。",
    category: "route-planning",
    thumbnailHue: 260,
    tags: ["路线规划", "路网", "最优路径"],
    author: "系统",
    usageCount: 95,
    graphData: JSON.stringify({
      id: "graph-route-planning",
      name: "路网数据核查",
      nodes: [
        n("node-1", "data", "路网数据", 80, 200, { source: "geojson", content: "导入路网 GeoJSON 数据" }),
        n("node-2", "spatial", "路网范围核查", 440, 80, { operation: "bbox" }),
        n("node-3", "statistics", "路网要素统计", 440, 320, { metrics: ["count"] }),
        n("node-4", "report", "路线规划数据核查摘要", 800, 200, { title: "路线规划数据核查" }),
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
        n("node-1", "data", "原始交通数据", 80, 200, { source: "csv", content: "路段,流量\n人民路,1200\n人民路,\n东城路,850\n南城路,999999" }),
        n("node-2", "convert", "解析表格", 440, 200, {}),
        n("node-3", "filter", "过滤无效记录", 800, 200, { conditions: [{ field: "流量", op: "gt", value: 0 }], logic: "and" }),
        n("node-4", "table", "清洗后数据预览", 1160, 200, { pageSize: 10 }),
      ],
      edges: [
        e("edge-1", "node-1", "node-2"),
        e("edge-2", "node-2", "node-3"),
        e("edge-3", "node-3", "node-4"),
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
        n("node-1", "data", "交通调查数据", 80, 200, { content: "方式,出行量\n公交,4200\n小汽车,6100\n步行,1800\n自行车,900" }),
        n("node-2", "convert", "解析调查表", 440, 200, {}),
        n("node-3", "chart", "出行方式结构", 800, 80, { type: "pie", x: "方式", y: "出行量" }),
        n("node-4", "statistics", "调查量汇总", 800, 320, { field: "出行量", metrics: ["count", "sum", "avg"] }),
        n("node-5", "report", "规划报告摘要", 1160, 200, { title: "出行方式调查摘要" }),
      ],
      edges: [
        e("edge-1", "node-1", "node-2"),
        e("edge-2", "node-1", "node-3"),
        e("edge-3", "node-2", "node-5"),
        e("edge-4", "node-4", "node-5"),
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
        n("node-1", "data", "卡口流量样例", 80, 80, { content: "时段,卡口,流量\n08:00,口岸一,240\n09:00,口岸一,310" }),
        n("node-2", "data", "浮动车样例", 80, 320, { content: "时段,路段,平均速度\n08:00,迎宾路,24\n09:00,迎宾路,18" }),
        n("node-3", "convert", "解析卡口数据", 460, 80, {}),
        n("node-4", "convert", "解析速度数据", 460, 320, {}),
        n("node-5", "merge", "合并调查记录", 840, 200, { mode: "array" }),
        n("node-6", "table", "融合结果核对", 1200, 200, { pageSize: 10 }),
      ],
      edges: [
        e("edge-1", "node-1", "node-3"),
        e("edge-2", "node-2", "node-4"),
        e("edge-3", "node-3", "node-5"),
        e("edge-4", "node-4", "node-5"),
        e("edge-5", "node-5", "node-6"),
      ],
    }),
  },
];
