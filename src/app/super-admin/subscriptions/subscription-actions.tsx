import { PackageControl } from '../packages/controls';
import type { Plan, Term } from '../packages/model';
import { AdminControl, type AdminState } from './admin-control';

type Workspace = {
  id: string;
  name: string;
  email?: string | null;
  admin?: AdminState | null;
  latest?: Term;
  trial?: Term;
};

export function SubscriptionActions({
  workspace,
  plans,
  today,
}: {
  workspace: Workspace;
  plans: Plan[];
  today: string;
}) {
  const { id, email, name, latest, trial, admin } = workspace;
  const available = plans.filter((plan) => plan.available);
  const trialPlans = available.filter(
    (plan) => (plan.commercial_policies?.trial_days ?? 0) > 0
  );
  const hasCoverage = latest && latest.expires_on > today;
  const same = available.filter((plan) => plan.id === latest?.package_id);
  const different = available.filter((plan) => plan.id !== latest?.package_id);
  const assignmentPlans = hasCoverage
    ? latest.is_trial
      ? same
      : []
    : !latest || latest.is_trial
      ? available
      : different;
  const booking = {
    account: id,
    name: name + ' · ' + email,
    previous: latest?.id,
    start: hasCoverage ? latest.expires_on : today,
  };
  // Discard open forms after a refresh changes the booking or an offer revision.
  const version = [
    latest?.id,
    today,
    ...available.map((plan) => plan.revision),
  ].join(':');
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!email || !available.length ? (
        <span className="text-muted-foreground text-xs">
          {email ? 'No plans available' : 'Owner unavailable'}
        </span>
      ) : (
        <>
          {latest && !latest.is_trial && same.length > 0 && (
            <PackageControl
              key={'renew' + version}
              kind="subscription"
              renew
              {...booking}
              plans={same}
            />
          )}
          {hasCoverage && different.length > 0 && (
            <PackageControl
              key={'schedule' + version}
              kind="schedule"
              {...booking}
              plans={different}
            />
          )}
          {assignmentPlans.length > 0 && (
            <PackageControl
              key={'assign' + version}
              kind="subscription"
              {...booking}
              plans={assignmentPlans}
            />
          )}
          {!hasCoverage && !trial && trialPlans.length > 0 && (
            <PackageControl
              key={'trial' + version}
              kind="trial"
              {...booking}
              plans={trialPlans}
            />
          )}
        </>
      )}
      <AdminControl
        key={admin?.version ?? 0}
        account={id}
        name={name}
        state={admin ?? undefined}
      />
    </div>
  );
}
