'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { manageSubscription } from '../packages/actions';

export type AdminState = {
  account_id: string;
  version: number;
  suspended: boolean;
  reason: string | null;
};
export function AdminControl({
  account,
  name,
  state,
}: {
  account: string;
  name: string;
  state?: AdminState;
}) {
  const [open, setOpen] = useState(false);
  const [noteOnly, setNoteOnly] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const action = noteOnly
    ? 'note'
    : state?.suspended
      ? 'reactivate'
      : 'suspend';
  const transition = state?.suspended ? 'Reactivate' : 'Suspend';
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        setError('');
        setNoteOnly(true);
        setConfirmed(false);
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        Manage
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto break-words">
        <DialogHeader>
          <DialogTitle className="pr-5">
            Manage subscription · {name}
          </DialogTitle>
          <DialogDescription>
            Manual suspension records an administrative decision. CRM access,
            purchased dates and renewals stay unchanged.
          </DialogDescription>
        </DialogHeader>
        {state?.suspended && (
          <p className="text-destructive text-sm">
            Manually suspended · {state.reason}
          </p>
        )}
        <form
          className="space-y-4 text-sm"
          onChange={(event) => {
            if (!(
              event.target instanceof HTMLInputElement &&
              event.target.name === 'confirmed'
            ))
              setConfirmed(false);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (pending) return;
            const form = new FormData(event.currentTarget);
            setError('');
            startTransition(async () => {
              try {
                const result = await manageSubscription(form);
                if (result.success) {
                  toast.success(result.success);
                  setOpen(false);
                } else setError(result.error || 'Could not save the change.');
              } catch {
                setError(
                  'Could not confirm the change. Refresh before trying again.'
                );
              }
            });
          }}
        >
          <input type="hidden" name="account_id" value={account} />
          <input type="hidden" name="version" value={state?.version ?? 0} />
          <fieldset disabled={pending} className="min-w-0 space-y-3">
            <label className="grid gap-1.5">
              Action
              <select
                className="bg-background min-w-0 rounded-lg border p-2"
                name="action"
                value={action}
                onChange={(e) => {
                  setNoteOnly(e.target.value === 'note');
                  setError('');
                }}
              >
                <option value="note">Add note</option>
                <option value={state?.suspended ? 'reactivate' : 'suspend'}>
                  {transition}
                </option>
              </select>
            </label>
            {action === 'suspend' && (
              <label className="grid gap-1.5">
                Suspension reason
                <Textarea required maxLength={500} name="reason" />
              </label>
            )}
            <label className="grid gap-1.5">
              {action === 'reactivate'
                ? 'Reactivation reason'
                : 'Administrative notes'}
              {action === 'suspend' && ' (optional)'}
              <Textarea
                name="notes"
                maxLength={2000}
                required={action !== 'suspend'}
              />
            </label>
            {!noteOnly && (
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  name="confirmed"
                  required
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="accent-primary mt-1"
                />
                Confirm {transition.toLowerCase()} for this workspace
              </label>
            )}
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <Button
              type="submit"
              disabled={pending}
              variant={action === 'suspend' ? 'destructive' : 'default'}
            >
              {pending ? 'Saving…' : noteOnly ? 'Add note' : transition}
            </Button>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
