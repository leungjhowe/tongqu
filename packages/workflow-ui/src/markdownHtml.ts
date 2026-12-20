/**
 * 极简 Markdown → HTML（纯函数，无 React 依赖）。
 *
 * 为什么不用 React children 渲染 contentEditable：
 * React 托管 contentEditable 的子节点时，用户一敲键盘 DOM 就和虚拟树脱节，
 * 失焦卸载时 React 调 removeChild 会抛
 * `Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.`
 * —— 这是原有 NodeEditor 的真实 bug（编辑后点空白处会崩）。
 * contentEditable 的标准做法是 dangerouslySetInnerHTML：React 不生成子 fiber，
 * 卸载时只移除容器本身。
 *
 * 支持的子集（与画布卡片实际会出现的 Markdown 一致）：
 * - `# / ## / ###` 标题 → h3 / h4 / h5
 * - `- / *` 无序列表、`1.` 有序列表（AI 产出极常用）
 * - `**粗体**` / `*斜体*` / `` `代码` ``
 * - 空行分段
 *
 * 安全：所有文本先转义再拼标签，AI 产出里的 `<img onerror=…>` 不会被执行。
 */

/** 转义 HTML 特殊字符，防止 AI / 用户内容注入标签。 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 行内标记：**粗体** / *斜体* / `代码`（输入必须已转义） */
function renderInline(escaped: string, fontSize: number): string {
  const codeStyle =
    `background:hsl(var(--secondary));padding:0 4px;border-radius:4px;` +
    `font-size:${fontSize * 0.85}px`;
  return escaped.replace(
    /(\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`)/g,
    (_m, _whole, strong, em, code) => {
      if (strong !== undefined) return `<strong>${strong}</strong>`;
      if (em !== undefined) return `<em>${em}</em>`;
      if (code !== undefined) return `<code style="${codeStyle}">${code}</code>`;
      return _m;
    },
  );
}

/** 标题级别 → 标签与字号倍率 */
function headingTag(level: number): { tag: string; scale: number } {
  if (level === 1) return { tag: 'h3', scale: 1.3 };
  if (level === 2) return { tag: 'h4', scale: 1.15 };
  return { tag: 'h5', scale: 1.05 };
}

/**
 * 把 Markdown 文本渲染成 HTML 字符串。
 *
 * @param text Markdown 原文
 * @param fontSize 基准字号（px），标题/列表按它缩放
 */
export function markdownToHtml(text: string, fontSize: number): string {
  const lines = text.split('\n');
  const out: string[] = [];
  /** 当前累积的列表项；null 表示不在列表里 */
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushList = () => {
    if (!list) return;
    const lis = list.items
      .map(
        (item) =>
          `<li style="margin-bottom:${fontSize * 0.15}px">${renderInline(escapeHtml(item), fontSize)}</li>`,
      )
      .join('');
    const tag = list.ordered ? 'ol' : 'ul';
    out.push(
      `<${tag} style="font-size:${fontSize}px;line-height:1.6;padding-left:${fontSize * 1.4}px;margin:${fontSize * 0.2}px 0">${lis}</${tag}>`,
    );
    list = null;
  };

  /** 收集一个列表项；ordered 与当前列表不一致时先闭合旧列表 */
  const pushItem = (ordered: boolean, item: string) => {
    if (list && list.ordered !== ordered) flushList();
    if (!list) list = { ordered, items: [] };
    list.items.push(item);
  };

  for (const line of lines) {
    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      flushList();
      const { tag, scale } = headingTag(hMatch[1].length);
      out.push(
        `<${tag} style="font-size:${fontSize * scale}px;font-weight:600;` +
          `margin:${fontSize * 0.3}px 0 ${fontSize * 0.15}px;line-height:1.4">` +
          `${renderInline(escapeHtml(hMatch[2]), fontSize)}</${tag}>`,
      );
      continue;
    }
    const ulMatch = line.match(/^[-*]\s+(.+)$/);
    if (ulMatch) {
      pushItem(false, ulMatch[1]);
      continue;
    }
    // 有序列表：AI 极常用 `1. ` / `2) ` / `3、` / `1）`。
    // 半角 `.` `)` 后必须跟空白，否则 `3.14 是圆周率` 这类小数会被误判成列表项；
    // 全角 `）` 和顿号 `、` 是中文标点，后面不跟空格也成立。
    const olMatch = line.match(/^\d+(?:[.)]\s+|）\s*|、\s*)(.+)$/);
    if (olMatch) {
      pushItem(true, olMatch[1]);
      continue;
    }
    if (line.trim() === '') {
      flushList();
      continue;
    }
    flushList();
    out.push(
      `<p style="font-size:${fontSize}px;line-height:1.6;margin:${fontSize * 0.15}px 0">` +
        `${renderInline(escapeHtml(line), fontSize)}</p>`,
    );
  }
  flushList();
  return out.join('');
}
