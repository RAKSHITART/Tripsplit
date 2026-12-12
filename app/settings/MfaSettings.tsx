"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import SubmitButton from "@/components/SubmitButton";
type Action = (p: FormState, fd: FormData) => Promise<FormState>;
export default function MfaSettings({ on, setup, remove }: { on: boolean; setup: Action; remove: () => Promise<void> }) {
  const [state, act] = useActionState(setup, { error: null, values: {} } as FormState);
  if (on) return (<form action={remove}><p>Two-step sign-in is <strong>on</strong>. You need your authenticator app each time you sign in.</p>
    <SubmitButton className="btn btn-secondary btn-sm" confirm="Turn off two-step sign-in?">Turn off</SubmitButton></form>);
  const v = state.values;
  return (<form action={act}>
    {state.error && <p role="alert" className="msg err">{state.error}</p>}
    {v.factorId ? <>
      <p>1. Scan this with an authenticator app (such as Google Authenticator).</p>
      {v.qr?.startsWith("data:image/") && <img src={v.qr} alt="QR code for your authenticator app" width={180} height={180} style={{ background: "#fff" }} />}
      <p className="hint">Cannot scan? Type this key into the app: <code>{v.secret}</code></p>
      <input type="hidden" name="step" value="confirm" /><input type="hidden" name="factorId" value={v.factorId} /><input type="hidden" name="qr" value={v.qr ?? ""} /><input type="hidden" name="secret" value={v.secret ?? ""} />
      <label htmlFor="mfa-code">2. Enter the 6-digit code</label><input id="mfa-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
      <p><SubmitButton>Turn on</SubmitButton></p>
    </> : <>
      <p>Optional. Adds a 6-digit code from an app on your phone when you sign in.</p>
      <input type="hidden" name="step" value="start" />
      <SubmitButton className="btn btn-secondary btn-sm">Set up two-step sign-in</SubmitButton>
    </>}
  </form>);
}
