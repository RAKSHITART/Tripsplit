import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Plus, ClipboardCheck, Inbox, Receipt, UserPlus, Lock } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { loadBalances } from "@/lib/balances-data";
import { categoryTotals, outstandingTotal, sharedTotal, ACTION_LABEL } from "@/lib/overview";
import { formatMinor } from "@/src/lib/money";
import { getAppUrl } from "@/lib/app-url";
import InvitePanel from "@/components/InvitePanel";
import { EmptyState, Notice } from "@/components/ui";
export const metadata: Metadata = { title: "Trip overview", robots: { index: false } };
export default async function TripOverview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; error?: string; notice?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: mine } = await sb.from("trip_members").select("status, role").eq("trip_id", id).eq("user_id", user.id).maybeSingle(); if (!mine) notFound();
  if (mine.status !== "approved") return (<div className="card pad stack"><h1>Waiting for approval</h1><Notice kind={mine.status === "pending" ? "info" : "warn"}>{mine.status === "pending" ? "You asked to join this trip. The trip admin has not approved your request yet. You will see the trip here as soon as they do." : "You cannot view this trip."}</Notice><Link href="/dashboard" className="btn btn-secondary">Back to Home</Link></div>);
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle(); if (!trip) notFound();
  const isAdmin = mine.role === "admin";
  // ---- SHARED data only: shared_expenses, balances, audit feed. Private expenses are never queried here. ----
  const { data: exp } = await sb.from("shared_expenses").select("amount_minor,category").eq("trip_id", id).is("deleted_at", null).limit(5000);
  const expenses = (exp ?? []) as { amount_minor: number; category: string }[];
  const { rows: bal } = await loadBalances(sb, id);
  const { data: evs } = await sb.from("audit_events").select("action,actor_id,entity_id,at,meta").eq("trip_id", id).order("at", { ascending: false }).limit(8);
  const events = (evs ?? []) as { action: string; actor_id: string | null; entity_id: string | null; at: string; meta: { amount_minor?: number } | null }[];
  const ids = [...new Set(events.flatMap(e => [e.actor_id, e.action.startsWith("member.") ? e.entity_id : null]).filter((x): x is string => !!x))];
  const { data: ps } = ids.length ? await sb.from("profiles").select("id,display_name").in("id", ids) : { data: [] as { id: string; display_name: string }[] };
  const who = (u: string | null) => (ps ?? []).find(p => p.id === u)?.display_name ?? "Someone";
  const { count: pending } = isAdmin ? await sb.from("trip_members").select("user_id", { count: "exact", head: true }).eq("trip_id", id).eq("status", "pending") : { count: 0 };
  let invite: { code: string; active: boolean; expires_at: string | null } | null = null;
  if (isAdmin) { const { data } = await sb.rpc("get_invite", { p_trip: id }); invite = Array.isArray(data) ? data[0] ?? null : null; }
  const base = isAdmin && invite ? await getAppUrl() : "";
  const inviteOk = !!invite && invite.active && (!invite.expires_at || new Date(invite.expires_at) > new Date());
  const total = sharedTotal(expenses), cats = categoryTotals(expenses), money = (n: number) => formatMinor(n, trip.currency);
  const members = bal.filter(b => b.member_status === "approved").length;
  return (<div className="stack">
    {q.created && <Notice kind="ok" title="Your trip is ready">You are the admin. Share the invitation link below so your friends can ask to join. You approve each person.</Notice>}
    {q.error && <Notice kind="err">{q.error}</Notice>}{q.notice && <Notice kind="ok">{q.notice}</Notice>}
    {isAdmin && (pending ?? 0) > 0 && <Notice kind="info" title={`${pending} join request${pending === 1 ? "" : "s"} waiting`}><p><Link href={`/trips/${id}/members`}>Review requests</Link></p></Notice>}
    <div className="row"><Link className="btn" href={`/trips/${id}/expenses/new`}><Plus size={18} aria-hidden="true" />Add expense</Link>
      <Link className="btn btn-secondary" href={`/trips/${id}/inbox`}><Inbox size={18} aria-hidden="true" />Jot down for later</Link>
      <Link className="btn btn-secondary" href={`/trips/${id}/review`}><ClipboardCheck size={18} aria-hidden="true" />End-of-day review</Link></div>
    {isAdmin && invite && (<section className="card pad" aria-labelledby="inv"><h2 id="inv"><UserPlus size={20} aria-hidden="true" style={{ verticalAlign: "-3px" }} /> Invite friends</h2>
      {inviteOk ? <InvitePanel link={`${base}/join?code=${encodeURIComponent(invite.code)}`} code={invite.code} tripName={trip.name} expires={invite.expires_at ? `This link works until ${new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(invite.expires_at))}.` : undefined} />
        : <Notice kind="warn">{invite.active ? "The invitation link has expired." : "Invitations are turned off."} <Link href={`/trips/${id}/members`}>Create a new link</Link> to invite people.</Notice>}
      <p className="hint"><Link href={`/trips/${id}/members`}>Manage members and invitations</Link></p></section>)}
    {expenses.length === 0 ? (<div className="card"><EmptyState icon={<Receipt size={40} aria-hidden="true" />} title="No shared expenses yet" action={<Link className="btn" href={`/trips/${id}/expenses/new`}>Add the first expense</Link>}>When someone pays for the group, add it here. TripSplit keeps the totals and works out who owes whom.</EmptyState></div>) : (<>
      <div className="grid-3"><div className="card pad stat"><span className="label">Shared spending</span><span className="value">{money(total)}</span><span className="mute small">{expenses.length} expense{expenses.length === 1 ? "" : "s"}</span></div>
        <div className="card pad stat"><span className="label">Still to be settled</span><span className="value">{money(outstandingTotal(bal))}</span><span className="mute small"><Link href={`/trips/${id}/balances`}>See who owes whom</Link></span></div>
        <div className="card pad stat"><span className="label">Members</span><span className="value">{members}</span><span className="mute small"><Link href={`/trips/${id}/members`}>View members</Link></span></div></div>
      <div className="grid-2">
        <section className="card pad" aria-labelledby="cat"><h2 id="cat">Spending by category</h2><ul className="list">{cats.map(c => <li key={c.category}><div className="row between"><span style={{ textTransform: "capitalize" }}>{c.category}</span><span><strong className="tnum">{money(c.total)}</strong> <span className="mute small">({c.pct}%)</span></span></div><div className="bar" aria-hidden="true"><span style={{ width: `${c.pct}%` }} /></div></li>)}</ul></section>
        <section className="card pad" aria-labelledby="who"><h2 id="who">Who paid and each share</h2><ul className="list">{bal.filter(b => b.paid > 0 || b.share > 0).map(b => <li key={b.user_id} className="row between"><span>{b.display_name ?? "Traveller"}</span><span className="mute small tnum">paid {money(b.paid)} · share {money(b.share)}</span></li>)}</ul></section></div></>)}
    <section className="card pad" aria-labelledby="act"><h2 id="act">Recent shared activity</h2>
      {events.length === 0 ? <p className="mute">Nothing yet.</p> : <ul className="list">{events.map((e, i) => <li key={i} className="row between"><span>{who(e.actor_id)} {ACTION_LABEL[e.action] ?? e.action.replace(".", " ")}{e.action.startsWith("member.") && e.entity_id && e.entity_id !== e.actor_id ? ` (${who(e.entity_id)})` : ""}{e.meta?.amount_minor ? ` · ${money(Number(e.meta.amount_minor))}` : ""}</span><span className="mute small">{e.at.slice(0, 10)}</span></li>)}</ul>}</section>
    <p className="notice notice-info" role="note"><Lock size={20} aria-hidden="true" /><span>This page shows <strong>shared</strong> spending only. Your <Link href={`/trips/${id}/private`}>private expenses</Link> are visible to you alone and are never included here.</span></p>
  </div>);
}
