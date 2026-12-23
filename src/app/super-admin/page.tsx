import {
  Activity,
  ArrowUpRight,
  Building2,
  LogOut,
  Mail,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { signOut } from './actions';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { summarizeSubscribers } from '@/lib/auth/subscribers';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { InviteForm } from './invite-form';
import { ProfileControl, type Profile } from './profile-controls';

type Params = { page?: string; q?: string; tab?: string };

async function loadSubscribers() {
  const db = supabaseAdmin();
  const now = new Date();
  const [accounts, members, activity, invites] = await Promise.all([
    fetchAllPages((from, to) =>
      db
        .from('accounts')
        .select('id,name,owner_user_id,created_at')
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to)
    ),
    fetchAllPages<Profile>((from, to) =>
      db.rpc('platform_profiles').order('user_id').range(from, to)
    ),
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
  ]);
  return {
    accounts,
    members,
    rows: summarizeSubscribers(
      accounts,
      members,
      activity,
      invites,
      process.env.SUPER_ADMIN_USER_ID!.trim(),
      now.getTime()
    ),
  };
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
  return (
    <div className="bg-muted/30 min-h-screen">
      <header className="bg-slate-950 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <ShieldCheck className="size-6 text-teal-300" />
            <span className="font-semibold tracking-tight">WACRM</span>
            <span className="border-l border-white/25 pl-3 text-sm text-slate-300">
              Super admin
            </span>
          </div>
          <nav className="flex items-center gap-5 text-sm font-medium">
            <Link
              className="flex items-center gap-1 hover:text-teal-300"
              href="/dashboard?view=crm"
            >
              Open my WACRM <ArrowUpRight className="size-4" />
            </Link>
            <form action={signOut}>
              <button className="flex items-center gap-2 text-slate-300 hover:text-white">
                <LogOut className="size-4" /> Sign out
              </button>
            </form>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
        {process.env.SUPABASE_SERVICE_ROLE_KEY ? (
          <Subscribers params={await searchParams} />
        ) : (
          <p role="alert">
            Configure the server service role key to manage subscribers.
          </p>
        )}
      </main>
    </div>
  );
}

async function Subscribers({ params }: { params: Params }) {
  const data = await loadSubscribers().catch(() => null);
  if (!data)
    return (
      <p role="alert">
        Could not load subscribers. Check server credentials and database
        migrations, including 071.
      </p>
    );
  const { accounts, members, rows } = data;
  const profiles = params.tab === 'profiles';
  const base = profiles ? '/super-admin?tab=profiles' : '/super-admin';
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 120) : '';
  const matches = (...values: (string | undefined)[]) =>
    values.some((v) => v?.toLowerCase().includes(q.toLowerCase()));
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const owners = new Map(
    members
      .filter((m) => m.account_role === 'owner')
      .map((m) => [m.account_id, m.email])
  );
  const filtered = rows.filter((r) => matches(r.name, r.email ?? undefined));
  const people = members.filter((m) =>
    matches(m.full_name, m.email, m.account_role, names.get(m.account_id))
  );
  const total = profiles ? people.length : filtered.length;
  const pages = Math.max(1, Math.ceil(total / 20));
  const page = Math.min(
    pages,
    Math.max(1, Math.floor(Number(params.page) || 1))
  );
  const href = (n: number) =>
    `${base}${profiles ? '&' : '?'}page=${n}&q=${encodeURIComponent(q)}`;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">
          Subscriber dashboard
        </h1>
        <div className="flex flex-wrap gap-2">
          <InviteForm />
          <ProfileControl
            operation="create"
            workspaces={accounts.map((a) => ({
              id: a.id,
              name: a.name + ' · ' + (owners.get(a.id) ?? a.id),
            }))}
          />
        </div>
      </div>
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
          <nav className="flex gap-2 text-sm font-medium">
            <Link
              href="/super-admin"
              aria-current={!profiles ? 'page' : undefined}
              className="aria-[current=page]:bg-muted rounded-lg px-3 py-2"
            >
              Workspaces
            </Link>
            <Link
              href="/super-admin?tab=profiles"
              aria-current={profiles ? 'page' : undefined}
              className="aria-[current=page]:bg-muted rounded-lg px-3 py-2"
            >
              Profiles ({members.length})
            </Link>
          </nav>
          <form key={base + q} className="flex flex-wrap gap-2">
            {profiles && <input type="hidden" name="tab" value="profiles" />}
            <input
              aria-label={
                profiles
                  ? 'Search profiles'
                  : 'Search workspaces or admin emails'
              }
              name="q"
              defaultValue={q}
              maxLength={120}
              className="bg-background min-w-0 rounded-lg border px-3 py-2 text-sm"
              placeholder={
                profiles
                  ? 'Name, email, role or workspace'
                  : 'Workspace or admin email'
              }
            />
            <button className="hover:bg-muted rounded-lg border px-3 text-sm">
              Search
            </button>
            {q && (
              <Link className="self-center text-sm underline" href={base}>
                Clear
              </Link>
            )}
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/60 text-muted-foreground">
              <tr>
                {(profiles
                  ? ['Profile', 'Workspace', 'Role', 'Login', 'Actions']
                  : [
                      'Workspace / admin',
                      'Created',
                      'Subusers',
                      'Pending invites',
                      'Last activity (UTC)',
                    ]
                ).map((h) => (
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
              {profiles
                ? people.slice((page - 1) * 20, page * 20).map((m) => (
                    <tr key={m.user_id} className="border-t">
                      <td className="max-w-xs p-4 break-words">
                        <strong className="font-medium">
                          {m.full_name || 'Unnamed'}
                        </strong>
                        <div className="text-muted-foreground">{m.email}</div>
                      </td>
                      <td className="p-4">{names.get(m.account_id)}</td>
                      <td className="p-4 capitalize">
                        {m.user_id === process.env.SUPER_ADMIN_USER_ID?.trim()
                          ? 'Super admin'
                          : m.account_role}
                      </td>
                      <td className="p-4">
                        {m.confirmed ? 'Confirmed' : 'Pending'}
                      </td>
                      <td className="p-4">
                        <div className="flex gap-1">
                          {(
                            ['edit', 'email', 'password', 'delete'] as const
                          ).map((op) =>
                            op === 'delete' &&
                            m.user_id ===
                              process.env.SUPER_ADMIN_USER_ID?.trim() ? null : (
                              <ProfileControl
                                key={op}
                                operation={op}
                                profile={m}
                              />
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                : filtered.slice((page - 1) * 20, page * 20).map((r) => (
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
        {!total && (
          <p className="text-muted-foreground p-8 text-center text-sm">
            {profiles
              ? 'No matching profiles.'
              : q
                ? 'No matching workspaces.'
                : 'Invite your first subscriber admin to get started.'}
          </p>
        )}
        <footer className="text-muted-foreground flex flex-wrap justify-between gap-3 border-t p-4 text-xs">
          <p>
            {profiles
              ? 'Manage names, roles, sign-in emails and passwords across all workspaces.'
              : 'All other workspaces, including self-signups. Activity is the last team check-in.'}
          </p>
          {pages > 1 && (
            <nav className="flex gap-3">
              {page > 1 && <Link href={href(page - 1)}>Previous</Link>}
              {page} / {pages}
              {page < pages && <Link href={href(page + 1)}>Next</Link>}
            </nav>
          )}
        </footer>
      </section>
    </>
  );
}
