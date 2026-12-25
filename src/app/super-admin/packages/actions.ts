'use server';

import { revalidatePath } from 'next/cache';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { displayDate, readPlan } from './model';

type Result = { error?: string; success?: string };
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

function refreshCatalogAndSubscriptions() {
  revalidatePath('/super-admin/packages');
  revalidatePath('/super-admin/subscriptions');
}

export async function savePackage(_: Result, form: FormData): Promise<Result> {
  if (!(await isSuperAdmin())) return { error: 'Super admin access required.' };
  const { values, error } = readPlan(form);
  if (!values) return { error };
  const id = String(form.get('id') ?? '');
  const revision = String(form.get('revision') ?? '');
  if (
    (form.has('id') || form.has('revision')) &&
    (form.getAll('id').length !== 1 ||
      form.getAll('revision').length !== 1 ||
      !uuid.test(id) ||
      !uuid.test(revision))
  )
    return { error: 'Invalid package.' };
  const table = supabaseAdmin().from('subscription_packages');
  const result = id
    ? await table
        .update({ ...values, revision: crypto.randomUUID() })
        .eq('id', id)
        .eq('revision', revision)
        .select('id')
        .single()
    : await table.insert(values);
  if (result.error?.code === '23505')
    return { error: 'This name, duration and currency already exist.' };
  if (result.error)
    return { error: 'Could not save. Refresh the page and check the package.' };
  refreshCatalogAndSubscriptions();
  return { success: id ? 'Package updated.' : 'Package created.' };
}

export async function assignPackage(
  _: Result,
  form: FormData
): Promise<Result> {
  return bookTerm(form, 'add_subscription_term');
}

export async function assignTrial(_: Result, form: FormData): Promise<Result> {
  return bookTerm(form, 'assign_subscription_trial');
}

async function bookTerm(
  form: FormData,
  operation: 'add_subscription_term' | 'assign_subscription_trial'
): Promise<Result> {
  if (!(await isSuperAdmin())) return { error: 'Super admin access required.' };
  if (form.get('confirmed') !== 'on' || form.getAll('confirmed').length !== 1)
    return { error: 'Confirm the subscription change before submitting.' };
  const workspace = String(form.get('workspace') ?? '');
  const previous = String(form.get('previous') ?? '');
  const reason = form.get('reason') ?? '';
  if (
    typeof reason !== 'string' ||
    !reason.trim() ||
    reason.trim().length > 500 ||
    form.getAll('reason').length > 1
  )
    return { error: 'Enter a reason of up to 500 characters.' };
  const selection = String(form.get('plan') ?? '').split(':');
  const [plan, revision] = selection;
  if (
    selection.length !== 2 ||
    !uuid.test(workspace) ||
    !uuid.test(plan) ||
    !uuid.test(revision) ||
    (previous && !uuid.test(previous))
  )
    return { error: 'Choose a workspace and available package.' };
  const { data, error } = await supabaseAdmin().rpc(operation, {
    workspace,
    selected_package: plan,
    expected_revision: revision,
    previous_term: previous || null,
    booking_reason: reason.trim(),
    product_owner: process.env.SUPER_ADMIN_USER_ID!.trim(),
  });
  if (error?.code === 'P7201' || error?.code === 'P7202')
    return {
      error:
        'The subscription or package changed. Refresh and review the latest details.',
    };
  if (error?.code === 'P7801')
    return { error: 'This workspace has already used a trial.' };
  if (error?.code === 'P7802')
    return { error: 'A current or scheduled term prevents starting a trial.' };
  if (error?.code === 'P7803')
    return { error: 'Choose a package with a valid trial duration.' };
  if (error)
    return {
      error:
        'Could not apply the package. Refresh to check the latest package and subscription.',
    };
  refreshCatalogAndSubscriptions();
  revalidatePath('/super-admin/subscriptions/' + workspace);
  return {
    success:
      (operation === 'assign_subscription_trial'
        ? 'Trial started. Expires '
        : 'Subscription saved. Expires ') +
      displayDate(data) +
      ' (UTC).',
  };
}

export async function manageSubscription(form: FormData): Promise<Result> {
  if (!(await isSuperAdmin())) return { error: 'Super admin access required.' };
  const actor = process.env.SUPER_ADMIN_USER_ID!.trim();
  const account = String(form.get('account_id') ?? '');
  const version = String(form.get('version') ?? '');
  const action = form.get('action');
  const reason = form.get('reason') ?? '';
  const notes = form.get('notes') ?? '';
  if (
    !uuid.test(account) ||
    !/^\d+$/.test(version) ||
    Number(version) >= 2147483647 ||
    (action !== 'suspend' && action !== 'reactivate' && action !== 'note') ||
    typeof reason !== 'string' ||
    typeof notes !== 'string'
  )
    return { error: 'Invalid administrative request.' };
  if (
    (action === 'suspend') !== Boolean(reason.trim()) ||
    reason.trim().length > 500
  )
    return {
      error: 'Provide a reason of up to 500 characters only when suspending.',
    };
  if (
    action !== 'note' &&
    (form.get('confirmed') !== 'on' || form.getAll('confirmed').length !== 1)
  )
    return { error: 'Confirm the administrative change before submitting.' };
  if (action === 'reactivate' && !notes.trim())
    return { error: 'Enter a reason for reactivation.' };
  if ((action === 'note' && !notes.trim()) || notes.trim().length > 2000)
    return { error: 'Enter a note of up to 2,000 characters.' };

  const { error } = await supabaseAdmin().rpc(
    'record_subscription_admin_event',
    {
      p_account_id: account,
      p_actor_id: actor,
      p_expected_version: Number(version),
      p_action: action,
      p_reason: reason.trim() || null,
      p_notes: notes.trim() || null,
    }
  );
  if (error)
    return {
      error:
        error.code === 'P7701'
          ? 'Another change was saved. Refresh and review the latest history.'
          : 'Could not save this change. Refresh and check the workspace.',
    };
  revalidatePath('/super-admin/subscriptions');
  revalidatePath('/super-admin/subscriptions/' + account);
  return { success: 'Administrative change saved.' };
}
