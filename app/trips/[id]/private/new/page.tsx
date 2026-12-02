import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { todayIn } from "@/lib/dates";
import { addPrivate } from "../../../../private-actions";
import PrivateForm from "../PrivateForm";
export default async function NewPrivate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ draft?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser();
  if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle();
  if (!trip) notFound();
  const { data: dr } = q.draft && /^[0-9a-f-]{36}$/i.test(q.draft) ? await sb.from("expense_drafts").select("id,title,amount_minor,category,spent_on,note").eq("id", q.draft).eq("trip_id", id).eq("owner_id", user.id).eq("status", "open").maybeSingle() : { data: null };
  const dec = (m: number) => `${Math.floor(m / 100)}.${String(m % 100).padStart(2, "0")}`;
  const cats = ["food", "transport", "accommodation", "shopping", "activities", "groceries", "fuel", "other"];
  return (<>
    <p><Link href={`/trips/${id}/private`}>← My private expenses</Link></p>
    <h1>Add private expense</h1>
    <p className="msg ok" role="note"><strong>Private:</strong> only you can see this. It will not be split or shared. For costs the group should split, use a shared expense instead.</p>
    <section className="card pad"><p className="mute">Amounts are in {trip.currency}.</p>
      <PrivateForm tripId={id} action={addPrivate} submitLabel="Save private expense" draftId={dr?.id} initial={{ title: dr?.title ?? "", amount: dr?.amount_minor ? dec(Number(dr.amount_minor)) : "", category: dr && cats.includes(dr.category) ? dr.category : "food", date: dr?.spent_on ?? todayIn(), notes: dr?.note ?? "" }} /></section></>);
}
