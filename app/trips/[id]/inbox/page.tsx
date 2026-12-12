import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { formatMinor } from "@/src/lib/money";
import { todayIn } from "@/lib/dates";
import { ocrConfigured } from "@/lib/ocr";
import { saveDraft, scanReceipt, dismissDraft } from "../../../inbox-actions";
import { DraftForm, ScanForm } from "./InboxForms";
type D = { id: string; title: string; amount_minor: number | null; category: string; spent_on: string; intended: string; source: string; ocr_currency: string | null; receipt_path: string | null };
export default async function Inbox({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle(); if (!trip) notFound();
  const { data } = await sb.from("expense_drafts").select("id,title,amount_minor,category,spent_on,intended,source,ocr_currency,receipt_path").eq("trip_id", id).eq("owner_id", user.id).eq("status", "open").order("created_at", { ascending: false });
  const drafts = (data ?? []) as unknown as D[];
  return (<>
    <p><Link href={`/trips/${id}`}>← {trip.name}</Link></p><h1>My expense inbox</h1>
    <p className="msg ok" role="note"><strong>Private to you.</strong> Jot down purchases you forgot to record. Nothing here is an expense, and nothing changes any balance, until you confirm it as a shared or private expense.</p>
    {q.error && <p role="alert" className="msg err">{q.error}</p>}{q.notice && <p role="status" className="msg ok">{q.notice}</p>}
    <section className="card pad" aria-labelledby="q"><h2 id="q">Quick add</h2><DraftForm tripId={id} action={saveDraft} submitLabel="Save to inbox" initial={{ title: "", amount: "", category: "other", date: todayIn(), note: "", intended: "shared" }} /></section>
    <section className="card pad" aria-labelledby="s"><h2 id="s">Add from a receipt photo</h2><ScanForm tripId={id} action={scanReceipt} ocrOn={ocrConfigured()} /></section>
    <section className="card pad" aria-labelledby="l"><h2 id="l">To review ({drafts.length})</h2>
      {drafts.length === 0 ? <p className="mute">Your inbox is empty.</p> : <ul className="plain">{drafts.map(d => (<li key={d.id}>
        <div className="row"><strong>{d.title}</strong><span>{d.amount_minor ? formatMinor(Number(d.amount_minor), trip.currency) : <em>amount needed</em>}</span></div>
        <span className="mute">{d.category} · {d.spent_on} · planned as {d.intended}{d.source === "ocr" ? " · read from receipt - please verify" : ""}{d.receipt_path ? " · receipt attached" : ""}{d.ocr_currency && d.ocr_currency !== trip.currency ? ` · receipt currency ${d.ocr_currency} differs from the trip (${trip.currency}); no conversion is done` : ""}</span>
        <div className="row" style={{ justifyContent: "flex-start", marginTop: 6 }}>
          <Link className="btn" href={`/trips/${id}/expenses/new?draft=${d.id}`}>Add as shared</Link>
          <Link className="btn secondary" style={{ background: "transparent", color: "var(--ink)", borderColor: "var(--line)" }} href={`/trips/${id}/private/new?draft=${d.id}`}>Add as private</Link>
          <Link href={`/trips/${id}/inbox/${d.id}`}>Edit</Link>
          <form action={dismissDraft}><input type="hidden" name="trip" value={id} /><input type="hidden" name="draft" value={d.id} /><button className="danger" aria-label={`Dismiss ${d.title}`}>Dismiss</button></form></div></li>))}</ul>}
    </section></>);
}
