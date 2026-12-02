import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { saveDraft } from "../../../../inbox-actions";
import { DraftForm } from "../InboxForms";
const dec = (m: number) => `${Math.floor(m / 100)}.${String(m % 100).padStart(2, "0")}`;
export default async function EditDraft({ params }: { params: Promise<{ id: string; did: string }> }) {
  const { id, did } = await params; const { sb, user } = await requireUser(); if (!user) redirect("/login");
  const { data: d } = await sb.from("expense_drafts").select("id,title,amount_minor,category,spent_on,note,intended").eq("id", did).eq("trip_id", id).eq("owner_id", user.id).eq("status", "open").maybeSingle();
  if (!d) notFound();
  return (<><p><Link href={`/trips/${id}/inbox`}>← My inbox</Link></p><h1>Edit inbox item</h1>
    <section className="card pad"><DraftForm tripId={id} action={saveDraft} submitLabel="Save changes" initial={{ id: d.id, title: d.title, amount: d.amount_minor ? dec(Number(d.amount_minor)) : "", category: d.category, date: d.spent_on, note: d.note ?? "", intended: d.intended }} /></section></>);
}
