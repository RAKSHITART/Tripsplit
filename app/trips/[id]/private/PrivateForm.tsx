"use client";
import { useActionState } from "react";
import { CATEGORIES } from "@/lib/expense-form";
import type { FormState } from "@/lib/form-state";
export type PrivateInitial = { id?: string; title: string; amount: string; category: string; date: string; notes: string; hasReceipt?: boolean };
export default function PrivateForm({ tripId, action, initial, submitLabel, draftId }: { tripId: string; draftId?: string; action: (p: FormState, fd: FormData) => Promise<FormState>; initial: PrivateInitial; submitLabel: string }) {
  const [state, formAction, pending] = useActionState(action, { error: null, values: { title: initial.title, amount: initial.amount, category: initial.category, date: initial.date, notes: initial.notes } } as FormState);
  const v = state.values;
  return (
    <form action={formAction}>
      {state.error && <p role="alert" className="msg err">{state.error}</p>}
      {state.warning && <div role="alert" className="msg err"><strong>Possible duplicate:</strong> {state.warning[0]} Press “Save anyway” only if this is a different purchase.</div>}
      <input type="hidden" name="trip" value={tripId} />{initial.id && <input type="hidden" name="expense" value={initial.id} />}{draftId && <input type="hidden" name="draft" value={draftId} />}{state.warning && <input type="hidden" name="confirm_dup" value="1" />}
      <label htmlFor="title">What was it for?</label><input id="title" name="title" maxLength={200} defaultValue={v.title ?? ""} required />
      <label htmlFor="amount">Amount</label><input id="amount" name="amount" inputMode="decimal" defaultValue={v.amount ?? ""} placeholder="250.00" required />
      <label htmlFor="category">Category</label>
      <select id="category" name="category" defaultValue={v.category ?? "food"}>{CATEGORIES.map(c => <option key={c} value={c}>{c[0]!.toUpperCase() + c.slice(1)}</option>)}</select>
      <label htmlFor="date">Date</label><input id="date" name="date" type="date" defaultValue={v.date ?? ""} required />
      <label htmlFor="notes">Notes (optional)</label><textarea id="notes" name="notes" rows={2} maxLength={2000} defaultValue={v.notes ?? ""} />
      <label htmlFor="receipt">Receipt photo (optional, JPEG/PNG/WebP, up to 5 MB)</label>
      <input id="receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp" />
      {initial.hasReceipt && <label style={{ fontWeight: 400 }}><input type="checkbox" name="remove_receipt" style={{ width: 22, minHeight: 22 }} /> Remove the current receipt (choosing a new file replaces it)</label>}
      <p><button disabled={pending}>{pending ? "Saving…" : state.warning ? "Save anyway" : submitLabel}</button></p>
    </form>
  );
}
