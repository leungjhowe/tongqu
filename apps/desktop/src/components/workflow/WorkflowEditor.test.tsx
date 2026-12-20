import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ExecutionResult, WorkflowNode } from '@tongqu/workflow-core';
import WorkflowToolbar from './WorkflowToolbar';
import SearchPanel from './SearchPanel';
import RunStatusToolbar from './RunStatusToolbar';
import ExecutionLogPanel from './ExecutionLogPanel';
import NodeDetailPanel from './NodeDetailPanel';

afterEach(cleanup);
const node: WorkflowNode = { id: 'source', type: 'data', title: '道路流量', params: { content: 42 } };
const result = { durationMs: 24, outputs: {}, logs: [{ nodeId: 'source', level: 'error', message: '缺少输入数据' }] } as ExecutionResult;

describe('workflow editor controls', () => {
  it('opens add-node with a click, adds the chosen type, and closes the menu', () => {
    const add = vi.fn();
    render(<MemoryRouter><WorkflowToolbar onAddNode={add} nodes={[]} onSelectNode={vi.fn()}
      history={[]} onRestoreHistory={vi.fn()} onClearHistory={vi.fn()} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: '新增节点' }));
    expect(screen.getByRole('button', { name: '新增节点' }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /地图视图/ }));
    expect(add).toHaveBeenCalledWith('map');
    expect(screen.queryByText('添加节点')).toBeNull();
  });

  it('closes menus with Escape and returns focus to their trigger', () => {
    render(<MemoryRouter><WorkflowToolbar onAddNode={vi.fn()} nodes={[]} onSelectNode={vi.fn()}
      history={[]} onRestoreHistory={vi.fn()} onClearHistory={vi.fn()} /></MemoryRouter>);
    const trigger = screen.getByRole('button', { name: '新增节点' });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('button', { name: /地图视图/ }), { key: 'Escape' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('searches safely when node content is numeric and selects with the keyboard', () => {
    const select = vi.fn();
    const close = vi.fn();
    render(<SearchPanel nodes={[node]} onSelectNode={select} onClose={close} />);
    fireEvent.change(screen.getByRole('textbox', { name: '搜索节点' }), { target: { value: '无匹配' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'ArrowDown' });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '道路' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(select).toHaveBeenCalledWith('source');
    expect(close).toHaveBeenCalledOnce();
  });

  it('uses an explicit node-type selector without coercing parameters', () => {
    const update = vi.fn();
    render(<NodeDetailPanel node={node} messages={[]} draft="" onDraftChange={vi.fn()}
      onSend={vi.fn()} onClose={vi.fn()} onUpdateNode={update} />);
    fireEvent.change(screen.getByRole('combobox', { name: '节点类型' }), { target: { value: 'filter' } });
    expect(update).toHaveBeenCalledWith('source', { type: 'filter' });
    expect(screen.getByText('42')).toBeTruthy();
  });

  it('keeps run and reset usable and distinguishes a result containing errors', () => {
    const run = vi.fn();
    const clear = vi.fn();
    const { rerender } = render(<RunStatusToolbar executing={false} executionResult={result}
      hasNodeStatuses onRun={run} onClearStatuses={clear} />);
    expect(screen.getByRole('status').textContent).toContain('含错误');
    fireEvent.click(screen.getByRole('button', { name: '运行工作流' }));
    fireEvent.click(screen.getByRole('button', { name: '清除运行状态' }));
    expect(run).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledOnce();
    rerender(<RunStatusToolbar executing executionResult={result} hasNodeStatuses onRun={run} onClearStatuses={clear} />);
    expect((screen.getByRole('button', { name: '正在运行' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('collapses logs without clearing results and closes only on the close action', () => {
    const close = vi.fn();
    render(<ExecutionLogPanel result={result} onClose={close} />);
    expect(screen.getByText('缺少输入数据')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '折叠执行日志' }));
    expect(screen.queryByText('缺少输入数据')).toBeNull();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '展开执行日志' }));
    expect(screen.getByText('缺少输入数据')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '关闭执行日志' }));
    expect(close).toHaveBeenCalledOnce();
  });

  it('lists failed nodes with readable details and provides a focus action', () => {
    const focus = vi.fn();
    const failureResult = {
      ...result,
      logs: [{
        nodeId: 'source',
        level: 'error' as const,
        message: 'data::道路流量 失败: 缺少输入数据',
        ts: 1,
      }],
    };
    render(<ExecutionLogPanel result={failureResult} graph={{ id: 'g', name: '', nodes: [node], edges: [] }} onSelectNode={focus} onClose={vi.fn()} />);
    expect(screen.getByRole('complementary', { name: '工作流异常' })).toBeTruthy();
    expect(screen.getByText('道路流量')).toBeTruthy();
    expect(screen.getByText('缺少输入数据')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '定位到节点 道路流量' }));
    expect(focus).toHaveBeenCalledWith('source');
  });
});
