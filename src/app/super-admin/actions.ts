'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { isSuperAdmin } from '@/lib/auth/super-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export async function inviteUser(_previous: string, form: FormData) {
  if (!(await isSuperAdmin())) return 'Super admin access required.';
  const email = form.get('email');
  if (
    typeof email !== 'string' ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    return 'Enter a valid email address.';
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY)
    return 'Configure the server service role key first.';
  // Use a trusted deployment origin, never a request-supplied host.
  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const site =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    (productionHost ? `https://${productionHost}` : '');
  const auth = supabaseAdmin().auth.admin;
  const { error } = site
    ? await auth.inviteUserByEmail(email.trim(), {
        redirectTo: new URL(site).origin,
      })
    : await auth.inviteUserByEmail(email.trim());
  if (error) return 'Invitation failed. ' + error.message;
  revalidatePath('/super-admin');
  revalidatePath('/super-admin/users');
  revalidatePath('/super-admin/subscriptions');
  return 'Invitation sent to ' + email.trim();
}

export async function signOut() {
  const client = await createClient();
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw error;
  redirect('/login');
}
