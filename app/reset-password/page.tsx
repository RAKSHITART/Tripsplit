import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { ResetForm } from "@/components/AuthForms";
import { requireUser } from "@/lib/supabase/server";
import { updatePassword } from "../auth-actions";
export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };
export default async function Reset() {
  const { user } = await requireUser();
  if (!user) redirect("/login?error=" + encodeURIComponent("Your reset link has expired or was already used. Request a new one."));
  return (<AuthShell title="Choose a new password" intro="Pick something you will remember. You will stay signed in."><ResetForm action={updatePassword} /></AuthShell>);
}
