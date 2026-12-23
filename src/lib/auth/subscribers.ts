type Workspace = {
  id: string;
  name: string;
  owner_user_id: string;
  created_at: string;
};
type Member = {
  user_id: string;
  account_id: string;
  account_role: string;
  email: string | null;
};
type Activity = { account_id: string; user_id: string; last_seen_at: string };

export function summarizeSubscribers(
  accounts: Workspace[],
  members: Member[],
  activity: Activity[],
  invites: { account_id: string }[],
  superAdmin: string,
  now: number
) {
  const teams = new Map<string, Member[]>();
  for (const member of members) {
    const team = teams.get(member.account_id) ?? [];
    team.push(member);
    teams.set(member.account_id, team);
  }
  const lastSeen = new Map<string, number>();
  const current = new Map(members.map((m) => [m.user_id, m.account_id]));
  for (const row of activity) {
    if (current.get(row.user_id) !== row.account_id) continue;
    lastSeen.set(
      row.account_id,
      Math.max(lastSeen.get(row.account_id) ?? 0, Date.parse(row.last_seen_at))
    );
  }
  const pending = new Map<string, number>();
  for (const row of invites)
    pending.set(row.account_id, (pending.get(row.account_id) ?? 0) + 1);
  return accounts
    .filter((a) => a.owner_user_id !== superAdmin)
    .map((a) => {
      const team = teams.get(a.id) ?? [];
      const owner = team.find(
        (m) => m.user_id === a.owner_user_id && m.account_role === 'owner'
      );
      const seen = lastSeen.get(a.id) ?? 0;
      return {
        id: a.id,
        name: a.name,
        email: owner?.email,
        created: a.created_at,
        seen,
        active: seen > 0 && seen >= now - 7 * 86400000,
        pending: pending.get(a.id) ?? 0,
        subusers: team.filter((m) => m.user_id !== a.owner_user_id).length,
      };
    });
}
