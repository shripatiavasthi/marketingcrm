import { createClient } from '@/lib/supabase/server';

export async function isSuperAdmin() {
  const id = process.env.SUPER_ADMIN_USER_ID?.trim();
  if (!id) return false;
  const client = await createClient();
  const { data, error } = await client.auth.getUser();
  return !error && data.user?.id === id;
}
