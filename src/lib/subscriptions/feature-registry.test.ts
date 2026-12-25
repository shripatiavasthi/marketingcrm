import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  readConfiguration,
  sections,
} from '@/app/super-admin/packages/configuration';
import { readPlan } from '@/app/super-admin/packages/model';
import {
  isFeaturePermissions,
  packageFeatureRegistry,
  type FeaturePermissions,
} from './feature-registry';

it('maps implemented features to existing CRM modules and labels reserved entries', () => {
  for (const [key, feature] of Object.entries(packageFeatureRegistry)) {
    if (feature.status === 'implemented')
      expect(feature.sources.length, key).toBeGreaterThan(0);
    for (const path of feature.sources)
      expect(existsSync(path), path).toBe(true);
    if (feature.status === 'reserved')
      expect(
        Object.entries(sections.feature_permissions.fields).find(
          ([field]) => field === key
        )?.[1][0]
      ).toContain('reserved');
  }
});

it('keeps registry, package editor and database boolean keys in sync', () => {
  const sql = readFileSync(
    'supabase/migrations/076_package_feature_registry.sql',
    'utf8'
  );
  const keys = sql
    .split("section = 'feature_permissions' AND k IN (")[1]
    .split(')')[0];
  const dbKeys = Array.from(keys.matchAll(/'([a-z_]+)'/g), (m) => m[1]).sort();
  expect(dbKeys).toEqual(Object.keys(packageFeatureRegistry).sort());
  expect(Object.keys(sections.feature_permissions.fields).sort()).toEqual(
    dbKeys
  );
  const form = new FormData();
  const flags = Object.fromEntries(dbKeys.map((key, i) => [key, i % 2 === 0]));
  form.set('feature_permissions', JSON.stringify(flags));
  expect(readConfiguration(form).values?.feature_permissions).toEqual(flags);
});

it('keeps permission booleans independent of display text and preserves missing keys', () => {
  const permissions: FeaturePermissions = { flows: false, shared_inbox: true };
  const form = new FormData();
  for (const [key, value] of Object.entries({
    name: 'Example',
    months: '6',
    price: '10',
    currency: 'INR',
    features: 'Chatbot\nPublic API\nbranding',
  }))
    form.set(key, value);
  expect(readPlan(form).values).not.toHaveProperty('feature_permissions');
  form.set('feature_permissions', JSON.stringify(permissions));
  expect(readPlan(form).values).toMatchObject({
    features: ['Chatbot', 'Public API', 'branding'],
    feature_permissions: permissions,
  });
  expect(readPlan(form).values?.feature_permissions).toEqual(permissions);
  form.set('feature_permissions', '{}');
  expect(readPlan(form).values?.feature_permissions).toEqual({});
});

it.for<unknown>([
  null,
  [],
  true,
  'shared_inbox',
  { missing: true },
  { constructor: false },
  { public_api: 'true' },
  { flows: 1 },
  { branding: null },
  { mcp_access: {} },
  { analytics: [] },
])('rejects malformed permissions %j', (input) => {
  expect(isFeaturePermissions(input)).toBe(false);
  const form = new FormData();
  form.set('feature_permissions', JSON.stringify(input));
  expect(readConfiguration(form).error).toBeTruthy();
});
