"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import SubmitButton from "./SubmitButton";
import { Notice } from "./ui";
const CURRENCIES: [string, string][] = [["INR", "Indian rupee (INR)"], ["USD", "US dollar (USD)"], ["EUR", "Euro (EUR)"], ["GBP", "British pound (GBP)"], ["AED", "UAE dirham (AED)"], ["THB", "Thai baht (THB)"], ["SGD", "Singapore dollar (SGD)"], ["LKR", "Sri Lankan rupee (LKR)"], ["NPR", "Nepalese rupee (NPR)"], ["JPY", "Japanese yen (JPY)"]];
export type TripInitial = { id?: string; name: string; destination: string; start: string; end: string; currency: string; description: string };
export default function TripForm({ action, initial, submitLabel, editing }: { action: (p: FormState, fd: FormData) => Promise<FormState>; initial: TripInitial; submitLabel: string; editing?: boolean }) {
  const [st, act] = useActionState(action, { error: null, values: { name: initial.name, destination: initial.destination, start: initial.start, end: initial.end, currency: initial.currency, description: initial.description } } as FormState);
  const v = st.values;
  return (<form action={act}>
    {st.error && <Notice kind="err">{st.error}</Notice>}
    {initial.id && <input type="hidden" name="trip" value={initial.id} />}
    <label htmlFor="tf-name" style={{ marginTop: 0 }}>Trip name <span className="req" aria-hidden="true">*</span></label>
    <input id="tf-name" name="name" maxLength={120} defaultValue={v.name ?? ""} required placeholder="Goa weekend" aria-describedby="tf-name-h" /><p id="tf-name-h" className="hint">Something your friends will recognise. Example: “Goa weekend” or “Himalaya road trip”.</p>
    <label htmlFor="tf-dest">Destination <span className="mute">(optional)</span></label><input id="tf-dest" name="destination" maxLength={120} defaultValue={v.destination ?? ""} placeholder="Goa, India" />
    <div className="grid-2" style={{ gap: 16 }}><div><label htmlFor="tf-start">Start date <span className="mute">(optional)</span></label><input id="tf-start" name="start" type="date" defaultValue={v.start ?? ""} /></div>
      <div><label htmlFor="tf-end">End date <span className="mute">(optional)</span></label><input id="tf-end" name="end" type="date" defaultValue={v.end ?? ""} /></div></div>
    <label htmlFor="tf-cur">Currency</label>
    {editing ? <><input id="tf-cur" value={v.currency ?? "INR"} readOnly aria-describedby="tf-cur-h" /><input type="hidden" name="currency" value={v.currency ?? "INR"} /><p id="tf-cur-h" className="hint">The currency cannot be changed after the trip is created, because every amount is stored in it.</p></>
      : <><select id="tf-cur" name="currency" defaultValue={v.currency ?? "INR"} aria-describedby="tf-cur-h">{CURRENCIES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select><p id="tf-cur-h" className="hint">Everyone in the trip uses one currency. TripSplit does not convert between currencies.</p></>}
    <label htmlFor="tf-desc">Description <span className="mute">(optional)</span></label><textarea id="tf-desc" name="description" maxLength={2000} rows={3} defaultValue={v.description ?? ""} placeholder="Who is coming, where you are staying, anything everyone should know." />
    <p style={{ marginTop: 20 }}><SubmitButton pendingText={editing ? "Saving…" : "Creating trip…"}>{submitLabel}</SubmitButton></p></form>);
}
