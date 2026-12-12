import type { SupabaseClient } from "@supabase/supabase-js";
export type Member = { id: string; name: string };
export async function approvedMembers(sb: SupabaseClient, trip: string): Promise<Member[]> {
  const { data } = await sb.from("trip_members").select("user_id, profiles!user_id(display_name)").eq("trip_id", trip).eq("status", "approved");
  return ((data ?? []) as unknown as { user_id: string; profiles: { display_name: string } | null }[])
    .map(r => ({ id: r.user_id, name: r.profiles?.display_name ?? "Traveller" })).sort((a, b) => a.name.localeCompare(b.name));
}
