import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { notFound } from 'next/navigation';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { Pagination } from '../listing';
import {
  subscriptionListing,
  renewals,
  sorts,
  type ListingParams,
} from './listing';
import {
  Building2,
  CircleDashed,
  CircleCheck,
  Timer,
  Clock3,
  Hourglass,
  CalendarX,
  PauseCircle,
} from 'lucide-react';
import { ConfigurationSummary } from '../packages/configuration-summary';
import type { AdminState } from './admin-control';
import { ActivityHistory } from './activity-history';
import { loadActivity, missingAdminState } from './data';
import { SubscriptionWarning } from './subscription-warning';
import { SubscriptionActions } from './subscription-actions';
import { displayDate, money } from '../packages/model';
import { loadPackageCoverage } from '../packages/data';

export const metadata = { title: 'Subscriptions · Super admin' };
const base = '/super-admin/subscriptions';
const icons = {
  all: Building2,
  unassigned: CircleDashed,
  active: CircleCheck,
  trial: Timer,
  expiring: Clock3,
  grace: Hourglass,
  expired: CalendarX,
  suspended: PauseCircle,
};
const fieldStyle =
  'bg-background min-w-0 max-w-full rounded-lg border px-3 py-2 text-sm';

async function loadSubscriptions() {
  const db = supabaseAdmin();
  let missingState = false;
  const [coverage, states] = await Promise.all([
    loadPackageCoverage(),
    fetchAllPages<AdminState>(async (from, to) => {
      const result = await db
        .from('subscription_admin_state')
        .select('account_id,version,suspended,reason')
        .order('account_id')
        .range(from, to);
      if (missingAdminState(result.error)) {
        missingState = true;
        return { data: [], error: null };
      }
      return result;
    }),
  ]);
  const adminByAccount = new Map(
    states.map((state) => [state.account_id, state])
  );
  return {
    ...coverage,
    missingState,
    workspaces: coverage.workspaces.map((w) => ({
      ...w,
      admin: adminByAccount.get(w.id),
    })),
  };
}

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<ListingParams>;
}) {
  if (!(await isSuperAdmin())) notFound();
  const data = await loadSubscriptions().catch(() => null);
  if (!data)
    return (
      <p role="alert">
        Could not read workspace or subscription data. Check the server
        connection and database permissions.
      </p>
    );
  const { plans, workspaces, today } = data;
  const { items, page, pages, q, filters, cards, total, packages } =
    subscriptionListing(workspaces, await searchParams, today);
  const accountIds = items.map((w) => w.id);
  const history = data.missingState
    ? null
    : await loadActivity(accountIds).catch(() => null);
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">
            Subscriptions
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Assign plans, renew coverage and review workspace activity.
          </p>
        </div>
        <Link
          href="/super-admin/packages"
          className={buttonVariants({ variant: 'outline' })}
        >
          Manage packages
        </Link>
      </header>
      {!history && <SubscriptionWarning missingState={data.missingState} />}
      <section aria-label="Subscription summary" className="space-y-2">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {cards.map(({ key, label, count }) => {
            const Icon = icons[key];
            return (
              <Link
                key={key}
                href={key === 'all' ? base : base + '?status=' + key}
                aria-current={filters.status === key ? 'page' : undefined}
                className="bg-card hover:border-primary/50 aria-[current=page]:border-primary aria-[current=page]:bg-primary/5 rounded-xl border p-3 sm:p-4"
              >
                <p className="text-muted-foreground flex items-center gap-2 text-sm">
                  <Icon className="text-primary size-4 shrink-0" />
                  {label}
                </p>
                <p className="mt-2 text-3xl font-semibold tabular-nums">
                  {data.missingState && key === 'suspended' ? '—' : count}
                </p>
              </Link>
            );
          })}
        </div>
        <p className="text-muted-foreground text-xs">
          Counts cover all workspaces. Expiring soon includes the final 30 days
          of a term. Manual suspension can overlap any status.
        </p>
      </section>
      <section className="bg-card rounded-xl border">
        <header className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">
              Workspace subscriptions{' '}
              <span className="text-muted-foreground text-sm font-normal">
                ({total})
              </span>
            </h2>
            <p className="text-muted-foreground text-xs">
              UTC dates · Expiry is the first uncovered day
            </p>
          </div>
          <form
            key={JSON.stringify([q, filters])}
            role="search"
            action={base}
            className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
          >
            <input
              type="search"
              aria-label="Search workspaces"
              placeholder="Workspace, email, package or status"
              className={fieldStyle + ' sm:col-span-2'}
              name="q"
              defaultValue={q}
              maxLength={120}
            />
            <select
              className={fieldStyle}
              aria-label="Status"
              name="status"
              defaultValue={filters.status}
            >
              {cards.map(({ key, label }) => (
                <option key={key} value={key}>
                  {key === 'all' ? 'All statuses' : label}
                </option>
              ))}
            </select>
            <select
              className={fieldStyle}
              aria-label="Renewal"
              name="renewal"
              defaultValue={filters.renewal}
            >
              {Object.entries(renewals).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <select
              className={fieldStyle + ' xl:col-span-2'}
              aria-label="Current package"
              name="plan"
              defaultValue={filters.plan}
            >
              <option value="">All packages</option>
              {packages.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <select
              className={fieldStyle}
              aria-label="Sort by"
              name="sort"
              defaultValue={filters.sort}
            >
              {Object.entries(sorts).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-3">
              <button
                className={buttonVariants({ className: 'flex-1' })}
                type="submit"
              >
                Apply
              </button>
              <Link
                href={base}
                className="text-sm underline underline-offset-2"
              >
                Reset
              </Link>
            </div>
          </form>
        </header>
        {items.map((w) => {
          const term = w.current ?? w.previous;
          return (
            <div
              key={w.id}
              className="grid gap-4 border-t p-4 text-sm sm:grid-cols-2 sm:p-5 xl:grid-cols-[1.2fr_1fr_1.45fr_1fr]"
            >
              <div className="min-w-0 break-words">
                <h3 className="font-medium">{w.name}</h3>
                <p className="text-muted-foreground">
                  {w.email || 'Owner unavailable'}
                </p>
              </div>
              <div className="min-w-0 break-words">
                <p className="text-muted-foreground mb-1 text-xs">
                  {!w.current && term ? 'Previous package' : 'Current package'}
                </p>
                {term ? (
                  <>
                    <p className="font-medium">
                      {term.snapshot.name} ·{' '}
                      {term.is_trial
                        ? w.current
                          ? 'Trial'
                          : 'Trial used'
                        : money(term.snapshot)}
                    </p>
                    <ConfigurationSummary
                      config={term.snapshot}
                      title="Saved settings"
                    />
                  </>
                ) : (
                  <span className="text-muted-foreground">No package</span>
                )}
                {w.trial && w.trial.id !== term?.id && (
                  <p className="text-muted-foreground mt-1 text-xs">
                    Trial used · {w.trial.snapshot.name} ·{' '}
                    {displayDate(w.trial.starts_on)} –{' '}
                    {displayDate(w.trial.expires_on)}
                  </p>
                )}
              </div>
              <dl className="space-y-1 text-sm tabular-nums">
                <div className="flex flex-wrap gap-x-3">
                  <dt className="text-muted-foreground w-24">Start date</dt>
                  <dd>{term ? displayDate(term.starts_on) : '—'}</dd>
                </div>
                <div className="flex flex-wrap gap-x-3">
                  <dt className="text-muted-foreground w-24">Expiry date</dt>
                  <dd>{term ? displayDate(term.expires_on) : '—'}</dd>
                </div>
                <div className="flex flex-wrap gap-x-3">
                  <dt className="text-muted-foreground w-24">Days left</dt>
                  <dd className="font-medium">
                    {term ? w.remainingDays : '—'}
                  </dd>
                </div>
              </dl>
              <div className="flex flex-col items-start gap-1">
                <span
                  className={
                    'w-fit rounded-full px-2.5 py-1 text-xs font-medium ' +
                    {
                      Active:
                        'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                      Trial: 'bg-primary/10 text-primary',
                      Suspended: 'bg-destructive/10 text-destructive',
                      'Grace period':
                        'bg-amber-500/10 text-amber-700 dark:text-amber-300',
                      Expired: 'bg-destructive/10 text-destructive',
                      Unassigned: 'bg-muted text-muted-foreground',
                    }[w.status]
                  }
                >
                  {w.status}
                </span>
                {w.admin?.suspended && (
                  <span className="text-destructive text-xs font-medium">
                    Manually suspended
                  </span>
                )}
                {w.expiringSoon && (
                  <span className="text-xs text-amber-700 dark:text-amber-300">
                    Expiring soon
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-full">
                <div className="text-muted-foreground min-w-0 text-xs break-words">
                  {!w.scheduledRenewal && 'No scheduled renewal'}
                  {w.upcoming.map((t) => (
                    <div key={t.id}>
                      <span className="text-foreground font-medium">
                        Scheduled renewal · {t.snapshot.name}
                      </span>{' '}
                      · {displayDate(t.starts_on)} – {displayDate(t.expires_on)}
                      <ConfigurationSummary
                        config={t.snapshot}
                        title="Renewal settings"
                      />
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {history && (
                    <SubscriptionActions
                      workspace={w}
                      plans={plans}
                      today={today}
                    />
                  )}
                  <Link
                    href={base + '/' + w.id}
                    className={buttonVariants({
                      variant: 'outline',
                      size: 'sm',
                    })}
                    aria-label={'Subscription details for ' + w.name}
                  >
                    Details
                  </Link>
                  {history && (
                    <ActivityHistory
                      account={w.id}
                      name={w.name}
                      history={history.filter((e) => e.account_id === w.id)}
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {!items.length && (
          <p className="text-muted-foreground border-t p-8 text-center text-sm">
            {workspaces.length
              ? 'No matching subscriptions.'
              : 'No subscriber workspaces yet.'}
          </p>
        )}
        {pages > 1 && (
          <footer className="flex justify-end border-t p-4 text-sm">
            <Pagination
              base={base}
              q={q}
              filters={filters}
              page={page}
              pages={pages}
            />
          </footer>
        )}
      </section>
    </>
  );
}
