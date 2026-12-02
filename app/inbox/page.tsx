import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Inbox as InboxIcon, Plus } from "lucide-react";
import Page from "@/components/Page";
import { EmptyState, Flash, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/supabase/server";
import { formatMinor } from "@/src/lib/money";
export const metadata: Metadata = { title: "Expense inbox", robots: { index: false } };
type D = { id: string; title: string; amount_minor: number | null; trip_id: string; spent_on: string; trips: { name: string; currency: string } | null };
export default async function GlobalInbox({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login?next=%2Finbox");
  const { data } = await sb.from("expense_drafts").select("id,title,amount_minor,trip_id,spent_on,trips(name,currency)").eq("owner_id", user.id).eq("status", "open").order("created_at", { ascending: false });
  const drafts = (data ?? []) as unknown as D[];
  const { data: mem } = await sb.from("trip_members").select("trip_id, trips(name)").eq("user_id", user.id).eq("status", "approved");
  const trips = (mem ?? []) as unknown as { trip_id: string; trips: { name: string } | null }[];
  const byTrip = new Map<string, D[]>(); for (const d of drafts) byTrip.set(d.trip_id, [...(byTrip.get(d.trip_id) ?? []), d]);
  return (<Page><PageHead title="Expense inbox" subtitle="Things you meant to add later, from all your trips. Only you can see this. Nothing here counts as an expense until you confirm it." /><Flash error={q.error} notice={q.notice} />
    {drafts.length === 0 ? <div className="card"><EmptyState icon={<InboxIcon size={40} aria-hidden="true" />} title="Your inbox is empty" action={trips[0] ? <Link className="btn" href={`/trips/${trips[0].trip_id}/inbox`}><Plus size={18} aria-hidden="true" />Add something</Link> : <Link className="btn" href="/trips/new">Create a trip</Link>}>Forgot to record a purchase? Jot it down or snap the receipt here, then turn it into a shared or private expense when you have a minute.</EmptyState></div> :
      <div className="stack">{[...byTrip.entries()].map(([tid, ds]) => (<section key={tid} className="card pad" aria-label={ds[0]?.trips?.name}><div className="row between"><h2 style={{ margin: 0 }}>{ds[0]?.trips?.name}</h2><Link href={`/trips/${tid}/inbox`} className="btn btn-secondary btn-sm">Open this trip’s inbox</Link></div>
        <ul className="list" style={{ marginTop: 12 }}>{ds.map(d => <li key={d.id} className="row between"><span>{d.title} <span className="mute small">· {d.spent_on}</span></span><span className="tnum">{d.amount_minor ? formatMinor(Number(d.amount_minor), d.trips?.currency ?? "INR") : <em className="mute">amount needed</em>}</span></li>)}</ul></section>))}</div>}</Page>);
}
