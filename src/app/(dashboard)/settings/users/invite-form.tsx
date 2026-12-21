'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { inviteUser } from './actions';

export function InviteForm() {
  const [message, action, pending] = useActionState(inviteUser, '');
  return (
    <form action={action} className="bg-card space-y-3 rounded-xl border p-5">
      <label className="text-sm font-medium" htmlFor="invite-email">
        New user email
      </label>
      <div className="flex flex-wrap gap-3">
        <Input
          className="min-w-0 flex-1 basis-56"
          id="invite-email"
          name="email"
          type="email"
          required
          maxLength={254}
          placeholder="user@example.com"
        />
        <Button type="submit" disabled={pending}>
          {pending ? 'Sending…' : 'Send invitation'}
        </Button>
      </div>
      <p className="text-muted-foreground text-sm" role="status">
        {pending ? '' : message}
      </p>
    </form>
  );
}
