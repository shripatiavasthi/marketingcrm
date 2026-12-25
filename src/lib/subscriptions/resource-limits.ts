// TypeScript names map to the JSONB keys used by the package catalog and
// term snapshots. Keep the storage keys aligned with migration 075.
export const capacityFields = {
  maxUsers: ['max_users', 'Users'],
  maxWhatsappNumbers: ['max_whatsapp_numbers', 'WhatsApp numbers'],
  maxContacts: ['max_contacts', 'Contacts'],
  maxStorageMB: ['storage_mb', 'Storage (MB)'],
  maxPipelines: ['max_pipelines', 'Pipelines'],
  maxActiveAutomations: ['max_active_automations', 'Active automations'],
} as const;

export const monthlyFields = {
  messages: ['messages', 'Messages'],
  broadcastRecipients: ['broadcast_recipients', 'Broadcast recipients'],
  automationExecutions: ['automation_executions', 'Automation executions'],
  apiRequests: ['api_requests', 'API requests'],
  aiCredits: ['ai_credits', 'AI credits'],
  webhookDeliveries: ['webhook_deliveries', 'Webhook deliveries'],
} as const;

// null = unlimited, 0 = disabled, positive = finite allowance.
export type ResourceLimit = number | null;
export type CapacityLimits = Record<keyof typeof capacityFields, ResourceLimit>;
export type MonthlyLimits = Record<keyof typeof monthlyFields, ResourceLimit>;
export type ResourceLimits = {
  capacity: CapacityLimits;
  monthly: MonthlyLimits;
};

type Fields = Record<string, readonly [string, string]>;

function unlimited<T extends Fields>(fields: T) {
  return Object.freeze(
    Object.fromEntries(Object.keys(fields).map((key) => [key, null])) as Record<
      keyof T,
      ResourceLimit
    >
  );
}

export const DEFAULT_CAPACITY_LIMITS = unlimited(capacityFields);
export const DEFAULT_MONTHLY_LIMITS = unlimited(monthlyFields);
export const DEFAULT_RESOURCE_LIMITS = Object.freeze({
  capacity: DEFAULT_CAPACITY_LIMITS,
  monthly: DEFAULT_MONTHLY_LIMITS,
});

export function isResourceLimit(value: unknown): value is ResourceLimit {
  return (
    value === null ||
    (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

function parseGroup<T extends Record<string, ResourceLimit>>(
  input: unknown,
  defaults: T
) {
  if (!isObject(input)) return undefined;
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(defaults, key) || !isResourceLimit(value))
      return undefined;
  }
  return { ...defaults, ...input };
}

export function parseResourceLimits(
  input: unknown
):
  | { values: ResourceLimits; error?: never }
  | { error: string; values?: never } {
  if (
    !isObject(input) ||
    Object.keys(input).some((key) => key !== 'capacity' && key !== 'monthly')
  )
    return { error: 'Expected capacity and monthly resource limits.' };
  const capacity = parseGroup(
    Object.hasOwn(input, 'capacity') ? input.capacity : {},
    DEFAULT_CAPACITY_LIMITS
  );
  const monthly = parseGroup(
    Object.hasOwn(input, 'monthly') ? input.monthly : {},
    DEFAULT_MONTHLY_LIMITS
  );
  if (!capacity || !monthly)
    return {
      error: 'Use known resource keys and nonnegative whole numbers or null.',
    };
  return { values: { capacity, monthly } };
}

// Produce the existing editor field descriptors without a second key list.
export function limitFields<T extends Fields>(fields: T) {
  return Object.fromEntries(
    Object.values(fields).map(([key, label]) => [
      key,
      [label, 'limit'] as const,
    ])
  ) as Record<T[keyof T][0], readonly [string, 'limit']>;
}

function storedGroup<T extends Fields>(
  fields: T,
  values: Record<keyof T, ResourceLimit>
) {
  return Object.fromEntries(
    Object.entries(fields).map(([name, [key]]) => [key, values[name]])
  ) as Record<T[keyof T][0], ResourceLimit>;
}

export function toStoredLimits(limits: ResourceLimits) {
  return {
    capacity_limits: storedGroup(capacityFields, limits.capacity),
    monthly_limits: storedGroup(monthlyFields, limits.monthly),
  };
}

// Older snapshots may have no sections or only some keys. Other units
// (e.g. broadcasts vs recipients) are never converted into these limits.
export function readStoredLimits(source: {
  capacity_limits?: unknown;
  monthly_limits?: unknown;
}) {
  function project(fields: Fields, stored: unknown) {
    if (stored === undefined) return {};
    if (!isObject(stored)) return null;
    return Object.fromEntries(
      Object.entries(fields)
        .filter(([, [key]]) => Object.hasOwn(stored, key))
        .map(([name, [key]]) => [name, stored[key]])
    );
  }
  return parseResourceLimits({
    capacity: project(capacityFields, source.capacity_limits),
    monthly: project(monthlyFields, source.monthly_limits),
  });
}
