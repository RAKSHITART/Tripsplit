import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KeyRound, CircleCheck, CircleX, Clock } from "lucide-react";
import Page from "@/components/Page";
import SubmitButton from "@/components/SubmitButton";
import { Flash, Notice, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/supabase/server";
import { parseInviteInput } from "@/lib/invite-input";
import { joinTrip } from "../actions";
export const metadata: Metadata = { title: "Join a trip", robots: { index: false } };
const WHY: Record<string, string> = { unknown: "That invitation was not recognised. Check for typos, or ask the trip admin for a fresh link.", revoked: "The trip admin turned this invitation off. Ask them for a new link.", expired: "This invitation has expired. Ask the trip admin for a new link." };
export default async function Join({ searchParams }: { searchParams: Promise<{ code?: string; error?: string; notice?: string }> }) {
  const q = await searchParams; const { sb, user } = await requireUser(); if (!user) redirect("/login?next=" + encodeURIComponent("/join" + (q.code ? `?code=${q.code}` : "")));
  const code = q.code ? parseInviteInput(q.code) : null;
  let preview: { status: string; trip_name: string | null; invited_by: string | null } | null = null; let limited = false;
  if (code) { const { data, error } = await sb.rpc("invite_preview", { p_code: code }); if (error && /too many/i.test(error.message)) limited = true; else preview = Array.isArray(data) ? data[0] ?? null : null; }
  return (<Page narrow><PageHead title="Join a trip" subtitle="Someone invited you? Open their link, or paste the link or code below." />
    <Flash error={q.error} notice={q.notice} />
    {limited && <Notice kind="err">Too many wrong codes. Please wait an hour and try again.</Notice>}
    {code && preview?.status === "valid" && (<div className="card pad stack"><div className="row" style={{ gap: 12 }}><CircleCheck size={28} aria-hidden="true" style={{ color: "var(--ok)" }} /><div><h2 style={{ margin: 0 }}>{preview.trip_name}</h2><p className="mute" style={{ margin: 0 }}>{preview.invited_by ? `Invited by ${preview.invited_by}` : "You have been invited"}</p></div></div>
      <p>When you ask to join, the trip admin gets a request and decides. You will not see any expenses until you are approved.</p>
      <form action={joinTrip}><input type="hidden" name="code" value={code} /><SubmitButton pendingText="Sending request…" className="btn btn-block">Ask to join this trip</SubmitButton></form></div>)}
    {code && preview && preview.status !== "valid" && (<div className="card pad stack"><div className="row" style={{ gap: 12 }}>{preview.status === "expired" ? <Clock size={28} aria-hidden="true" style={{ color: "var(--warn)" }} /> : <CircleX size={28} aria-hidden="true" style={{ color: "var(--bad)" }} />}<h2 style={{ margin: 0 }}>This invitation cannot be used</h2></div><p>{WHY[preview.status] ?? WHY.unknown}</p></div>)}
    {q.code && !code && <Notice kind="err">That does not look like an invitation. Paste the whole link, or the 24-character code, exactly as you received it.</Notice>}
    <section className="card pad" style={{ marginTop: 16 }} aria-labelledby="mc"><h2 id="mc"><KeyRound size={20} aria-hidden="true" style={{ verticalAlign: "-3px" }} /> Have a link or code instead?</h2>
      <form method="get" action="/join"><label htmlFor="jc" style={{ marginTop: 0 }}>Invitation link or code</label><input id="jc" name="code" autoComplete="off" spellCheck={false} placeholder="https://… or 24 letters and numbers" defaultValue={q.code && !code ? q.code : ""} required />
        <p style={{ marginTop: 14 }}><button className="btn btn-secondary">Check invitation</button></p></form></section>
    <p className="hint" style={{ textAlign: "center", marginTop: 16 }}>Want to start your own trip instead? <Link href="/trips/new">Create a trip</Link></p></Page>);
}
