import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { formatMinor } from "@/src/lib/money";
type Row = { id: string; title: string; amount_minor: number; category: string; spent_at: string; receipt_path: string | null };
export default async function PrivateList({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser();
  if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle();
  if (!trip) notFound();
  // Defence in depth: RLS already limits rows to the owner; the explicit owner filter documents (and double-checks) the intent.
  const { data, error } = await sb.from("private_expenses").select("id,title,amount_minor,category,spent_at,receipt_path")
    .eq("trip_id", id).eq("owner_id", user.id).order("spent_at", { ascending: false }).limit(2000);
  const rows = (data ?? []) as unknown as Row[];
  const total = rows.reduce((a, r) => a + Number(r.amount_minor), 0);
  const byCat = new Map<string, number>(); for (const r of rows) byCat.set(r.category, (byCat.get(r.category) ?? 0) + Number(r.amount_minor));
  return (<>
    <p><Link href={`/trips/${id}`}>← {trip.name}</Link></p>
    <div className="row"><h1>My private expenses</h1><Link className="btn" href={`/trips/${id}/private/new`}>+ Add private expense</Link></div>
    <p className="msg ok" role="note"><strong>Private - only you can see this page.</strong> Not the trip admin, not other members. These amounts are never part of shared totals, balances, settlements or the shared export.</p>
    {q.error && <p role="alert" className="msg err">{q.error}</p>}{q.notice && <p role="status" className="msg ok">{q.notice}</p>}
    {error && <p role="alert" className="msg err">Could not load your expenses. Please refresh.</p>}
    <section className="card pad">{rows.length === 0 && !error ? <p className="mute">Nothing here yet. Add personal spending you want to keep track of.</p> : <>
      <p>Your total on this trip: <strong>{formatMinor(total, trip.currency)}</strong> ({rows.length} item{rows.length === 1 ? "" : "s"})</p>
      <h2>By category</h2><ul className="plain">{[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, m]) => <li key={c} className="row"><span>{c}</span><strong>{formatMinor(m, trip.currency)}</strong></li>)}</ul>
      <p><a className="btn secondary" href={`/trips/${id}/private/export`} style={{ background: "transparent", color: "var(--ink)", borderColor: "var(--line)" }}>Download my private expenses (CSV)</a></p></>}
    </section>
    {rows.length > 0 && <section className="card pad"><h2>Items</h2><ul className="plain">{rows.map(r => (
      <li key={r.id} className="row"><Link href={`/trips/${id}/private/${r.id}`}><strong>{r.title}</strong></Link><span>{formatMinor(Number(r.amount_minor), trip.currency)}</span>
        <span className="mute">{r.category} · {r.spent_at.slice(0, 10)}{r.receipt_path ? " · receipt attached" : ""}</span></li>))}</ul></section>}
  </>);
}
