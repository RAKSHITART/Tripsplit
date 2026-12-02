import type { Metadata } from "next";
import Link from "next/link";
import Legal from "@/components/Legal";
export const metadata: Metadata = { title: "Terms and conditions", description: "The rules for using TripSplit.", alternates: { canonical: "/terms" } };
export default function Terms() {
  return (<Legal title="Terms and conditions" updated="1 November 2026">
    <p>By creating an account or using TripSplit you agree to these terms.</p>
    <h2>What TripSplit is</h2>
    <p>TripSplit is a tool for recording shared expenses, calculating who owes whom, and keeping track of payments between friends. <strong>It does not process, hold or transfer money</strong>, it is not a bank or payment provider, and it never asks for your UPI PIN or bank login. A “Pay with UPI” link only opens your own payment app with details filled in. Opening it does not mean a payment happened.</p>
    <h2>Payments are confirmed by people</h2>
    <p>A payment counts only after the person who received it confirms it in the app. Always check your own bank or UPI records. You are responsible for the accuracy of what you enter and for any payments you make.</p>
    <h2>Your account</h2><p>Keep your password safe and give correct information. You are responsible for activity under your account. Trip admins decide who may join their trips.</p>
    <h2>Your content</h2><p>You own what you enter. You allow the app to store and show it to the people described in the <Link href="/privacy">Privacy policy</Link>. Do not upload anything unlawful, harmful, or that belongs to someone else, and only upload receipts you are allowed to share with the trip.</p>
    <h2>Acceptable use</h2><p>Do not try to access other people’s data, disrupt the service, or use bots or scripts to send many requests. Accounts that do so may be suspended.</p>
    <h2>Accuracy and availability</h2><p>Calculations are provided in good faith using exact whole-number amounts, but the service is provided “as is” without warranties. It may be unavailable from time to time. Keep your own records of important expenses.</p>
    <h2>Liability</h2><p>To the extent the law allows, the site operator is not liable for losses arising from use of the app, including disagreements between trip members or payments made on the basis of the app’s suggestions.</p>
    <h2>Changes and ending use</h2><p>These terms may change; continuing to use the app means you accept the updated terms. You can stop using TripSplit at any time. Contact the site operator to close your account.</p>
    <h2>Governing law and contact</h2><p>The governing law and the operator’s legal details should be added by the person running this site. See <Link href="/contact">Contact</Link>.</p>
  </Legal>);
}
