/**
 * 参数值类型保持编解码 —— 从 `@tongqu/workflow-ui` 转出。
 *
 * ## 为什么搬家
 *
 * 这个模块原来在 desktop 侧，但**真正用它的是画布里的参数编辑器**
 * （`packages/workflow-ui/src/NodeParamsInline.tsx`）——
 * workflow-ui 不该反向依赖 desktop。
 *
 * 所以实现挪到 workflow-ui，这里只做 re-export，
 * 保持 desktop 侧已有的 import 路径不变（不破坏现有测试）。
 */

export {
  detectKind,
  formatValue,
  parseValue,
  kindLabel,
  parseNewValue,
  NEW_PARAM_TYPE_OPTIONS,
} from '@tongqu/workflow-ui';

export type { ParamValueKind, ParseResult, NewParamType } from '@tongqu/workflow-ui';
