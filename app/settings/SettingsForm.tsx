"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
export default function SettingsForm({ action, name, upi }: { action: (p: FormState, fd: FormData) => Promise<FormState>; name: string; upi: string }) {
  const [state, formAction, pending] = useActionState(action, { error: null, values: { name, upi } } as FormState);
  const v = state.values;
  return (
    <form action={formAction}>
      {state.error && <p role="alert" className="msg err">{state.error}</p>}{v.saved && !state.error && <p role="status" className="msg ok">Saved.</p>}
      <label htmlFor="name">Display name</label><input id="name" name="name" maxLength={80} defaultValue={v.name ?? ""} required />
      <label htmlFor="upi">UPI ID (optional)</label>
      <input id="upi" name="upi" defaultValue={v.upi ?? ""} placeholder="yourname@bank" autoComplete="off" spellCheck={false} aria-describedby="uh" />
      <p id="uh" className="mute">Used only so people who owe you can pay you. It is shown to a trip member only while they owe you money, never in lists or exports. We check the format only; we cannot verify the ID exists. TripSplit never asks for your UPI PIN or bank details.</p>
      <p><button disabled={pending}>{pending ? "Saving…" : "Save"}</button></p>
    </form>
  );
}
