import { expect, it } from 'vitest';
import { resolveSubscriptionLifecycle as resolve } from './lifecycle';

const legacy = {
  account_id: 'a',
  starts_on: '2028-02-01',
  expires_on: '2028-04-01',
  snapshot: { name: 'Legacy' },
};
const booked = {
  ...legacy,
  snapshot: {
    name: 'Growth',
    price: 0,
    commercial_policies: {
      trial_days: 29,
      grace_period_days: 2,
      expiry_action: 'suspend',
    },
  },
} as const;

it.each([
  ['2028-01-31', 'Unassigned', false],
  ['2028-02-01', 'Active', false],
  ['2028-02-29', 'Active', false],
  ['2028-03-01', 'Active', false],
  ['2028-03-02', 'Active', true],
  ['2028-03-31', 'Active', true],
  ['2028-04-01', 'Grace period', false],
  ['2028-04-02', 'Grace period', false],
  ['2028-04-03', 'Suspended', false],
])('resolves UTC date %s across a leap day', (today, status, expiringSoon) => {
  expect(resolve([booked], today)).toMatchObject({ status, expiringSoon });
});

it('keeps legacy terms active until exclusive expiry with no implicit trial or grace', () => {
  expect(resolve([], '2028-02-01')).toMatchObject({
    status: 'Unassigned',
    expiringSoon: false,
    scheduledRenewal: false,
  });
  expect(resolve([legacy], '2028-02-01').status).toBe('Active');
  expect(resolve([legacy], '2028-04-01').status).toBe('Expired');
});

it.each(['continue', 'read_only', 'suspend'] as const)(
  'handles zero days and %s at expiry',
  (expiry_action) => {
    const term = {
      ...legacy,
      snapshot: {
        name: 'Zero',
        commercial_policies: {
          trial_days: 0,
          grace_period_days: 0,
          expiry_action,
        },
      },
    };
    expect(resolve([term], term.starts_on).status).toBe('Active');
    const expired = resolve([term], term.expires_on);
    expect(expired.policies.expiryAction).toBe(expiry_action);
    expect(expired.status).toBe(
      expiry_action === 'suspend' ? 'Suspended' : 'Expired'
    );
  }
);

it('keeps both indicators during a trial and switches snapshots only at renewal', () => {
  const short = {
    ...booked,
    is_trial: true,
    snapshot: { ...booked.snapshot, price: 499 },
    expires_on: '2028-03-01',
  };
  const next = { ...legacy, starts_on: short.expires_on };
  const last = {
    ...booked,
    starts_on: next.expires_on,
    expires_on: '2028-05-01',
  };
  const terms = Object.freeze([last, short, next]);
  const state = resolve(terms, '2028-02-19');
  expect(state).toMatchObject({
    status: 'Trial',
    expiringSoon: true,
    scheduledRenewal: true,
    current: short,
    trial: short,
    upcoming: [next, last],
    latest: last,
  });
  expect(state.current?.snapshot).toBe(short.snapshot);
  expect(resolve(terms, short.expires_on)).toMatchObject({
    status: 'Active',
    current: next,
    upcoming: [last],
    scheduledRenewal: true,
    expiringSoon: false,
  });
  expect(resolve(terms, next.expires_on)).toMatchObject({
    status: 'Active',
    trial: short,
    current: last,
    scheduledRenewal: false,
  });
});

it('uses the last ended snapshot during a gap and resumes coverage on the new start date', () => {
  const later = {
    ...legacy,
    starts_on: '2028-04-08',
    expires_on: '2028-06-08',
  };
  const terms = [later, booked];
  expect(resolve(terms, '2028-04-01')).toMatchObject({
    current: undefined,
    previous: booked,
    status: 'Grace period',
    scheduledRenewal: true,
  });
  expect(resolve(terms, '2028-04-07').status).toBe('Suspended');
  expect(resolve(terms, '2028-04-08').status).toBe('Active');
  expect(resolve(terms, '2028-06-08').status).toBe('Expired');
});

it('rejects mixed workspace histories', () => {
  expect(() =>
    resolve([legacy, { ...booked, account_id: 'b' }], '2028-03-01')
  ).toThrow(/one account/);
});

it('defaults missing policies without borrowing from a scheduled renewal', () => {
  const future = {
    ...booked,
    starts_on: legacy.expires_on,
    expires_on: '2028-05-01',
  };
  const defaults = {
    trialDays: 0,
    gracePeriodDays: 0,
    expiryAction: 'continue',
    allowEarlyRenewal: true,
    allowUpgrade: true,
    allowDowngrade: true,
    supportLevel: 'standard',
  };
  expect(resolve([future], legacy.starts_on).policies).toEqual(defaults);
  expect(resolve([legacy, future], legacy.starts_on).policies).toEqual(
    defaults
  );
  expect(resolve([legacy], legacy.expires_on).policies).toEqual(defaults);
});

it.each([499, 0.01, 0, undefined])(
  'keeps the configured trial duration without starting a trial at price %s',
  (price) => {
    const term = { ...booked, snapshot: { ...booked.snapshot, price } };
    expect(resolve([term], term.starts_on)).toMatchObject({
      status: 'Active',
      policies: { trialDays: 29, gracePeriodDays: 2 },
    });
    expect(resolve([term], term.expires_on).status).toBe('Grace period');
  }
);

it('preserves explicit false permissions through grace and switches to a partial renewal policy on its start date', () => {
  const stored = Object.freeze({
    ...booked.snapshot.commercial_policies,
    allow_early_renewal: false,
    allow_upgrade: false,
    allow_downgrade: false,
    support_level: 'dedicated',
  } as const);
  const first = {
    ...booked,
    snapshot: { ...booked.snapshot, commercial_policies: stored },
  };
  const next = {
    ...legacy,
    starts_on: '2028-04-02',
    expires_on: '2028-06-02',
    snapshot: {
      name: 'Next',
      price: 20,
      commercial_policies: {
        support_level: 'priority',
        allow_downgrade: false,
        expiry_action: 'read_only',
      },
    },
  } as const;
  const terms = [next, first];
  const policies = {
    trialDays: 29,
    gracePeriodDays: 2,
    expiryAction: 'suspend',
    allowEarlyRenewal: false,
    allowUpgrade: false,
    allowDowngrade: false,
    supportLevel: 'dedicated',
  };
  expect(resolve(terms, first.starts_on).policies).toEqual(policies);
  expect(resolve(terms, first.expires_on)).toMatchObject({
    status: 'Grace period',
    policies,
  });
  expect(resolve(terms, next.starts_on).policies).toEqual({
    trialDays: 0,
    gracePeriodDays: 0,
    expiryAction: 'read_only',
    allowEarlyRenewal: true,
    allowUpgrade: true,
    allowDowngrade: false,
    supportLevel: 'priority',
  });
});

it('uses explicit trial dates through the last UTC day and retains prior usage after expiry', () => {
  const trial = { ...booked, is_trial: true, expires_on: '2028-03-01' };
  expect(resolve([trial], trial.starts_on).status).toBe('Trial');
  expect(resolve([trial], '2028-02-29').status).toBe('Trial');
  expect(resolve([trial], trial.expires_on)).toMatchObject({
    status: 'Grace period',
    trial,
    current: undefined,
  });
  expect(resolve([trial], '2028-03-03')).toMatchObject({
    status: 'Suspended',
    trial,
  });
  expect(resolve([booked], booked.starts_on).trial).toBeUndefined();
});
