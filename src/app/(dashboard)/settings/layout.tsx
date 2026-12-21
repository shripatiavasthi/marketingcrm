import Link from 'next/link';
import { isSuperAdmin } from '@/lib/auth/super-admin';

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {(await isSuperAdmin()) && (
        <nav aria-label="Super admin" className="mb-4 flex gap-4 text-sm">
          <Link className="hover:underline" href="/settings">
            Settings
          </Link>
          <Link
            className="text-primary font-medium hover:underline"
            href="/settings/users"
          >
            Super admin · Users
          </Link>
        </nav>
      )}
      {children}
    </>
  );
}
