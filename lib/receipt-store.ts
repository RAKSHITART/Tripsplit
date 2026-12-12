import type { SupabaseClient } from "@supabase/supabase-js";
import { checkImage, type sniffImage, MAX_RECEIPT_BYTES } from "@/lib/receipt";
/** Validates (size + real file type by bytes) and uploads under <folder>/<uuid>.<ext>. The folder is chosen by the server, never by the browser. */
export async function validateImage(file: FormDataEntryValue | null): Promise<{ bytes?: Uint8Array; kind?: NonNullable<ReturnType<typeof sniffImage>>; error?: string; none?: true }> {
  if (!(file instanceof File) || file.size === 0) return { none: true };
  if (file.size > MAX_RECEIPT_BYTES) return { error: "That receipt is too large (max 5 MB)." };
  const good = checkImage(new Uint8Array(await file.arrayBuffer()));   // returns cleaned bytes (no EXIF/GPS in JPEGs)
  return good ?? { error: "The receipt must be a JPEG, PNG or WebP image." };
}
export async function uploadTo(sb: SupabaseClient, bucket: string, folder: string, bytes: Uint8Array, kind: { ext: string; mime: string }): Promise<{ path?: string; error?: string }> {
  const path = `${folder}/${crypto.randomUUID()}.${kind.ext}`;
  const { error } = await sb.storage.from(bucket).upload(path, bytes, { contentType: kind.mime, upsert: false });
  return error ? { error: "Could not upload the receipt." } : { path };
}
/** Attach an image to a SHARED expense (shared bucket, trip folder) via the DB function that checks who may do it. */
export async function attachSharedReceipt(sb: SupabaseClient, trip: string, expenseId: string, bytes: Uint8Array, kind: { ext: string; mime: string }): Promise<{ path?: string; error?: string }> {
  const up = await uploadTo(sb, "shared-receipts", trip, bytes, kind); if (!up.path) return up;
  const { error } = await sb.rpc("set_expense_receipt", { p_expense: expenseId, p_path: up.path });
  if (error) { await sb.storage.from("shared-receipts").remove([up.path]); return { error: "Could not attach the receipt." }; }
  return up;
}
