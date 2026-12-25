import { afterEach, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { inviteUser } from '@/app/super-admin/actions';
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
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://crm.example.org/');
  getUser.mockResolvedValue({ data: { user: { id: 'admin' } } });
  invite.mockResolvedValue({ error: null });
  const form = new FormData();
  form.set('email', 'invalid');
  expect(await inviteUser('', form)).toMatch(/valid email/);
  expect(invite).not.toHaveBeenCalled();
  form.set('email', ' test@example.org ');
  form.set('role', 'super_admin');
  expect(await inviteUser('', form)).toMatch(/sent/);
  expect(invite).toHaveBeenCalledWith('test@example.org', {
    redirectTo: 'https://crm.example.org',
  });
  expect(revalidatePath).toHaveBeenCalledWith('/super-admin');
  expect(revalidatePath).toHaveBeenCalledWith('/super-admin/users');
});

it.each([
  ['crm.vercel.app', [{ redirectTo: 'https://crm.vercel.app' }]],
  [undefined, []],
] as const)(
  'uses the deployment host or Supabase default when the site URL is unset (%s)',
  async (host, options) => {
    vi.stubEnv('SUPER_ADMIN_USER_ID', 'admin');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', undefined);
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', host);
    getUser.mockResolvedValue({ data: { user: { id: 'admin' } } });
    invite.mockResolvedValue({ error: null });
    const form = new FormData();
    form.set('email', 'test@example.org');
    await inviteUser('', form);
    expect(invite).toHaveBeenCalledWith('test@example.org', ...options);
  }
);
