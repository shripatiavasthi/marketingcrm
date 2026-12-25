import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { manageProfile } from '@/app/super-admin/profile-actions';

const mocks = vi.hoisted(() => ({
  allowed: vi.fn(),
  createUser: vi.fn(),
  updateUserById: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  single: vi.fn(),
}));
vi.mock('./super-admin', () => ({ isSuperAdmin: mocks.allowed }));
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    auth: { admin: mocks },
    rpc: mocks.rpc,
    from: mocks.from,
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const account = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const password = 'test-only-password';
const fields = {
  id,
  account,
  name: 'Example',
  email: 'test@example.org',
  role: 'admin',
  previousRole: 'admin',
  password,
  confirm: password,
};
function run(operation: string, overrides: Record<string, string> = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    ...fields,
    operation,
    ...overrides,
  }))
    form.set(key, value);
  return manageProfile({}, form);
}
const query = {
  select: vi.fn().mockReturnThis(),
  update: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  single: mocks.single,
};
beforeEach(() => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test');
  vi.stubEnv('SUPER_ADMIN_USER_ID', account);
  mocks.allowed.mockResolvedValue(true);
  mocks.from.mockReturnValue(query);
  mocks.createUser.mockResolvedValue({ data: { user: { id } } });
  mocks.updateUserById.mockResolvedValue({ error: null });
  mocks.single.mockResolvedValue({
    data: { account_id: account, account_role: 'admin' },
  });
});
afterEach(() => vi.unstubAllEnvs());
it.each(['create', 'edit', 'email', 'password', 'delete'])(
  'rejects unauthorized %s submissions',
  async (op) => {
    mocks.allowed.mockResolvedValue(false);
    expect((await run(op)).error).toMatch(/access required/);
    for (const fn of [
      mocks.from,
      mocks.rpc,
      mocks.createUser,
      mocks.updateUserById,
    ])
      expect(fn).not.toHaveBeenCalled();
  }
);
it('creates a confirmed workspace admin without inviting', async () => {
  expect((await run('create')).success).toBeTruthy();
  expect(mocks.createUser).toHaveBeenCalledWith({
    email: fields.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: 'Example' },
    app_metadata: {
      platform_created: true,
      initial_workspace_id: account,
      initial_member_role: 'admin',
    },
  });
});
it('creates a new owner without workspace placement', async () => {
  mocks.single.mockResolvedValueOnce({ data: { account_role: 'owner' } });
  expect((await run('create', { account: '' })).success).toBeTruthy();
  expect(mocks.createUser.mock.calls[0][0].app_metadata).toEqual({
    platform_created: true,
  });
});
it('reports unexpected workspace placement', async () => {
  mocks.single.mockResolvedValueOnce({ data: { owner_user_id: id } });
  mocks.single.mockResolvedValueOnce({ data: { account_role: 'owner' } });
  expect((await run('create')).error).toMatch(/could not be verified/);
});
it('rejects attempts to assign ownership', async () => {
  for (const op of ['create', 'edit'])
    expect((await run(op, { role: 'owner' })).error).toBeTruthy();
  expect(mocks.createUser).not.toHaveBeenCalled();
  expect(query.update).not.toHaveBeenCalled();
});
it('edits a member within the expected workspace and role', async () => {
  expect((await run('edit', { role: 'viewer' })).success).toBeTruthy();
  expect(query.update).toHaveBeenCalledWith({
    full_name: 'Example',
    account_role: 'viewer',
  });
  expect(query.eq.mock.calls).toEqual([
    ['user_id', id],
    ['account_id', account],
    ['account_role', 'admin'],
  ]);
});
it('keeps password and email changes separate', async () => {
  expect((await run('password', { confirm: 'wrong' })).error).toMatch(/match/);
  expect(mocks.updateUserById).not.toHaveBeenCalled();
  expect((await run('password')).success).toBeTruthy();
  expect((await run('email')).success).toBeTruthy();
  expect(mocks.updateUserById.mock.calls).toEqual([
    [id, { password, email_confirm: true }],
    [id, { email: fields.email, email_confirm: true }],
  ]);
});
it('protects the current super admin and passes deletion confirmation to the database', async () => {
  expect((await run('delete', { id: account.toUpperCase() })).error).toMatch(
    /cannot delete/
  );
  expect(mocks.rpc).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValueOnce({ error: { code: 'P7102' } });
  expect((await run('delete')).error).toMatch(/other workspace members/);
  expect(mocks.rpc).toHaveBeenCalledWith('platform_delete_profile', {
    target: id,
    expected_account: account,
    expected_role: 'admin',
    expected_email: fields.email,
  });
});

it('blocks member creation in the product owner workspace', async () => {
  mocks.single.mockResolvedValueOnce({ data: { owner_user_id: account } });
  expect((await run('create')).error).toMatch(/subscriber workspace/);
  expect(mocks.createUser).not.toHaveBeenCalled();
});
it.each(['email', 'password', 'edit'])(
  'rejects %s targeting the product owner',
  async (op) => {
    expect((await run(op, { id: account })).error).toMatch(/product owner/);
    expect(mocks.updateUserById).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  }
);
