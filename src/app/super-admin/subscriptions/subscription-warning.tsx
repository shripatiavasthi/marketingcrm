export function SubscriptionWarning({
  missingState,
}: {
  missingState: boolean;
}) {
  return (
    <p
      role="alert"
      className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
    >
      {missingState
        ? 'Read-only view. Subscription administration is missing from Supabase. Check migrations 075–079 in Supabase, in order. Manual suspension status is unavailable.'
        : 'Read-only view. Subscription activity is unavailable. Check migration 079 and refresh before making changes.'}
    </p>
  );
}
