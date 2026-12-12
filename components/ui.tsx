import type { ReactNode } from "react";
import { CheckCircle2, AlertTriangle, Info, OctagonAlert } from "lucide-react";
type Kind = "ok" | "err" | "info" | "warn";
const ICON = { ok: CheckCircle2, err: OctagonAlert, info: Info, warn: AlertTriangle };
/** Message box. Errors use role="alert" (announced immediately); others role="status". */
export function Notice({ kind = "info", children, title }: { kind?: Kind; children: ReactNode; title?: string }) {
  const I = ICON[kind];
  return (<div className={`notice notice-${kind}`} role={kind === "err" ? "alert" : "status"}><I size={20} aria-hidden="true" /><div>{title && <p><strong>{title}</strong></p>}{children}</div></div>);
}
export function PageHead({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (<div className="row between" style={{ alignItems: "flex-start", marginBottom: 20 }}><div className="grow"><h1>{title}</h1>{subtitle && <p className="mute" style={{ margin: 0, maxWidth: "62ch" }}>{subtitle}</p>}</div>{actions && <div className="row">{actions}</div>}</div>);
}
export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (<div className="empty">{icon}<h2>{title}</h2>{children && <p className="mute">{children}</p>}{action && <div className="row" style={{ justifyContent: "center" }}>{action}</div>}</div>);
}
/** Flash messages from ?error= / ?notice= (set by server actions). */
export function Flash({ error, notice }: { error?: string; notice?: string }) {
  return (<>{error && <Notice kind="err">{error}</Notice>}{notice && <Notice kind="ok">{notice}</Notice>}</>);
}
