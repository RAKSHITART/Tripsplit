import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LogOut, KeyRound } from "lucide-react";
import Page from "@/components/Page";
import { PageHead } from "@/components/ui";
import SubmitButton from "@/components/SubmitButton";
import { requireUser } from "@/lib/supabase/server";
import { saveProfile } from "../settlement-actions";
import { signOut } from "../auth-actions";
import SettingsForm from "./SettingsForm";
export const metadata: Metadata = { title: "Profile and settings", robots: { index: false } };
export default async function Settings() {
  const { sb, user } = await requireUser(); if (!user) redirect("/login?next=%2Fsettings");
  const { data } = await sb.rpc("my_profile");
  const me = (Array.isArray(data) ? data[0] : null) as { display_name: string; upi_id: string | null } | null;
  return (<Page narrow><PageHead title="Profile and settings" subtitle="Your name is shown to the people on your trips." />
    <div className="stack">
      <section className="card pad" aria-labelledby="pf"><h2 id="pf">Your profile</h2><SettingsForm action={saveProfile} name={me?.display_name ?? ""} upi={me?.upi_id ?? ""} /></section>
      <section className="card pad" aria-labelledby="ac"><h2 id="ac">Account</h2><dl className="kv"><dt>Email</dt><dd>{user.email}</dd></dl>
        <div className="row" style={{ marginTop: 14 }}><Link href="/reset-password" className="btn btn-secondary btn-sm"><KeyRound size={16} aria-hidden="true" />Change password</Link>
          <form action={signOut}><SubmitButton className="btn btn-secondary btn-sm" pendingText="Signing out…"><LogOut size={16} aria-hidden="true" />Sign out</SubmitButton></form></div></section>
      <p className="hint"><Link href="/privacy">Privacy policy</Link> · <Link href="/terms">Terms</Link></p></div></Page>);
}
