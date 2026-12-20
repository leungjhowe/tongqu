/**
 * ChartNode / TableNode 渲染冒烟测试。
 *
 * 目的：验证组件能在 happy-dom 里挂载、空态显示正确中文，
 * 且不会因为顶层 import echarts 而炸（ChartNode 用动态 import）。
 * 不测 ECharts 真实绘制（happy-dom 无 canvas 布局）。
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { ChartNode, TableNode } from '@tongqu/workflow-ui';

function renderWithFlow(ui: React.ReactElement) {
  return render(<ReactFlowProvider>{ui}</ReactFlowProvider>);
}

const baseProps = {
  title: '图表视图',
  params: { width: 325, height: 325 },
  active: false,
  onWidthChange: () => {},
};

describe('ChartNode 渲染', () => {
  it('挂载不抛错（动态 import echarts 不应导致顶层崩溃）', () => {
    expect(() =>
      renderWithFlow(<ChartNode {...baseProps} output={undefined} />),
    ).not.toThrow();
  });

  it('output undefined → 显示「尚未运行」', () => {
    renderWithFlow(<ChartNode {...baseProps} output={undefined} />);
    expect(screen.getByText('尚未运行')).toBeTruthy();
  });

  it('data 为空数组 → 显示「无数据」', () => {
    renderWithFlow(
      <ChartNode {...baseProps} output={{ type: 'view', viewType: 'chart', data: [] }} />,
    );
    expect(screen.getByText('无数据')).toBeTruthy();
  });

  it('无任何数值列 → 显示「无法确定数值列」', () => {
    renderWithFlow(
      <ChartNode
        {...baseProps}
        output={{ type: 'view', viewType: 'chart', data: [{ a: 'x' }, { a: 'y' }] }}
      />,
    );
    expect(screen.getByText('无法确定数值列')).toBeTruthy();
  });

  it('有数据时显示数值字段名，且不显示空态', () => {
    renderWithFlow(
      <ChartNode
        {...baseProps}
        output={{
          type: 'view',
          viewType: 'chart',
          data: [{ city: '东莞', count: 10 }],
        }}
      />,
    );
    // 标题栏显示数值字段
    expect(screen.getByText('count')).toBeTruthy();
    expect(screen.queryByText('尚未运行')).toBeNull();
    expect(screen.queryByText('无数据')).toBeNull();
  });

  it('保留节点标题与状态骨架', () => {
    const { container } = renderWithFlow(
      <ChartNode {...baseProps} title="我的图表" output={undefined} />,
    );
    expect(screen.getByText('我的图表')).toBeTruthy();
    // 四个缩放手柄仍在
    expect(container.querySelectorAll('[data-corner]')).toHaveLength(4);
  });
});

describe('TableNode 渲染', () => {
  const tableProps = { ...baseProps, title: '表格视图' };

  it('挂载不抛错', () => {
    expect(() =>
      renderWithFlow(<TableNode {...tableProps} output={undefined} />),
    ).not.toThrow();
  });

  it('output undefined → 显示「尚未运行」', () => {
    renderWithFlow(<TableNode {...tableProps} output={undefined} />);
    expect(screen.getByText('尚未运行')).toBeTruthy();
  });

  it('data 为空数组 → 显示「无数据」', () => {
    renderWithFlow(
      <TableNode {...tableProps} output={{ type: 'view', viewType: 'table', data: [] }} />,
    );
    expect(screen.getByText('无数据')).toBeTruthy();
  });

  it('有数据时渲染表头与单元格', () => {
    renderWithFlow(
      <TableNode
        {...tableProps}
        output={{
          type: 'view',
          viewType: 'table',
          data: [
            { city: '东莞', count: 10 },
            { city: '深圳', count: 20 },
          ],
        }}
      />,
    );
    expect(screen.getByText('city')).toBeTruthy();
    expect(screen.getByText('count')).toBeTruthy();
    expect(screen.getByText('东莞')).toBeTruthy();
    expect(screen.getByText('10')).toBeTruthy();
    expect(screen.getByText('2 行')).toBeTruthy();
  });

  it('params.columns 指定列时只渲染指定列', () => {
    renderWithFlow(
      <TableNode
        {...tableProps}
        params={{ width: 325, columns: ['city'] }}
        output={{
          type: 'view',
          viewType: 'table',
          data: [{ city: '东莞', count: 10 }],
        }}
      />,
    );
    expect(screen.getByText('city')).toBeTruthy();
    expect(screen.queryByText('count')).toBeNull();
  });

  it('单页不显示分页栏', () => {
    renderWithFlow(
      <TableNode
        {...tableProps}
        output={{ type: 'view', viewType: 'table', data: [{ a: 1 }] }}
      />,
    );
    expect(screen.queryByText('上一页')).toBeNull();
  });

  it('多页显示分页栏与页码', () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ id: i }));
    renderWithFlow(
      <TableNode
        {...tableProps}
        params={{ width: 325, pageSize: 10 }}
        output={{ type: 'view', viewType: 'table', data: rows }}
      />,
    );
    expect(screen.getByText('上一页')).toBeTruthy();
    expect(screen.getByText('下一页')).toBeTruthy();
    expect(screen.getByText('1 / 3')).toBeTruthy();
    expect(screen.getByText('25 行')).toBeTruthy();
  });

  it('保留节点骨架（四角缩放手柄）', () => {
    const { container } = renderWithFlow(
      <TableNode {...tableProps} output={undefined} />,
    );
    expect(container.querySelectorAll('[data-corner]')).toHaveLength(4);
  });
});
