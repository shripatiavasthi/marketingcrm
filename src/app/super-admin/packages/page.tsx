import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { Package } from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { queryText } from '../listing';
import { PackageGrid } from './package-grid';
import { PackageControl } from './controls';
import { loadPackageCoverage } from './data';

export const metadata = { title: 'Packages · Super admin' };

export default async function PackagesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  if (!(await isSuperAdmin())) notFound();
  // The previous catalog route used these parameters only for workspace searches.
  const { q, page } = await searchParams;
  if (typeof q === 'string' || typeof page === 'string') {
    const search = new URLSearchParams();
    const query = queryText(q);
    if (query) search.set('q', query);
    if (typeof page === 'string') search.set('page', page);
    redirect('/super-admin/subscriptions' + (search.size ? '?' + search : ''));
  }
  const data = await loadPackageCoverage().catch(() => null);
  if (!data)
    return (
      <p role="alert">
        Could not load packages. Check server credentials and database
        migrations.
      </p>
    );
  const { plans, workspaces } = data;
  const activeCounts: Record<string, number> = {};
  for (const { current } of workspaces) {
    if (current)
      activeCounts[current.package_id] =
        (activeCounts[current.package_id] ?? 0) + 1;
  }
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Packages</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Set prices and features for each subscription term.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/super-admin/subscriptions"
            className={buttonVariants({ variant: 'outline' })}
          >
            View subscriptions
          </Link>
          <PackageControl kind="catalog" />
        </div>
      </header>
      {plans.length ? (
        <PackageGrid plans={plans} activeCounts={activeCounts} />
      ) : (
        <section className="bg-card rounded-xl border border-dashed px-6 py-12 text-center">
          <Package className="text-primary mx-auto mb-4 size-8" />
          <h2 className="font-semibold">No packages yet</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Create a package to make it available for workspace subscriptions.
          </p>
        </section>
      )}
    </>
  );
}
