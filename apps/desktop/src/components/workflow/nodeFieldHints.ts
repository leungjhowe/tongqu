/**
 * 节点专属参数提示 —— 从 `@tongqu/workflow-ui` 转出。
 *
 * 实现挪到 workflow-ui 是因为画布内的参数编辑器（`NodeParamsInline`）
 * 也要用它 —— workflow-ui 不能反向依赖 desktop。
 *
 * 这里只做 re-export，保持 desktop 侧已有的 import 路径不变。
 */

export {
  getNodeFieldHints,
  getFieldValue,
  getCrsWarning,
  CRS_SHORT_LABELS,
} from '@tongqu/workflow-ui';

export type { InlineHints } from '@tongqu/workflow-ui';
