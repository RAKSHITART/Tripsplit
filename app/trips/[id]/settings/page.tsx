import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import TripForm from "@/components/TripForm";
import { Flash } from "@/components/ui";
import { updateTrip } from "../../../actions";
export const metadata: Metadata = { title: "Trip settings", robots: { index: false } };
export default async function TripSettings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const { data: me } = await sb.from("trip_members").select("status, role").eq("trip_id", id).eq("user_id", user.id).maybeSingle(); if (!me || me.status !== "approved" || me.role !== "admin") notFound();
  const { data: t } = await sb.from("trips").select("id,name,destination,description,start_date,end_date,currency").eq("id", id).maybeSingle(); if (!t) notFound();
  return (<div className="stack" style={{ maxWidth: 640 }}><div><h2 style={{ fontSize: "1.6rem" }}>Trip settings</h2><p className="mute">Only the trip admin can change these details.</p></div><Flash error={q.error} notice={q.notice} />
    <div className="card pad"><TripForm action={updateTrip} editing submitLabel="Save changes" initial={{ id: t.id, name: t.name, destination: t.destination ?? "", start: t.start_date ?? "", end: t.end_date ?? "", currency: t.currency, description: t.description ?? "" }} /></div></div>);
}
