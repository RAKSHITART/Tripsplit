import type { SupabaseClient } from "@supabase/supabase-js";
import { suggestTransfers, type Transfer } from "@/src/lib/balances";
export type BalanceRow = { user_id: string; display_name: string | null; member_status: string; paid: number; share: number;
  sent_confirmed: number; received_confirmed: number; sent_pending: number; received_pending: number };
/** Net position from SHARED expenses + CONFIRMED payments. Positive = should receive, negative = owes. */
export const netConfirmed = (r: BalanceRow) => r.paid - r.share + r.sent_confirmed - r.received_confirmed;
/** Same, but also counting payments still waiting for confirmation (used for suggestions so pending payments are not suggested twice). */
export const netWithPending = (r: BalanceRow) => netConfirmed(r) + r.sent_pending - r.received_pending;
export const nameOf = (rows: BalanceRow[], id: string) => rows.find(r => r.user_id === id)?.display_name ?? "Traveller";
export const signLabel = (n: number) => (n > 0 ? "gets back" : n < 0 ? "owes" : "settled up");
export function suggestionsFor(rows: BalanceRow[]): Transfer[] {
  return suggestTransfers(Object.fromEntries(rows.map(r => [r.user_id, netWithPending(r)])));
}
/** The most `me` can sensibly pay `to` right now. The database enforces the same limit. */
export function maxPayable(rows: BalanceRow[], me: string, to: string): number {
  const a = rows.find(r => r.user_id === me), b = rows.find(r => r.user_id === to);
  return a && b ? Math.max(0, Math.min(-netWithPending(a), netWithPending(b))) : 0;
}
export async function loadBalances(sb: SupabaseClient, trip: string) {
  const { data, error } = await sb.rpc("trip_balances", { p_trip: trip });
  return { rows: (data ?? []) as BalanceRow[], error };
}
export const STATUS_LABEL: Record<string, string> = { submitted: "Waiting for confirmation", confirmed: "Confirmed", rejected: "Rejected by recipient", cancelled: "Cancelled by payer" };
export const METHOD_LABEL: Record<string, string> = { upi: "UPI", cash: "Cash", other: "Other" };
