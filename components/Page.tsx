import type { ReactNode } from "react";
/** Standard page container. `narrow` suits forms. */
export default function Page({ children, narrow, className = "" }: { children: ReactNode; narrow?: boolean; className?: string }) {
  return <div className={`container page ${narrow ? "narrow" : ""} ${className}`} style={{ paddingTop: 24 }}>{children}</div>;
}
