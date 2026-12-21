import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { InviteForm } from './invite-form';

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  if (!(await isSuperAdmin())) notFound();
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY)
    return (
      <p>Configure SUPABASE_SERVICE_ROLE_KEY on the server to manage users.</p>
    );
  const requested = Number((await searchParams).page);
  const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
  const { data, error } = await supabaseAdmin().auth.admin.listUsers({
    page,
    perPage: 25,
  });
  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="text-2xl font-semibold">CRM users</h1>
      <p className="text-muted-foreground text-sm">
        Invite someone to set a password and start a separate workspace. To
        share your workspace, use Settings → Members.
      </p>
      <InviteForm />
      {error ? (
        <p role="alert">
          Could not load users. Check the server configuration.
        </p>
      ) : (
        <>
          <ul className="bg-card divide-y rounded-xl border">
            {data.users.map((user) => (
              <li
                key={user.id}
                className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm"
              >
                <span className="break-all">{user.email || user.id}</span>
                <span className="text-muted-foreground">
                  {user.id === process.env.SUPER_ADMIN_USER_ID?.trim()
                    ? 'Super admin'
                    : user.email_confirmed_at
                      ? 'Email verified'
                      : user.invited_at
                        ? 'Invited'
                        : 'Unverified'}
                </span>
              </li>
            ))}
            {!data.users.length && (
              <li className="p-4">No users on this page.</li>
            )}
          </ul>
          <nav aria-label="User pages" className="flex gap-4 text-sm">
            {page > 1 && <Link href={`?page=${page - 1}`}>Previous</Link>}
            Page {page}
            {data.nextPage && <Link href={`?page=${data.nextPage}`}>Next</Link>}
          </nav>
        </>
      )}
    </div>
  );
}
