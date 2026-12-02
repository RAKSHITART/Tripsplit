"use client";
import { useActionState, useRef, useState } from "react";
import Link from "next/link";
import { CATEGORIES } from "@/lib/expense-form";
import type { FormState } from "@/lib/form-state";
import type { Member } from "@/lib/trip-data";
import { previewSplit } from "@/lib/split-preview";
import { formatMinor } from "@/src/lib/money";
import type { Method } from "@/src/lib/splits";
import SubmitButton from "@/components/SubmitButton";
import { Notice } from "@/components/ui";
export type Initial = { id?: string; title: string; amount: string; category: string; method: string; payer: string; date: string; notes: string; parts: Record<string, string | null> };
type Props = { tripId: string; members: Member[]; action: (p: FormState, fd: FormData) => Promise<FormState>; initial: Initial; submitLabel: string; draftId?: string; hasReceipt?: boolean; currency?: string };
const HELP: Record<string, string> = {
  equal: "Everyone ticked pays the same share. Any leftover paisa goes to the first names in the list, so the total is always exact.",
  exact: "You type what each person owes in money. The amounts must add up to the total.",
  percentage: "You type each person's percentage. The percentages must add up to 100.",
  weight: "You type shares as whole numbers. Someone with 2 shares pays twice as much as someone with 1. Useful when a room sleeps two people and another sleeps one.",
};
/** parts[memberId] = null (not sharing) or the value string ("" for equal). After a failed save the form keeps everything the user typed. */
export default function ExpenseForm(props: Props) {
  const { members, initial } = props;
  const values: Record<string, string> = { title: initial.title, amount: initial.amount, category: initial.category, method: initial.method, payer: initial.payer, date: initial.date, notes: initial.notes };
  for (const m of members) if (initial.parts[m.id] !== null && initial.parts[m.id] !== undefined) { values["in_" + m.id] = "on"; values["v_" + m.id] = initial.parts[m.id] ?? ""; }
  const [state, formAction] = useActionState(props.action, { error: null, values } as FormState);
  const gen = useRef(0); const last = useRef(state); if (last.current !== state) { last.current = state; gen.current += 1; }   // re-seed the fields when the server sends the form back
  return (<form action={formAction}>
    {state.error && <Notice kind="err">{state.error}</Notice>}
    {state.warning && <Notice kind="warn" title="This looks like an expense that is already recorded"><ul>{state.warning.map(w => <li key={w}>{w}</li>)}</ul><p>If this is a different purchase, press “Save anyway”. If it is the same one, cancel so it is not counted twice.</p></Notice>}
    {state.warning && <input type="hidden" name="confirm_dup" value="1" />}
    <input type="hidden" name="trip" value={props.tripId} />{initial.id && <input type="hidden" name="expense" value={initial.id} />}{props.draftId && <input type="hidden" name="draft" value={props.draftId} />}
    <Fields key={gen.current} {...props} v={state.values} />
    <p style={{ marginTop: 20 }}><SubmitButton pendingText="Saving…">{state.warning ? "Save anyway" : props.submitLabel}</SubmitButton>{state.warning && <> <Link className="btn btn-secondary" href={`/trips/${props.tripId}/expenses`}>Cancel</Link></>}</p></form>);
}
function Fields({ members, initial, hasReceipt, currency = "INR", v }: Props & { v: Record<string, string> }) {
  const [amount, setAmount] = useState(v.amount ?? ""); const [method, setMethod] = useState<Method>(((v.method as Method) ?? "equal"));
  const [checked, setChecked] = useState<Record<string, boolean>>(() => Object.fromEntries(members.map(m => [m.id, ("in_" + m.id) in v])));
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(members.map(m => [m.id, v["v_" + m.id] ?? ""])));
  const pv = previewSplit({ amount, method, currency, people: members.map(m => ({ id: m.id, name: m.name, checked: !!checked[m.id], value: vals[m.id] ?? "" })) });
  return (<>
    <label htmlFor="title" style={{ marginTop: 0 }}>What was it for? <span className="req" aria-hidden="true">*</span></label><input id="title" name="title" maxLength={200} defaultValue={v.title ?? ""} required placeholder="Dinner at the beach shack" />
    <label htmlFor="amount">Total amount ({currency}) <span className="req" aria-hidden="true">*</span></label><input id="amount" name="amount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="450.00" required />
    <div className="grid-2" style={{ gap: 16 }}><div><label htmlFor="category">Category</label><select id="category" name="category" defaultValue={v.category ?? "food"}>{CATEGORIES.map(c => <option key={c} value={c}>{c[0]!.toUpperCase() + c.slice(1)}</option>)}</select></div>
      <div><label htmlFor="date">Date</label><input id="date" name="date" type="date" defaultValue={v.date ?? ""} required /></div></div>
    <label htmlFor="payer">Who paid?</label><select id="payer" name="payer" defaultValue={v.payer ?? initial.payer}>{members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
    <label htmlFor="method">How should it be split?</label>
    <select id="method" name="method" value={method} onChange={e => setMethod(e.target.value as Method)} aria-describedby="mh">
      <option value="equal">Equally between the people ticked</option><option value="exact">By exact amounts</option><option value="percentage">By percentages</option><option value="weight">By shares (weights)</option></select>
    <p id="mh" className="hint">{HELP[method]}</p>
    <fieldset><legend>Who shares this expense?</legend>
      {members.map(m => (<div key={m.id} className="row between" style={{ padding: "2px 0" }}>
        <label className="check" style={{ margin: 0 }}><input type="checkbox" name={"in_" + m.id} checked={!!checked[m.id]} onChange={e => setChecked(c => ({ ...c, [m.id]: e.target.checked }))} />{m.name}</label>
        {method !== "equal" && <input name={"v_" + m.id} value={vals[m.id] ?? ""} onChange={e => setVals(x => ({ ...x, [m.id]: e.target.value }))} aria-label={`${method === "exact" ? "Amount" : method === "percentage" ? "Percentage" : "Shares"} for ${m.name}`} inputMode="decimal" placeholder={method === "exact" ? "0.00" : method === "percentage" ? "%" : "1"} style={{ width: 110 }} />}</div>))}
      <p className="hint">The person who paid does not have to be ticked. For example, someone can pay for friends and not share the cost.</p></fieldset>
    <div className="preview" aria-live="polite"><strong>Split preview</strong>
      {pv.rows ? <ul>{pv.rows.map(r => <li key={r.id}><span>{r.name}</span><strong className="tnum">{formatMinor(r.share, currency)}</strong></li>)}</ul> : <p className="mute" style={{ margin: "4px 0 0" }}>{pv.message}</p>}</div>
    <label htmlFor="notes">Notes <span className="mute">(optional)</span></label><textarea id="notes" name="notes" rows={2} maxLength={2000} defaultValue={v.notes ?? ""} />
    <label htmlFor="receipt">Receipt photo <span className="mute">(optional, JPEG, PNG or WebP, up to 5 MB)</span></label>
    <input id="receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="rh" />
    <p id="rh" className="hint">Shared receipts can be seen by every member of this trip. Choose the file again if the form reports a problem.</p>
    {hasReceipt && <label className="check"><input type="checkbox" name="remove_receipt" />Remove the current receipt (choosing a new file replaces it)</label>}</>);
}
