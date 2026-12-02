"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Receipt, Scale, HandCoins, Users, Settings, Lock, Inbox } from "lucide-react";
export default function TripNav({ id, isAdmin, pending }: { id: string; isAdmin: boolean; pending: number }) {
  const path = usePathname(); const base = `/trips/${id}`;
  const tab = (href: string, label: string, Icon: typeof Receipt, active: boolean, extra = "", badge = 0) => (
    <Link key={href} href={href} className={extra} aria-current={active ? "page" : undefined}><Icon size={18} aria-hidden="true" />{label}{badge > 0 && <span className="badge-dot" aria-label={`${badge} waiting`}>{badge}</span>}</Link>);
  return (<nav className="tabs" aria-label="Trip sections">
    {tab(base, "Overview", LayoutDashboard, path === base)}
    {tab(`${base}/expenses`, "Expenses", Receipt, path.startsWith(`${base}/expenses`))}
    {tab(`${base}/balances`, "Balances", Scale, path.startsWith(`${base}/balances`) || path.startsWith(`${base}/pay`))}
    {tab(`${base}/settlements`, "Settlements", HandCoins, path.startsWith(`${base}/settlements`))}
    {tab(`${base}/members`, "Members", Users, path.startsWith(`${base}/members`), "", isAdmin ? pending : 0)}
    {isAdmin && tab(`${base}/settings`, "Trip settings", Settings, path.startsWith(`${base}/settings`))}
    <span className="sep" aria-hidden="true" />
    {tab(`${base}/inbox`, "My inbox", Inbox, path.startsWith(`${base}/inbox`) || path.startsWith(`${base}/review`))}
    {tab(`${base}/private`, "My private expenses", Lock, path.startsWith(`${base}/private`), "private")}</nav>);
}
