import type { resolveSubscriptionLifecycle } from '@/lib/subscriptions/lifecycle';
import type { Term } from '../packages/model';
import { paginate, queryText } from '../listing';

type Workspace = ReturnType<typeof resolveSubscriptionLifecycle<Term>> & {
  name: string;
  email?: string | null;
  admin?: { suspended: boolean };
};

export const summaries = {
  all: 'Total workspaces',
  unassigned: 'Unassigned',
  active: 'Active subscriptions',
  trial: 'Trial accounts',
  expiring: 'Expiring soon',
  grace: 'Grace period',
  expired: 'Expired',
  suspended: 'Suspended',
} as const;

export const sorts = {
  newest: 'Newest workspaces',
  name: 'Workspace A–Z',
  reverse: 'Workspace Z–A',
  start: 'Most recent start',
  expiry: 'Earliest expiry',
  latest: 'Latest expiry',
  remaining: 'Fewest days left',
  status: 'Lifecycle status',
} as const;
export const renewals = {
  all: 'All renewals',
  scheduled: 'Scheduled renewal',
  none: 'No scheduled renewal',
};
export type ListingParams = {
  q?: string;
  page?: string;
  status?: string;
  renewal?: string;
  sort?: string;
  plan?: string;
};

function option<T extends string>(
  options: Record<T, string>,
  value: string | undefined,
  fallback: T
): T {
  return typeof value === 'string' && Object.hasOwn(options, value)
    ? (value as T)
    : fallback;
}

function matches(w: Workspace, key: keyof typeof summaries) {
  switch (key) {
    case 'all':
      return true;
    case 'suspended':
      return w.status === 'Suspended' || !!w.admin?.suspended;
    case 'expiring':
      return w.expiringSoon;
    case 'active':
      return w.status === 'Active';
    case 'trial':
      return w.status === 'Trial';
    case 'unassigned':
      return w.status === 'Unassigned';
    case 'expired':
      return w.status === 'Expired';
    case 'grace':
      return w.status === 'Grace period';
  }
}

function compare(a: Workspace, b: Workspace, sort: keyof typeof sorts) {
  switch (sort) {
    case 'name':
      return a.name.localeCompare(b.name);
    case 'reverse':
      return b.name.localeCompare(a.name);
    case 'status':
      return a.status.localeCompare(b.status);
    case 'remaining':
      return (
        Number(!!(b.current || b.previous)) -
          Number(!!(a.current || a.previous)) ||
        a.remainingDays - b.remainingDays
      );
    case 'start':
    case 'expiry':
    case 'latest': {
      const field = sort === 'start' ? 'starts_on' : 'expires_on';
      const left = (a.current ?? a.previous)?.[field];
      const right = (b.current ?? b.previous)?.[field];
      if (!left || !right) return Number(!!right) - Number(!!left);
      return left.localeCompare(right) * (sort === 'expiry' ? 1 : -1);
    }
    case 'newest':
      return 0; // Directory already orders by creation date then ID.
  }
}

export function subscriptionListing<T extends Workspace>(
  rows: T[],
  params: ListingParams,
  today: string
) {
  const q = queryText(params.q);
  const search = q.toLowerCase();
  const status = option(summaries, params.status, 'all');
  const renewal = option(renewals, params.renewal, 'all');
  const sort = option(sorts, params.sort, 'newest');
  const packages = new Map<string, string>();
  for (const { current } of rows) {
    if (current && !packages.has(current.package_id))
      packages.set(
        current.package_id,
        current.snapshot.name +
          ' · ' +
          current.snapshot.months +
          ' mo · ' +
          current.snapshot.currency
      );
  }
  const plan =
    typeof params.plan === 'string' && packages.has(params.plan)
      ? params.plan
      : '';
  const cards = (Object.keys(summaries) as (keyof typeof summaries)[]).map(
    (key) => ({
      key,
      label: summaries[key],
      count: rows.filter((w) => matches(w, key)).length,
    })
  );
  const filtered = rows.filter(
    (w) =>
      matches(w, status) &&
      (!plan || w.current?.package_id === plan) &&
      (renewal === 'all' || w.scheduledRenewal === (renewal === 'scheduled')) &&
      (!search ||
        [
          w.name,
          w.email,
          w.status,
          w.trial && w.trial.expires_on <= today ? 'Trial used' : undefined,
          w.admin?.suspended ? 'Manually suspended' : undefined,
          w.expiringSoon ? 'Expiring soon' : undefined,
          w.scheduledRenewal ? 'Scheduled renewal' : undefined,
          (w.current ?? w.previous)?.snapshot.name,
          ...w.upcoming.map((t) => t.snapshot.name),
        ].some((v) => v?.toLowerCase().includes(search)))
  );
  if (sort !== 'newest') filtered.sort((a, b) => compare(a, b, sort));
  return {
    ...paginate(filtered, params.page, 15),
    q,
    filters: { status, renewal, sort, plan },
    cards,
    total: filtered.length,
    packages: [...packages].sort((a, b) => a[1].localeCompare(b[1])),
  };
}
