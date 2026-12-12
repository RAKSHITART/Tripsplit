import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus, KeyRound, Map } from "lucide-react";
import Page from "@/components/Page";
import TripCard, { type TripRow } from "@/components/TripCard";
import { EmptyState, Flash, Notice, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/supabase/server";
export const metadata: Metadata = { title: "My trips", robots: { index: false } };
export default async function Trips({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login?next=%2Ftrips");
  const { data, error } = await sb.from("trip_members").select("status, role, trip_id, trips(id,name,destination,start_date,end_date,currency)").eq("user_id", user.id).in("status", ["approved", "pending"]).order("created_at", { ascending: false });
  const rows = (data ?? []) as unknown as TripRow[];
  return (<Page><PageHead title="My trips" actions={<><Link href="/trips/new" className="btn"><Plus size={18} aria-hidden="true" />Create a trip</Link><Link href="/join" className="btn btn-secondary"><KeyRound size={18} aria-hidden="true" />Join a trip</Link></>} />
    <Flash error={q.error} notice={q.notice} />{error && <Notice kind="err">Could not load your trips. Please refresh the page.</Notice>}
    {rows.length === 0 && !error ? <div className="card"><EmptyState icon={<Map size={40} aria-hidden="true" />} title="You have no trips yet" action={<><Link href="/trips/new" className="btn">Create a trip</Link><Link href="/join" className="btn btn-secondary">Join with an invitation</Link></>}>Create a trip to get started, or join one a friend has invited you to.</EmptyState></div>
      : <div className="grid-2">{rows.map(r => <TripCard key={r.trip_id} r={r} />)}</div>}</Page>);
}
