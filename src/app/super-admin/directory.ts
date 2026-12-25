import 'server-only';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import type { Profile } from './profile-controls';

export async function loadDirectory() {
  const db = supabaseAdmin();
  const ownerId = process.env.SUPER_ADMIN_USER_ID!.trim();
  const [accounts, members] = await Promise.all([
    fetchAllPages((from, to) =>
      db
        .from('accounts')
        .select('id,name,owner_user_id,created_at')
        .neq('owner_user_id', ownerId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to)
    ),
    fetchAllPages<Profile>((from, to) =>
      db
        .rpc('platform_profiles')
        .neq('user_id', ownerId)
        .order('user_id')
        .range(from, to)
    ),
  ]);
  return { accounts, members, ownerId };
}
