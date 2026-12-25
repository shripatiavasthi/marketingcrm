import {
  resolveCommercialPolicies,
  type CommercialPolicies,
  type StoredCommercialPolicies,
} from './commercial-policies';

export type SubscriptionStatus =
  'Unassigned' | 'Trial' | 'Active' | 'Grace period' | 'Expired' | 'Suspended';

type LifecycleTerm = {
  account_id: string;
  is_trial?: boolean;
  starts_on: string;
  expires_on: string;
  snapshot: {
    name: string;
    price?: number;
    commercial_policies?: StoredCommercialPolicies;
  };
};

// PostgreSQL DATE values are ISO calendar dates. Parse at UTC midnight.
function daysBetween(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86_400_000;
}

function lifecycleStatus(
  current: LifecycleTerm | undefined,
  previous: LifecycleTerm | undefined,
  policies: CommercialPolicies,
  today: string
): SubscriptionStatus {
  if (current) return current.is_trial ? 'Trial' : 'Active';
  if (!previous) return 'Unassigned';
  if (daysBetween(previous.expires_on, today) < policies.gracePeriodDays)
    return 'Grace period';
  return policies.expiryAction === 'suspend' ? 'Suspended' : 'Expired';
}

/** Resolve one account's booked terms for a UTC date (YYYY-MM-DD). No access decisions. */
export function resolveSubscriptionLifecycle<T extends LifecycleTerm>(
  terms: readonly T[],
  today: string
) {
  if (terms.some((term) => term.account_id !== terms[0].account_id))
    throw new Error('Subscription terms must belong to one account.');

  const sorted = [...terms].sort((a, b) =>
    a.expires_on.localeCompare(b.expires_on)
  );
  // The last booking is the renewal concurrency token, even before it starts.
  const latest = sorted.at(-1);
  const current = sorted.find(
    (t) => t.starts_on <= today && today < t.expires_on
  );
  const remainingDays = current ? daysBetween(today, current.expires_on) : 0;
  const trial = sorted.find((t) => t.is_trial);
  const previous = sorted.findLast((t) => t.expires_on <= today);
  const upcoming = sorted.filter((t) => t.starts_on > today);
  const policies = resolveCommercialPolicies(
    (current ?? previous)?.snapshot.commercial_policies
  );
  return {
    current,
    trial,
    previous,
    latest,
    upcoming,
    policies,
    status: lifecycleStatus(current, previous, policies, today),
    remainingDays,
    expiringSoon: remainingDays > 0 && remainingDays <= 30,
    scheduledRenewal: upcoming.length > 0,
  };
}
