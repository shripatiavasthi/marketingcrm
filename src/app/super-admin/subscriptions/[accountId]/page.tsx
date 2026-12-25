import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { ConfigurationSummary } from '../../packages/configuration-summary';
import { displayDate, money, type Term } from '../../packages/model';
import { ActivityList } from '../activity-history';
import { SubscriptionWarning } from '../subscription-warning';
import { SubscriptionActions } from '../subscription-actions';
import { loadSubscriptionDetails } from '../data';

export const metadata = { title: 'Subscription details · Super admin' };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="bg-card min-w-0 space-y-3 rounded-xl border p-5 text-sm break-words">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function TermSummary({ term }: { term: Term }) {
  const { snapshot } = term;
  return (
    <div className="space-y-1">
      <p className="font-medium">
        {snapshot.name} · {term.is_trial ? 'Trial' : money(snapshot)}
      </p>
      <p className="text-muted-foreground text-xs">
        Starts {displayDate(term.starts_on)} · Expires{' '}
        {displayDate(term.expires_on)}
      </p>
    </div>
  );
}

function TermList({ terms, empty }: { terms: Term[]; empty: string }) {
  if (!terms.length) return <p className="text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y">
      {terms.map((term) => (
        <li key={term.id} className="py-3">
          <TermSummary term={term} />
          <ConfigurationSummary config={term.snapshot} title="Saved settings" />
        </li>
      ))}
    </ul>
  );
}

export default async function SubscriptionDetailsPage({
  params,
}: {
  params: Promise<{ accountId: string }>;
}) {
  if (!(await isSuperAdmin())) notFound();
  const { accountId } = await params;
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(accountId))
    notFound();
  const data = await loadSubscriptionDetails(accountId).catch(() => undefined);
  if (data === undefined)
    return (
      <p role="alert">
        Could not load subscription details. Refresh to try again.
      </p>
    );
  if (!data) notFound();
  const { account, email, admin, lifecycle, history, past } = data;
  const { current, upcoming, status, remainingDays, expiringSoon } = lifecycle;
  const notes = (history ?? []).filter(
    (event) => event.action === 'note' || event.notes
  );
  return (
    <>
      <header className="space-y-3">
        <Link
          href="/super-admin/subscriptions"
          className="text-primary text-sm font-medium hover:underline"
        >
          ← Subscriptions
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight break-words">
          {account.name}
        </h1>
        <p className="text-muted-foreground text-sm">
          Dates use UTC. Expiry is the first uncovered day.
        </p>
        {data.missingState || !history ? (
          <SubscriptionWarning missingState={data.missingState} />
        ) : (
          <SubscriptionActions
            workspace={{ ...account, ...lifecycle, email, admin }}
            plans={data.plans}
            today={data.today}
          />
        )}
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Workspace information">
          <dl className="space-y-2">
            <div>
              <dt className="text-muted-foreground">Owner email</dt>
              <dd>{email || 'Unavailable'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Account ID</dt>
              <dd>{account.id}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Created</dt>
              <dd>{displayDate(account.created_at)}</dd>
            </div>
          </dl>
        </Section>
        <Section title="Current subscription">
          <p className="font-medium">
            {status}
            {expiringSoon && ' · Expiring soon'}
          </p>
          {admin?.suspended && (
            <p className="text-destructive">
              Manually suspended · {admin.reason}
            </p>
          )}
          {current ? (
            <>
              <TermSummary term={current} />
              <p>
                {remainingDays} {remainingDays === 1 ? 'day' : 'days'} left
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">No current term.</p>
          )}
        </Section>
      </div>
      {current && (
        <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
          <Section title="Purchased resource limits">
            <ConfigurationSummary
              config={current.snapshot}
              sectionsToShow={['capacity_limits', 'monthly_limits']}
            />
          </Section>
          <Section title="Feature permissions">
            <ConfigurationSummary
              config={current.snapshot}
              sectionsToShow={['feature_permissions']}
            />
          </Section>
          <Section title="Commercial policies">
            <ConfigurationSummary
              config={current.snapshot}
              sectionsToShow={['commercial_policies']}
            />
          </Section>
        </div>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Section title="Scheduled renewals">
          <TermList terms={upcoming} empty="No scheduled renewals." />
        </Section>
        <Section title="Historical terms">
          <TermList terms={past} empty="No past terms." />
        </Section>
        <Section title="Subscription activity history">
          {history ? (
            <ActivityList history={history} />
          ) : (
            <p>Activity unavailable.</p>
          )}
        </Section>
        <Section title="Administrative notes">
          {!history ? (
            <p>Notes unavailable.</p>
          ) : notes.length ? (
            <ul className="divide-y">
              {notes.map((event) => (
                <li key={event.event_id} className="space-y-1 py-3">
                  <p className="whitespace-pre-wrap">
                    {event.notes ?? event.reason}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {displayDate(event.created_at)} · {event.actor_id}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No administrative notes.</p>
          )}
        </Section>
      </div>
    </>
  );
}
