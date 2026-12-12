import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Check, X, Undo2, HandCoins } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { loadBalances, nameOf, STATUS_LABEL, METHOD_LABEL } from "@/lib/balances-data";
import { formatMinor } from "@/src/lib/money";
import { EmptyState, Flash, Notice } from "@/components/ui";
import SubmitButton from "@/components/SubmitButton";
import { decidePayment, cancelPayment } from "../../../settlement-actions";
export const metadata: Metadata = { title: "Settlements", robots: { index: false } };
type Pay = { id: string; from_user: string; to_user: string; amount_minor: number; status: string; paid_on: string; method: string; note: string | null; created_at: string };
const tone: Record<string, string> = { submitted: "badge-warn", confirmed: "badge-ok", rejected: "badge-bad", cancelled: "" };
export default async function Settlements({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle(); if (!trip) notFound();
  const { rows } = await loadBalances(sb, id);
  const { data: me } = await sb.from("trip_members").select("role").eq("trip_id", id).eq("user_id", user.id).maybeSingle();
  const { data: pays } = await sb.from("settlements").select("id,from_user,to_user,amount_minor,status,paid_on,method,note,created_at").eq("trip_id", id).order("created_at", { ascending: false }).limit(100);
  const payments = (pays ?? []) as unknown as Pay[]; const $ = (n: number) => formatMinor(n, trip.currency); const nm = (u: string) => nameOf(rows, u);
  const forMe = payments.filter(p => p.status === "submitted" && p.to_user === user.id);
  return (<div className="stack"><div><h2 style={{ fontSize: "1.6rem" }}>Settlements</h2><p className="mute">A settlement is a payment between two members. Someone says “I paid”, then the person who received it confirms. Only confirmed payments change balances.</p></div>
    <Flash error={q.error} notice={q.notice} />
    {forMe.length > 0 && <Notice kind="info" title={`${forMe.length} payment${forMe.length === 1 ? " is" : "s are"} waiting for your confirmation`}>Check your bank or UPI app, then confirm below.</Notice>}
    <section className="card pad" aria-labelledby="h"><h2 id="h">Payment history</h2>
      {payments.length === 0 ? <EmptyState icon={<HandCoins size={36} aria-hidden="true" />} title="No payments recorded yet" action={<Link className="btn" href={`/trips/${id}/balances`}>See who owes whom</Link>}>When someone pays back, record it here so everyone can see the trip is settling up.</EmptyState> :
      <ul className="list">{payments.map(p => { const isPayer = p.from_user === user.id, isRecipient = p.to_user === user.id, isAdminOther = me?.role === "admin" && !isPayer && !isRecipient, open = p.status === "submitted"; return (
        <li key={p.id}><div className="row between"><span><strong>{nm(p.from_user)}</strong> → <strong>{nm(p.to_user)}</strong> <strong className="tnum">{$(Number(p.amount_minor))}</strong></span><span className={`badge ${tone[p.status] ?? ""}`}>{STATUS_LABEL[p.status] ?? p.status}</span></div>
          <span className="mute small">Paid {p.paid_on} · {METHOD_LABEL[p.method] ?? p.method}{p.note ? ` · ${p.note}` : ""}</span>
          {open && (isRecipient || isAdminOther) && <form action={decidePayment} className="row" style={{ marginTop: 8 }}><input type="hidden" name="trip" value={id} /><input type="hidden" name="payment" value={p.id} />
            <SubmitButton name="decision" value="confirm" className="btn btn-sm" pendingText="Confirming…"><Check size={16} aria-hidden="true" />{isRecipient ? "Yes, I received it" : "Confirm (as admin)"}</SubmitButton>
            <SubmitButton name="decision" value="reject" className="btn btn-danger btn-sm" pendingText="Rejecting…"><X size={16} aria-hidden="true" />{isRecipient ? "No, I did not receive it" : "Reject (as admin)"}</SubmitButton></form>}
          {open && isPayer && <form action={cancelPayment} style={{ marginTop: 8 }}><input type="hidden" name="trip" value={id} /><input type="hidden" name="payment" value={p.id} /><SubmitButton className="btn btn-secondary btn-sm" pendingText="Cancelling…"><Undo2 size={16} aria-hidden="true" />Cancel this payment</SubmitButton> <span className="mute small">Waiting for {nm(p.to_user)} to confirm.</span></form>}</li>); })}</ul>}
      <p className="hint">Confirmed payments change balances and lock older shared expenses from editing. Pending, rejected and cancelled payments never change balances.</p></section></div>);
}
