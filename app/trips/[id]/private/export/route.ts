import { requireUser } from "@/lib/supabase/server";
import { privateCsv, type PrivateRow } from "@/lib/private-csv";
/** Owner-only CSV of the caller's own private expenses. Never includes shared expenses or other people's rows. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { sb, user } = await requireUser();
  const nf = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  if (!user || !/^[0-9a-f-]{36}$/i.test(id)) return nf();
  const { data: trip } = await sb.from("trips").select("currency").eq("id", id).maybeSingle();
  if (!trip) return nf();
  const { data, error } = await sb.from("private_expenses").select("spent_at,title,category,amount_minor,notes").eq("trip_id", id).eq("owner_id", user.id).order("spent_at").limit(5000);
  if (error) return new Response("Could not export", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  return new Response(privateCsv((data ?? []) as unknown as PrivateRow[], trip.currency), { headers: {
    "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="my-private-expenses.csv"', "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
