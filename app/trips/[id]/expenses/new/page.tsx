import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { todayIn } from "@/lib/dates";
import { approvedMembers } from "@/lib/trip-data";
import { addExpense } from "../../../../actions";
import ExpenseForm from "../ExpenseForm";
export default async function NewExpense({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ draft?: string }> }) {
  const { id } = await params; const q = await searchParams; const { sb, user } = await requireUser();
  if (!user) redirect("/login");
  const { data: trip } = await sb.from("trips").select("id,name,currency").eq("id", id).maybeSingle();
  if (!trip) notFound();
  const members = await approvedMembers(sb, id);
  const { data: dr } = q.draft && /^[0-9a-f-]{36}$/i.test(q.draft) ? await sb.from("expense_drafts").select("id,title,amount_minor,category,spent_on,note,ocr_currency,source").eq("id", q.draft).eq("trip_id", id).eq("owner_id", user.id).eq("status", "open").maybeSingle() : { data: null };
  const dec = (m: number) => `${Math.floor(m / 100)}.${String(m % 100).padStart(2, "0")}`;
  const cats = ["food", "transport", "accommodation", "shopping", "activities", "groceries", "fuel", "other"];
  return (<>
    <p><Link href={`/trips/${id}/expenses`}>← Shared expenses</Link></p>
    <h1>Add shared expense</h1>
    <p className="notice notice-info" role="note"><strong>Shared:</strong> every approved member of this trip can see this expense. For personal spending that only you should see, use <Link href={`/trips/${id}/private/new`}>My private expenses</Link> instead.</p>
    {dr && <p className="msg ok" role="note"><strong>From your inbox:</strong> {dr.source === "ocr" ? "these details were read from your receipt and may be wrong - " : ""}please check every field before saving. Nothing is recorded until you press Save.{dr.ocr_currency && dr.ocr_currency !== trip.currency ? ` The receipt currency (${dr.ocr_currency}) differs from this trip (${trip.currency}); no conversion is done, so enter the amount in ${trip.currency}.` : ""}</p>}
    <section className="card pad"><p className="mute">Amounts are in {trip.currency}.</p>
      <ExpenseForm currency={trip.currency} tripId={id} members={members} action={addExpense} submitLabel="Save shared expense" draftId={dr?.id}
        initial={{ title: dr?.title ?? "", amount: dr?.amount_minor ? dec(Number(dr.amount_minor)) : "", category: dr && cats.includes(dr.category) ? dr.category : "food", method: "equal", payer: user.id, date: dr?.spent_on ?? todayIn(), notes: dr?.note ?? "", parts: Object.fromEntries(members.map(m => [m.id, ""])) }} /></section></>);
}
