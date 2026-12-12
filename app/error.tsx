"use client";
import Link from "next/link";
import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("TripSplit page error", error.digest ?? ""); }, [error]);   // never log the message: it could contain expense data
  return (<div className="container narrow page" style={{ paddingTop: 40 }}><div className="card empty"><TriangleAlert size={44} aria-hidden="true" style={{ color: "var(--warn)" }} /><h1 style={{ fontSize: "1.5rem" }}>Something went wrong</h1>
    <p className="mute">That page could not be loaded. Your data is safe. Try again, and if it keeps happening, check that the database migrations were applied (see the setup guide).{error.digest ? ` Reference: ${error.digest}` : ""}</p>
    <div className="row" style={{ justifyContent: "center" }}><button className="btn" onClick={() => reset()}>Try again</button><Link href="/dashboard" className="btn btn-secondary">Go to Home</Link></div></div></div>);
}
