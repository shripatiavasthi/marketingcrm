import { afterEach, expect, it, vi } from 'vitest';
import { inviteUser } from '@/app/(dashboard)/settings/users/actions';
import { isSuperAdmin } from './super-admin';

const { getUser, invite } = vi.hoisted(() => ({
  getUser: vi.fn(),
  invite: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser } }),
}));
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({ auth: { admin: { inviteUserByEmail: invite } } }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
});

it('defaults to no administrator', async () => {
  vi.stubEnv('SUPER_ADMIN_USER_ID', '');
  expect(await isSuperAdmin()).toBe(false);
  expect(getUser).not.toHaveBeenCalled();
});

it.each([null, { id: 'other', user_metadata: { role: 'super_admin' } }])(
  'rejects unauthorized direct submissions for %j',
  async (user) => {
    vi.stubEnv('SUPER_ADMIN_USER_ID', 'admin');
    getUser.mockResolvedValue({ data: { user } });
    const form = new FormData();
    form.set('email', 'test@example.org');
    expect(await inviteUser('', form)).toMatch(/access required/);
    expect(invite).not.toHaveBeenCalled();
  }
);

it('validates input and invites only by email for the configured admin', async () => {
  vi.stubEnv('SUPER_ADMIN_USER_ID', 'admin');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test');
  getUser.mockResolvedValue({ data: { user: { id: 'admin' } } });
  invite.mockResolvedValue({ error: null });
  const form = new FormData();
  form.set('email', 'invalid');
  expect(await inviteUser('', form)).toMatch(/valid email/);
  expect(invite).not.toHaveBeenCalled();
  form.set('email', ' test@example.org ');
  form.set('role', 'super_admin');
  expect(await inviteUser('', form)).toMatch(/sent/);
  expect(invite).toHaveBeenCalledWith('test@example.org');
});
