"use client";
import { useActionState } from "react";
import { CATEGORIES } from "@/lib/expense-form";
import type { FormState } from "@/lib/form-state";
export type DraftInitial = { id?: string; title: string; amount: string; category: string; date: string; note: string; intended: string };
export function DraftForm({ tripId, action, initial, submitLabel }: { tripId: string; action: (p: FormState, fd: FormData) => Promise<FormState>; initial: DraftInitial; submitLabel: string }) {
  const [st, act, pending] = useActionState(action, { error: null, values: { title: initial.title, amount: initial.amount, category: initial.category, date: initial.date, note: initial.note, intended: initial.intended } } as FormState);
  const v = st.values;
  return (<form action={act}>
    {st.error && <p role="alert" className="msg err">{st.error}</p>}
    <input type="hidden" name="trip" value={tripId} />{initial.id && <input type="hidden" name="draft" value={initial.id} />}
    <label htmlFor="dt">What was it for?</label><input id="dt" name="title" maxLength={200} defaultValue={v.title ?? ""} required />
    <label htmlFor="da">Amount (optional - you can add it later)</label><input id="da" name="amount" inputMode="decimal" defaultValue={v.amount ?? ""} placeholder="150.00" />
    <label htmlFor="dc">Category</label><select id="dc" name="category" defaultValue={v.category ?? "other"}>{CATEGORIES.map(c => <option key={c} value={c}>{c[0]!.toUpperCase() + c.slice(1)}</option>)}</select>
    <label htmlFor="dd">Date</label><input id="dd" name="date" type="date" defaultValue={v.date ?? ""} />
    <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8 }}><legend>I plan to add this as</legend>
      <label style={{ fontWeight: 400 }}><input type="radio" name="intended" value="shared" defaultChecked={(v.intended ?? "shared") === "shared"} style={{ width: 22, minHeight: 22 }} /> Shared (the group can see and split it)</label>
      <label style={{ fontWeight: 400 }}><input type="radio" name="intended" value="private" defaultChecked={v.intended === "private"} style={{ width: 22, minHeight: 22 }} /> Private (only me)</label></fieldset>
    <label htmlFor="dn">Note (optional)</label><textarea id="dn" name="note" rows={2} maxLength={2000} defaultValue={v.note ?? ""} />
    <p className="mute">Your inbox is private to you. Saving here does <strong>not</strong> create an expense or change anyone&apos;s balance.</p>
    <p><button disabled={pending}>{pending ? "Saving…" : submitLabel}</button></p></form>);
}
export function ScanForm({ tripId, action, ocrOn }: { tripId: string; action: (p: FormState, fd: FormData) => Promise<FormState>; ocrOn: boolean }) {
  const [st, act, pending] = useActionState(action, { error: null, values: {} } as FormState);
  return (<form action={act}>
    {st.error && <p role="alert" className="msg err">{st.error}</p>}
    <input type="hidden" name="trip" value={tripId} />
    <label htmlFor="sr">Receipt photo (JPEG, PNG or WebP, up to 5 MB)</label><input id="sr" name="receipt" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required />
    <p className="mute">{ocrOn ? "We will try to read the shop, date, amount and currency. You must check and confirm before anything becomes an expense." : "Automatic reading is not set up on this server, so you will type the details yourself. The photo is kept private to you until you add it as a shared expense."}</p>
    <p><button disabled={pending}>{pending ? "Uploading…" : "Save receipt to my inbox"}</button></p></form>);
}
