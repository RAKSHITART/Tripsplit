"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabaseServer, requireUser } from "@/lib/supabase/server";
import { parseMinor } from "@/src/lib/money";
import { isValidUpiId } from "@/src/lib/upi";
import { snapshot, type FormState } from "@/lib/form-state";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const go = (path: string, kind: "error" | "notice", msg: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`);
const MAP: [RegExp, string][] = [
  [/invalid settlement amount/i, "That amount is more than is currently owed (or the person is not owed money). Refresh the page and try again."],
  [/already decided/i, "That payment was already decided, so nothing was changed."],
  [/not allowed to confirm|only recipient/i, "You are not allowed to confirm this payment. Only the person who was paid (or a trip admin who is not the payer) can."],
  [/invalid payment (date|method)/i, "Please check the payment date and method."], [/note too long/i, "The note is too long (max 200 characters)."],
  [/not a trip member/i, "You are not an approved member of this trip."], [/not found/i, "Payment not found."],
];
const friendly = (m: string) => MAP.find(([re]) => re.test(m))?.[1] ?? "Something went wrong. Nothing was changed.";

/** Records a payment as PENDING. Opening a UPI app never calls this; only an explicit "I have paid" submit does. */
export async function recordPayment(fd: FormData) {
  const trip = s(fd, "trip"), to = s(fd, "to"), key = s(fd, "key");
  if (!UUID.test(trip) || !UUID.test(to) || key.length < 8 || key.length > 100) go("/trips", "error", "Invalid request.");
  const back = `/trips/${trip}/pay?to=${to}`;
  let amount: number; try { amount = parseMinor(s(fd, "amount")); } catch { return go(back, "error", "Enter a valid amount greater than zero."); }
  const paidOn = s(fd, "paid_on"); if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) go(back, "error", "Choose the date you paid.");
  const method = s(fd, "method"); if (!["upi", "cash", "other"].includes(method)) go(back, "error", "Choose how you paid.");
  const { error } = await (await supabaseServer()).rpc("record_payment", { p_trip: trip, p_to: to, p_amount: amount, p_key: key, p_paid_on: paidOn, p_method: method, p_note: s(fd, "note") || null });
  if (error) go(back, "error", friendly(error.message));
  revalidatePath(`/trips/${trip}/settlements`);
  go(`/trips/${trip}/settlements`, "notice", "Payment recorded as PENDING. Your balance changes only after the person you paid confirms they received it.");
}
export async function decidePayment(fd: FormData) {
  const trip = s(fd, "trip"), id = s(fd, "payment"), accept = s(fd, "decision") === "confirm";
  if (!UUID.test(trip) || !UUID.test(id)) go("/trips", "error", "Invalid request.");
  const { error } = await (await supabaseServer()).rpc("confirm_settlement", { p_id: id, p_accept: accept });
  revalidatePath(`/trips/${trip}/settlements`);
  go(`/trips/${trip}/settlements`, error ? "error" : "notice", error ? friendly(error.message) : accept ? "Payment confirmed. Balances updated." : "Payment rejected. Balances were not changed.");
}
export async function cancelPayment(fd: FormData) {
  const trip = s(fd, "trip"), id = s(fd, "payment");
  if (!UUID.test(trip) || !UUID.test(id)) go("/trips", "error", "Invalid request.");
  const { error } = await (await supabaseServer()).rpc("cancel_settlement", { p_id: id });
  revalidatePath(`/trips/${trip}/settlements`);
  go(`/trips/${trip}/settlements`, error ? "error" : "notice", error ? friendly(error.message) : "Payment cancelled.");
}
export async function saveProfile(_prev: FormState, fd: FormData): Promise<FormState> {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const fail = (error: string): FormState => ({ error, values: snapshot(fd) });
  const name = s(fd, "name"), upi = s(fd, "upi");
  if (name.length < 1 || name.length > 80) return fail("Display name must be 1-80 characters.");
  if (upi && !isValidUpiId(upi)) return fail("That does not look like a UPI ID (for example name@bank). We only check the format; we cannot check that it exists.");
  const { data, error } = await sb.from("profiles").update({ display_name: name, upi_id: upi || null }).eq("id", user.id).select("id");
  if (error || !data?.length) return fail("Could not save your settings. Please try again.");
  revalidatePath("/settings");
  return { error: null, values: { name, upi, saved: "1" } };
}
