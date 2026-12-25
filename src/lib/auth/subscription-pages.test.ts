import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import Packages from '@/app/super-admin/packages/page';
import Details from '@/app/super-admin/subscriptions/[accountId]/page';
import Subscriptions from '@/app/super-admin/subscriptions/page';
import { subscriptionListing } from '@/app/super-admin/subscriptions/listing';
import { resolveSubscriptionLifecycle } from '@/lib/subscriptions/lifecycle';
import type { Term } from '@/app/super-admin/packages/model';

const mocks = vi.hoisted(() => ({
  allowed: vi.fn(),
  load: vi.fn(),
  admin: vi.fn(),
  detail: vi.fn(),
  missingState: vi.fn(),
}));
vi.mock('./super-admin', () => ({ isSuperAdmin: mocks.allowed }));
vi.mock('@/app/super-admin/packages/data', () => ({
  loadPackageCoverage: mocks.load,
}));
vi.mock('@/app/super-admin/subscriptions/data', () => ({
  loadSubscriptionDetails: mocks.detail,
  loadActivity: async () => [],
  missingAdminState: mocks.missingState,
}));
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: mocks.admin }));
function mockAdminState(error: { code: string; message: string } | null) {
  const query = {
    select: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: error ? null : [], error }),
  };
  mocks.admin.mockReturnValue({ from: () => query });
}
vi.mock('@/app/super-admin/packages/controls', () => ({
  PackageControl: ({ kind }: { kind: string }) => 'control-' + kind,
}));
vi.mock('@/app/super-admin/packages/package-grid', () => ({
  PackageGrid: ({ activeCounts }: { activeCounts: Record<string, number> }) =>
    'current-' + activeCounts.p,
}));
vi.mock('@/app/super-admin/subscriptions/admin-control', () => ({
  AdminControl: () => 'Manage',
}));
vi.mock(
  '@/app/super-admin/subscriptions/activity-history',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('@/app/super-admin/subscriptions/activity-history')
    >()),
    ActivityHistory: () => 'History',
  })
);

const today = '2028-03-01';
const term: Term = {
  id: 'term',
  package_id: 'p',
  account_id: 'a',
  starts_on: '2028-01-01',
  expires_on: '2028-03-31',
  snapshot: {
    name: 'Booked',
    currency: 'INR',
    price: 250,
    months: 3,
    capacity_limits: { max_users: 5 },
  },
};
const next = {
  ...term,
  id: 'next',
  starts_on: term.expires_on,
  expires_on: '2028-12-01',
  snapshot: { ...term.snapshot, name: 'Prepaid' },
};
const ended = { ...term, expires_on: today };
function row(name: string, terms: Term[], suspended = false) {
  return {
    id: name,
    name,
    email: name + '@example.org',
    admin: { suspended },
    ...resolveSubscriptionLifecycle(terms, today),
  };
}
const rows = [
  row('Alpha', [term, next], true),
  row('Beta', [{ ...term, is_trial: true, expires_on: '2028-04-02' }]),
  row('Delta', [ended]),
  row('Gamma', [
    {
      ...ended,
      snapshot: {
        ...term.snapshot,
        commercial_policies: { grace_period_days: 3 },
      },
    },
  ]),
  row(
    'Epsilon',
    [
      {
        ...ended,
        snapshot: {
          ...term.snapshot,
          commercial_policies: { expiry_action: 'suspend' },
        },
      },
    ],
    true
  ),
  row('Zulu', []),
];

it('counts all workspaces before filtering and keeps independent indicators', () => {
  const result = subscriptionListing(
    rows,
    { q: 'PREPAID', status: 'expiring', plan: 'p', renewal: 'scheduled' },
    today
  );
  expect(Object.fromEntries(result.cards.map((c) => [c.key, c.count]))).toEqual(
    {
      all: 6,
      unassigned: 1,
      active: 1,
      trial: 1,
      expiring: 1,
      expired: 1,
      grace: 1,
      suspended: 2,
    }
  );
  expect(result.items).toEqual([rows[0]]);
  expect(result.items[0].remainingDays).toBe(30);
  expect(rows[2].remainingDays).toBe(0);
  expect(
    subscriptionListing(rows, { status: 'suspended' }, today).items
  ).toEqual([rows[0], rows[4]]);
  expect(
    subscriptionListing(rows, { sort: 'latest' }, today).items.at(-1)?.name
  ).toBe('Zulu');
  expect(
    subscriptionListing(rows, { status: 'active', renewal: 'none' }, today)
      .items
  ).toHaveLength(0);
});

it('checks each page before loading service role data', async () => {
  mocks.allowed.mockResolvedValue(false);
  for (const page of [Packages, Subscriptions]) {
    await expect(
      page({ searchParams: Promise.resolve({}) })
    ).rejects.toMatchObject({ digest: expect.stringContaining('404') });
  }
  expect(mocks.load).not.toHaveBeenCalled();
  expect(mocks.admin).not.toHaveBeenCalled();
});

it('keeps catalog counts and routes previous workspace bookmarks to subscriptions', async () => {
  mocks.allowed.mockResolvedValue(true);
  mocks.load.mockResolvedValue({
    today,
    plans: [{ id: 'p' }],
    workspaces: rows,
  });
  const html = renderToStaticMarkup(
    await Packages({ searchParams: Promise.resolve({}) })
  );
  expect(html).toContain('current-2');
  expect(html).toContain('/super-admin/subscriptions');
  expect(html).not.toMatch(
    /Workspace subscriptions|Alpha@example|control-subscription/
  );
  expect(mocks.admin).not.toHaveBeenCalled();
  await expect(
    Packages({ searchParams: Promise.resolve({ q: 'Growth', page: '2' }) })
  ).rejects.toMatchObject({
    digest: expect.stringContaining(
      '/super-admin/subscriptions?q=Growth&page=2'
    ),
  });
});

it('renders booked and scheduled snapshots with existing controls and keeps filters when paging', async () => {
  mocks.allowed.mockResolvedValue(true);
  mockAdminState(null);
  const workspaces = Array.from({ length: 16 }, (_, i) =>
    row('Team' + String(i).padStart(2, '0'), [term, next])
  );
  mocks.load.mockResolvedValue({
    today,
    plans: [
      { id: 'p', name: 'Live', available: true, revision: 'r' },
      { id: 'q', name: 'Other', available: true, revision: 'r2' },
    ],
    workspaces,
  });
  const page = async (n: string) =>
    renderToStaticMarkup(
      await Subscriptions({
        searchParams: Promise.resolve({
          q: '@example',
          sort: 'reverse',
          status: 'active',
          renewal: 'scheduled',
          plan: 'p',
          page: n,
        }),
      })
    );
  const html = await page('1');
  for (const text of [
    '/super-admin/packages',
    'Team15@example.org',
    'Booked',
    'Prepaid',
    'Saved settings',
    'Renewal settings',
    'control-subscription',
    'control-schedule',
    'History',
    'Manage',
    'page=2',
    'q=%40example',
    'status=active',
    'renewal=scheduled',
    'sort=reverse',
    'plan=p',
  ])
    expect(html).toContain(text);
  expect(html).not.toMatch(/Team00@example|control-catalog|control-trial/);
  expect(await page('2')).toContain('Team00@example.org');
});

const accountId = '12345678-1234-1234-1234-123456789abc';
const params = Promise.resolve({ accountId });

it('protects subscription details before accessing the workspace', async () => {
  mocks.allowed.mockResolvedValue(false);
  await expect(Details({ params })).rejects.toMatchObject({
    digest: expect.stringContaining('404'),
  });
  mocks.allowed.mockResolvedValue(true);
  await expect(
    Details({ params: Promise.resolve({ accountId: 'invalid' }) })
  ).rejects.toMatchObject({ digest: expect.stringContaining('404') });
  expect(mocks.detail).not.toHaveBeenCalled();
});

it('shows saved settings for each term and isolates administrative notes', async () => {
  mocks.allowed.mockResolvedValue(true);
  const current = {
    ...term,
    snapshot: {
      ...term.snapshot,
      monthly_limits: { messages: 0 },
      capacity_limits: { max_users: 5, storage_mb: null },
      feature_permissions: { broadcasts: false },
      commercial_policies: { support_level: 'priority' },
    },
  } as const;
  const past = {
    ...term,
    id: 'old',
    starts_on: '2027-01-01',
    expires_on: term.starts_on,
    snapshot: {
      ...term.snapshot,
      name: 'Previous',
      capacity_limits: { max_users: 99 },
    },
  };
  mocks.detail.mockResolvedValue({
    today,
    plans: [],
    account: { id: accountId, name: 'North', created_at: today },
    email: 'owner@example.org',
    lifecycle: resolveSubscriptionLifecycle([past, current, next], today),
    past: [past],
    history: [
      {
        action: 'note',
        event_id: 'note',
        reason: 'Internal review',
        created_at: today,
      },
      {
        action: 'renewal',
        event_id: 'renewal',
        reason: 'Paid renewal',
        created_at: today,
      },
    ],
  });
  const html = renderToStaticMarkup(await Details({ params }));
  expect(mocks.detail).toHaveBeenCalledWith(accountId);
  const currentSection = html.split('Scheduled renewals')[0];
  for (const text of [
    'Booked',
    'Unlimited',
    'Disabled (0)',
    'Priority'.toLowerCase(),
    'Unspecified',
    'owner@example.org',
    '30 days left',
  ])
    expect(currentSection).toContain(text);
  expect(currentSection).not.toMatch(/Prepaid|Previous|>99</);
  expect(html.split('Historical terms')[0]).toContain('Prepaid');
  expect(html.split('Historical terms')[1]).toContain('Previous');
  expect(html.split('Administrative notes')[1]).toContain('Internal review');
  expect(html.split('Administrative notes')[1]).not.toContain('Paid renewal');
});

it('keeps coverage visible and hides changes when the administration schema is missing', async () => {
  mocks.allowed.mockResolvedValue(true);
  mocks.load.mockResolvedValue({
    today,
    plans: [{ id: 'p', available: true, revision: 'r' }],
    workspaces: rows,
  });
  mocks.missingState.mockReturnValue(true);
  mockAdminState({ code: 'PGRST205', message: 'subscription_admin_state' });
  try {
    const html = renderToStaticMarkup(
      await Subscriptions({ searchParams: Promise.resolve({}) })
    );
    expect(html).toContain('Read-only view');
    expect(html).toContain('Booked');
    expect(html).not.toMatch(/control-subscription|Manage<|>History</);
  } finally {
    mocks.missingState.mockReset();
  }
});
