// Shared with the package editor and its server-side validator.
export const expiryActions = ['continue', 'read_only', 'suspend'] as const;
export const supportLevels = ['standard', 'priority', 'dedicated'] as const;

export type StoredCommercialPolicies = {
  trial_days?: number;
  grace_period_days?: number;
  expiry_action?: (typeof expiryActions)[number];
  allow_early_renewal?: boolean;
  allow_upgrade?: boolean;
  allow_downgrade?: boolean;
  support_level?: (typeof supportLevels)[number];
};

// Fill gaps in validated snapshots without writing defaults back to history.
export function resolveCommercialPolicies(stored?: StoredCommercialPolicies) {
  return {
    trialDays: stored?.trial_days ?? 0,
    gracePeriodDays: stored?.grace_period_days ?? 0,
    expiryAction: stored?.expiry_action ?? 'continue',
    allowEarlyRenewal: stored?.allow_early_renewal ?? true,
    allowUpgrade: stored?.allow_upgrade ?? true,
    allowDowngrade: stored?.allow_downgrade ?? true,
    supportLevel: stored?.support_level ?? 'standard',
  };
}

export type CommercialPolicies = ReturnType<typeof resolveCommercialPolicies>;
