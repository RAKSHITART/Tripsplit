import type { Metadata } from "next";
import Link from "next/link";
import Legal from "@/components/Legal";
export const metadata: Metadata = { title: "Privacy policy", description: "What TripSplit stores, who can see it, and how your private expenses stay private.", alternates: { canonical: "/privacy" } };
export default function Privacy() {
  return (<Legal title="Privacy policy" updated="1 November 2026">
    <p>TripSplit helps friends keep track of shared trip expenses. This page explains what the app stores, who can see it, and what choices you have.</p>
    <h2>What we store</h2>
    <ul><li><strong>Account:</strong> your email address, a password (stored only as a secure hash by the sign-in service) and the display name you choose.</li>
      <li><strong>Optional:</strong> your UPI ID, if you add one in Settings.</li>
      <li><strong>Trips:</strong> trip names, destinations, dates, members and invitations.</li>
      <li><strong>Expenses:</strong> shared expenses (who paid, who shared the cost, amounts, notes), your private expenses, inbox drafts, payment records between members, reminders, and receipt photos you upload.</li></ul>
    <h2>Who can see what</h2>
    <ul><li><strong>Private expenses and their receipts:</strong> only you. Not other members and not the trip admin. They are never used in balances.</li>
      <li><strong>Inbox drafts and review status:</strong> only you.</li>
      <li><strong>Shared expenses, balances, payments and shared receipts:</strong> approved members of that trip. People who asked to join but are not approved cannot see them.</li>
      <li><strong>Your display name:</strong> members of your trips, and the trip admin when you ask to join.</li>
      <li><strong>Your UPI ID:</strong> shown to another member only while they owe you money, so they can pay you. It never appears in lists or exports.</li>
      <li><strong>Your email address:</strong> not shown to other users.</li></ul>
    <h2>Cookies and tracking</h2>
    <p>TripSplit uses only the cookies needed to keep you signed in. We do not use advertising cookies, analytics or tracking tools, so there is no cookie consent banner. If the site operator later adds analytics, they must ask for your consent first and must never send expense descriptions, amounts or other personal data to an analytics service.</p>
    <h2>Where your data lives</h2>
    <p>Data is stored with Supabase (database, sign-in and file storage) in the region the site operator chose. Access is controlled by database rules so that people can only read what they are allowed to read. Connections use HTTPS.</p>
    <h2>Automatic receipt reading (optional)</h2>
    <p>If the site operator turned on receipt reading, the photo you choose to scan is sent to the reading service to extract the shop, date, amount and currency. This only happens when you use “Add from a receipt photo”. You always check the result before anything is saved.</p>
    <h2>Keeping and deleting data</h2>
    <p>You can delete your own expenses, drafts and receipts at any time. Shared expenses you delete are hidden from balances but kept in the trip’s history so settlements stay accurate. To delete your whole account and personal data, contact the site operator (see <Link href="/contact">Contact</Link>). Account deletion is currently handled by the operator on request.</p>
    <h2>Children</h2><p>TripSplit is not intended for children under 13.</p>
    <h2>Changes and questions</h2><p>We will update this page when the app changes and change the date above. Questions: see <Link href="/contact">Contact</Link>.</p>
  </Legal>);
}
