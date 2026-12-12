"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { parseDraftForm } from "@/lib/inbox-form";
import { validateImage, uploadTo } from "@/lib/receipt-store";
import { extractReceipt, ocrConfigured } from "@/lib/ocr";
import { snapshot, type FormState } from "@/lib/form-state";
import { todayIn } from "@/lib/dates";
import { approvedMembers } from "@/lib/trip-data";
import { hit } from "@/lib/rate-limit";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const go = (path: string, kind: "error" | "notice", msg: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`);

export async function saveDraft(_p: FormState, fd: FormData): Promise<FormState> {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const trip = s(fd, "trip"), id = s(fd, "draft"); if (!UUID.test(trip) || (id && !UUID.test(id))) go("/trips", "error", "Invalid request.");
  const fail = (error: string): FormState => ({ error, values: snapshot(fd) });
  const p = parseDraftForm(fd); if (!p.ok) return fail(p.error);
  const row = { title: p.value.title, amount_minor: p.value.amount_minor, category: p.value.category, spent_on: p.value.spent_on, note: p.value.note, intended: p.value.intended };
  const { error } = id ? await sb.from("expense_drafts").update(row).eq("id", id).eq("owner_id", user.id).eq("status", "open")
                       : await sb.from("expense_drafts").insert({ trip_id: trip, ...row });
  if (error) return fail(error.code === "23505" ? "That is already in your inbox (same title, amount and date)." : "Could not save. Are you still a member of this trip?");
  revalidatePath(`/trips/${trip}/inbox`);
  return go(`/trips/${trip}/inbox`, "notice", id ? "Saved." : "Added to your inbox. Nothing has been recorded as an expense yet.");
}
export async function dismissDraft(fd: FormData) {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const trip = s(fd, "trip"), id = s(fd, "draft"); if (!UUID.test(trip) || !UUID.test(id)) go("/trips", "error", "Invalid request.");
  const { data } = await sb.from("expense_drafts").update({ status: "dismissed" }).eq("id", id).eq("owner_id", user.id).eq("status", "open").select("id");
  revalidatePath(`/trips/${trip}/inbox`);
  go(`${s(fd, "back") === "review" ? `/trips/${trip}/review` : `/trips/${trip}/inbox`}`, data?.length ? "notice" : "error", data?.length ? "Dismissed. Nothing was recorded." : "That item was already handled.");
}
/** Upload a receipt photo to the owner-only bucket, optionally read it with OCR, and file it as a DRAFT. Nothing is saved as an expense. */
export async function scanReceipt(_p: FormState, fd: FormData): Promise<FormState> {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const trip = s(fd, "trip"); if (!UUID.test(trip)) go("/trips", "error", "Invalid request.");
  if (!(await hit(`scan:${user.id}`, 10, 60_000))) return { error: "Too many uploads. Please wait a minute and try again.", values: {} };
  // Must come before the upload and the paid OCR call: only approved members of THIS trip get any further.
  if (!(await approvedMembers(sb, trip)).some(m => m.id === user.id)) return { error: "Could not save the receipt.", values: {} };
  const v = await validateImage(fd.get("receipt"));
  if (v.none) return { error: "Choose a receipt photo first.", values: {} };
  if (v.error || !v.bytes || !v.kind) return { error: v.error ?? "Invalid file.", values: {} };
  const up = await uploadTo(sb, "private-receipts", user.id, v.bytes, v.kind);   // private bucket first: nobody else can see it until you confirm
  if (!up.path) return { error: up.error ?? "Upload failed.", values: {} };
  // Daily allowance is counted in the database. If the check itself fails, skip the paid call rather than make it uncounted.
  const allowed = ocrConfigured() && (await sb.rpc("use_ocr_quota")).data === true;
  const ocr = allowed ? await extractReceipt(v.bytes, v.kind.mime) : null;
  const { error } = await sb.from("expense_drafts").insert({ trip_id: trip, title: ocr?.merchant ?? "Receipt", amount_minor: ocr?.amount ? Math.round(Number(ocr.amount) * 100) : null,
    spent_on: ocr?.date ?? todayIn(), source: ocr && (ocr.merchant || ocr.amount || ocr.date) ? "ocr" : "manual", ocr_currency: ocr?.currency ?? null, receipt_path: up.path });
  if (error) { await sb.storage.from("private-receipts").remove([up.path]); return { error: error.code === "23505" ? "That receipt looks like one you already added." : "Could not save the receipt. Are you still a member of this trip?", values: {} }; }
  revalidatePath(`/trips/${trip}/inbox`);
  return go(`/trips/${trip}/inbox`, "notice", ocr ? "Receipt saved to your inbox. We read it automatically - please check every detail before adding it." : ocrConfigured() && !allowed ? "Receipt saved. Automatic reading is not available right now (the daily limit may be used up), so please type the details." : ocrConfigured() ? "Receipt saved. We could not read it automatically, so please type the details." : "Receipt saved to your inbox. Automatic reading is not set up, so please type the details.");
}
export async function completeReview(fd: FormData) {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const trip = s(fd, "trip"), date = s(fd, "date"); if (!UUID.test(trip) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) go("/trips", "error", "Invalid request.");
  const { error } = await sb.rpc("complete_review", { p_trip: trip, p_date: date });
  revalidatePath(`/trips/${trip}/review`);
  go(`/trips/${trip}/review?date=${date}`, error ? "error" : "notice", error ? "Could not mark the review complete." : "Review marked complete. Thanks!");
}
export async function setReminder(fd: FormData) {
  const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const id = s(fd, "id"), act = s(fd, "act"); if (!UUID.test(id)) go("/reminders", "error", "Invalid request.");
  const now = new Date().toISOString();
  const patch = act === "read" ? { read_at: now } : act === "unread" ? { read_at: null } : act === "dismiss" ? { dismissed_at: now, read_at: now } : act === "restore" ? { dismissed_at: null } : null;
  if (!patch) go("/reminders", "error", "Invalid request.");
  await sb.from("notifications").update(patch!).eq("id", id).eq("user_id", user.id);
  revalidatePath("/reminders"); redirect("/reminders");
}
