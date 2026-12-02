import Link from "next/link";
import { MapPin, CalendarDays } from "lucide-react";
const fmt = (d: string | null) => (d ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z")) : null);
export type TripRow = { status: string; role: string; trip_id: string; trips: { id: string; name: string; destination: string | null; start_date: string | null; end_date: string | null; currency: string } | null };
export default function TripCard({ r, level = 2 }: { r: TripRow; level?: 2 | 3 }) {
  const H = `h${level}` as "h2" | "h3";
  if (!r.trips) return (<div className="card pad"><H>A trip you asked to join</H><span className="badge badge-warn">{r.status === "pending" ? "Waiting for approval" : r.status === "rejected" ? "Not accepted" : r.status}</span><p className="hint" style={{ marginTop: 8 }}>You will see the trip here once the admin approves you.</p></div>);
  const t = r.trips, a = fmt(t.start_date), b = fmt(t.end_date);
  return (<Link href={`/trips/${t.id}`} className="card pad" style={{ display: "block", textDecoration: "none", color: "inherit" }}>
    <div className="row between"><H style={{ margin: 0 }}>{t.name}</H>{r.role === "admin" ? <span className="badge badge-brand">Admin</span> : <span className="badge">Member</span>}</div>
    <div className="mute small" style={{ marginTop: 8, display: "grid", gap: 4 }}>{t.destination && <span><MapPin size={14} aria-hidden="true" style={{ verticalAlign: "-2px" }} /> {t.destination}</span>}
      {(a || b) && <span><CalendarDays size={14} aria-hidden="true" style={{ verticalAlign: "-2px" }} /> {a && b ? `${a} to ${b}` : a ?? b}</span>}<span>{t.currency}</span></div></Link>);
}
