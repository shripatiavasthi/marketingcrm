import 'server-only';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { resolveSubscriptionLifecycle } from '@/lib/subscriptions/lifecycle';
import { loadPlans, loadTerms } from '../packages/data';
import type { SubscriptionActivity } from './activity-history';
import type { AdminState } from './admin-control';

export async function loadActivity(accountIds: string[]) {
  if (!accountIds.length) return [];
  return fetchAllPages<SubscriptionActivity>((from, to) =>
    supabaseAdmin()
      .from('subscription_activity')
      .select(
        'account_id,event_id,subscription_term_id,action,reason,notes,actor_id,created_at,package_name,starts_on,expires_on'
      )
      .in('account_id', accountIds)
      .order('account_id')
      .order('created_at', { ascending: false })
      .order('event_id', { ascending: false })
      .range(from, to)
  );
}

export function missingAdminState(
  error: { code: string; message: string } | null
) {
  return (
    error?.code === 'PGRST205' &&
    error.message.includes('subscription_admin_state')
  );
}

export async function loadSubscriptionDetails(accountId: string) {
  const db = supabaseAdmin();
  const { data: account, error } = await db
    .from('accounts')
    .select('id,name,owner_user_id,created_at')
    .eq('id', accountId)
    .neq('owner_user_id', process.env.SUPER_ADMIN_USER_ID!.trim())
    .maybeSingle();
  if (error) throw error;
  if (!account) return null;
  const [owner, admin, terms, history, plans] = await Promise.all([
    db
      .rpc('platform_profiles')
      .select('email')
      .eq('account_id', account.id)
      .eq('user_id', account.owner_user_id)
      .eq('account_role', 'owner')
      .maybeSingle(),
    db
      .from('subscription_admin_state')
      .select('account_id,version,suspended,reason')
      .eq('account_id', account.id)
      .maybeSingle<AdminState>(),
    loadTerms(account.id),
    loadActivity([account.id]).catch(() => null),
    loadPlans(),
  ]);
  if (owner.error) throw owner.error;
  if (admin.error && !missingAdminState(admin.error)) throw admin.error;
  const today = new Date().toISOString().slice(0, 10);
  return {
    account,
    today,
    plans,
    email: owner.data?.email,
    admin: admin.data,
    lifecycle: resolveSubscriptionLifecycle(terms, today),
    past: terms
      .filter((term) => term.expires_on <= today)
      .sort((a, b) => b.expires_on.localeCompare(a.expires_on)),
    history,
    missingState: missingAdminState(admin.error),
  };
}
