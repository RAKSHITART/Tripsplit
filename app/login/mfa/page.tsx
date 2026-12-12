import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { requireUser } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-next";
import { totpFactor } from "@/lib/mfa";
import { verifyMfa } from "../../mfa-actions";
import { signOut } from "../../auth-actions";
import MfaForm from "./MfaForm";
export const metadata: Metadata = { title: "Enter your code", robots: { index: false } };
export default async function Mfa({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const { user } = await requireUser(); if (!user) redirect("/login");
  if (!totpFactor(user)) redirect(next);
  return (<AuthShell title="Enter your code" intro="Open your authenticator app and type the 6-digit code for TripSplit." footer={<form action={signOut}><button className="btn btn-secondary btn-sm">Sign out</button></form>}>
    <MfaForm action={verifyMfa} next={next} /></AuthShell>);
}
