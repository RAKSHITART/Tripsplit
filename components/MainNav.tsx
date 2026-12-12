"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Map, Inbox, Bell, UserRound } from "lucide-react";
const ITEMS = [
  { href: "/dashboard", label: "Home", Icon: Home, match: (p: string) => p === "/dashboard" },
  { href: "/trips", label: "My trips", Icon: Map, match: (p: string) => p.startsWith("/trips") || p === "/join" },
  { href: "/inbox", label: "Inbox", Icon: Inbox, match: (p: string) => p.startsWith("/inbox") },
  { href: "/reminders", label: "Reminders", Icon: Bell, match: (p: string) => p.startsWith("/reminders") },
  { href: "/settings", label: "Profile", Icon: UserRound, match: (p: string) => p.startsWith("/settings") },
];
export function DesktopNav({ unread }: { unread: number }) {
  const path = usePathname();
  return (<nav className="nav-main" aria-label="Main">{ITEMS.map(({ href, label, Icon, match }) => (
    <Link key={href} href={href} className="nav-link" aria-current={match(path) ? "page" : undefined}><Icon size={18} aria-hidden="true" />{label}{href === "/reminders" && unread > 0 && <span className="badge-dot" aria-label={`${unread} unread`}>{unread}</span>}</Link>))}</nav>);
}
export function MobileNav({ unread }: { unread: number }) {
  const path = usePathname();
  return (<nav className="bottom-nav" aria-label="Main (mobile)">{ITEMS.map(({ href, label, Icon, match }) => (
    <Link key={href} href={href} aria-current={match(path) ? "page" : undefined}><Icon size={22} aria-hidden="true" />{label}{href === "/reminders" && unread > 0 && <span className="badge-dot" aria-label={`${unread} unread`}>{unread}</span>}</Link>))}</nav>);
}
