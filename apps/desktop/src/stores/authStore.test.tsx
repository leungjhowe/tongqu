import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { db, runMigrations } from '@tongqu/data-core';
import { hashPassword } from '../../../../packages/data-core/src/auth';
import { useAuthStore } from './authStore';
import Login from '@/pages/Login';
import UserMenu from '@/components/shell/UserMenu';

// Keep the real login form, auth store and IndexedDB adapter; skip decorative animation only.
vi.mock('@gsap/react', () => ({ useGSAP: () => {} }));

beforeEach(async () => {
  await runMigrations();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('tongqu');
    request.onsuccess = () => {
      const connection = request.result;
      const transaction = connection.transaction(['users', 'projects'], 'readwrite');
      transaction.objectStore('users').clear();
      transaction.objectStore('projects').clear();
      transaction.oncomplete = () => { connection.close(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
    };
    request.onerror = () => reject(request.error);
  });
  localStorage.removeItem('tongqu-auth');
  useAuthStore.setState({ user: null, lastGuestUsername: null, isAuthenticated: false, isLoading: false, error: null });
});

describe('guest sign-out and return through the real database adapter', () => {
  it('allows howe to sign in again with the same user ID and projects', async () => {
    expect(await useAuthStore.getState().loginAsGuest('howe')).toBe(true);
    const original = useAuthStore.getState().user!;
    expect(original.isGuest).toBe(true);
    await db.execute(
      'INSERT INTO projects (id, name, owner_id, status) VALUES (?, ?, ?, ?)',
      ['existing-project', 'howe 的项目', original.id, 'active'],
    );

    useAuthStore.getState().logout();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(await useAuthStore.getState().loginAsGuest(' howe ')).toBe(true);
    expect(useAuthStore.getState().user).toEqual(original);
    expect(await db.select('SELECT id FROM projects WHERE owner_id = ?', [original.id]))
      .toEqual([{ id: 'existing-project' }]);
    expect(await db.select('SELECT id FROM users WHERE username = ?', ['howe']))
      .toEqual([{ id: original.id }]);
  });

  it('logs howe in, signs out through the account menu and logs back in through the form', async () => {
    await db.execute(
      'INSERT INTO users (id, username, password_hash, is_guest, created_at) VALUES (?, ?, ?, ?, ?)',
      ['original-howe', 'howe', '!', 1, Date.now()],
    );
    // An already-signed-out user from an older build has no remembered guest name.
    const { unmount } = render(<MemoryRouter initialEntries={['/login']}><Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/app/home" element={<><h1>已回到工作区</h1><UserMenu /></>} />
    </Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /以游客身份进入/ }));
    fireEvent.change(screen.getByLabelText('游客用户名'), { target: { value: 'howe' } });
    fireEvent.click(screen.getByRole('button', { name: '游客进入' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: '已回到工作区' })).toBeTruthy());
    expect(useAuthStore.getState().user).toEqual({ id: 'original-howe', username: 'howe', isGuest: true });

    fireEvent.click(screen.getByRole('button', { name: /howe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: '退出登录' }));
    expect((screen.getByLabelText('游客用户名') as HTMLInputElement).value).toBe('howe');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '游客进入' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: '已回到工作区' })).toBeTruthy());
    expect(useAuthStore.getState().user?.id).toBe('original-howe');
    unmount();

    useAuthStore.getState().logout();
    const signedOutSession = localStorage.getItem('tongqu-auth')!;
    useAuthStore.setState({ lastGuestUsername: null });
    // Restore the persisted signed-out preferences as a page reload would.
    localStorage.setItem('tongqu-auth', signedOutSession);
    await useAuthStore.persist.rehydrate();
    expect(useAuthStore.getState().lastGuestUsername).toBe('howe');
    expect(await useAuthStore.getState().loginAsGuest('howe')).toBe(true);
    expect(useAuthStore.getState().user?.id).toBe('original-howe');
  });

  it('does not let guests access a password account and still verifies its password', async () => {
    const passwordHash = await hashPassword('test-only-password');
    await db.execute(
      'INSERT INTO users (id, username, password_hash, is_guest, created_at) VALUES (?, ?, ?, ?, ?)',
      ['registered-account', 'registered', passwordHash, 0, Date.now()],
    );
    expect(await useAuthStore.getState().loginAsGuest('registered')).toBe(false);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(await useAuthStore.getState().login('registered', 'wrong')).toBe(false);
    expect(await useAuthStore.getState().login('registered', 'test-only-password')).toBe(true);
    expect(useAuthStore.getState().user?.isGuest).toBe(false);
  });
});
