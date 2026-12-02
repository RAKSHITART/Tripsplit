import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { formatMinor } from "@/src/lib/money";
type Row = { id: string; title: string; amount_minor: number; category: string; spent_at: string; split_method: string; payer: { display_name: string } | null };
export default async function Expenses({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser();
  if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle();
  if (!trip) notFound();
  const { data, error } = await sb.from("shared_expenses").select("id,title,amount_minor,category,spent_at,split_method,payer:profiles!payer_id(display_name)")
    .eq("trip_id", id).is("deleted_at", null).order("spent_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as unknown as Row[];
  const total = rows.reduce((a, r) => a + Number(r.amount_minor), 0);
  return (<>
    <p><Link href={`/trips/${id}`}>← {trip.name}</Link></p>
    <div className="row"><h1>Shared expenses</h1><Link className="btn" href={`/trips/${id}/expenses/new`}>+ Add expense</Link></div>
    {q.error && <p role="alert" className="msg err">{q.error}</p>}{q.notice && <p role="status" className="msg ok">{q.notice}</p>}
    {error && <p role="alert" className="msg err">Could not load expenses. Please refresh.</p>}
    <section className="card pad">{rows.length === 0 && !error ? <p className="mute">No shared expenses yet. Add the first one with the button above.</p> : <>
      <p>{rows.length} expense{rows.length === 1 ? "" : "s"} · total <strong>{formatMinor(total, trip.currency)}</strong></p>
      <p><a href={`/trips/${id}/expenses/export`}>Download shared expenses (CSV)</a> <span className="mute">· shared expenses only; private expenses are never included</span></p>
      <ul className="plain">{rows.map(r => (
        <li key={r.id} className="row"><Link href={`/trips/${id}/expenses/${r.id}`}><strong>{r.title}</strong></Link>
          <span>{formatMinor(Number(r.amount_minor), trip.currency)}</span>
          <span className="mute">{r.category} · paid by {r.payer?.display_name ?? "a traveller"} · {r.spent_at.slice(0, 10)}</span></li>))}</ul></>}
    </section></>);
}
