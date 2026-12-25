import { Activity, Building2, Mail, Users } from 'lucide-react';
import { loadDirectory } from './directory';
import { notFound, redirect } from 'next/navigation';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { summarizeSubscribers } from '@/lib/auth/subscribers';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { Search, Pagination, paginate, queryText } from './listing';

type Params = { page?: string; q?: string; tab?: string };

async function loadSubscribers() {
  const db = supabaseAdmin();
  const now = new Date();
  const [{ accounts, members, ownerId }, activity, invites] = await Promise.all(
    [
      loadDirectory(),
      fetchAllPages((from, to) =>
        db
          .from('member_presence')
          .select('user_id,account_id,last_seen_at')
          .order('user_id')
          .range(from, to)
      ),
      fetchAllPages((from, to) =>
        db
          .from('account_invitations')
          .select('account_id')
          .is('accepted_at', null)
          .gt('expires_at', now.toISOString())
          .order('id')
          .range(from, to)
      ),
    ]
  );
  return summarizeSubscribers(
    accounts,
    members,
    activity,
    invites,
    ownerId,
    now.getTime()
  );
}

const date = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});
export const metadata = { title: 'Super admin' };

export default async function SuperAdminPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  if (!(await isSuperAdmin())) notFound();
  const params = await searchParams;
  const q = queryText(params.q);
  if (params.tab === 'profiles') {
    const search = new URLSearchParams();
    if (q) search.set('q', q);
    if (typeof params.page === 'string') search.set('page', params.page);
    redirect('/super-admin/users' + (search.size ? '?' + search : ''));
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY)
    return (
      <p role="alert">
        Configure the server service role key to monitor subscribers.
      </p>
    );
  const rows = await loadSubscribers().catch(() => null);
  if (!rows)
    return (
      <p role="alert">
        Could not load subscribers. Check server credentials and database
        migrations, including 071.
      </p>
    );
  const filtered = rows.filter((r) =>
    [r.name, r.email].some((v) => v?.toLowerCase().includes(q.toLowerCase()))
  );
  const listing = paginate(filtered, params.page, 20);
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">
        Product dashboard
      </h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ['Subscriber workspaces', rows.length, Building2],
            ['Active in 7 days', rows.filter((r) => r.active).length, Activity],
            ['Subusers', rows.reduce((a, r) => a + r.subusers, 0), Users],
            [
              'Pending team invites',
              rows.reduce((a, r) => a + r.pending, 0),
              Mail,
            ],
          ] as const
        ).map(([label, count, Icon]) => (
          <div key={label} className="bg-card rounded-xl border p-4">
            <p className="text-muted-foreground flex items-center gap-2 text-sm">
              <Icon className="text-primary size-4 shrink-0" />
              {label}
            </p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">{count}</p>
          </div>
        ))}
      </div>
      <section className="bg-card rounded-xl border">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 className="font-semibold">Workspaces</h2>
          <Search
            q={q}
            base="/super-admin"
            placeholder="Workspace or admin email"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/60 text-muted-foreground">
              <tr>
                {[
                  'Workspace / admin',
                  'Created',
                  'Subusers',
                  'Pending invites',
                  'Last activity (UTC)',
                ].map((h) => (
                  <th
                    className="px-4 py-3 font-medium whitespace-nowrap"
                    key={h}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {listing.items.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="max-w-xs p-4 break-words">
                    <strong className="font-medium">{r.name}</strong>
                    <div className="text-muted-foreground">
                      {r.email ?? 'Owner profile unavailable'}
                    </div>
                  </td>
                  <td className="p-4 whitespace-nowrap">
                    {date.format(new Date(r.created))}
                  </td>
                  <td className="p-4">{r.subusers}</td>
                  <td className="p-4">{r.pending}</td>
                  <td className="p-4 whitespace-nowrap">
                    <span
                      className={
                        r.active ? 'text-primary' : 'text-muted-foreground'
                      }
                    >
                      {r.seen ? date.format(r.seen) : 'No activity yet'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!filtered.length && (
          <p className="text-muted-foreground p-8 text-center text-sm">
            {q ? 'No matching workspaces.' : 'No subscriber workspaces yet.'}
          </p>
        )}
        <footer className="text-muted-foreground flex flex-wrap justify-between gap-3 border-t p-4 text-xs">
          <p>
            All subscriber workspaces, including self-signups. Activity is the
            last team check-in.
          </p>
          <Pagination
            base="/super-admin"
            q={q}
            page={listing.page}
            pages={listing.pages}
          />
        </footer>
      </section>
    </>
  );
}
