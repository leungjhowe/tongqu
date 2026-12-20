/**
 * markdownToHtml 测试 —— 重点是 HTML 转义。
 *
 * 卡片正文走 dangerouslySetInnerHTML，所以 AI 产出 / 用户输入里的
 * `<img onerror=…>` 之类的内容绝不能变成可执行标签。
 */
import { describe, it, expect } from 'vitest';
import { markdownToHtml, escapeHtml } from '@tongqu/workflow-ui';

describe('escapeHtml', () => {
  it('转义全部 5 个特殊字符', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });

  it('& 必须先转，否则会二次转义', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });

  it('普通文本不变', () => {
    expect(escapeHtml('东莞路口 2026')).toBe('东莞路口 2026');
  });
});

describe('markdownToHtml 结构', () => {
  it('标题 # / ## / ### → h3 / h4 / h5', () => {
    expect(markdownToHtml('# 一级', 10)).toContain('<h3');
    expect(markdownToHtml('## 二级', 10)).toContain('<h4');
    expect(markdownToHtml('### 三级', 10)).toContain('<h5');
  });

  it('标题字号按级别放大', () => {
    expect(markdownToHtml('# 一级', 10)).toContain('font-size:13px'); // 10 * 1.3
    expect(markdownToHtml('## 二级', 10)).toContain('font-size:11.5px'); // 10 * 1.15
    expect(markdownToHtml('### 三级', 10)).toContain('font-size:10.5px'); // 10 * 1.05
  });

  it('四级以上标题不识别（按段落处理）', () => {
    const html = markdownToHtml('#### 四级', 10);
    expect(html).not.toContain('<h');
    expect(html).toContain('<p');
  });

  it('无序列表 - 和 * 都识别', () => {
    const html = markdownToHtml('- 甲\n- 乙\n* 丙', 10);
    expect(html).toContain('<ul');
    expect((html.match(/<li/g) ?? []).length).toBe(3);
    expect(html).toContain('甲');
    expect(html).toContain('丙');
  });

  it('列表前后空行会闭合列表', () => {
    const html = markdownToHtml('- 甲\n\n正文', 10);
    expect(html.indexOf('</ul>')).toBeLessThan(html.indexOf('<p'));
  });

  it('行内 **粗体** / *斜体* / `代码`', () => {
    const html = markdownToHtml('**粗** *斜* `码`', 10);
    expect(html).toContain('<strong>粗</strong>');
    expect(html).toContain('<em>斜</em>');
    expect(html).toContain('<code');
    expect(html).toContain('码');
  });

  it('代码字号是基准的 0.85 倍', () => {
    expect(markdownToHtml('`码`', 20)).toContain('font-size:17px');
  });

  it('空行分段，普通行成 <p>', () => {
    const html = markdownToHtml('第一段\n\n第二段', 10);
    expect((html.match(/<p/g) ?? []).length).toBe(2);
  });

  it('空字符串 → 空 HTML', () => {
    expect(markdownToHtml('', 10)).toBe('');
    expect(markdownToHtml('\n\n  \n', 10)).toBe('');
  });

  it('连续多行合并成多个段落', () => {
    const html = markdownToHtml('甲\n乙\n丙', 10);
    expect((html.match(/<p/g) ?? []).length).toBe(3);
  });
});

describe('markdownToHtml 有序列表', () => {
  it('1. / 2. 渲染成 <ol>', () => {
    const html = markdownToHtml('1. 甲\n2. 乙\n3. 丙', 10);
    expect(html).toContain('<ol');
    expect(html).not.toContain('<ul');
    expect((html.match(/<li/g) ?? []).length).toBe(3);
    expect(html).toContain('甲');
  });

  it('2) 括号写法也识别', () => {
    const html = markdownToHtml('1) 甲\n2) 乙', 10);
    expect(html).toContain('<ol');
    expect((html.match(/<li/g) ?? []).length).toBe(2);
  });

  it('中文顿号 3、 也识别（AI 中文输出常见）', () => {
    const html = markdownToHtml('1、甲\n2、乙', 10);
    expect(html).toContain('<ol');
    expect((html.match(/<li/g) ?? []).length).toBe(2);
  });

  it('全角右括号 1） 也识别', () => {
    const html = markdownToHtml('1）甲\n2）乙', 10);
    expect(html).toContain('<ol');
    expect((html.match(/<li/g) ?? []).length).toBe(2);
  });

  it('小数不会被误判成列表项（3.14 是圆周率）', () => {
    const html = markdownToHtml('3.14 是圆周率', 10);
    expect(html).not.toContain('<ol');
    expect(html).toContain('<p');
    expect(html).toContain('3.14 是圆周率');
  });

  it('年份 + 顿号以外的场景不被误判', () => {
    const html = markdownToHtml('2026年数据', 10);
    expect(html).not.toContain('<ol');
  });

  it('有序/无序列表相邻时各自闭合，不混成一个', () => {
    const html = markdownToHtml('1. 甲\n2. 乙\n- 丙\n- 丁', 10);
    expect(html).toContain('<ol');
    expect(html).toContain('<ul');
    expect(html.indexOf('</ol>')).toBeLessThan(html.indexOf('<ul'));
  });

  it('有序列表项里的行内标记正常解析', () => {
    const html = markdownToHtml('1. **重点**内容', 10);
    expect(html).toContain('<strong>重点</strong>');
  });

  it('有序列表项里的标签被转义', () => {
    const html = markdownToHtml('1. <script>x</script>', 10);
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
  });

  it('单条有序项也成 <ol>', () => {
    const html = markdownToHtml('1. 唯一一条', 10);
    expect(html).toContain('<ol');
    expect((html.match(/<li/g) ?? []).length).toBe(1);
  });
});

describe('markdownToHtml 安全性（XSS）', () => {
  it('script 标签被转义，不产生可执行标签', () => {
    const html = markdownToHtml('<script>alert(1)</script>', 10);
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
  });

  it('img onerror 被转义', () => {
    const html = markdownToHtml('<img src=x onerror=alert(1)>', 10);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('标题里的标签也被转义', () => {
    const html = markdownToHtml('# <img src=x onerror=alert(1)>', 10);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('列表项里的标签也被转义', () => {
    const html = markdownToHtml('- <script>x</script>', 10);
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
  });

  it('行内标记里的标签也被转义', () => {
    const html = markdownToHtml('**<img src=x onerror=alert(1)>**', 10);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('属性注入：引号被转义，无法逃出 style 属性', () => {
    const html = markdownToHtml('`" onmouseover="alert(1)`', 10);
    expect(html).not.toContain('onmouseover="alert');
    expect(html).toContain('&quot;');
  });

  it('粗体内容里的引号不影响结构', () => {
    const html = markdownToHtml('**他说"你好"**', 10);
    expect(html).toContain('<strong>');
    expect(html).toContain('&quot;你好&quot;');
  });
});
