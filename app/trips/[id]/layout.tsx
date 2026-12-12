import { notFound } from "next/navigation";
import { MapPin, CalendarDays, Coins, Users } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import TripNav from "@/components/TripNav";
import Page from "@/components/Page";
const fmt = (d: string | null) => (d ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z")) : null);
export default async function TripLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params; const { sb, user } = await requireUser();
  if (!user || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: me } = await sb.from("trip_members").select("status, role").eq("trip_id", id).eq("user_id", user.id).maybeSingle();
  if (!me) notFound();                                         // outsiders learn nothing, not even that the trip exists
  if (me.status !== "approved") return <Page narrow>{children}</Page>;
  const { data: trip } = await sb.from("trips").select("id,name,destination,start_date,end_date,currency").eq("id", id).maybeSingle(); if (!trip) notFound();
  const { count: members } = await sb.from("trip_members").select("user_id", { count: "exact", head: true }).eq("trip_id", id).eq("status", "approved");
  const isAdmin = me.role === "admin";
  const { count: pending } = isAdmin ? await sb.from("trip_members").select("user_id", { count: "exact", head: true }).eq("trip_id", id).eq("status", "pending") : { count: 0 };
  const a = fmt(trip.start_date), b = fmt(trip.end_date);
  return (<>
    <div className="trip-head"><div className="container">
      <h1>{trip.name}</h1>
      <div className="trip-meta">{trip.destination && <span><MapPin size={16} aria-hidden="true" />{trip.destination}</span>}{(a || b) && <span><CalendarDays size={16} aria-hidden="true" />{a && b ? `${a} to ${b}` : a ?? b}</span>}
        <span><Coins size={16} aria-hidden="true" />{trip.currency}</span><span><Users size={16} aria-hidden="true" />{members ?? 1} member{members === 1 ? "" : "s"}</span></div>
      <TripNav id={id} isAdmin={isAdmin} pending={pending ?? 0} /></div></div>
    <Page>{children}</Page></>);
}
