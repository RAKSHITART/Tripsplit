import type { Metadata } from "next";
import Link from "next/link";
import AuthShell from "@/components/AuthShell";
import { SignupForm } from "@/components/AuthForms";
import { Notice } from "@/components/ui";
import { safeNext } from "@/lib/safe-next";
import { signUp } from "../auth-actions";
export const metadata: Metadata = { title: "Create your account", description: "Create a free TripSplit account to plan a trip with friends and split expenses fairly.", alternates: { canonical: "/signup" } };
export default async function Signup({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  return (<AuthShell title="Create your account" intro="It takes a minute. Then create a trip or join one with an invitation link." footer={<>Already have an account? <Link href={`/login?next=${encodeURIComponent(next)}`}>Sign in</Link></>}>
    {next.startsWith("/join") && <Notice kind="info">You were invited to a trip. Create your account and we will take you straight back to the invitation.</Notice>}
    <SignupForm action={signUp} next={next} /></AuthShell>);
}
