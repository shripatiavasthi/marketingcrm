import { expect, it } from 'vitest';
import { readConfiguration } from '@/app/super-admin/packages/configuration';
import {
  DEFAULT_RESOURCE_LIMITS,
  isResourceLimit,
  parseResourceLimits,
  readStoredLimits,
  toStoredLimits,
  type ResourceLimits,
} from './resource-limits';

const limits: ResourceLimits = {
  capacity: {
    maxUsers: 0,
    maxWhatsappNumbers: 1,
    maxContacts: 500,
    maxStorageMB: null,
    maxPipelines: 2,
    maxActiveAutomations: 4,
  },
  monthly: {
    messages: 200,
    broadcastRecipients: 300,
    automationExecutions: 0,
    apiRequests: 50,
    aiCredits: null,
    webhookDeliveries: 100,
  },
};

it('defaults all twelve limits to unlimited without sharing mutable defaults', () => {
  const result = parseResourceLimits({}).values!;
  expect(result).toEqual(DEFAULT_RESOURCE_LIMITS);
  for (const section of ['capacity', 'monthly'] as const) {
    expect(Object.keys(result[section])).toEqual(Object.keys(limits[section]));
    expect(
      Object.values(result[section]).every((value) => value === null)
    ).toBe(true);
  }
  result.capacity.maxUsers = 5;
  expect(DEFAULT_RESOURCE_LIMITS.capacity.maxUsers).toBeNull();
});

it('round trips every field through the package form and snapshot format', () => {
  const stored = toStoredLimits(limits);
  const form = new FormData();
  for (const [section, value] of Object.entries(stored))
    form.set(section, JSON.stringify(value));
  expect(readConfiguration(form).values).toEqual(stored);
  expect(readStoredLimits(stored).values).toEqual(limits);
  expect(parseResourceLimits(limits).values).toEqual(limits);
});

it('treats older fields as separate units and preserves explicit zeros', () => {
  expect(readStoredLimits({}).values).toEqual(DEFAULT_RESOURCE_LIMITS);
  const saved = readStoredLimits({
    capacity_limits: { max_users: 0, storage_mb: 100, max_automations: 5 },
    monthly_limits: { api_requests: 0, broadcasts: 10, ai_requests: 20 },
  }).values;
  expect(saved?.capacity).toMatchObject({
    maxUsers: 0,
    maxStorageMB: 100,
    maxActiveAutomations: null,
  });
  expect(saved?.monthly).toMatchObject({
    apiRequests: 0,
    broadcastRecipients: null,
    aiCredits: null,
  });
});

it.each([
  -1,
  -0.1,
  1.2,
  NaN,
  Infinity,
  Number.MAX_SAFE_INTEGER + 1,
  '0',
  false,
  undefined,
  [],
  {},
])('rejects invalid limit %j', (value) => {
  expect(isResourceLimit(value)).toBe(false);
  expect(
    parseResourceLimits({ capacity: { maxUsers: value } }).error
  ).toBeTruthy();
  expect(
    parseResourceLimits({ monthly: { aiCredits: value } }).error
  ).toBeTruthy();
});
it.each([
  null,
  [],
  { capacity: null },
  { monthly: '0' },
  { extra: {} },
  { capacity: { messages: 5 } },
  { monthly: { maxUsers: 1 } },
])('rejects invalid configuration %j', (input) => {
  expect(parseResourceLimits(input).error).toBeTruthy();
});
