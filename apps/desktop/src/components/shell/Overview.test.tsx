import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import DashboardHome from './DashboardHome';
import AppShell from '@/pages/AppShell';

const mocks = vi.hoisted(() => ({ recent: vi.fn(), touch: vi.fn(), setNav: vi.fn() }));
vi.mock('@gsap/react', () => ({ useGSAP: () => {} }));
vi.mock('@tongqu/data-core', async (original) => ({ ...await original<object>(), getRecentProjectSummaries: mocks.recent, touchProject: mocks.touch }));
vi.mock('@/stores/authStore', () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ user: { id: 'howe-id', username: 'howe' }, logout: vi.fn() }) }));
vi.mock('@/stores/uiStore', () => ({ useUIStore: (select: (state: unknown) => unknown) => select({ setActiveNav: mocks.setNav }) }));
vi.mock('./NewProjectModal', () => ({ default: ({ open, onCreated }: { open: boolean; onCreated: (project: { id: string; name: string }) => void }) => open ? <div role="dialog" aria-label="新建项目"><button onClick={() => onCreated({ id: 'created-project', name: '测试项目' })}>确认创建</button></div> : null }));
vi.mock('./SettingsModal', () => ({ default: () => null }));

function LocationProbe() { const location = useLocation(); return <output aria-label="当前路由">{location.pathname}{JSON.stringify(location.state)}</output>; }
function mountHome() { render(<MemoryRouter initialEntries={['/app/home']}><DashboardHome /><LocationProbe /></MemoryRouter>); }
beforeEach(() => { vi.clearAllMocks(); mocks.recent.mockResolvedValue([]); mocks.touch.mockResolvedValue(undefined); });

describe('overview interactions', () => {
  it('switches scene layers with pointer and keyboard, keeps focus and preserves the template route', async () => {
    mountHome();
    await screen.findByText('这里还没有工作流');
    const flow = screen.getByRole('tab', { name: '出行流向' });
    expect(flow.getAttribute('aria-selected')).toBe('true');
    act(() => flow.focus());
    fireEvent.keyDown(flow, { key: 'ArrowRight' });
    const coverage = screen.getByRole('tab', { name: '站点覆盖' });
    expect(document.activeElement).toBe(coverage);
    expect(coverage.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').textContent).toContain('站点与片区');
    fireEvent.keyDown(coverage, { key: 'End' });
    expect(screen.getByRole('tab', { name: '路网对比' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(flow);
    expect(flow.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '选择分析模板' }));
    expect(screen.getByLabelText('当前路由').textContent).toContain('/app/templates');
  });

  it('uses an example as editable task input and carries it into project selection', async () => {
    mountHome();
    await screen.findByText('这里还没有工作流');
    fireEvent.click(screen.getByRole('button', { name: '公交站点覆盖' }));
    const input = screen.getByLabelText('AI 提示词输入') as HTMLTextAreaElement;
    expect(input.value).toContain('公交服务覆盖范围');
    expect(document.activeElement).toBe(input);
    fireEvent.click(screen.getByRole('button', { name: '生成工作流草案' }));
    await waitFor(() => expect(screen.getByLabelText('当前路由').textContent).toContain('initialPrompt'));
    expect(screen.getByLabelText('当前路由').textContent).toContain('/app/workspace');
  });

  it('keeps a failed project open on the overview and can retry the same real project', async () => {
    mocks.recent.mockResolvedValue([{ id: 'project-a', name: '公交分析', updatedAt: Date.now(), openedAt: Date.now() }]);
    mocks.touch.mockRejectedValueOnce(new Error('db unavailable')).mockResolvedValueOnce(undefined);
    mountHome();
    const project = await screen.findByRole('button', { name: /公交分析/ });
    fireEvent.click(project);
    await screen.findByRole('alert');
    expect(screen.getByLabelText('当前路由').textContent).toContain('/app/home');
    fireEvent.click(project);
    await waitFor(() => expect(screen.getByLabelText('当前路由').textContent).toContain('/app/workspace/project-a'));
    expect(mocks.touch).toHaveBeenCalledWith('project-a');
  });

  it('recovers from loading failure and creates a project through the existing dialog', async () => {
    mocks.recent.mockRejectedValueOnce(new Error('db unavailable')).mockResolvedValueOnce([]);
    mountHome();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await screen.findByText('这里还没有工作流');
    fireEvent.click(screen.getAllByRole('button', { name: '新建工作流' })[0]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '确认创建' }));
    expect(screen.getByLabelText('当前路由').textContent).toContain('/app/workspace/created-project');
  });
});

describe('workspace navigation', () => {
  it('changes routes and retains an accessible active entry in the sidebar', () => {
    render(<MemoryRouter initialEntries={['/app/home']}><AppShell /><LocationProbe /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: '主导航' });
    const buttons = within(nav).getAllByRole('button');
    expect(buttons).toHaveLength(5);
    expect(buttons[0].getAttribute('aria-current')).toBe('page');
    fireEvent.click(buttons[3]);
    expect(buttons[3].getAttribute('aria-current')).toBe('page');
    expect(screen.getByLabelText('当前路由').textContent).toContain('/app/assets');
  });
});
