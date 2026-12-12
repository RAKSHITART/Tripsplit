"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import SubmitButton from "@/components/SubmitButton";
import { Notice } from "@/components/ui";
export default function MfaForm({ action, next }: { action: (p: FormState, fd: FormData) => Promise<FormState>; next: string }) {
  const [st, act] = useActionState(action, { error: null, values: {} } as FormState);
  return (<form action={act}>{st.error && <Notice kind="err">{st.error}</Notice>}<input type="hidden" name="next" value={next} />
    <label htmlFor="code" style={{ marginTop: 0 }}>6-digit code</label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
    <p style={{ marginTop: 18 }}><SubmitButton pendingText="Checking…">Continue</SubmitButton></p></form>);
}
