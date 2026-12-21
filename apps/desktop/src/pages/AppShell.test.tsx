import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';

vi.mock('@/components/shell', () => ({ Header: () => null }));
vi.mock('@/components/shell/WorkspaceHost', () => ({
  default: () => {
    const [draft, setDraft] = useState('');
    return <><input aria-label="未保存内容" value={draft} onChange={e => setDraft(e.target.value)} /><Link to="/app/map">全屏地图</Link></>;
  },
}));

import AppShell from './AppShell';

describe('AppShell 工作台状态保留', () => {
  it('经地图全屏和左侧工作空间入口往返时保留同一编辑器实例', () => {
    render(
      <MemoryRouter initialEntries={['/app/workspace/p1']}>
        <Routes>
          <Route path="/app" element={<AppShell />}>
            <Route path="workspace" element={<Link to="/app/workspace/p1">重新进入工作流</Link>} />
            <Route path="workspace/:id" element={null} />
            <Route path="map" element={<Link to="/app/workspace">左侧工作空间</Link>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    const input = screen.getByLabelText('未保存内容');
    fireEvent.change(input, { target: { value: '尚未保存的提示词和编辑' } });

    fireEvent.click(screen.getByText('全屏地图'));
    expect(document.querySelector('.workspace-keepalive')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(screen.getByText('左侧工作空间'));
    expect(document.querySelector('.workspace-keepalive')).not.toBeNull();
    expect(document.querySelector('.workspace-keepalive')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(screen.getByText('重新进入工作流'));
    expect(screen.getByLabelText('未保存内容')).toBe(input);
    expect((input as HTMLInputElement).value).toBe('尚未保存的提示词和编辑');
  });
});
