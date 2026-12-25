'use server';

import { revalidatePath } from 'next/cache';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { isAccountRole } from '@/lib/auth/roles';
import { supabaseAdmin } from '@/lib/flows/admin-client';

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const validEmail = (s: string) =>
  s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
type Result = { error?: string; success?: string };

export async function manageProfile(
  _previous: Result,
  form: FormData
): Promise<Result> {
  if (!(await isSuperAdmin())) return { error: 'Super admin access required.' };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY)
    return { error: 'Server credentials missing.' };
  const value = (key: string) => String(form.get(key) ?? '').trim();
  const operation = value('operation');
  const name = value('name');
  const email = value('email').toLowerCase();
  const role = value('role');
  const account = value('account');
  const id = value('id').toLowerCase();
  const productOwner = process.env.SUPER_ADMIN_USER_ID?.trim().toLowerCase();
  if (operation !== 'create' && id === productOwner)
    return {
      error: 'You cannot delete or edit the product owner as a CRM profile.',
    };
  const password = form.get('password');
  const db = supabaseAdmin();
  const auth = db.auth.admin;
  const done = (success: string) => {
    revalidatePath('/super-admin');
    revalidatePath('/super-admin/users');
    revalidatePath('/super-admin/subscriptions');
    if (operation === 'delete') revalidatePath('/super-admin/packages');
    return { success };
  };

  if (operation === 'create' || operation === 'password') {
    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128
    )
      return { error: 'Use a password with 8 to 128 characters.' };
    if (form.get('confirm') !== password)
      return { error: 'Passwords do not match.' };
    if (operation === 'create') {
      if (!name || name.length > 120 || !validEmail(email))
        return { error: 'Enter a name and valid email.' };
      if (
        account &&
        (!uuid.test(account) || !isAccountRole(role) || role === 'owner')
      )
        return { error: 'Choose a workspace and a member role.' };
      if (account) {
        const { data: workspace } = await db
          .from('accounts')
          .select('owner_user_id')
          .eq('id', account)
          .single();
        if (!workspace || workspace.owner_user_id === productOwner)
          return { error: 'Select an active subscriber workspace.' };
      }
      const { data, error } = await auth.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: name },
        app_metadata: {
          platform_created: true,
          ...(account && {
            initial_workspace_id: account,
            initial_member_role: role,
          }),
        },
      });
      if (error || !data.user)
        return { error: error?.message ?? 'Could not create login.' };
      const { data: profile } = await db
        .from('profiles')
        .select('account_id,account_role')
        .eq('user_id', data.user.id)
        .single();
      if (
        !profile ||
        (account
          ? profile.account_id !== account || profile.account_role !== role
          : profile.account_role !== 'owner')
      )
        return {
          error:
            'Login created but workspace setup could not be verified. Check Users before sharing access.',
        };
      return done('Account created. No invitation was sent.');
    }
    if (!uuid.test(id)) return { error: 'Invalid user.' };
    const { error } = await auth.updateUserById(id, {
      password,
      email_confirm: true,
    });
    return error ? { error: error.message } : done('Password updated.');
  }

  if (!uuid.test(id)) return { error: 'Invalid user.' };
  if (operation === 'email') {
    if (!validEmail(email)) return { error: 'Enter a valid email.' };
    const { error } = await auth.updateUserById(id, {
      email,
      email_confirm: true,
    });
    return error ? { error: error.message } : done('Sign-in email updated.');
  }
  const previousRole = value('previousRole');
  if (!uuid.test(account) || !isAccountRole(previousRole))
    return { error: 'Invalid membership.' };
  if (operation === 'edit') {
    if (
      name.length > 120 ||
      !isAccountRole(role) ||
      (role === 'owner') !== (previousRole === 'owner')
    )
      return {
        error: 'Invalid name or role. Ownership cannot be changed here.',
      };
    const { error } = await db
      .from('profiles')
      .update({ full_name: name, account_role: role })
      .eq('user_id', id)
      .eq('account_id', account)
      .eq('account_role', previousRole)
      .select('user_id')
      .single();
    return error
      ? { error: 'Could not update profile. Refresh and check membership.' }
      : done('Profile updated.');
  }
  if (operation === 'delete') {
    if (!validEmail(email))
      return { error: 'Enter the account email to confirm.' };
    const { error } = await db.rpc('platform_delete_profile', {
      target: id,
      expected_account: account,
      expected_role: previousRole,
      expected_email: email,
    });
    if (error?.code === 'P7101')
      return { error: 'Transfer or remove files owned by this user first.' };
    if (error?.code === 'P7102')
      return {
        error:
          'Transfer ownership or remove the other workspace members first.',
      };
    return error
      ? { error: 'Deletion failed. Check the email and current membership.' }
      : done('Account deleted.');
  }
  return { error: 'Unknown operation.' };
}
