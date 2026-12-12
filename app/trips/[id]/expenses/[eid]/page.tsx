import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { approvedMembers } from "@/lib/trip-data";
import { formatMinor } from "@/src/lib/money";
import { editExpense, deleteExpense } from "../../../../actions";
import ExpenseForm from "../ExpenseForm";
type E = { id: string; title: string; amount_minor: number; category: string; split_method: string; payer_id: string; spent_at: string; notes: string | null; receipt_path: string | null; created_at: string; created_by: string; deleted_at: string | null;
  payer: { display_name: string } | null; shared_expense_splits: { user_id: string; share_minor: number; profiles: { display_name: string } | null }[] };
const dec = (m: number) => `${Math.floor(m / 100)}.${String(m % 100).padStart(2, "0")}`;
export default async function ExpensePage({ params, searchParams }: { params: Promise<{ id: string; eid: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id, eid } = await params; const q = await searchParams; const { sb, user } = await requireUser();
  if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle();
  const { data } = await sb.from("shared_expenses").select("id,title,amount_minor,category,split_method,payer_id,spent_at,notes,receipt_path,created_at,created_by,deleted_at,payer:profiles!payer_id(display_name),shared_expense_splits(user_id,share_minor,profiles(display_name))").eq("id", eid).eq("trip_id", id).maybeSingle();
  const e = data as unknown as E | null;
  if (!trip || !e || e.deleted_at) notFound();
  const { data: me } = await sb.from("trip_members").select("role").eq("trip_id", id).eq("user_id", user.id).maybeSingle();
  const canChange = e.created_by === user.id || me?.role === "admin";
  // Display only: the database enforces the same rule (a payment recorded after this expense locks it).
  const { count } = await sb.from("settlements").select("id", { count: "exact", head: true }).eq("trip_id", id).in("status", ["submitted", "confirmed"]).gte("created_at", e.created_at);
  const locked = (count ?? 0) > 0;
  const members = await approvedMembers(sb, id);
  const by = Object.fromEntries(e.shared_expense_splits.map(s => [s.user_id, s]));
  const parts: Record<string, string | null> = Object.fromEntries(members.map(m => {
    const sp = by[m.id]; if (!sp) return [m.id, null];
    return [m.id, e.split_method === "exact" ? dec(Number(sp.share_minor)) : ""];   // equal/% /weights: re-enter values when changing the method
  }));
  return (<>
    <p><Link href={`/trips/${id}/expenses`}>← Shared expenses</Link></p>
    <h1>{e.title}</h1>
    {q.error && <p role="alert" className="msg err">{q.error}</p>}
    <section className="card pad"><p><strong>{formatMinor(Number(e.amount_minor), trip.currency)}</strong> · {e.category} · {e.spent_at.slice(0, 10)}<br />
      Paid by {e.payer?.display_name ?? "a traveller"} · split: {e.split_method}</p>{e.notes && <p>{e.notes}</p>}{e.receipt_path && <p><a href={`/trips/${id}/expenses/${e.id}/receipt`} target="_blank" rel="noopener">View receipt</a> <span className="mute">(visible to all trip members)</span></p>}
      <h2>Each person&apos;s share</h2>
      <ul className="plain">{e.shared_expense_splits.map(s => <li key={s.user_id} className="row"><span>{s.profiles?.display_name ?? "Traveller"}</span><strong>{formatMinor(Number(s.share_minor), trip.currency)}</strong></li>)}</ul></section>
    {canChange && locked && <p className="msg err" role="status">This expense is locked because a payment was recorded after it was added. To correct it, add a new adjusting expense.</p>}
    {canChange && !locked && <>
      <section className="card pad"><h2>Edit</h2>
        <ExpenseForm currency={trip.currency} tripId={id} members={members} action={editExpense} submitLabel="Save changes" hasReceipt={!!e.receipt_path}
          initial={{ id: e.id, title: e.title, amount: dec(Number(e.amount_minor)), category: e.category, method: e.split_method, payer: e.payer_id, date: e.spent_at.slice(0, 10), notes: e.notes ?? "", parts }} />
        <p className="mute">When you change the split method, re-enter each person&apos;s value.</p></section>
      <section className="card pad"><h2>Delete</h2><p className="mute">Removes it from balances. A copy stays in the audit history.</p>
        <form action={deleteExpense}><input type="hidden" name="trip" value={id} /><input type="hidden" name="expense" value={e.id} />
          <label style={{ fontWeight: 400 }}><input type="checkbox" required style={{ width: 22, minHeight: 22 }} /> Yes, delete this expense</label>
          <p><button className="danger">Delete expense</button></p></form></section></>}
    {!canChange && <p className="mute">Only the person who added this expense, or a trip admin, can change it.</p>}</>);
}
