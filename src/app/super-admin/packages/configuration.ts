import {
  expiryActions,
  supportLevels,
} from '@/lib/subscriptions/commercial-policies';
import {
  featureFields,
  isFeaturePermissions,
} from '@/lib/subscriptions/feature-registry';
import {
  capacityFields,
  monthlyFields,
  limitFields,
  isResourceLimit,
  type ResourceLimit,
} from '@/lib/subscriptions/resource-limits';

// Keep these keys and values aligned with migrations 074–076. Feature text is
// independent marketing copy and never supplies configuration defaults.
export const sections = {
  capacity_limits: {
    title: 'Capacity Limits',
    fields: {
      ...limitFields(capacityFields),
      // Preserve the existing total counts independently of active usage.
      max_automations: ['Automations', 'limit'],
      max_flows: ['Flows', 'limit'],
      max_api_keys: ['API keys', 'limit'],
      max_webhook_endpoints: ['Webhook endpoints', 'limit'],
    },
  },
  monthly_limits: {
    title: 'Monthly Usage Limits',
    fields: {
      ...limitFields(monthlyFields),
      broadcasts: ['Broadcasts', 'limit'],
      ai_requests: ['AI requests', 'limit'],
    },
  },
  feature_permissions: {
    title: 'Feature Permissions',
    fields: featureFields(),
  },
  commercial_policies: {
    title: 'Commercial Policies',
    fields: {
      trial_days: ['Trial days', 'days'],
      grace_period_days: ['Grace period (days)', 'days'],
      allow_early_renewal: ['Early renewal', 'boolean'],
      allow_upgrade: ['Upgrade', 'boolean'],
      allow_downgrade: ['Downgrade', 'boolean'],
      expiry_action: ['On expiry', expiryActions],
      support_level: ['Support level', supportLevels],
    },
  },
} as const;

export type Section = keyof typeof sections;
export type FieldKind = 'limit' | 'days' | 'boolean' | readonly string[];
type Value<K> = K extends 'limit'
  ? ResourceLimit
  : K extends 'days'
    ? number
    : K extends 'boolean'
      ? boolean
      : K extends readonly string[]
        ? K[number]
        : never;
type Fields<S extends Section> = (typeof sections)[S]['fields'];
export type Configuration = {
  [S in Section]: {
    [K in keyof Fields<S>]?: Fields<S>[K] extends readonly [string, infer Kind]
      ? Value<Kind>
      : never;
  };
};
export const sectionKeys = Object.keys(sections) as Section[];

function valid(kind: FieldKind, value: unknown) {
  if (kind === 'boolean') return typeof value === 'boolean';
  if (kind === 'limit') return isResourceLimit(value);
  if (kind === 'days')
    return (
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    );
  return typeof value === 'string' && kind.includes(value);
}

// Omitted sections preserve saved values on edits from older clients.
// An explicit {} clears a section. New rows use the database defaults.
export function readConfiguration(
  form: FormData
):
  | { values: Partial<Configuration>; error?: never }
  | { error: string; values?: never } {
  const values: Partial<Configuration> = {};
  for (const key of sectionKeys) {
    if (!form.has(key)) continue;
    const { title, fields } = sections[key];
    const raw = form.get(key);
    const invalid = {
      error: 'Invalid configuration for ' + title.toLowerCase() + '.',
    };
    if (typeof raw !== 'string' || form.getAll(key).length !== 1)
      return invalid;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return invalid;
    }
    if (key === 'feature_permissions') {
      if (!isFeaturePermissions(parsed)) return invalid;
      values.feature_permissions = parsed;
      continue;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return invalid;
    const rules: Record<string, readonly [string, FieldKind]> = fields;
    for (const [name, value] of Object.entries(parsed)) {
      if (!Object.hasOwn(rules, name) || !valid(rules[name][1], value))
        return invalid;
    }
    values[key] = parsed;
  }
  return { values };
}
