"use client";
import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";
/** Submit button that shows progress and blocks double submission. Optional native confirmation for destructive actions. */
export default function SubmitButton({ children, pendingText = "Working…", className = "btn", name, value, confirm, label, disabled }: { children: ReactNode; pendingText?: string; className?: string; name?: string; value?: string; confirm?: string; label?: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} name={name} value={value} disabled={pending || disabled} aria-label={label} aria-busy={pending}
      onClick={confirm ? e => { if (!window.confirm(confirm)) e.preventDefault(); } : undefined}>
      {pending ? <><span className="spin" aria-hidden="true" /><span>{pendingText}</span></> : children}
    </button>
  );
}
