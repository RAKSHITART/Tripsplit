"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabaseServer, requireUser } from "@/lib/supabase/server";
import { parseExpenseForm } from "@/lib/expense-form";
import { approvedMembers } from "@/lib/trip-data";
import { snapshot, type FormState } from "@/lib/form-state";
import { findLikelyDuplicates } from "@/src/lib/duplicates";
import { formatMinor } from "@/src/lib/money";
import { validateImage, attachSharedReceipt } from "@/lib/receipt-store";
import { checkImage } from "@/lib/receipt";
import { parseTripForm, tripError } from "@/lib/trip-form";
import { parseInviteInput } from "@/lib/invite-input";
import { hit } from "@/lib/rate-limit";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const go = (path: string, kind: "error" | "notice", msg: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A trip-relative page to return to after an admin action (validated so it can only point inside this trip). */
const backTo = (fd: FormData, trip: string, fallback: string) => { const b = s(fd, "back"); return b.startsWith(`/trips/${trip}`) && !b.includes("//") && !b.includes("\\") ? b : fallback; };

// ---------- Trips ----------
export async function createTrip(_p: FormState, fd: FormData): Promise<FormState> {
  const fail = (error: string): FormState => ({ error, values: snapshot(fd) });
  const parsed = parseTripForm(fd); if (!parsed.ok) return fail(parsed.error);
  const { sb, user } = await requireUser(); if (!user) redirect("/login?next=" + encodeURIComponent("/trips/new"));
  const v = parsed.value;
  await sb.rpc("ensure_profile");     // self-heal: a missing profile row would otherwise make the insert fail
  const { data, error } = await sb.rpc("create_trip", { p_name: v.name, p_dest: v.destination, p_currency: v.currency, p_start: v.start, p_end: v.end, p_description: v.description });
  if (error || typeof data !== "string") return fail(tripError(error));
  revalidatePath("/dashboard"); revalidatePath("/trips");
  redirect(`/trips/${data}?created=1`);
}
export async function updateTrip(_p: FormState, fd: FormData): Promise<FormState> {
  const trip = s(fd, "trip"); if (!UUID.test(trip)) go("/trips", "error", "Invalid request.");
  const fail = (error: string): FormState => ({ error, values: snapshot(fd) });
  const parsed = parseTripForm(fd); if (!parsed.ok) return fail(parsed.error);
  const v = parsed.value; const { sb } = await requireUser();
  const { error } = await sb.rpc("update_trip", { p_trip: trip, p_name: v.name, p_dest: v.destination, p_start: v.start, p_end: v.end, p_description: v.description });
  if (error) return fail(/admin only/i.test(error.message) ? "Only the trip admin can change the trip details." : tripError(error));
  revalidatePath(`/trips/${trip}`);
  return go(`/trips/${trip}/settings`, "notice", "Trip details saved.");
}

// ---------- Invitations and membership ----------
const JOIN_MSG: Record<string, ["error" | "notice", string]> = {
  pending: ["notice", "Request sent. The trip admin has to approve it before you can see the trip. You will see it under Home once approved."],
  approved: ["notice", "You are already a member of that trip."],
  invalid: ["error", "That invitation was not recognised. Check for typos, or ask the trip admin for a fresh link."],
  revoked: ["error", "The trip admin turned this invitation off. Ask them for a new link."],
  expired: ["error", "This invitation has expired. Ask the trip admin for a new link."],
  rejected: ["error", "The trip admin did not accept your earlier request. Please ask them directly if you think this is a mistake."],
  removed: ["error", "You were removed from this trip. Please ask the admin if you think this is a mistake."],
};
export async function joinTrip(fd: FormData) {
  const code = parseInviteInput(String(fd.get("code") ?? ""));
  if (!code) go("/join", "error", "That does not look like an invitation. Paste the whole link, or the 24-character code, exactly as you received it.");
  const { sb, user } = await requireUser(); if (!user) redirect("/login?next=" + encodeURIComponent(`/join?code=${code}`));
  if (!(await hit(`join:${user.id}`, 15, 60_000))) go(`/join?code=${code}`, "error", "Too many attempts. Please wait a minute and try again.");
  const { data, error } = await sb.rpc("request_join", { p_code: code });
  if (error) go(`/join?code=${code}`, "error", /too many/i.test(error.message) ? "Too many wrong codes. Please wait an hour and try again." : "Could not send the request. Please try again in a moment.");
  const [kind, msg] = JOIN_MSG[String(data)] ?? ["error", "Something unexpected happened. Please try again."];
  revalidatePath("/dashboard");
  go(kind === "notice" ? "/dashboard" : `/join?code=${code}`, kind, msg);
}
async function adminAction(fd: FormData, fn: (sb: Awaited<ReturnType<typeof supabaseServer>>, trip: string, user: string) => Promise<{ error: { message: string } | null }>, ok: string, fallback = "members") {
  const trip = s(fd, "trip"), user = s(fd, "user");
  if (!UUID.test(trip) || (user && !UUID.test(user))) go("/trips", "error", "Invalid request.");
  const { error } = await fn(await supabaseServer(), trip, user);
  revalidatePath(`/trips/${trip}`, "layout");
  const to = backTo(fd, trip, `/trips/${trip}/${fallback}`);
  go(to, error ? "error" : "notice", error ? (/admin only/i.test(error.message) ? "Only the trip admin can do that." : "Could not complete that. Refresh the page and try again.") : ok);
}
export async function decideMember(fd: FormData) {
  const approve = s(fd, "decision") === "approve";
  await adminAction(fd, (sb, t, u) => Promise.resolve(sb.rpc("decide_member", { p_trip: t, p_user: u, p_approve: approve })), approve ? "Member approved. They can now see the trip." : "Request declined.");
}
export async function removeMember(fd: FormData) { await adminAction(fd, (sb, t, u) => Promise.resolve(sb.rpc("remove_member", { p_trip: t, p_user: u })), "Member removed."); }
export async function newInvite(fd: FormData) { await adminAction(fd, (sb, t) => Promise.resolve(sb.rpc("regenerate_invite", { p_trip: t, p_active: true })), "New invitation link created. The old link no longer works."); }
export async function revokeInvite(fd: FormData) { await adminAction(fd, (sb, t) => Promise.resolve(sb.rpc("revoke_invite", { p_trip: t })), "Invitation turned off. Nobody can join with the old link. Create a new link when you want to invite people again."); }
export async function leaveTrip(fd: FormData) {
  const trip = s(fd, "trip"); if (!UUID.test(trip)) go("/trips", "error", "Invalid request.");
  const { error } = await (await supabaseServer()).rpc("leave_trip", { p_trip: trip });
  if (error) go(`/trips/${trip}/members`, "error", /balance/i.test(error.message) ? "You cannot leave while you still owe or are owed money. Settle up first." : /unconfirmed/i.test(error.message) ? "You have payments waiting for confirmation. Wait until they are confirmed or cancelled." : /last admin/i.test(error.message) ? "You are the only admin, so you cannot leave. Ask another member to become admin first." : "Could not leave the trip. Please try again.");
  revalidatePath("/dashboard");
  go("/dashboard", "notice", "You left the trip.");
}

// ---------- Shared expenses (all money math is re-done and enforced inside the database) ----------
const SAFE = /^(already handled|amount|exact|percent|weights|participant|payer|duplicate(?! key)|between|each participant|only the|locked|not found|not a trip|invalid split|participants)/i;
const friendly = (m: string) => (SAFE.test(m) ? m : "Could not save the expense. Please check the form and try again.");
async function saveExpense(fd: FormData, editing: boolean): Promise<FormState> {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const trip = s(fd, "trip"), id = s(fd, "expense"), draftId = s(fd, "draft");
  if (!UUID.test(trip) || (editing && !UUID.test(id)) || (draftId && !UUID.test(draftId))) go("/trips", "error", "Invalid request.");
  const fail = (error: string): FormState => ({ error, values: snapshot(fd) });   // keeps what the user typed
  const parsed = parseExpenseForm(fd, (await approvedMembers(sb, trip)).map(m => m.id));
  if (!parsed.ok) return fail(parsed.error);
  const v = parsed.value;
  const file = fd.get("receipt");
  if (file instanceof File && file.size > 0 && !(await hit(`upload:${user.id}`, 20, 60_000))) return fail("Too many uploads. Please wait a minute, then choose the receipt again.");
  const img = await validateImage(file); if (img.error) return fail(img.error + " Please choose the receipt again.");
  if (!editing && s(fd, "confirm_dup") !== "1") {
    // Warn (never silently drop): same amount + same payer within hours, or same amount + same title within a day.
    const { data: same } = await sb.from("shared_expenses").select("title,amount_minor,payer_id,spent_at,payer:profiles!payer_id(display_name)").eq("trip_id", trip).is("deleted_at", null).eq("amount_minor", v.amountMinor).limit(50);
    const rows = ((same ?? []) as unknown as { title: string; amount_minor: number; payer_id: string; spent_at: string; payer: { display_name: string } | null }[])
      .map(r => ({ title: r.title, amountMinor: Number(r.amount_minor), payerId: r.payer_id, at: new Date(r.spent_at), who: r.payer?.display_name ?? "a traveller" }));
    const dups = findLikelyDuplicates({ title: v.title, amountMinor: v.amountMinor, payerId: v.payer, at: new Date(v.spentAt) }, rows);
    if (dups.length) return { error: null, values: snapshot(fd), warning: dups.slice(0, 3).map(d => `${d.title} · ${formatMinor(d.amountMinor)} · paid by ${d.who} · ${d.at.toISOString().slice(0, 10)}`) };
  }
  const common = { p_title: v.title, p_amount: v.amountMinor, p_category: v.category, p_method: v.method, p_payer: v.payer, p_spent_at: v.spentAt, p_notes: v.notes, p_parts: v.parts };
  let eid = id;
  if (editing) { const { error } = await sb.rpc("edit_shared_expense", { p_id: id, ...common }); if (error) return fail(friendly(error.message)); }
  else {
    // From the inbox: one atomic database call creates the expense AND closes the draft (so it cannot be converted twice).
    const r = draftId ? await sb.rpc("convert_draft_shared", { p_draft: draftId, ...common }) : await sb.rpc("add_shared_expense", { p_trip: trip, ...common });
    if (r.error || typeof r.data !== "string") return fail(friendly(r.error?.message ?? ""));
    eid = r.data;
  }
  let warn = "";
  const { data: cur } = await sb.from("shared_expenses").select("receipt_path").eq("id", eid).maybeSingle();
  const old = cur?.receipt_path as string | null | undefined;
  if (img.bytes && img.kind) {
    const a = await attachSharedReceipt(sb, trip, eid, img.bytes, img.kind);
    if (a.error) warn = " The receipt could not be attached - you can add it by editing the expense."; else if (old) await sb.storage.from("shared-receipts").remove([old]);
  } else if (editing && s(fd, "remove_receipt") === "on" && old) {
    const { error } = await sb.rpc("set_expense_receipt", { p_expense: eid, p_path: null }); if (!error) await sb.storage.from("shared-receipts").remove([old]);
  } else if (!editing && draftId) {
    // The draft's photo lives in the owner-only bucket; it moves to the shared bucket only now that the user confirmed a SHARED expense.
    const { data: dr } = await sb.from("expense_drafts").select("receipt_path").eq("id", draftId).eq("owner_id", user.id).maybeSingle();
    if (dr?.receipt_path) {
      const { data: blob } = await sb.storage.from("private-receipts").download(dr.receipt_path as string);
      const good = blob ? checkImage(new Uint8Array(await blob.arrayBuffer())) : null;
      if (!good) warn = " The receipt photo could not be copied to the shared expense.";
      else { const a = await attachSharedReceipt(sb, trip, eid, good.bytes, good.kind); if (a.error) warn = " The receipt photo could not be copied to the shared expense."; else await sb.storage.from("private-receipts").remove([dr.receipt_path as string]); }
    }
  }
  revalidatePath(`/trips/${trip}/expenses`);
  return go(`/trips/${trip}/expenses`, "notice", (editing ? "Expense updated." : "Expense added.") + warn);
}
export async function addExpense(_prev: FormState, fd: FormData) { return saveExpense(fd, false); }
export async function editExpense(_prev: FormState, fd: FormData) { return saveExpense(fd, true); }
export async function deleteExpense(fd: FormData) {
  const trip = s(fd, "trip"), id = s(fd, "expense");
  if (!UUID.test(trip) || !UUID.test(id)) go("/trips", "error", "Invalid request.");
  const { error } = await (await supabaseServer()).rpc("delete_shared_expense", { p_id: id });
  if (error) go(`/trips/${trip}/expenses/${id}`, "error", friendly(error.message));
  revalidatePath(`/trips/${trip}/expenses`);
  go(`/trips/${trip}/expenses`, "notice", "Expense deleted. It is kept in the audit history.");
}
