export { WorkflowCanvas } from './WorkflowCanvas';
export type { WorkflowCanvasProps, NodeChatMessage, NodeEditorData } from './WorkflowCanvas';
export {
  getGenericNodeMeta,
  GENERIC_ICON_FALLBACK,
  GENERIC_ICON_TYPES,
} from './genericNodeMeta';
export type { GenericNodeMeta } from './genericNodeMeta';
// chart / table 视图节点的数据提取与字段推断（纯函数，可脱离 ECharts 单测）
export {
  extractRows,
  inferFields,
  resolveChartFields,
  resolveChartKind,
  buildSeriesData,
  resolveColumns,
  resolvePageSize,
  calcPageCount,
  clampPage,
  slicePage,
  formatCell,
  isNumericCell,
  toNumber,
  toCategory,
  emptyText,
} from './viewData';
export type {
  ViewOutput,
  ExtractResult,
  EmptyReason,
  FieldInference,
  ChartKind,
} from './viewData';
// ChartNode 的 ECharts 实例生命周期决策（纯函数，可脱离 ECharts 单测）
export { resolveLifecycleAction, hasUsableSize } from './chartLifecycle';
export type { ChartLifecycleAction, ChartLifecycleInput } from './chartLifecycle';
// MapNode 的 OpenLayers 实例生命周期 + 产出解析（纯函数，可脱离 OpenLayers 单测）
export {
  resolveMapLifecycle,
  hasUsableMapSize,
  resolveMapContent,
  isSameMapContent,
  FINGERPRINT_LIMIT,
} from './mapLifecycle';
export type {
  MapLifecycleAction,
  MapLifecycleInput,
  MapOutput,
  ResolvedMapContent,
} from './mapLifecycle';
export { default as NodeEditor } from './NodeEditor';
// NodeEditor 卡片显示什么文本（纯函数，脱离组件可单测）
export {
  resolveNodeText,
  toDisplayText,
  unwrapOutput,
  fitFontRatio,
  fitNodeTextPadding,
  MAX_OUTPUT_TEXT_CHARS,
  BASE_FONT_RATIO,
  MIN_FONT_RATIO,
} from './nodeText';
export type { NodeTextInput, NodeTextSource, ResolvedNodeText } from './nodeText';
// 极简 Markdown → HTML（NodeEditor 用它渲染 contentEditable / 卡片正文）
export { markdownToHtml, escapeHtml } from './markdownHtml';
export { default as ChartNode } from './nodes/ChartNode';
export { default as TableNode } from './nodes/TableNode';
export { default as MapNode } from './nodes/MapNode';
export { default as GenericNode } from './nodes/GenericNode';
export { default as NodeAttachments, AIChatPanel } from './NodeAttachments';
export type {
  NodeAttachmentProps,
  NodeAttachmentsProps,
  AIChatPanelProps,
} from './NodeAttachments';
export {
  default as AIInputBox,
  AIInputBox as NamedAIInputBox,
  __reservedIcons,
} from './AIInputBox';
export type {
  MentionSuggestion,
  AIInputAttachment,
  AIInputPayload,
  AIInputBoxProps,
} from './AIInputBox';
export { setEdgeColors, getEdgeColors, DEFAULT_EDGE_COLORS } from './FloatingEdge';
export { NodeStatusBadge, getNodeBorderClass, getNodeStatusRingStyle } from './NodeStatusBadge';
export type { EdgeColors } from './FloatingEdge';
export { renderThumbnailToDataUrl, THUMB_WIDTH, THUMB_HEIGHT } from './ThumbnailGenerator';
export type { ThumbnailGeneratorProps } from './ThumbnailGenerator';
export { collectUpstreamContext, contextToPrompt, EMPTY_UPSTREAM_CONTEXT } from './upstream-context';
export type { UpstreamContext } from './upstream-context';
// 参数编解码（类型保持）—— 原在 desktop 侧，因画布内参数编辑器要用而搬到这
export {
  detectKind,
  formatValue,
  parseValue,
  kindLabel,
  parseNewValue,
  NEW_PARAM_TYPE_OPTIONS,
} from './paramCodec';
export type { ParamValueKind, ParseResult, NewParamType } from './paramCodec';

// 节点专属参数提示（convert / map 的坐标格式契约等）
export {
  getNodeFieldHints,
  getFieldValue,
  getCrsWarning,
  CRS_SHORT_LABELS,
} from './nodeFieldHints';
export type { InlineHints } from './nodeFieldHints';

// 节点内联参数编辑器（ComfyUI 风格）
export { default as NodeParamsInline } from './NodeParamsInline';

// 节点是否配 AI 对话框（纯参数节点不需要）
export {
  supportsNodeChat,
  shouldShowNodeChat,
  CHAT_ENABLED_NODE_TYPES,
} from './nodeChatEligibility';

// litegraph 隔离原型（不参与主画布；只在 /app/lite/:id 用）
// 导出一律走包根，避免 @tongqu/workflow-ui/xxx 子路径在 vite/vitest 下解析失败。
export {
  LITEGRAPH_THEME,
  buildLiteGraphSpec,
  registerTpsNodeTypes,
  decorateTpsNode,
  summarizeParams,
  detailOf,
} from './litegraph/litegraphAdapter';
export type {
  LiteNodeGroup,
  LiteNodeTheme,
  LiteNodeSpec,
  LiteLinkSpec,
  LiteGraphSpec,
  LiteGraphLike,
  LiteNodeLike,
  LiteNodeBaseCtor,
} from './litegraph/litegraphAdapter';
export {
  mountLiteGraph,
  createNode,
  LITE_CANVAS_BG,
  LITE_GRID_DOT,
  LITE_GRID_STEP,
} from './litegraph/mountLiteGraph';
export type { LiteGraphHandle } from './litegraph/mountLiteGraph';
