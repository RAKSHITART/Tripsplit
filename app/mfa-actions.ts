"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { hit, forget } from "@/lib/rate-limit";
import { totpFactor } from "@/lib/mfa";
import { safeNext } from "@/lib/safe-next";
import type { FormState } from "@/lib/form-state";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const WRONG = "That code did not work. Enter the 6 digits your app shows now.";
const TOO_MANY = "Too many attempts. Please wait 15 minutes and try again.";

/** Checks a 6-digit code against one authenticator. Returns an error message, or null when it worked. */
async function check(sb: Awaited<ReturnType<typeof requireUser>>["sb"], userId: string, factorId: string, code: string): Promise<string | null> {
  if (!(await hit(`mfa:${userId}`, 10, 15 * 60_000))) return TOO_MANY;
  if (!/^\d{6}$/.test(code) || !factorId) return WRONG;
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return WRONG;
  await forget(`mfa:${userId}`);
  return null;
}

/** Settings: step "start" shows the QR code, step "confirm" turns two-step sign-in on. */
export async function setupMfa(_p: FormState, fd: FormData): Promise<FormState> {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  if (s(fd, "step") === "confirm") {
    const values = { factorId: s(fd, "factorId"), qr: s(fd, "qr"), secret: s(fd, "secret") };
    const error = await check(sb, user.id, values.factorId, s(fd, "code"));
    if (error) return { error, values };
    revalidatePath("/settings");
    redirect("/settings?notice=" + encodeURIComponent("Two-step sign-in is on."));
  }
  // Remove half-finished setups first, otherwise Supabase refuses a second one with the same name.
  for (const f of user.factors ?? []) if (f.status !== "verified") await sb.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app" });
  if (error || !data) return { error: "Could not start the setup. Please try again.", values: {} };
  return { error: null, values: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret } };
}

export async function removeMfa() {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const factor = totpFactor(user);
  const { error } = factor ? await sb.auth.mfa.unenroll({ factorId: factor.id }) : { error: null };   // Supabase only allows this after the second step
  if (!error) await sb.auth.refreshSession();
  revalidatePath("/settings");
  redirect("/settings?" + (error ? "error=" + encodeURIComponent("Could not turn off two-step sign-in. Sign in again and retry.") : "notice=" + encodeURIComponent("Two-step sign-in is off.")));
}

/** Sign-in: the second step. */
export async function verifyMfa(_p: FormState, fd: FormData): Promise<FormState> {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const factor = totpFactor(user), next = safeNext(fd.get("next"));
  if (factor) { const error = await check(sb, user.id, factor.id, s(fd, "code")); if (error) return { error, values: {} }; }
  await sb.rpc("ensure_profile");
  redirect(next);
}
