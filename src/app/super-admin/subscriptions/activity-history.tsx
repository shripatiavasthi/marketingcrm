'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { displayDate } from '../packages/model';

const labels = {
  assignment: 'Package assigned',
  renewal: 'Subscription renewed',
  trial: 'Trial assigned',
  suspend: 'Manually suspended',
  reactivate: 'Reactivated',
  note: 'Administrative note',
};

export type SubscriptionActivity = {
  account_id: string;
  event_id: string;
  subscription_term_id: string | null;
  action: keyof typeof labels;
  created_at: string;
  actor_id: string | null;
  reason: string | null;
  notes: string | null;
  package_name: string | null;
  starts_on: string | null;
  expires_on: string | null;
};

export function ActivityHistory({
  account,
  name,
  history,
}: {
  account: string;
  name: string;
  history: SubscriptionActivity[];
}) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        History
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto break-words sm:max-w-xl">
        <DialogHeader className="pr-5">
          <DialogTitle>Subscription activity · {name}</DialogTitle>
          <DialogDescription>Account {account}</DialogDescription>
        </DialogHeader>
        <ActivityList history={history} />
      </DialogContent>
    </Dialog>
  );
}

export function ActivityList({ history }: { history: SubscriptionActivity[] }) {
  return (
    <>
      {!history.length && (
        <p className="text-muted-foreground text-sm">
          No subscription activity yet.
        </p>
      )}
      <ol className="divide-y text-sm">
        {history.map((event) => (
          <li key={event.event_id} className="space-y-1 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <strong>{labels[event.action]}</strong>
              <time
                dateTime={event.created_at}
                className="text-muted-foreground text-xs"
              >
                {new Date(event.created_at)
                  .toISOString()
                  .slice(0, 19)
                  .replace('T', ' ')}{' '}
                UTC
              </time>
            </div>
            {event.package_name && event.starts_on && event.expires_on && (
              <p>
                {event.package_name} · {displayDate(event.starts_on)} –{' '}
                {displayDate(event.expires_on)}
              </p>
            )}
            <p className="whitespace-pre-wrap">
              {event.action === 'note' ? 'Note' : 'Reason'} ·{' '}
              {event.reason ?? 'Not recorded'}
            </p>
            {event.notes && (
              <p className="whitespace-pre-wrap">Notes · {event.notes}</p>
            )}
            <p className="text-muted-foreground text-xs">
              Actor · {event.actor_id ?? 'Not recorded'}
            </p>
            {event.subscription_term_id && (
              <p className="text-muted-foreground text-xs">
                Term · {event.subscription_term_id}
              </p>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}
