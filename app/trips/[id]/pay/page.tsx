import Link from "next/link";
import { createHash } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { todayIn } from "@/lib/dates";
import { loadBalances, maxPayable, nameOf } from "@/lib/balances-data";
import { buildUpiUri, isValidUpiId } from "@/src/lib/upi";
import { formatMinor, minorToDecimalString, parseMinor } from "@/src/lib/money";
import { recordPayment } from "../../../settlement-actions";
import CopyButton from "./CopyButton";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default async function Pay({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ to?: string; amount?: string; error?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser();
  if (!user) redirect("/login");
  const to = q.to ?? ""; if (!UUID.test(to) || !UUID.test(id)) notFound();
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle();
  if (!trip) notFound();
  const { rows } = await loadBalances(sb, id);
  const name = nameOf(rows, to);
  // The amount and recipient are decided HERE from authoritative database figures, never taken from the browser as-is.
  const max = maxPayable(rows, user.id, to);
  const back = <p><Link href={`/trips/${id}/balances`}>← Balances &amp; payments</Link></p>;
  if (max <= 0) return (<>{back}<h1>Pay {name}</h1><p className="msg ok" role="status">Nothing is due from you to {name} right now. Any payments you recorded may still be waiting for their confirmation.</p></>);
  let amount = max, note = "";
  if (q.amount) { try { const a = parseMinor(q.amount); if (a > max) note = `You owe ${name} at most ${formatMinor(max, trip.currency)}, so that is the amount shown.`; else amount = a; } catch { note = "That amount was not valid, so the full amount due is shown."; } }
  const { data: upiData } = await sb.rpc("payee_upi", { p_trip: id, p_user: to });   // null unless THEY are owed money by YOU
  const upi = typeof upiData === "string" ? upiData : null;
  let uri: string | null = null;
  if (trip.currency === "INR" && upi && isValidUpiId(upi)) { try { uri = buildUpiUri({ pa: upi, pn: name, amountMinor: amount, note: `TripSplit ${trip.name}` }); } catch { uri = null; } }
  const { data: prior } = await sb.from("settlements").select("id,amount_minor,status,created_at").eq("trip_id", id).eq("from_user", user.id).eq("to_user", to).order("created_at", { ascending: false });
  const pending = (prior ?? []).filter(p => p.status === "submitted");
  const key = createHash("sha256").update(`${user.id}|${to}|${amount}|${(prior ?? []).length}`).digest("hex").slice(0, 40);   // same page + same amount => same key => double-submit records once
  return (<>{back}
    <h1>Pay {name}</h1>
    {q.error && <p role="alert" className="msg err">{q.error}</p>}
    {pending.length > 0 && <p className="msg err" role="note">You already have {pending.length} payment{pending.length > 1 ? "s" : ""} to {name} waiting for confirmation. Check <Link href={`/trips/${id}/balances`}>Balances &amp; payments</Link> before paying again.</p>}
    <section className="card pad" aria-labelledby="s1"><h2 id="s1">Step 1: Send the money</h2>
      <p>Amount to pay: <strong>{formatMinor(amount, trip.currency)}</strong>{amount < max ? ` (part of ${formatMinor(max, trip.currency)} due)` : ""}</p>
      {note && <p className="msg err" role="note">{note}</p>}
      <form method="get" className="row"><input type="hidden" name="to" value={to} /><label htmlFor="am" style={{ margin: 0 }}>Pay a different (smaller) amount</label>
        <input id="am" name="amount" inputMode="decimal" defaultValue={amount < max ? minorToDecimalString(amount) : ""} placeholder={minorToDecimalString(max)} style={{ width: 140 }} /><button className="secondary">Update</button></form>
      {uri ? <>
        <p><a className="btn" href={uri}>Pay with UPI</a></p>
        <p className="mute">This opens your UPI app (PhonePe, Google Pay, Paytm, …) with {name}&apos;s UPI ID and the amount already filled in. It works on a phone with a UPI app installed. <strong>Opening the app does not record or confirm anything.</strong></p>
        <p>Nothing opened? Copy the details and pay manually in your UPI app:</p>
        <p><code>{upi}</code> <CopyButton text={upi!} label="Copy UPI ID" /></p><p><CopyButton text={minorToDecimalString(amount)} label={`Copy amount (${minorToDecimalString(amount)})`} /></p>
      </> : <p className="msg err" role="note">{trip.currency !== "INR" ? "UPI only works for trips in INR." : upi ? "This person's saved UPI ID looks invalid." : `${name} has not added a UPI ID yet. Ask them to add one in Settings, or pay another way (cash, bank app) and record it below.`}</p>}
    </section>
    <section className="card pad" aria-labelledby="s2"><h2 id="s2">Step 2: Tell TripSplit you paid</h2>
      <p>Only do this <strong>after</strong> you have actually paid. {name} will then be asked to confirm they received it. <strong>Until they confirm, your balance does not change.</strong></p>
      <form action={recordPayment}>
        <input type="hidden" name="trip" value={id} /><input type="hidden" name="to" value={to} /><input type="hidden" name="key" value={key} /><input type="hidden" name="amount" value={minorToDecimalString(amount)} />
        <label htmlFor="m">How did you pay?</label><select id="m" name="method" defaultValue={uri ? "upi" : "other"}><option value="upi">UPI</option><option value="cash">Cash</option><option value="other">Other (bank transfer, etc.)</option></select>
        <label htmlFor="d">Date paid</label><input id="d" name="paid_on" type="date" defaultValue={todayIn()} required />
        <label htmlFor="n">Note or UPI reference (optional)</label><input id="n" name="note" maxLength={200} />
        <p><button>I have paid - record it (pending)</button></p></form>
      <p className="mute">If the payment failed or you cancelled in your UPI app, just don&apos;t record it. Paid by mistake? You can cancel a pending payment from the balances page.</p>
    </section></>);
}
