"use server";
import { redirect } from "next/navigation";
import { headers, cookies } from "next/headers";
import { supabaseServer, requireUser } from "@/lib/supabase/server";
import { snapshot, type FormState } from "@/lib/form-state";
import { safeNext } from "@/lib/safe-next";
import { getAppUrl } from "@/lib/app-url";
import { authMessage, looksLikeEmail } from "@/lib/auth-errors";
import { allow } from "@/lib/rate-limit";
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
/** Never keep passwords in the returned form values. */
const keep = (fd: FormData) => { const v = snapshot(fd); delete v.password; delete v.password2; delete v.company_website; return v; };
async function throttled(bucket: string) { const h = await headers(); const ip = (h.get("x-forwarded-for") ?? "local").split(",")[0]!.trim(); return !allow(`${bucket}:${ip}`, 15, 60_000); }
const slow = (fd: FormData): FormState => ({ error: "Too many attempts from your connection. Please wait a minute and try again.", values: keep(fd) });
/** Where to go after signing in: the form value, else the page the visitor was trying to reach before being asked to sign in (short-lived cookie set by the proxy). */
async function resolveNext(fd: FormData): Promise<string> {
  const explicit = safeNext(fd.get("next"), ""); if (explicit && explicit !== "/dashboard") return explicit;
  const fromCookie = safeNext((await cookies()).get("ts_next")?.value, ""); return fromCookie || "/dashboard";
}
const clearNext = async () => { try { (await cookies()).delete("ts_next"); } catch { /* not allowed here: harmless */ } };
/** Bots fill in hidden fields; people never see them. We pretend it worked so bots learn nothing. */
const isBot = (fd: FormData) => s(fd, "company_website") !== "";

export async function signIn(_p: FormState, fd: FormData): Promise<FormState> {
  if (isBot(fd)) return { error: null, values: {} };
  if (await throttled("signin")) return slow(fd);
  const email = s(fd, "email"), password = String(fd.get("password") ?? ""), next = await resolveNext(fd);
  if (!looksLikeEmail(email)) return { error: "Enter a valid email address, like name@example.com.", values: keep(fd) };
  if (!password) return { error: "Enter your password.", values: keep(fd) };
  const sb = await supabaseServer();
  let error; try { ({ error } = await sb.auth.signInWithPassword({ email, password })); } catch (e) { error = { message: String((e as Error)?.message ?? e) }; }
  if (error) return { error: authMessage(error), values: keep(fd) };
  await sb.rpc("ensure_profile");
  await clearNext();
  redirect(next);
}
export async function signUp(_p: FormState, fd: FormData): Promise<FormState> {
  if (isBot(fd)) return { error: null, values: {}, notice: "Check your email to finish creating your account." };
  if (await throttled("signup")) return slow(fd);
  const name = s(fd, "name"), email = s(fd, "email"), password = String(fd.get("password") ?? ""), next = await resolveNext(fd);
  if (!name || name.length > 80) return { error: "Enter the name your friends will see (1 to 80 characters).", values: keep(fd) };
  if (!looksLikeEmail(email)) return { error: "Enter a valid email address, like name@example.com.", values: keep(fd) };
  if (password.length < 8) return { error: "Your password needs at least 8 characters.", values: keep(fd) };
  if (password.length > 128) return { error: "That password is too long (128 characters at most).", values: keep(fd) };
  const sb = await supabaseServer();
  let res; try { res = await sb.auth.signUp({ email, password, options: { data: { display_name: name }, emailRedirectTo: `${await getAppUrl()}/auth/callback?next=${encodeURIComponent(next)}` } }); } catch (e) { return { error: authMessage({ message: String((e as Error)?.message ?? e) }), values: keep(fd) }; }
  if (res.error) return { error: authMessage(res.error), values: keep(fd) };
  if (res.data.user && res.data.user.identities && res.data.user.identities.length === 0) return { error: authMessage({ code: "user_already_exists" }), values: keep(fd) };   // Supabase hides duplicates when confirmation is on
  if (!res.data.session) return { error: null, values: keep(fd), notice: `We sent a confirmation link to ${email}. Open it to finish creating your account, then sign in. It can take a minute; check your spam folder too.` };
  await sb.rpc("ensure_profile");
  await clearNext();
  redirect(next);
}
export async function forgotPassword(_p: FormState, fd: FormData): Promise<FormState> {
  if (isBot(fd)) return { error: null, values: {}, notice: "If an account exists for that email, a reset link is on its way." };
  if (await throttled("forgot")) return slow(fd);
  const email = s(fd, "email"); if (!looksLikeEmail(email)) return { error: "Enter the email address you signed up with.", values: keep(fd) };
  const sb = await supabaseServer();
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${await getAppUrl()}/auth/callback?next=${encodeURIComponent("/reset-password")}` });
  if (error && /rate|fetch|network|api key/i.test(`${error.message} ${error.code ?? ""}`)) return { error: authMessage(error), values: keep(fd) };
  return { error: null, values: keep(fd), notice: "If an account exists for that email, a reset link is on its way. It can take a minute; check your spam folder too." };   // same answer either way: never reveals who has an account
}
export async function updatePassword(_p: FormState, fd: FormData): Promise<FormState> {
  const { sb, user } = await requireUser(); if (!user) redirect("/login?error=" + encodeURIComponent("Your reset link has expired. Request a new one."));
  const pw = String(fd.get("password") ?? ""), pw2 = String(fd.get("password2") ?? "");
  if (pw.length < 8) return { error: "Your password needs at least 8 characters.", values: {} };
  if (pw !== pw2) return { error: "The two passwords do not match.", values: {} };
  const { error } = await sb.auth.updateUser({ password: pw });
  if (error) return { error: authMessage(error), values: {} };
  redirect("/dashboard?notice=" + encodeURIComponent("Your password was changed."));
}
export async function signOut() { const sb = await supabaseServer(); await sb.auth.signOut(); redirect("/login?notice=" + encodeURIComponent("You have been signed out.")); }
