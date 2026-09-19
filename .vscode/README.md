# .vscode/ — 团队协作配置

本目录让所有开发者一键获得统一编辑体验。

## 文件

| 文件 | 作用 |
|------|------|
| `settings.json` | 编辑器配置（与 `.editorconfig` 一致；UTF-8 / LF / 2 空格 / 删尾空格 / 保存时格式化） |
| `extensions.json` | 推荐 extension（首次打开项目会弹窗提示安装） |
| `launch.json` | F5 调试配置（Vite dev / Tauri dev / Playwright / build / lint） |

## 首次打开项目时

1. VS Code 会弹出"Workspace Trust"提示 → 选 **Trust**
2. 弹出"推荐安装 Extensions"提示 → 选 **Install All**
3. 等右下角 TypeScript / UnoCSS 加载完即可

## 与仓库配置的一致性

| 项 | `.editorconfig` | `.vscode/settings.json` |
|----|----------------|------------------------|
| indent | 2 spaces | `editor.tabSize: 2` + `insertSpaces: true` |
| line ending | LF | `files.eol: "\n"` |
| charset | UTF-8 | `files.encoding: "utf8"` |
| trim trailing whitespace | ✓ (markdown 除外) | `files.trimTrailingWhitespace: true` |
| final newline | ✓ | `files.insertFinalNewline: true` |

`.vscode/settings.json` 是 **编辑器层** 的配置（VS Code 读它来覆盖全局），
`.editorconfig` 是 **跨编辑器层** 的配置（其他 IDE 也遵守）。
二者保持一致：VS Code 会优先读 `settings.json`，再叠加 `.editorconfig`。

## 注意

- `launch.json` 里的所有命令都通过 `pnpm --filter @tongqu/desktop ...` 走 workspace 协议，
  不要用裸 `cd` 进入子目录后再执行。
- `security.workspace.trust.enabled: true` 防止恶意仓库自动执行代码。