import type { Metadata } from "next";
import Link from "next/link";
import AuthShell from "@/components/AuthShell";
import { ForgotForm } from "@/components/AuthForms";
import { forgotPassword } from "../auth-actions";
export const metadata: Metadata = { title: "Reset your password", robots: { index: false } };
export default function Forgot() {
  return (<AuthShell title="Reset your password" intro="Enter your email and we will send you a link to choose a new password." footer={<Link href="/login">Back to sign in</Link>}><ForgotForm action={forgotPassword} /></AuthShell>);
}
