import { requireUser } from "@/lib/supabase/server";
import { sniffImage } from "@/lib/receipt";
const nf = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
/** Streams the receipt only to its owner. Runs as the signed-in user, so storage RLS applies as well. No signed/public URL is ever created. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; pid: string }> }) {
  const { id, pid } = await params; const { sb, user } = await requireUser();
  if (!user) return nf();
  const { data } = await sb.from("private_expenses").select("receipt_path").eq("id", pid).eq("trip_id", id).eq("owner_id", user.id).maybeSingle();
  if (!data?.receipt_path) return nf();
  const { data: blob, error } = await sb.storage.from("private-receipts").download(data.receipt_path);
  if (error || !blob) return nf();
  const buf = new Uint8Array(await blob.arrayBuffer()); const kind = sniffImage(buf);
  if (!kind) return nf();
  return new Response(buf, { headers: { "Content-Type": kind.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
}
