'use client';

import { useActionState } from 'react';
import { UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { inviteUser } from './actions';

export function InviteForm() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        <UserPlus /> Invite admin
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create a subscriber workspace</DialogTitle>
          <DialogDescription>
            The invited admin will own a separate WACRM workspace and can add
            team members in Settings.
          </DialogDescription>
        </DialogHeader>
        <EmailForm />
      </DialogContent>
    </Dialog>
  );
}

function EmailForm() {
  const [message, action, pending] = useActionState(inviteUser, '');
  return (
    <form action={action} className="space-y-3">
      <label className="block text-sm font-medium" htmlFor="invite-email">
        Subscriber admin email
      </label>
      <Input
        id="invite-email"
        name="email"
        type="email"
        required
        maxLength={254}
        placeholder="user@example.com"
      />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? 'Sending…' : 'Send invitation'}
      </Button>
      <p className="text-muted-foreground text-sm empty:hidden" role="status">
        {pending ? '' : message}
      </p>
    </form>
  );
}
