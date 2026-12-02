import type { Metadata } from "next";
import Link from "next/link";
import AuthShell from "@/components/AuthShell";
import { LoginForm } from "@/components/AuthForms";
import { Flash, Notice } from "@/components/ui";
import { safeNext } from "@/lib/safe-next";
import { signIn } from "../auth-actions";
export const metadata: Metadata = { title: "Sign in", description: "Sign in to TripSplit to see your trips, expenses and balances.", robots: { index: false } };
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; notice?: string }> }) {
  const q = await searchParams; const next = safeNext(q.next);
  return (<AuthShell title="Welcome back" intro="Sign in to see your trips, expenses and balances." footer={<>New to TripSplit? <Link href={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link></>}>
    <Flash error={q.error} notice={q.notice} />
    {next.startsWith("/join") && <Notice kind="info">Sign in (or create an account) to continue to your trip invitation.</Notice>}
    <LoginForm action={signIn} next={next} /></AuthShell>);
}
