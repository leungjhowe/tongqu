import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import NodeHeading from '../../../packages/workflow-ui/src/NodeHeading';

describe('NodeHeading version picker', () => {
  it('shows saved snapshots and restores the selected version', () => {
    const onRestoreVersion = vi.fn();
    const version = { id: 'v1', createdAt: 1000, title: '文本节点', params: { content: '历史内容' }, prompt: '生成旧版本' };
    render(<NodeHeading title="文本节点" type="text" versions={[version]} onRestoreVersion={onRestoreVersion} />);
    fireEvent.click(screen.getByRole('button', { name: '节点版本，1 个' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /生成旧版本/ }));
    expect(onRestoreVersion).toHaveBeenCalledWith(version);
  });
});
