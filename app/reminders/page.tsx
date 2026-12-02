import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { setReminder } from "../inbox-actions";
import Page from "@/components/Page";
type N = { id: string; trip_id: string; kind: string; title: string; body: string; link: string; created_at: string; read_at: string | null; dismissed_at: string | null; trips: { name: string } | null };
export default async function Reminders({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  await sb.rpc("refresh_all_reminders");     // idempotent: one live reminder per trip and kind
  const { data, error } = await sb.from("notifications").select("id,trip_id,kind,title,body,link,created_at,read_at,dismissed_at,trips(name)").eq("user_id", user.id).order("created_at", { ascending: false });
  const all = (data ?? []) as unknown as N[]; const live = all.filter(n => !n.dismissed_at), dismissed = all.filter(n => n.dismissed_at);
  const form = (n: N, act: string, label: string, cls = "secondary") => <form action={setReminder} key={act}><input type="hidden" name="id" value={n.id} /><input type="hidden" name="act" value={act} /><button className={cls} aria-label={`${label}: ${n.title}`}>{label}</button></form>;
  return (<Page><h1>Reminders</h1>
    <p className="mute">In-app reminders only. They never contain private expense details. (Email or push notifications are not configured; see the README.)</p>
    {error && <p role="alert" className="msg err">Could not load reminders. Please refresh.</p>}
    <section className="card pad" aria-labelledby="r"><h2 id="r">Open ({live.length})</h2>
      {live.length === 0 ? <p>You are all caught up.</p> : <ul className="plain">{live.map(n => (<li key={n.id}>
        <div className="row"><span>{!n.read_at && <span className="badge" style={{ marginRight: 6 }}>Unread</span>}<strong>{n.title}</strong> <span className="mute">· {n.trips?.name ?? "Trip"}</span></span></div>
        <p style={{ margin: "4px 0" }}>{n.body}</p>
        <div className="row" style={{ justifyContent: "flex-start" }}><Link className="btn" href={n.link}>Open</Link>{n.read_at ? form(n, "unread", "Mark unread") : form(n, "read", "Mark read")}{form(n, "dismiss", "Dismiss", "danger")}</div></li>))}</ul>}</section>
    {dismissed.length > 0 && <section className="card pad"><h2>Dismissed ({dismissed.length})</h2>{q.all ? <ul className="plain">{dismissed.map(n => <li key={n.id} className="row"><span>{n.title} <span className="mute">· {n.trips?.name}</span></span>{form(n, "restore", "Restore")}</li>)}</ul> : <p><Link href="/reminders?all=1">Show dismissed</Link></p>}
      <p className="mute">A dismissed reminder comes back only if the situation changes (for example a new join request).</p></section>}</Page>);
}
