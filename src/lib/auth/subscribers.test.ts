import { expect, it } from 'vitest';
import { summarizeSubscribers } from './subscribers';

it('isolates teams, excludes the platform workspace and ignores stale memberships', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  const accounts = ['platform', 'a', 'b'].map((id) => ({
    id,
    owner_user_id: id,
    name: id,
    created_at: '2026-01-01',
  }));
  const members = accounts.map(({ id }) => ({
    user_id: id,
    account_role: 'owner',
    account_id: id,
    email: id + '@example.org',
  }));
  members.push({
    user_id: 'agent',
    account_id: 'a',
    account_role: 'agent',
    email: 'agent@example.org',
  });
  const rows = summarizeSubscribers(
    accounts,
    members,
    [
      { user_id: 'agent', account_id: 'a', last_seen_at: '2026-12-22' },
      { user_id: 'agent', account_id: 'b', last_seen_at: '2026-12-21' },
      { user_id: 'b', account_id: 'b', last_seen_at: '2026-11-01' },
    ],
    [{ account_id: 'b' }],
    'platform',
    now
  );
  expect(rows).toMatchObject([
    { id: 'a', email: 'a@example.org', subusers: 1, pending: 0, active: true },
    { id: 'b', email: 'b@example.org', subusers: 0, pending: 1, active: false },
  ]);
});
