'use server';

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
  const { error } = await supabaseAdmin().auth.admin.inviteUserByEmail(
    email.trim()
  );
  if (error) return 'Invitation failed. ' + error.message;
  revalidatePath('/settings/users');
  return 'Invitation sent to ' + email.trim();
}
