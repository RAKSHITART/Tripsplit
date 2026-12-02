"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, MailCheck } from "lucide-react";
import type { FormState } from "@/lib/form-state";
import SubmitButton from "./SubmitButton";
import { Notice } from "./ui";
type Action = (p: FormState, fd: FormData) => Promise<FormState>;
const empty: FormState = { error: null, values: {} };
/** Hidden trap for bots; real people never see or tab to it. */
const Honeypot = () => (<div className="hp" aria-hidden="true"><label>Leave this field empty<input name="company_website" tabIndex={-1} autoComplete="off" /></label></div>);
function PasswordField({ id, name = "password", label, autoComplete, hint }: { id: string; name?: string; label: string; autoComplete: string; hint?: string }) {
  const [show, setShow] = useState(false);
  return (<div><label htmlFor={id}>{label}</label><div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
    <input id={id} name={name} type={show ? "text" : "password"} autoComplete={autoComplete} required minLength={8} aria-describedby={hint ? id + "-h" : undefined} />
    <button type="button" className="btn btn-secondary" style={{ minWidth: 46, padding: 0 }} onClick={() => setShow(v => !v)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>{show ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}</button></div>
    {hint && <p id={id + "-h"} className="hint">{hint}</p>}</div>);
}
export function LoginForm({ action, next }: { action: Action; next: string }) {
  const [st, act] = useActionState(action, empty);
  return (<form action={act} noValidate={false}>{st.error && <Notice kind="err">{st.error}</Notice>}<input type="hidden" name="next" value={next} /><Honeypot />
    <label htmlFor="li-email" style={{ marginTop: 0 }}>Email</label><input id="li-email" name="email" type="email" autoComplete="email" inputMode="email" defaultValue={st.values.email ?? ""} required />
    <PasswordField id="li-pw" label="Password" autoComplete="current-password" />
    <p className="row between" style={{ margin: "18px 0 0" }}><SubmitButton pendingText="Signing in…">Sign in</SubmitButton><Link href="/forgot-password">Forgot your password?</Link></p></form>);
}
export function SignupForm({ action, next }: { action: Action; next: string }) {
  const [st, act] = useActionState(action, empty);
  if (st.notice) return (<div className="stack"><Notice kind="ok" title="Check your email"><p>{st.notice}</p></Notice><p className="mute">Wrong address? <Link href="/signup">Start again</Link>. Already confirmed? <Link href={`/login?next=${encodeURIComponent(next)}`}>Sign in</Link>.</p></div>);
  return (<form action={act}>{st.error && <Notice kind="err">{st.error}</Notice>}<input type="hidden" name="next" value={next} /><Honeypot />
    <label htmlFor="su-name" style={{ marginTop: 0 }}>Your name</label><input id="su-name" name="name" autoComplete="name" maxLength={80} defaultValue={st.values.name ?? ""} required aria-describedby="su-name-h" /><p id="su-name-h" className="hint">This is what other trip members will see. For example “Asha”.</p>
    <label htmlFor="su-email">Email</label><input id="su-email" name="email" type="email" autoComplete="email" inputMode="email" defaultValue={st.values.email ?? ""} required />
    <PasswordField id="su-pw" label="Password" autoComplete="new-password" hint="At least 8 characters." />
    <p className="hint" style={{ marginTop: 16 }}>By creating an account you agree to the <Link href="/terms">Terms</Link> and the <Link href="/privacy">Privacy policy</Link>.</p>
    <p style={{ marginTop: 18 }}><SubmitButton pendingText="Creating account…" className="btn btn-block">Create account</SubmitButton></p></form>);
}
export function ForgotForm({ action }: { action: Action }) {
  const [st, act] = useActionState(action, empty);
  if (st.notice) return (<Notice kind="ok" title="Check your email"><p><MailCheck size={16} aria-hidden="true" style={{ verticalAlign: "-3px" }} /> {st.notice}</p></Notice>);
  return (<form action={act}>{st.error && <Notice kind="err">{st.error}</Notice>}<Honeypot />
    <label htmlFor="fp-email" style={{ marginTop: 0 }}>Email</label><input id="fp-email" name="email" type="email" autoComplete="email" inputMode="email" defaultValue={st.values.email ?? ""} required />
    <p style={{ marginTop: 18 }}><SubmitButton pendingText="Sending…">Send reset link</SubmitButton></p></form>);
}
export function ResetForm({ action }: { action: Action }) {
  const [st, act] = useActionState(action, empty);
  return (<form action={act}>{st.error && <Notice kind="err">{st.error}</Notice>}
    <PasswordField id="rp-pw" label="New password" autoComplete="new-password" hint="At least 8 characters." />
    <PasswordField id="rp-pw2" name="password2" label="Repeat the new password" autoComplete="new-password" />
    <p style={{ marginTop: 18 }}><SubmitButton pendingText="Saving…">Change password</SubmitButton></p></form>);
}
