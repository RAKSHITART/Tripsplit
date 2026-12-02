import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Check, X, UserMinus, LogOut, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { getAppUrl } from "@/lib/app-url";
import InvitePanel from "@/components/InvitePanel";
import SubmitButton from "@/components/SubmitButton";
import { EmptyState, Flash, Notice } from "@/components/ui";
import { decideMember, removeMember, newInvite, revokeInvite, leaveTrip } from "../../../actions";
export const metadata: Metadata = { title: "Members", robots: { index: false } };
type M = { user_id: string; role: string; status: string; profiles: { display_name: string } | null };
export default async function Members({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const { data: me } = await sb.from("trip_members").select("status, role").eq("trip_id", id).eq("user_id", user.id).maybeSingle(); if (!me || me.status !== "approved") notFound();
  const { data: trip } = await sb.from("trips").select("id,name").eq("id", id).maybeSingle(); if (!trip) notFound();
  const isAdmin = me.role === "admin";
  const { data: ms } = await sb.from("trip_members").select("user_id, role, status, profiles!user_id(display_name)").eq("trip_id", id).in("status", ["approved", "pending"]);
  const members = (ms ?? []) as unknown as M[]; const pending = members.filter(m => m.status === "pending"), approved = members.filter(m => m.status === "approved");
  let invite: { code: string; active: boolean; expires_at: string | null } | null = null;
  if (isAdmin) { const { data } = await sb.rpc("get_invite", { p_trip: id }); invite = Array.isArray(data) ? data[0] ?? null : null; }
  const base = isAdmin ? await getAppUrl() : ""; const here = `/trips/${id}/members`;
  const ok = !!invite && invite.active && (!invite.expires_at || new Date(invite.expires_at) > new Date());
  const hid = (u?: string) => (<><input type="hidden" name="trip" value={id} /><input type="hidden" name="back" value={here} />{u && <input type="hidden" name="user" value={u} />}</>);
  return (<div className="stack"><div><h2 style={{ fontSize: "1.6rem" }}>Members</h2><p className="mute">Everyone approved here can see the trip’s shared expenses and balances. Nobody can see anyone’s private expenses.</p></div>
    <Flash error={q.error} notice={q.notice} />
    {isAdmin && (<section className="card pad" aria-labelledby="req"><h2 id="req">Join requests ({pending.length})</h2>
      {pending.length === 0 ? <p className="mute" style={{ margin: 0 }}>No one is waiting. When a friend uses your invitation link, their request appears here.</p> : <ul className="list">{pending.map(m => (
        <li key={m.user_id} className="row between"><span><strong>{m.profiles?.display_name ?? "Traveller"}</strong> <span className="mute">wants to join</span></span>
          <form action={decideMember} className="row">{hid(m.user_id)}<SubmitButton name="decision" value="approve" className="btn btn-sm" pendingText="Approving…"><Check size={16} aria-hidden="true" />Approve</SubmitButton><SubmitButton name="decision" value="reject" className="btn btn-danger btn-sm" pendingText="Declining…"><X size={16} aria-hidden="true" />Decline</SubmitButton></form></li>))}</ul>}</section>)}
    <section className="card pad" aria-labelledby="mem"><h2 id="mem">People in this trip ({approved.length})</h2>
      <ul className="list">{approved.map(m => (<li key={m.user_id} className="row between"><span>{m.profiles?.display_name ?? "Traveller"}{m.user_id === user.id ? " (you)" : ""} {m.role === "admin" ? <span className="badge badge-brand"><ShieldCheck size={14} aria-hidden="true" />Admin</span> : <span className="badge">Member</span>}</span>
        {isAdmin && m.user_id !== user.id && <form action={removeMember}>{hid(m.user_id)}<SubmitButton className="btn btn-danger btn-sm" pendingText="Removing…" confirm={`Remove ${m.profiles?.display_name ?? "this member"} from the trip? They keep their own private expenses but lose access to the trip.`} label={`Remove ${m.profiles?.display_name ?? "member"}`}><UserMinus size={16} aria-hidden="true" />Remove</SubmitButton></form>}</li>))}</ul></section>
    {isAdmin && invite && (<section className="card pad" aria-labelledby="inv"><h2 id="inv">Invitation link</h2>
      {ok ? <InvitePanel link={`${base}/join?code=${encodeURIComponent(invite.code)}`} code={invite.code} tripName={trip.name} expires={invite.expires_at ? `This link works until ${new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(invite.expires_at))}.` : undefined} />
        : <Notice kind="warn">{invite.active ? "The invitation link has expired." : "Invitations are turned off, so nobody can join right now."}</Notice>}
      <div className="row" style={{ marginTop: 16 }}>
        <form action={newInvite}>{hid()}<SubmitButton className="btn btn-secondary btn-sm" pendingText="Creating…" confirm={ok ? "Create a new link? The current link will stop working." : undefined}>{ok ? "Create a new link" : "Turn invitations on with a new link"}</SubmitButton></form>
        {ok && <form action={revokeInvite}>{hid()}<SubmitButton className="btn btn-danger btn-sm" pendingText="Turning off…" confirm="Turn invitations off? Nobody will be able to join until you create a new link.">Turn invitations off</SubmitButton></form>}</div>
      <p className="hint">Creating a new link replaces the old one. People who already joined are not affected.</p></section>)}
    {approved.length === 1 && !isAdmin && <EmptyState icon={<ShieldCheck size={36} aria-hidden="true" />} title="Just you so far">Ask the trip admin for an invitation to bring friends along.</EmptyState>}
    <section className="card pad" aria-labelledby="lv"><h2 id="lv">Leave this trip</h2><p className="mute">You can leave once you do not owe or are not owed money, and you have no payments waiting for confirmation. Your private expenses stay yours.</p>
      <form action={leaveTrip}>{hid()}<SubmitButton className="btn btn-secondary btn-sm" pendingText="Leaving…" confirm="Leave this trip? You will lose access to its shared expenses.">  <LogOut size={16} aria-hidden="true" />Leave trip</SubmitButton></form></section></div>);
}
