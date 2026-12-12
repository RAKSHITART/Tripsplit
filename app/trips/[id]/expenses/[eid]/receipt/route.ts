import { requireUser } from "@/lib/supabase/server";
import { sniffImage } from "@/lib/receipt";
const nf = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
/** Shared receipt: streamed only to approved members of that trip (RLS on the expense row AND on the storage object). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; eid: string }> }) {
  const { id, eid } = await params; const { sb, user } = await requireUser(); if (!user) return nf();
  const { data } = await sb.from("shared_expenses").select("receipt_path").eq("id", eid).eq("trip_id", id).is("deleted_at", null).maybeSingle();
  if (!data?.receipt_path) return nf();
  const { data: blob, error } = await sb.storage.from("shared-receipts").download(data.receipt_path); if (error || !blob) return nf();
  const buf = new Uint8Array(await blob.arrayBuffer()); const kind = sniffImage(buf); if (!kind) return nf();
  return new Response(buf, { headers: { "Content-Type": kind.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
}
