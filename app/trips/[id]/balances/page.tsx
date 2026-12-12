import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, HandCoins, Scale } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { loadBalances, netConfirmed, nameOf, signLabel, suggestionsFor, type BalanceRow } from "@/lib/balances-data";
import { formatMinor } from "@/src/lib/money";
import { EmptyState, Flash, Notice } from "@/components/ui";
export const metadata: Metadata = { title: "Balances", robots: { index: false } };
export default async function Balances({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle(); if (!trip) notFound();
  const { rows, error } = await loadBalances(sb, id);
  const { count: waiting } = await sb.from("settlements").select("id", { count: "exact", head: true }).eq("trip_id", id).eq("status", "submitted");
  let transfers: ReturnType<typeof suggestionsFor> = []; let suggestError = false;
  try { transfers = suggestionsFor(rows); } catch { suggestError = true; }
  const $ = (n: number) => formatMinor(n, trip.currency); const nm = (u: string) => nameOf(rows, u);
  return (<div className="stack"><div><h2 style={{ fontSize: "1.6rem" }}>Balances</h2><p className="mute">Who has paid more than their share, who has paid less, and the simplest way to even it out.</p></div>
    <Flash error={q.error} notice={q.notice} />{(error || suggestError) && <Notice kind="err">Could not load balances. Please refresh the page.</Notice>}
    <p className="notice notice-info" role="note"><Scale size={20} aria-hidden="true" /><span>Calculated from <strong>shared expenses only</strong> and <strong>confirmed</strong> payments. Private expenses are never included.</span></p>
    <section className="card pad" aria-labelledby="b"><h2 id="b">Who owes what</h2>
      {rows.length === 0 && !error ? <p className="mute" style={{ margin: 0 }}>No shared expenses yet, so everyone is settled up. <Link href={`/trips/${id}/expenses/new`}>Add a shared expense</Link>.</p> :
      <div className="table-wrap"><table><caption>Balance = paid − share + payments confirmed. A positive balance means the group owes you.</caption>
        <thead><tr><th scope="col">Member</th><th scope="col">Paid</th><th scope="col">Share</th><th scope="col">Payments</th><th scope="col">Balance</th></tr></thead>
        <tbody>{rows.map((r: BalanceRow) => { const n = netConfirmed(r), pay = r.sent_confirmed - r.received_confirmed, pend = r.sent_pending - r.received_pending; return (
          <tr key={r.user_id}><td>{r.display_name ?? "Traveller"}{r.user_id === user.id ? " (you)" : ""}{r.member_status !== "approved" ? <span className="badge" style={{ marginLeft: 6 }}>{r.member_status === "former" ? "left" : r.member_status}</span> : null}</td>
            <td className="tnum">{$(r.paid)}</td><td className="tnum">{$(r.share)}</td><td className="tnum">{pay === 0 ? "–" : `${pay > 0 ? "+" : "−"}${$(Math.abs(pay))}`}{pend !== 0 && <><br /><span className="mute small">pending {pend > 0 ? "+" : "−"}{$(Math.abs(pend))}</span></>}</td>
            <td className="tnum"><strong className={n > 0 ? "pos" : n < 0 ? "neg" : ""}>{n > 0 ? "+" : n < 0 ? "−" : ""}{$(Math.abs(n))}</strong><br /><span className="mute small">{signLabel(n)}</span></td></tr>); })}</tbody></table></div>}
      <details style={{ marginTop: 12 }}><summary>What do these words mean?</summary>
        <dl className="kv"><dt>Paid</dt><dd>What this person paid out of pocket for the group.</dd><dt>Share</dt><dd>The part of those expenses that belongs to this person.</dd><dt>Payments</dt><dd>Money already sent or received between members, once confirmed.</dd><dt>Balance</dt><dd>Paid minus share, adjusted for payments. “Gets back” means others owe them. “Owes” means they owe others.</dd><dt>Pending</dt><dd>A payment someone says they made that the receiver has not confirmed yet. It does not change the balance until confirmed.</dd></dl></details>
      <p className="hint">Made a mistake or got a refund? If no payment has been recorded since the expense, edit it. Otherwise add a correcting shared expense.</p></section>
    <section className="card pad" aria-labelledby="s"><h2 id="s">Suggested transfers</h2>
      <p className="notice notice-warn" role="note">These are <strong>suggestions, not payments</strong>. Nothing has been paid yet. They update when expenses or payments change, and they count pending payments so nobody is asked to pay twice.</p>
      {transfers.length === 0 ? <p style={{ margin: 0 }}><strong>Everyone is settled up.</strong></p> : <ul className="list">{transfers.map(t => (
        <li key={`${t.from}-${t.to}`}><div className="row between"><span><strong>{nm(t.from)}</strong> pays <strong>{nm(t.to)}</strong> <strong className="tnum">{$(t.amount)}</strong></span>
          {t.from === user.id && <Link className="btn btn-sm" href={`/trips/${id}/pay?to=${t.to}`}>Pay {nm(t.to)}<ArrowRight size={16} aria-hidden="true" /></Link>}</div><span className="mute small">{nm(t.from)} paid less than their share; {nm(t.to)} paid more than their share.</span></li>))}</ul>}</section>
    <p className="row"><Link className="btn btn-secondary" href={`/trips/${id}/settlements`}><HandCoins size={18} aria-hidden="true" />Payments and confirmations{(waiting ?? 0) > 0 ? ` (${waiting} waiting)` : ""}</Link></p>
    {rows.length === 0 && <EmptyState icon={<Scale size={36} aria-hidden="true" />} title="Nothing to settle yet">Balances appear after the first shared expense.</EmptyState>}</div>);
}
