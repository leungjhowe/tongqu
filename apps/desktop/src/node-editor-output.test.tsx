/**
 * NodeEditor 组件级渲染测试 —— Bug 5 回归。
 *
 * 目的：证明 Run 之后执行产出真的渲染在画布卡片上（而不只是纯函数算对了），
 * 并且手动编辑不会把 AI 产出意外固化进 params.content。
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { NodeEditor } from '@tongqu/workflow-ui';

const AI_OUTPUT = '### 东莞路口早高峰分析';

/** NodeEditorData 的必填字段（组件本身不消费，但类型上必须给全） */
const base = {
  type: 'text-gen' as const,
  active: false,
  params: { width: 325 },
  messages: [],
  draft: '',
  pending: false,
  onTitleChange: () => {},
  onDraftChange: () => {},
  onSend: () => {},
  onWidthChange: () => {},
};

function renderNode(ui: React.ReactElement) {
  return render(<ReactFlowProvider>{ui}</ReactFlowProvider>);
}

describe('NodeEditor 显示执行产出', () => {
  it('未运行 → 显示 params.content 占位文案', () => {
    renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325, content: '需在「设置」配置 API key 后运行。' }}
        output={undefined}
        onContentChange={() => {}}
      />,
    );
    expect(screen.getByText('需在「设置」配置 API key 后运行。')).toBeTruthy();
  });

  it('运行后 → 显示 AI 产出，占位文案消失', () => {
    const { container } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325, content: '需在「设置」配置 API key 后运行。' }}
        output={AI_OUTPUT}
        onContentChange={() => {}}
      />,
    );
    expect(screen.getByText('东莞路口早高峰分析')).toBeTruthy();
    expect(screen.queryByText('需在「设置」配置 API key 后运行。')).toBeNull();
    // 标记来源，便于 E2E 断言
    expect(container.querySelector('[data-text-source="output"]')).toBeTruthy();
  });

  it('执行失败（output 为 null）→ 保留静态内容，不显示空白', () => {
    const { container } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325, content: '静态内容' }}
        output={null}
        onContentChange={() => {}}
      />,
    );
    expect(screen.getByText('静态内容')).toBeTruthy();
    expect(container.querySelector('[data-text-source="params"]')).toBeTruthy();
  });

  it('output 节点：显示剥掉信封后的 result，而不是 id 和时间戳', () => {
    renderNode(
      <NodeEditor
        {...base}
        type="output"
        title="输出"
        params={{ width: 325, content: '占位' }}
        output={{ nodeId: 'o1', title: '输出', result: '最终结果', timestamp: 1733800000000 }}
        onContentChange={() => {}}
      />,
    );
    expect(screen.getByText('最终结果')).toBeTruthy();
  });

  it('长产出自动缩字号（避免溢出方形卡片）', () => {
    const long = '结论'.repeat(1000);
    const { container } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 400 }}
        output={long}
        onContentChange={() => {}}
      />,
    );
    const el = container.querySelector('[data-text-source="output"]') as HTMLElement;
    const fontSize = parseFloat(el.style.fontSize);
    // 基准字号 = 400 * 0.07 = 28px，长文本必须更小
    expect(fontSize).toBeLessThan(28);
    expect(fontSize).toBeGreaterThan(0);
  });

  it('短产出保持基准字号', () => {
    const { container } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 400 }}
        output="短结论"
        onContentChange={() => {}}
      />,
    );
    const el = container.querySelector('[data-text-source="output"]') as HTMLElement;
    expect(parseFloat(el.style.fontSize)).toBeCloseTo(28, 5);
  });

  it('产出为 Markdown 时按标题渲染（不显示字面 #）', () => {
    const { container } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325 }}
        output={'## 小标题\n\n正文一段'}
        onContentChange={() => {}}
      />,
    );
    expect(container.querySelector('h4')?.textContent).toBe('小标题');
    expect(screen.getByText('正文一段')).toBeTruthy();
  });

  it('产出为空串 → 回落静态内容（不让卡片变空白）', () => {
    const { container } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325, content: '静态内容' }}
        output="   "
        onContentChange={() => {}}
      />,
    );
    expect(screen.getByText('静态内容')).toBeTruthy();
    expect(container.querySelector('[data-text-source="params"]')).toBeTruthy();
  });

  it('pending 时显示骨架屏，不显示产出', () => {
    renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325, content: '静态内容' }}
        output={AI_OUTPUT}
        pending
        onContentChange={() => {}}
      />,
    );
    expect(screen.queryByText('东莞路口早高峰分析')).toBeNull();
  });
});

describe('NodeEditor 编辑与产出的优先级', () => {
  it('双击进入编辑后未改内容 → 不写回（不把产出固化进 params.content）', () => {
    const onContentChange = vi.fn();
    const { container } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325, content: '占位' }}
        output={AI_OUTPUT}
        onContentChange={onContentChange}
      />,
    );
    const body = container.querySelector('.cursor-text') as HTMLElement;
    fireEvent.doubleClick(body);
    const editable = container.querySelector('[contenteditable]') as HTMLElement;
    expect(editable).toBeTruthy();
    fireEvent.blur(editable);
    expect(onContentChange).not.toHaveBeenCalled();
  });

  it('在产出上直接改 → 写回 params.content，且本次产出不再覆盖', () => {
    const onContentChange = vi.fn();
    const { container, rerender } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325, content: '占位' }}
        output={AI_OUTPUT}
        onContentChange={onContentChange}
      />,
    );
    const body = container.querySelector('.cursor-text') as HTMLElement;
    fireEvent.doubleClick(body);
    const editable = container.querySelector('[contenteditable]') as HTMLElement;
    // 模拟用户把内容整段替换掉
    editable.innerHTML = '<p>我改过的结论</p>';
    fireEvent.blur(editable);
    expect(onContentChange).toHaveBeenCalledWith('我改过的结论');

    // 父组件写回 params.content，但 output 没变 → 仍显示用户改的内容
    rerender(
      <ReactFlowProvider>
        <NodeEditor
          {...base}
          title="AI 文本生成"
          params={{ width: 325, content: '我改过的结论' }}
          output={AI_OUTPUT}
          onContentChange={onContentChange}
        />
      </ReactFlowProvider>,
    );
    expect(screen.getByText('我改过的结论')).toBeTruthy();
    expect(screen.queryByText('东莞路口早高峰分析')).toBeNull();
  });

  it('重新运行（output 变化）→ 新产出重新接管卡片', () => {
    const onContentChange = vi.fn();
    const { container, rerender } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325, content: '占位' }}
        output={AI_OUTPUT}
        onContentChange={onContentChange}
      />,
    );
    const body = container.querySelector('.cursor-text') as HTMLElement;
    fireEvent.doubleClick(body);
    const editable = container.querySelector('[contenteditable]') as HTMLElement;
    editable.innerHTML = '<p>我改过的结论</p>';
    fireEvent.blur(editable);

    rerender(
      <ReactFlowProvider>
        <NodeEditor
          {...base}
          title="AI 文本生成"
          params={{ width: 325, content: '我改过的结论' }}
          output={AI_OUTPUT}
          onContentChange={onContentChange}
        />
      </ReactFlowProvider>,
    );
    // 第二次运行：新产出
    rerender(
      <ReactFlowProvider>
        <NodeEditor
          {...base}
          title="AI 文本生成"
          params={{ width: 325, content: '我改过的结论' }}
          output="### 第二次运行的新结论"
          onContentChange={onContentChange}
        />
      </ReactFlowProvider>,
    );
    expect(screen.getByText('第二次运行的新结论')).toBeTruthy();
  });

  it('Escape 取消编辑 → 不写回', () => {
    const onContentChange = vi.fn();
    const { container } = renderNode(
      <NodeEditor
        {...base}
        title="AI 文本生成"
        params={{ width: 325, content: '占位' }}
        output={AI_OUTPUT}
        onContentChange={onContentChange}
      />,
    );
    const body = container.querySelector('.cursor-text') as HTMLElement;
    fireEvent.doubleClick(body);
    const editable = container.querySelector('[contenteditable]') as HTMLElement;
    editable.innerHTML = '<p>临时改动</p>';
    fireEvent.keyDown(editable, { key: 'Escape' });
    fireEvent.blur(editable);
    expect(onContentChange).not.toHaveBeenCalled();
  });
});
