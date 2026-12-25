import { afterEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Users from '@/app/super-admin/users/page';
import Dashboard from '@/app/super-admin/page';

vi.mock('./super-admin', () => ({ isSuperAdmin: async () => true }));
vi.mock('@/app/super-admin/directory', () => ({
  loadDirectory: async () => ({
    ownerId: 'platform',
    accounts: [
      { id: 'a', name: 'North', owner_user_id: '0', created_at: '2026-01-01' },
    ],
    members: Array.from({ length: 13 }, (_, i) => ({
      user_id: String(i),
      account_id: 'a',
      account_role: i ? 'admin' : 'owner',
      email: 'user' + i + '@example.org',
      full_name: 'User ' + String(i).padStart(2, '0'),
      confirmed: true,
    })),
  }),
}));
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({}) }));
vi.mock('@/lib/supabase/paged-query', () => ({
  fetchAllPages: async () => [],
}));
vi.mock('@/app/super-admin/profile-controls', () => ({
  ProfileControl: ({ operation }: { operation: string }) =>
    'control-' + operation,
}));
vi.mock('@/app/super-admin/invite-form', () => ({
  InviteForm: () => 'invite-form',
}));
afterEach(() => vi.unstubAllEnvs());

it('renders monitoring without user actions', async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test');
  const html = renderToStaticMarkup(
    await Dashboard({ searchParams: Promise.resolve({}) })
  );
  expect(html).toContain('North');
  expect(html).not.toMatch(/control-|invite-form|Profiles/);
});
it('shows the user grid with pagination and role search', async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test');
  const page = async (params: { q?: string; page?: string }) =>
    renderToStaticMarkup(
      await Users({ searchParams: Promise.resolve(params) })
    );
  const first = await page({});
  expect(first.match(/control-edit/g)).toHaveLength(12);
  expect(first).toContain('invite-form');
  expect(first).toContain('/super-admin/users?page=2');
  expect(await page({ page: '2' })).toContain('User 12');
  expect((await page({ q: 'OWNER' })).match(/control-edit/g)).toHaveLength(1);
});
it('preserves old profile bookmarks', async () => {
  await expect(
    Dashboard({
      searchParams: Promise.resolve({ tab: 'profiles', q: 'North', page: '2' }),
    })
  ).rejects.toMatchObject({
    digest: expect.stringContaining('/super-admin/users?q=North&page=2'),
  });
});
