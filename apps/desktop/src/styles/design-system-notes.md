# UI token decisions

- 页面只使用现有 HSL tokens；`surface-0/1/2` 表示背景、内容面和轻微控件面，不引入新色板。
- 薄荷青只用于选中、焦点、空间关系和主要操作；地图要素颜色继续由数据语义提供。
- 首页的城市模型是唯一高权重视觉焦点，项目入口以连续列表密度承载，不使用营销式指标卡。
- 资源页和地图页按 command bar、content panel、canvas、status bar 分层，边框优先于阴影表达结构。
- 仅保留现有响应式与 reduced-motion 机制；后续组件层可继续统一 shell/sidebar、按钮尺寸和对话框层级。
