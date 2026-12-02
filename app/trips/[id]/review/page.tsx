import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { formatMinor } from "@/src/lib/money";
import { todayIn } from "@/lib/dates";
import { loadBalances, netWithPending, signLabel, nameOf } from "@/lib/balances-data";
import { saveDraft, dismissDraft, completeReview } from "../../../inbox-actions";
import { DraftForm } from "../inbox/InboxForms";
import { decidePayment } from "../../../settlement-actions";
export default async function Review({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string; date?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle(); if (!trip) notFound();
  const today = todayIn(); const date = q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date) ? q.date : today; const $ = (n: number) => formatMinor(n, trip.currency);
  const from = `${date}T00:00:00Z`, to = `${date}T23:59:59.999Z`;
  const [{ data: sh }, { data: pv }, { data: dr }, { data: wait }, { data: mine }, { data: done }, { rows }] = await Promise.all([
    sb.from("shared_expenses").select("id,title,amount_minor,payer:profiles!payer_id(display_name)").eq("trip_id", id).is("deleted_at", null).gte("spent_at", from).lte("spent_at", to).order("created_at", { ascending: false }),
    sb.from("private_expenses").select("amount_minor").eq("trip_id", id).eq("owner_id", user.id).gte("spent_at", from).lte("spent_at", to),
    sb.from("expense_drafts").select("id,title,amount_minor,intended,spent_on").eq("trip_id", id).eq("owner_id", user.id).eq("status", "open").order("created_at", { ascending: false }),
    sb.from("settlements").select("id,from_user,amount_minor").eq("trip_id", id).eq("to_user", user.id).eq("status", "submitted"),
    sb.from("settlements").select("id,to_user,amount_minor").eq("trip_id", id).eq("from_user", user.id).eq("status", "submitted"),
    sb.from("daily_reviews").select("review_date").eq("trip_id", id).eq("user_id", user.id).eq("review_date", date),
    loadBalances(sb, id)]);
  const shared = (sh ?? []) as unknown as { id: string; title: string; amount_minor: number; payer: { display_name: string } | null }[];
  const privTotal = (pv ?? []).reduce((a, r) => a + Number(r.amount_minor), 0);
  const drafts = (dr ?? []) as { id: string; title: string; amount_minor: number | null; intended: string; spent_on: string }[];
  const meRow = rows.find(r => r.user_id === user.id), net = meRow ? netWithPending(meRow) : 0;
  return (<>
    <p><Link href={`/trips/${id}`}>← {trip.name}</Link></p><h1>End-of-day review</h1>
    <form method="get" className="row" style={{ justifyContent: "flex-start" }}><label htmlFor="rd" style={{ margin: 0 }}>Day</label><input id="rd" name="date" type="date" defaultValue={date} style={{ width: 170 }} max={today} /><button className="secondary">Show</button></form>
    <p className="msg ok" role="note">This review only <strong>shows</strong> things. Nothing becomes an expense or a payment unless you confirm it yourself.</p>
    {q.error && <p role="alert" className="msg err">{q.error}</p>}{q.notice && <p role="status" className="msg ok">{q.notice}</p>}
    <section className="card pad" aria-labelledby="a"><h2 id="a">Shared expenses dated {date} ({shared.length})</h2>
      {shared.length === 0 ? <p className="mute">No shared expenses for this day. Anything missing? Add it below.</p> : <ul className="plain">{shared.map(e => <li key={e.id} className="row"><Link href={`/trips/${id}/expenses/${e.id}`}>{e.title}</Link><span>{$(Number(e.amount_minor))} <span className="mute">paid by {e.payer?.display_name ?? "a traveller"}</span></span></li>)}</ul>}
      <p className="mute"><strong>Your private spending that day (only you can see this):</strong> {(pv ?? []).length === 0 ? "nothing recorded" : `${(pv ?? []).length} item${(pv ?? []).length === 1 ? "" : "s"}, ${$(privTotal)}`} · <Link href={`/trips/${id}/private`}>my private expenses</Link></p></section>
    <section className="card pad" aria-labelledby="m"><h2 id="m">Forgot something?</h2><DraftForm tripId={id} action={saveDraft} submitLabel="Add to my inbox" initial={{ title: "", amount: "", category: "other", date, note: "", intended: "shared" }} /></section>
    <section className="card pad" aria-labelledby="d"><h2 id="d">Inbox items to confirm ({drafts.length})</h2>
      {drafts.length === 0 ? <p className="mute">Nothing waiting.</p> : <ul className="plain">{drafts.map(d => <li key={d.id}><div className="row"><strong>{d.title}</strong><span>{d.amount_minor ? $(Number(d.amount_minor)) : <em>amount needed</em>}</span></div>
        <div className="row" style={{ justifyContent: "flex-start", marginTop: 6 }}><Link className="btn" href={`/trips/${id}/expenses/new?draft=${d.id}`}>Confirm as shared</Link>
          <Link className="btn secondary" style={{ background: "transparent", color: "var(--ink)", borderColor: "var(--line)" }} href={`/trips/${id}/private/new?draft=${d.id}`}>Confirm as private</Link><Link href={`/trips/${id}/inbox/${d.id}`}>Edit</Link>
          <form action={dismissDraft}><input type="hidden" name="trip" value={id} /><input type="hidden" name="draft" value={d.id} /><input type="hidden" name="back" value="review" /><button className="danger" aria-label={`Dismiss ${d.title}`}>Dismiss</button></form></div></li>)}</ul>}</section>
    <section className="card pad" aria-labelledby="p"><h2 id="p">Payments</h2>
      {(wait ?? []).length === 0 && (mine ?? []).length === 0 && <p className="mute">No payments are waiting.</p>}
      {(wait ?? []).length > 0 && <><h3 style={{ fontSize: "1rem" }}>Waiting for YOU to confirm</h3><ul className="plain">{(wait ?? []).map(w => <li key={w.id}><div className="row"><span>{nameOf(rows, w.from_user)} says they paid you <strong>{$(Number(w.amount_minor))}</strong></span>
        <form action={decidePayment} className="row"><input type="hidden" name="trip" value={id} /><input type="hidden" name="payment" value={w.id} /><button name="decision" value="confirm">Yes, I received it</button><button name="decision" value="reject" className="danger">No</button></form></div></li>)}</ul></>}
      {(mine ?? []).length > 0 && <><h3 style={{ fontSize: "1rem" }}>Waiting for someone else to confirm</h3><ul className="plain">{(mine ?? []).map(w => <li key={w.id}>You paid {nameOf(rows, w.to_user)} {$(Number(w.amount_minor))} - not confirmed yet</li>)}</ul></>}</section>
    <section className="card pad" aria-labelledby="b"><h2 id="b">Your balance</h2><p><strong>{net > 0 ? "+" : net < 0 ? "−" : ""}{$(Math.abs(net))}</strong> <span className="mute">({signLabel(net)}, counting pending payments)</span></p><p><Link href={`/trips/${id}/balances`}>Open balances &amp; payments</Link></p></section>
    <section className="card pad">{(done ?? []).length > 0 ? <p role="status"><strong>You completed your review for {date}.</strong></p> :
      <form action={completeReview}><input type="hidden" name="trip" value={id} /><input type="hidden" name="date" value={date} /><button>I have reviewed {date}</button><span className="mute"> Only you can see this.</span></form>}</section></>);
}
