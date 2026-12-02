import { requireUser } from "@/lib/supabase/server";
import { sharedCsv, type SharedRow } from "@/lib/shared-csv";
/** CSV of SHARED expenses for approved members. Runs as the caller, so RLS decides: non-members and pending users get a 404. Private expenses are never queried. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { sb, user } = await requireUser();
  const nf = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  if (!user || !/^[0-9a-f-]{36}$/i.test(id)) return nf();
  const { data: trip } = await sb.from("trips").select("currency").eq("id", id).maybeSingle();
  if (!trip) return nf();
  const { data, error } = await sb.from("shared_expenses").select("spent_at,title,category,amount_minor,split_method,notes,payer:profiles!payer_id(display_name),shared_expense_splits(share_minor,profiles(display_name))")
    .eq("trip_id", id).is("deleted_at", null).order("spent_at").limit(5000);
  if (error) return new Response("Could not export", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  return new Response(sharedCsv((data ?? []) as unknown as SharedRow[], trip.currency), { headers: {
    "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="shared-expenses.csv"', "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
