import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus, KeyRound, Compass, Bell, ArrowRight } from "lucide-react";
import Page from "@/components/Page";
import TripCard, { type TripRow } from "@/components/TripCard";
import { EmptyState, Flash, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/supabase/server";
export const metadata: Metadata = { title: "Home", robots: { index: false } };
type N = { id: string; title: string; body: string; link: string; read_at: string | null; trips: { name: string } | null };
export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const [{ data: prof }, { data: mem }, { data: nts }] = await Promise.all([
    sb.rpc("my_profile"),
    sb.from("trip_members").select("status, role, trip_id, trips(id,name,destination,start_date,end_date,currency)").eq("user_id", user.id).in("status", ["approved", "pending"]).order("created_at", { ascending: false }).limit(12),
    sb.from("notifications").select("id,title,body,link,read_at,trips(name)").eq("user_id", user.id).is("dismissed_at", null).order("created_at", { ascending: false }).limit(8)]);
  const name = (Array.isArray(prof) ? prof[0]?.display_name : null) ?? "there";
  const rows = (mem ?? []) as unknown as TripRow[]; const approved = rows.filter(r => r.status === "approved"), waiting = rows.filter(r => r.status === "pending");
  const notes = (nts ?? []) as unknown as N[];
  return (<Page>
    <PageHead title={`Welcome, ${name}`} subtitle={approved.length ? "Here is what needs your attention and your trips." : undefined} actions={approved.length ? <><Link href="/trips/new" className="btn"><Plus size={18} aria-hidden="true" />Create a trip</Link><Link href="/join" className="btn btn-secondary"><KeyRound size={18} aria-hidden="true" />Join a trip</Link></> : undefined} />
    <Flash error={q.error} notice={q.notice} />
    {approved.length === 0 && waiting.length === 0 ? (
      <div className="card"><EmptyState icon={<Compass size={44} aria-hidden="true" />} title="Your next adventure starts here." action={<><Link href="/trips/new" className="btn">Create a trip</Link><Link href="/join" className="btn btn-secondary">Join a trip</Link></>}>
        Create a trip and share the invitation link with your friends, or join a trip someone has already created. Then add expenses and TripSplit shows who owes whom.</EmptyState>
        <ol className="steps" style={{ padding: "0 20px 24px" }}><li><strong>Create or join</strong><br /><span className="mute">Start a trip, or paste an invitation link.</span></li><li><strong>Add expenses</strong><br /><span className="mute">Shared ones are split. Private ones stay yours.</span></li><li><strong>Settle up</strong><br /><span className="mute">Follow the suggested transfers and confirm payments.</span></li></ol></div>
    ) : (<div className="stack">
      {notes.length > 0 && <section className="card pad" aria-labelledby="att"><h2 id="att"><Bell size={20} aria-hidden="true" style={{ verticalAlign: "-3px" }} /> Needs your attention</h2>
        <ul className="list">{notes.map(n => <li key={n.id} className="row between"><span><strong>{n.title}</strong> <span className="mute">· {n.trips?.name}</span><br />{n.body}</span><Link href={n.link} className="btn btn-secondary btn-sm">Open<ArrowRight size={16} aria-hidden="true" /></Link></li>)}</ul>
        <p className="hint"><Link href="/reminders">See all reminders</Link></p></section>}
      {waiting.length > 0 && <section aria-labelledby="wt"><h2 id="wt">Waiting for approval</h2><div className="grid-2">{waiting.map(r => <TripCard key={r.trip_id} r={r} level={3} />)}</div></section>}
      {approved.length > 0 && <section aria-labelledby="yt"><div className="row between"><h2 id="yt">Your trips</h2><Link href="/trips">See all trips</Link></div><div className="grid-2">{approved.slice(0, 6).map(r => <TripCard key={r.trip_id} r={r} level={3} />)}</div></section>}</div>)}</Page>);
}
