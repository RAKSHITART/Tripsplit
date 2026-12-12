import Link from "next/link";
import type { ReactNode } from "react";
import Brand from "./Brand";
export default function AuthShell({ title, intro, children, footer }: { title: string; intro?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (<div className="container narrow" style={{ paddingTop: 40, maxWidth: 480 }}>
    <Link href="/" className="brand" style={{ marginBottom: 20 }}><Brand />TripSplit</Link>
    <div className="card pad"><h1 style={{ fontSize: "1.7rem" }}>{title}</h1>{intro && <p className="mute">{intro}</p>}{children}</div>
    {footer && <p className="mute" style={{ textAlign: "center", marginTop: 18 }}>{footer}</p>}</div>);
}
