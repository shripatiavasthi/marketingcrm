import { resolveSubscriptionLifecycle } from '@/lib/subscriptions/lifecycle';
import { afterEach, expect, it, vi } from 'vitest';
import {
  readPlan,
  packageDetails,
  packageCopyName,
  duration,
  money,
  type Term,
} from '@/app/super-admin/packages/model';
import {
  savePackage,
  assignPackage,
  assignTrial,
  manageSubscription,
} from '@/app/super-admin/packages/actions';

const mocks = vi.hoisted(() => ({
  allowed: vi.fn(),
  db: vi.fn(),
  rpc: vi.fn(),
  insert: vi.fn(),
}));
vi.mock('./super-admin', () => ({ isSuperAdmin: mocks.allowed }));
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: mocks.db }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
afterEach(() => vi.unstubAllEnvs());

function plan(overrides: Record<string, string> = {}) {
  const f = new FormData();
  for (const [key, value] of Object.entries({
    name: 'Growth',
    price: '2499.50',
    currency: 'INR',
    months: '6',
    features: 'Inbox\n Team seats \nInbox',
    available: 'on',
    confirmed: 'on',
    ...overrides,
  }))
    f.set(key, value);
  return f;
}
it('saves full-term pricing and unique feature lines', async () => {
  mocks.allowed.mockResolvedValue(true);
  mocks.db.mockReturnValue({ from: () => ({ insert: mocks.insert }) });
  mocks.insert.mockResolvedValue({ error: null });
  expect((await savePackage({}, plan())).success).toBeTruthy();
  expect(mocks.insert).toHaveBeenCalledWith({
    name: 'Growth',
    description: '',
    currency: 'INR',
    price: 2499.5,
    months: 6,
    features: ['Inbox', 'Team seats'],
    available: true,
  });
  expect(duration(6)).toBe('6 months');
  expect(duration(12)).toBe('1 year');
  expect(money({ price: 12.45, currency: 'INR' })).toContain('12.45');
});
it.each<Record<string, string>>([
  { name: ' ' },
  { currency: 'XXX' },
  { price: '-1' },
  { price: '2.675' },
  { price: '' },
  { months: '0' },
  { months: '1.5' },
  { months: '121' },
  { months: '0xC' },
  { months: '1e2' },
  { features: ' \n ' },
])('rejects invalid plan %j', (fields) => {
  expect(readPlan(plan(fields)).error).toBeTruthy();
});
it('protects catalog and subscription writes before connecting', async () => {
  mocks.allowed.mockResolvedValue(false);
  expect((await savePackage({}, plan())).error).toMatch(/Super admin/);
  expect((await assignPackage({}, plan())).error).toMatch(/Super admin/);
  expect((await assignTrial({}, plan())).error).toMatch(/Super admin/);
  expect((await manageSubscription(plan())).error).toMatch(/Super admin/);
  expect(mocks.db).not.toHaveBeenCalled();
});
it('passes the selected revision, prior term and server-side product owner to the renewal transaction', async () => {
  const owner = crypto.randomUUID(),
    workspace = crypto.randomUUID(),
    id = crypto.randomUUID(),
    revision = crypto.randomUUID(),
    previous = crypto.randomUUID();
  vi.stubEnv('SUPER_ADMIN_USER_ID', owner);
  mocks.allowed.mockResolvedValue(true);
  mocks.db.mockReturnValue({ rpc: mocks.rpc });
  mocks.rpc.mockResolvedValue({ data: '2028-01-01', error: null });
  const result = await assignPackage(
    {},
    plan({
      workspace,
      plan: id + ':' + revision,
      previous,
      reason: '  Approved renewal  ',
      product_owner: workspace,
    })
  );
  expect(result.success).toContain('2028');
  expect(mocks.rpc).toHaveBeenCalledWith('add_subscription_term', {
    workspace,
    selected_package: id,
    expected_revision: revision,
    previous_term: previous,
    booking_reason: 'Approved renewal',
    product_owner: owner,
  });
});
const first: Term = {
  id: 'one',
  account_id: 'w',
  package_id: 'p',
  starts_on: '2026-01-01',
  expires_on: '2026-07-01',
  snapshot: { name: 'Growth', price: 1999, currency: 'INR', months: 6 },
};
it('tracks expiry at the UTC date boundary', () => {
  expect(resolveSubscriptionLifecycle([], '2026-01-01').status).toBe(
    'Unassigned'
  );
  expect(resolveSubscriptionLifecycle([first], '2026-06-01')).toMatchObject({
    status: 'Active',
    expiringSoon: true,
  });
  expect(resolveSubscriptionLifecycle([first], '2026-07-01').status).toBe(
    'Expired'
  );
});
it('keeps the original plan until the renewal begins', () => {
  const next = {
    ...first,
    id: 'two',
    package_id: 'q',
    starts_on: '2026-07-01',
    expires_on: '2027-07-01',
  };
  expect(
    resolveSubscriptionLifecycle([next, first], '2026-06-30')
  ).toMatchObject({
    current: first,
    upcoming: [next],
    latest: next,
    status: 'Active',
  });
  expect(
    resolveSubscriptionLifecycle([first, next], '2026-07-01').current
  ).toEqual(next);
});

const configuration = {
  capacity_limits: { max_users: 0, max_contacts: null, storage_mb: 1024 },
  monthly_limits: { messages: 500, ai_requests: null },
  feature_permissions: { flows: false, ai_assistant: true },
  commercial_policies: {
    trial_days: 0,
    grace_period_days: 7,
    allow_early_renewal: false,
    expiry_action: 'read_only',
    support_level: 'priority',
  },
} as const;

it('persists all four sections independently from package copy and price', async () => {
  const form = plan({ description: 'Original description' });
  for (const [section, values] of Object.entries(configuration))
    form.set(section, JSON.stringify(values));
  mocks.allowed.mockResolvedValue(true);
  mocks.db.mockReturnValue({ from: () => ({ insert: mocks.insert }) });
  mocks.insert.mockResolvedValue({ error: null });
  expect((await savePackage({}, form)).success).toBeTruthy();
  expect(mocks.insert).toHaveBeenCalledWith(
    expect.objectContaining({
      ...configuration,
      features: ['Inbox', 'Team seats'],
      description: 'Original description',
      price: 2499.5,
      months: 6,
    })
  );
});
it.each([
  ['capacity_limits', 'null'],
  ['capacity_limits', '[]'],
  ['capacity_limits', '{"max_users":-1}'],
  ['capacity_limits', '{"max_contacts":"0"}'],
  ['capacity_limits', '{"max_users":9007199254740992}'],
  ['monthly_limits', '{"broadcasts":1.2}'],
  ['monthly_limits', '{"max_users":2}'],
  ['feature_permissions', '{"flows":"false"}'],
  ['feature_permissions', '{"webhooks":null}'],
  ['feature_permissions', '{"__proto__":false}'],
  ['commercial_policies', '{'],
  ['commercial_policies', '{"expiry_action":"delete"}'],
  ['commercial_policies', '{"support_level":true}'],
  ['commercial_policies', '{"trial_days":null}'],
  ['commercial_policies', '{"allow_upgrade":1}'],
])('rejects invalid %s configuration %s', (key, raw) => {
  expect(readPlan(plan({ [key]: raw })).error).toBeTruthy();
});
it('distinguishes omitted legacy fields from intentionally cleared configuration', () => {
  const legacy = readPlan(plan()).values;
  for (const field of Object.keys(configuration))
    expect(legacy).not.toHaveProperty(field);
  expect(
    readPlan(plan({ capacity_limits: '{}' })).values?.capacity_limits
  ).toEqual({});
  const duplicate = plan({ capacity_limits: '{}' });
  duplicate.append('capacity_limits', '{"max_users":3}');
  expect(readPlan(duplicate).error).toBeTruthy();
});
it('keeps old terms unconfigured until a configured renewal starts', () => {
  const renewal = {
    ...first,
    id: 'renewed',
    starts_on: first.expires_on,
    expires_on: '2027-01-01',
    snapshot: { ...first.snapshot, ...configuration },
  };
  expect(
    resolveSubscriptionLifecycle([first, renewal], '2026-06-30').current
      ?.snapshot
  ).toEqual(first.snapshot);
  expect(
    resolveSubscriptionLifecycle([first, renewal], '2026-07-01').current
      ?.snapshot
  ).toMatchObject(configuration);
});

it('reports all invalid detail fields together for the package editor', () => {
  const form = plan({
    name: '   ',
    price: '9.99',
    currency: 'JPY',
    features: ' ',
    months: '121',
  });
  const { errors } = packageDetails(form);
  expect(Object.keys(errors)).toEqual(['name', 'features', 'price', 'months']);
  expect(readPlan(form).error).toBe(errors.name);
  form.set('currency', 'INR');
  expect(packageDetails(form).errors.price).toBeUndefined();
});

it('accepts zero full-term prices and preserves descriptive lines on edit', () => {
  const form = plan({
    price: '0.00',
    currency: 'JPY',
    months: '120',
    features: 'Inbox\nSupport',
  });
  expect(packageDetails(form).errors).toEqual({});
  expect(readPlan(form).values).toMatchObject({
    price: 0,
    months: 120,
    features: ['Inbox', 'Support'],
  });
});

it('suggests unique copy names within the same duration and currency', () => {
  const source = {
    ...readPlan(plan()).values!,
    id: 'source',
    revision: 'original',
  };
  const first = { ...source, name: 'Growth (COPY)' };
  expect(packageCopyName(source, [source, first])).toBe('Growth (copy 2)');
  expect(
    packageCopyName(source, [
      { ...first, months: 12 },
      { ...first, currency: 'USD' },
    ])
  ).toBe('Growth (copy)');
  expect(packageCopyName({ ...source, name: 'A'.repeat(80) }, [])).toHaveLength(
    80
  );
});

it('rejects incomplete edit identities and malformed selections before accessing the catalog', async () => {
  mocks.allowed.mockResolvedValue(true);
  const id = crypto.randomUUID();
  expect((await savePackage({}, plan({ revision: id }))).error).toBeTruthy();
  const ambiguous = plan({ id, revision: id });
  ambiguous.append('id', crypto.randomUUID());
  expect((await savePackage({}, ambiguous)).error).toBeTruthy();
  expect(
    (
      await assignPackage(
        {},
        plan({ workspace: id, plan: id + ':' + id + ':extra' })
      )
    ).error
  ).toBeTruthy();
  expect(mocks.db).not.toHaveBeenCalled();
});

it.each([
  { action: 'suspend', reason: '  ' },
  { action: 'suspend', reason: 'test', confirmed: '' },
  { action: 'reactivate', notes: '  ' },
  { action: 'reactivate', notes: 'Review', confirmed: '' },
  { action: 'suspend', reason: 'x'.repeat(501) },
  { action: 'reactivate', reason: 'not permitted' },
  { action: 'note', notes: '   ' },
  { action: 'note', notes: 'x'.repeat(2001) },
  { action: 'delete' },
  { action: 'reactivate', version: '-1' },
  { action: 'reactivate', account_id: 'unknown' },
] as Record<string, string>[])(
  'rejects invalid subscription administration input %#',
  async (fields) => {
    mocks.allowed.mockResolvedValue(true);
    vi.stubEnv('SUPER_ADMIN_USER_ID', crypto.randomUUID());
    const result = await manageSubscription(
      plan({ account_id: crypto.randomUUID(), version: '1', ...fields })
    );
    expect(result.error).toBeTruthy();
    expect(mocks.db).not.toHaveBeenCalled();
  }
);

it.each(['note', 'suspend', 'reactivate'])(
  'records %s with server identity and account version',
  async (action) => {
    const actor = crypto.randomUUID(),
      account = crypto.randomUUID();
    vi.stubEnv('SUPER_ADMIN_USER_ID', ' ' + actor + ' ');
    mocks.allowed.mockResolvedValue(true);
    mocks.db.mockReturnValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ error: null });
    const reason = action === 'suspend' ? 'Review' : '';
    const result = await manageSubscription(
      plan({
        account_id: account,
        actor_id: account,
        action,
        version: '4',
        reason,
        notes: '  internal  ',
      })
    );
    expect(result.success).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledWith('record_subscription_admin_event', {
      p_account_id: account,
      p_actor_id: actor,
      p_action: action,
      p_expected_version: 4,
      p_reason: reason || null,
      p_notes: 'internal',
    });
  }
);

it('reports stale administrative versions without overwriting newer history', async () => {
  vi.stubEnv('SUPER_ADMIN_USER_ID', crypto.randomUUID());
  mocks.allowed.mockResolvedValue(true);
  mocks.db.mockReturnValue({ rpc: mocks.rpc });
  mocks.rpc.mockResolvedValue({ error: { code: 'P7701' } });
  const result = await manageSubscription(
    plan({
      account_id: crypto.randomUUID(),
      version: '2',
      action: 'reactivate',
      notes: 'Review completed',
    })
  );
  expect(result.error).toMatch(/Refresh/);
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
});

it('assigns an explicit trial without trusting submitted dates, duration or actor', async () => {
  const owner = crypto.randomUUID(),
    workspace = crypto.randomUUID(),
    id = crypto.randomUUID(),
    revision = crypto.randomUUID();
  vi.stubEnv('SUPER_ADMIN_USER_ID', owner);
  mocks.allowed.mockResolvedValue(true);
  mocks.db.mockReturnValue({ rpc: mocks.rpc });
  mocks.rpc.mockResolvedValue({ data: '2028-03-01', error: null });
  const result = await assignTrial(
    {},
    plan({
      workspace,
      plan: id + ':' + revision,
      reason: 'Evaluation',
      trial_days: '999',
      expires_on: '2035-04-01',
      product_owner: workspace,
    })
  );
  expect(result.success).toContain('Trial started');
  expect(mocks.rpc).toHaveBeenCalledWith('assign_subscription_trial', {
    workspace,
    selected_package: id,
    expected_revision: revision,
    previous_term: null,
    booking_reason: 'Evaluation',
    product_owner: owner,
  });
});

it.each(['P7801', 'P7802', 'P7803'])(
  'reports rejected trial bookings (%s)',
  async (code) => {
    vi.stubEnv('SUPER_ADMIN_USER_ID', crypto.randomUUID());
    mocks.allowed.mockResolvedValue(true);
    mocks.db.mockReturnValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ error: { code } });
    const result = await assignTrial(
      {},
      plan({
        workspace: crypto.randomUUID(),
        reason: 'Evaluation',
        plan: crypto.randomUUID() + ':' + crypto.randomUUID(),
      })
    );
    expect(result.error).toMatch(/trial/i);
    expect(result.success).toBeUndefined();
  }
);

it('rejects oversized booking reasons before writing any term', async () => {
  mocks.allowed.mockResolvedValue(true);
  const form = plan({
    workspace: crypto.randomUUID(),
    plan: crypto.randomUUID() + ':' + crypto.randomUUID(),
    reason: 'x'.repeat(501),
  });
  expect((await assignPackage({}, form)).error).toMatch(/reason/);
  expect((await assignTrial({}, form)).error).toMatch(/reason/);
  expect(mocks.db).not.toHaveBeenCalled();
});

it.each([
  { reason: '  ', confirmed: 'on' },
  { reason: 'Review', confirmed: '' },
])('requires a reason and confirmation for bookings %#', async (fields) => {
  mocks.allowed.mockResolvedValue(true);
  const form = plan({
    workspace: crypto.randomUUID(),
    plan: crypto.randomUUID() + ':' + crypto.randomUUID(),
    ...fields,
  });
  expect((await assignPackage({}, form)).error).toBeTruthy();
  expect((await assignTrial({}, form)).error).toBeTruthy();
  expect(mocks.db).not.toHaveBeenCalled();
});
