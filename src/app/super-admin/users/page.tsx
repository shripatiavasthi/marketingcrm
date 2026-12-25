import { Building2, Users } from 'lucide-react';
import { notFound } from 'next/navigation';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { loadDirectory } from '../directory';
import { InviteForm } from '../invite-form';
import { ProfileControl, type Profile } from '../profile-controls';
import { Search, Pagination, paginate, queryText } from '../listing';

export const metadata = { title: 'Users · Super admin' };
const base = '/super-admin/users';

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  if (!(await isSuperAdmin())) notFound();
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY)
    return (
      <p role="alert">Configure the server service role key to manage users.</p>
    );
  const data = await loadDirectory().catch(() => null);
  if (!data)
    return (
      <p role="alert">
        Could not load users. Check server credentials and database migrations.
      </p>
    );
  const { accounts, members } = data;
  const params = await searchParams;
  const q = queryText(params.q);
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const owners = new Map(
    members
      .filter((m) => m.account_role === 'owner')
      .map((m) => [m.account_id, m.email])
  );
  const filtered = members
    .filter((m) =>
      [m.full_name, m.email, m.account_role, names.get(m.account_id)].some(
        (v) => v?.toLowerCase().includes(q.toLowerCase())
      )
    )
    .sort((a, b) =>
      (a.full_name || a.email || '').localeCompare(b.full_name || b.email || '')
    );
  const { items, page, pages } = paginate(filtered, params.page, 12);
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Users</h1>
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
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Search
          base={base}
          q={q}
          placeholder="Name, email, role or workspace"
        />
        <p className="text-muted-foreground text-sm">
          {q ? filtered.length + ' of ' : ''}
          {members.length} {members.length === 1 ? 'user' : 'users'}
        </p>
      </div>
      {items.length ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((m) => (
            <li
              key={m.user_id}
              className="bg-card flex min-w-0 flex-col overflow-hidden rounded-xl border shadow-sm"
            >
              <UserCard profile={m} workspace={names.get(m.account_id)} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-muted-foreground rounded-xl border border-dashed p-12 text-center text-sm">
          <Users className="mx-auto mb-3 size-7" />
          {q
            ? 'No users match your search.'
            : 'Add or invite your first admin to get started.'}
        </div>
      )}
      <div className="flex justify-end text-sm">
        <Pagination base={base} q={q} page={page} pages={pages} />
      </div>
    </>
  );
}

function UserCard({
  profile,
  workspace,
}: {
  profile: Profile;
  workspace?: string;
}) {
  const name = profile.full_name?.trim();
  const initials = (name || profile.email || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
  return (
    <>
      <div className="flex-1 space-y-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <span
            aria-hidden
            className="bg-primary/10 text-primary grid size-11 place-items-center rounded-full text-sm font-semibold"
          >
            {initials}
          </span>
          <span className="bg-muted rounded-full px-3 py-1 text-xs font-medium capitalize">
            {profile.account_role}
          </span>
        </div>
        <div className="break-words">
          <h2 className="font-semibold">{name || 'Unnamed user'}</h2>
          <p className="text-muted-foreground text-sm">{profile.email}</p>
        </div>
        <p className="flex items-center gap-2 text-sm">
          <Building2 className="text-muted-foreground size-4 shrink-0" />
          <span className="min-w-0 break-words">
            {workspace || 'Workspace unavailable'}
          </span>
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
        <span className="flex items-center gap-2 text-xs">
          <span
            className={
              profile.confirmed
                ? 'size-2 rounded-full bg-emerald-500'
                : 'size-2 rounded-full bg-amber-500'
            }
          />
          {profile.confirmed ? 'Confirmed' : 'Pending'}
        </span>
        <div className="flex gap-1">
          {(['edit', 'email', 'password', 'delete'] as const).map(
            (operation) => (
              <ProfileControl
                key={operation}
                operation={operation}
                profile={profile}
              />
            )
          )}
        </div>
      </div>
    </>
  );
}
