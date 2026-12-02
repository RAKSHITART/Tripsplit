import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { formatMinor } from "@/src/lib/money";
import { editPrivate, deletePrivate } from "../../../../private-actions";
import PrivateForm from "../PrivateForm";
const dec = (m: number) => `${Math.floor(m / 100)}.${String(m % 100).padStart(2, "0")}`;
export default async function PrivateItem({ params, searchParams }: { params: Promise<{ id: string; pid: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id, pid } = await params; const q = await searchParams; const { sb, user } = await requireUser();
  if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle();
  const { data: e } = await sb.from("private_expenses").select("id,title,amount_minor,category,spent_at,notes,receipt_path").eq("id", pid).eq("trip_id", id).eq("owner_id", user.id).maybeSingle();
  if (!trip || !e) notFound();                       // someone else's row and a missing row look identical: nothing can be inferred
  return (<>
    <p><Link href={`/trips/${id}/private`}>← My private expenses</Link></p>
    <h1>{e.title}</h1><p className="msg ok" role="note">Private - only you can see this.</p>
    {q.error && <p role="alert" className="msg err">{q.error}</p>}
    <section className="card pad"><p><strong>{formatMinor(Number(e.amount_minor), trip.currency)}</strong> · {e.category} · {e.spent_at.slice(0, 10)}</p>{e.notes && <p>{e.notes}</p>}
      {e.receipt_path && <p><a href={`/trips/${id}/private/${pid}/receipt`} target="_blank" rel="noopener">View receipt</a></p>}</section>
    <section className="card pad"><h2>Edit</h2>
      <PrivateForm tripId={id} action={editPrivate} submitLabel="Save changes" initial={{ id: e.id, title: e.title, amount: dec(Number(e.amount_minor)), category: e.category, date: e.spent_at.slice(0, 10), notes: e.notes ?? "", hasReceipt: !!e.receipt_path }} /></section>
    <section className="card pad"><h2>Delete</h2><form action={deletePrivate}><input type="hidden" name="trip" value={id} /><input type="hidden" name="expense" value={e.id} />
      <label style={{ fontWeight: 400 }}><input type="checkbox" required style={{ width: 22, minHeight: 22 }} /> Yes, delete this private expense{e.receipt_path ? " and its receipt" : ""}</label>
      <p><button className="danger">Delete</button></p></form></section></>);
}
