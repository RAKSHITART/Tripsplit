import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { LogOut, Plus } from "lucide-react";
import "./globals.css";
import Brand from "@/components/Brand";
import Footer from "@/components/Footer";
import { DesktopNav, MobileNav } from "@/components/MainNav";
import { requireUser } from "@/lib/supabase/server";
import { signOut } from "./auth-actions";
const site = (() => { try { return new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"); } catch { return new URL("http://localhost:3000"); } })();
export const metadata: Metadata = {
  metadataBase: site,
  title: { default: "TripSplit: plan the trip together, split the expenses fairly", template: "%s | TripSplit" },
  description: "Keep track of group spending, manage personal expenses privately, and see exactly who owes whom. Spend less time calculating and more time enjoying your trip.",
  applicationName: "TripSplit", openGraph: { type: "website", siteName: "TripSplit", title: "TripSplit: plan the trip together, split the expenses fairly", description: "Group trip expenses, split fairly. Personal spending stays private." },
  twitter: { card: "summary_large_image" }, robots: { index: true, follow: true },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f6f1e8" }, { media: "(prefers-color-scheme: dark)", color: "#11181a" }] };
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { sb, user } = await requireUser();
  let unread = 0;
  if (user) { try { const { data } = await sb.rpc("refresh_all_reminders"); unread = typeof data === "number" ? data : 0; } catch { /* reminders are a convenience; never break a page */ } }
  return (
    <html lang="en"><body>
      <a href="#main" className="skip">Skip to content</a>
      <header className="topbar"><div className="container">
        <Link href={user ? "/dashboard" : "/"} className="brand" aria-label="TripSplit home"><Brand />TripSplit</Link>
        {user ? <><DesktopNav unread={unread} /><div className="row" style={{ marginLeft: "auto", gap: 8 }}>
          <Link href="/trips/new" className="btn btn-sm"><Plus size={16} aria-hidden="true" />New trip</Link>
          <form action={signOut} className="nav-main" style={{ display: undefined }}><button className="btn btn-secondary btn-sm" aria-label="Sign out"><LogOut size={16} aria-hidden="true" /><span>Sign out</span></button></form></div></>
        : <div className="row" style={{ marginLeft: "auto", gap: 8 }}><Link href="/login" className="nav-link" style={{ display: "inline-flex" }}>Sign in</Link><Link href="/signup" className="btn btn-sm">Create account</Link></div>}
      </div></header>
      <main id="main" className="main" style={{ paddingTop: 0 }}>{children}</main>
      <Footer />
      {user && <MobileNav unread={unread} />}
    </body></html>
  );
}
