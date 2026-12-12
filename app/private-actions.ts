"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { parsePrivateForm } from "@/lib/private-form";
import { validateImage } from "@/lib/receipt-store";
import { hit } from "@/lib/rate-limit";
import { snapshot, type FormState } from "@/lib/form-state";
import type { SupabaseClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const go = (path: string, kind: "error" | "notice", msg: string): never => redirect(`${path}?${kind}=${encodeURIComponent(msg)}`);
const BUCKET = "private-receipts";

async function uploadReceipt(sb: SupabaseClient, uid: string, file: FormDataEntryValue | null): Promise<{ path?: string; error?: string }> {
  if (!(file instanceof File) || file.size === 0) return {};
  if (!(await hit(`upload:${uid}`, 20, 60_000))) return { error: "Too many uploads. Please wait a minute, then choose the receipt again." };
  const img = await validateImage(file);
  if (!img.bytes || !img.kind) return { error: `${img.error ?? "Invalid file."} Please choose it again.` };
  const { bytes: buf, kind } = img;
  const path = `${uid}/${crypto.randomUUID()}.${kind.ext}`;                 // always inside the owner's own folder
  const { error } = await sb.storage.from(BUCKET).upload(path, buf, { contentType: kind.mime, upsert: false });
  return error ? { error: "Could not upload the receipt. Please try again." } : { path };
}

async function savePrivate(fd: FormData, editing: boolean): Promise<FormState> {
  const { sb, user } = await requireUser();
  if (!user) redirect("/login");
  const trip = s(fd, "trip"), id = s(fd, "expense");
  if (!UUID.test(trip) || (editing && !UUID.test(id))) go("/trips", "error", "Invalid request.");
  const fail = (error: string): FormState => ({ error, values: snapshot(fd) });
  const parsed = parsePrivateForm(fd);
  if (!parsed.ok) return fail(parsed.error);
  const v = parsed.value;
  const up = await uploadReceipt(sb, user.id, fd.get("receipt"));
  if (up.error) return fail(up.error);
  const cleanup = async () => { if (up.path) await sb.storage.from(BUCKET).remove([up.path]); };
  const base = { title: v.title, amount_minor: v.amountMinor, category: v.category, notes: v.notes, spent_at: v.spentAt };
  const draftId = s(fd, "draft");
  if (!editing && draftId && UUID.test(draftId)) {
    const { data: pid, error } = await sb.rpc("convert_draft_private", { p_draft: draftId, p_title: v.title, p_amount: v.amountMinor, p_category: v.category, p_date: v.spentAt.slice(0, 10), p_notes: v.notes, p_force: s(fd, "confirm_dup") === "1" });
    if (error) { await cleanup(); return error.message.includes("duplicate") ? { error: null, values: snapshot(fd), warning: ["You already have a private expense with the same title, amount and date."] } : fail(/already handled/.test(error.message) ? "That inbox item was already handled." : "Could not save the expense. Are you still a member of this trip?"); }
    if (up.path && typeof pid === "string") await sb.from("private_expenses").update({ receipt_path: up.path }).eq("id", pid).eq("owner_id", user.id);   // a newly chosen photo replaces the draft's
  } else if (!editing) {
    // owner_id is NEVER sent: the database fills it with auth.uid() and RLS rejects anything else.
    const { error } = await sb.from("private_expenses").insert({ trip_id: trip, ...base, receipt_path: up.path ?? null });
    if (error) { await cleanup(); return fail("Could not save the expense. Are you still a member of this trip?"); }
  } else {
    const { data: old } = await sb.from("private_expenses").select("receipt_path").eq("id", id).eq("trip_id", trip).eq("owner_id", user.id).maybeSingle();
    if (!old) { await cleanup(); go(`/trips/${trip}/private`, "error", "Expense not found."); }
    const removing = s(fd, "remove_receipt") === "on";
    const receipt_path = up.path ?? (removing ? null : old!.receipt_path);
    const { data, error } = await sb.from("private_expenses").update({ ...base, receipt_path }).eq("id", id).eq("owner_id", user.id).select("id");
    if (error || !data?.length) { await cleanup(); return fail("Could not save the changes. Are you still a member of this trip?"); }
    if (old!.receipt_path && old!.receipt_path !== receipt_path) await sb.storage.from(BUCKET).remove([old!.receipt_path]);
  }
  revalidatePath(`/trips/${trip}/private`);
  return go(`/trips/${trip}/private`, "notice", editing ? "Private expense updated." : "Private expense added. Only you can see it.");
}
export async function addPrivate(_prev: FormState, fd: FormData) { return savePrivate(fd, false); }
export async function editPrivate(_prev: FormState, fd: FormData) { return savePrivate(fd, true); }
export async function deletePrivate(fd: FormData) {
  const { sb, user } = await requireUser();
  if (!user) redirect("/login");
  const trip = s(fd, "trip"), id = s(fd, "expense");
  if (!UUID.test(trip) || !UUID.test(id)) go("/trips", "error", "Invalid request.");
  const { data: old } = await sb.from("private_expenses").select("receipt_path").eq("id", id).eq("owner_id", user.id).maybeSingle();
  const { data, error } = await sb.from("private_expenses").delete().eq("id", id).eq("owner_id", user.id).select("id");
  if (error || !data?.length) go(`/trips/${trip}/private`, "error", "Expense not found.");
  if (old?.receipt_path) await sb.storage.from(BUCKET).remove([old.receipt_path]);
  revalidatePath(`/trips/${trip}/private`);
  go(`/trips/${trip}/private`, "notice", "Private expense deleted.");
}
