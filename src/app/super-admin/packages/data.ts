import 'server-only';
import { resolveSubscriptionLifecycle } from '@/lib/subscriptions/lifecycle';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { loadDirectory } from '../directory';
import type { Plan, Term } from './model';

export function loadTerms(accountId?: string) {
  let includeTrial = true;
  function fetchTerms(from: number, to: number) {
    const query = supabaseAdmin()
      .from('subscription_terms')
      .select(
        includeTrial
          ? 'id,account_id,package_id,starts_on,expires_on,snapshot,is_trial'
          : 'id,account_id,package_id,starts_on,expires_on,snapshot'
      );
    if (accountId) query.eq('account_id', accountId);
    return query
      .order('id')
      .range(from, to)
      .overrideTypes<Term[], { merge: false }>();
  }
  return fetchAllPages<Term>(async (from, to) => {
    const result = await fetchTerms(from, to);
    // Pre-078 bookings have no trial flag. Retry only for the missing column.
    if (
      from === 0 &&
      result.error?.code === '42703' &&
      result.error.message.includes('is_trial')
    ) {
      includeTrial = false;
      return fetchTerms(from, to);
    }
    return result;
  });
}

export function loadPlans() {
  const db = supabaseAdmin();
  return fetchAllPages<Plan>((from, to) =>
    db
      .from('subscription_packages')
      .select('*')
      .order('available', { ascending: false })
      .order('name')
      .order('months')
      .order('id')
      .range(from, to)
  );
}

export async function loadPackageCoverage() {
  const [{ accounts, members }, plans, terms] = await Promise.all([
    loadDirectory(),
    loadPlans(),
    loadTerms(),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const owners = new Map(
    members
      .filter((m) => m.account_role === 'owner')
      .map((m) => [m.account_id, m.email])
  );
  const grouped = new Map<string, Term[]>();
  for (const term of terms) {
    const list = grouped.get(term.account_id) ?? [];
    list.push(term);
    grouped.set(term.account_id, list);
  }
  const workspaces = accounts.map((a) => ({
    ...a,
    email: owners.get(a.id),
    ...resolveSubscriptionLifecycle(grouped.get(a.id) ?? [], today),
  }));
  return { plans, workspaces, today };
}
