'use client';

import { useActionState, useState } from 'react';
import { KeyRound, Mail, Pencil, Trash2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { manageProfile } from './profile-actions';

export type Profile = {
  user_id: string;
  account_id: string;
  full_name: string;
  email: string;
  account_role: string;
  confirmed: boolean;
};
type Workspace = { id: string; name: string };
const options = {
  create: ['Add admin or member', 'Create account', UserPlus],
  edit: ['Edit profile', 'Save changes', Pencil],
  email: ['Change sign-in email', 'Update email', Mail],
  password: ['Set password', 'Set password', KeyRound],
  delete: ['Delete account', 'Delete permanently', Trash2],
} as const;
type Props =
  | { operation: 'create'; workspaces: Workspace[] }
  | { operation: 'edit' | 'email' | 'password' | 'delete'; profile: Profile };

export function ProfileControl(props: Props) {
  const [title, , Icon] = options[props.operation];
  const label =
    props.operation === 'create' ? title : title + ' · ' + props.profile.email;
  return (
    <Dialog>
      <DialogTrigger
        render={
          props.operation === 'create' ? (
            <Button />
          ) : (
            <Button
              size="icon"
              variant={props.operation === 'delete' ? 'destructive' : 'ghost'}
            />
          )
        }
        aria-label={label}
        title={label}
      >
        <Icon />
        {props.operation === 'create' && 'Add admin or member'}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="break-words">
            {props.operation === 'create'
              ? 'Set a password for immediate access. No invitation email will be sent.'
              : props.profile.email}
          </DialogDescription>
        </DialogHeader>
        <ProfileForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

const selectStyle = 'h-9 rounded-lg border bg-background px-2 text-sm w-full';
function ProfileForm(props: Props) {
  const [state, action, pending] = useActionState(manageProfile, {});
  const [workspace, setWorkspace] = useState('');
  const op = props.operation;
  const profile = props.operation === 'create' ? null : props.profile;
  if (state.success)
    return (
      <>
        <p role="status">{state.success}</p>
        <DialogClose render={<Button />}>Done</DialogClose>
      </>
    );
  return (
    <form
      action={action}
      className="space-y-4 [&_label]:grid [&_label]:gap-1.5"
    >
      <input type="hidden" name="operation" value={op} />
      {profile && (
        <>
          <input type="hidden" name="id" value={profile.user_id} />
          <input type="hidden" name="account" value={profile.account_id} />
          <input
            type="hidden"
            name="previousRole"
            value={profile.account_role}
          />
        </>
      )}
      {(op === 'create' || op === 'edit') && (
        <label>
          Full name
          <Input
            name="name"
            required={op === 'create'}
            maxLength={120}
            defaultValue={profile?.full_name}
          />
        </label>
      )}
      {(op === 'create' || op === 'email') && (
        <label>
          Sign-in email
          <Input
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="off"
            defaultValue={profile?.email}
          />
        </label>
      )}
      {op === 'email' && (
        <p>
          This replaces the current login and confirms the new address
          immediately.
        </p>
      )}
      {props.operation === 'create' && (
        <label>
          Workspace
          <select
            className={selectStyle}
            name="account"
            value={workspace}
            onChange={(e) => setWorkspace(e.target.value)}
          >
            <option value="">New workspace · Owner</option>
            {props.workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {(workspace || op === 'edit') &&
        (profile?.account_role === 'owner' ? (
          <input type="hidden" name="role" value="owner" />
        ) : (
          <label>
            Workspace role
            <select
              className={selectStyle}
              name="role"
              defaultValue={profile?.account_role ?? 'admin'}
            >
              <option value="admin">Admin</option>
              <option value="agent">Agent</option>
              <option value="viewer">Viewer</option>
            </select>
          </label>
        ))}
      {(op === 'password' || op === 'create') && (
        <>
          {profile && !profile.confirmed && (
            <p>This also confirms the pending login.</p>
          )}
          <label>
            New password
            <Input
              type="password"
              name="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              placeholder="At least 8 characters"
              required
            />
          </label>
          <label>
            Confirm password
            <Input
              type="password"
              name="confirm"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
          </label>
        </>
      )}
      {op === 'delete' && (
        <>
          <p className="text-destructive">
            {profile?.account_role === 'owner'
              ? 'Permanently delete this login, its workspace and all CRM data in that workspace. Other members must be removed first.'
              : 'Permanently delete this login and profile. Shared CRM records stay with the workspace.'}
          </p>
          <label>
            Type the email above to confirm
            <Input name="email" type="email" required autoComplete="off" />
          </label>
        </>
      )}
      <p className="text-destructive empty:hidden" role="alert">
        {state.error}
      </p>
      <Button
        className="w-full"
        type="submit"
        variant={op === 'delete' ? 'destructive' : 'default'}
        disabled={pending}
      >
        {pending ? 'Saving…' : options[op][1]}
      </Button>
    </form>
  );
}
