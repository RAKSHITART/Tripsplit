import Link from "next/link";
import { Compass } from "lucide-react";
import Page from "@/components/Page";
import { EmptyState } from "@/components/ui";
export default function NotFound() {
  return (<Page narrow><div className="card"><EmptyState icon={<Compass size={44} aria-hidden="true" />} title="We could not find that page" action={<><Link href="/dashboard" className="btn">Go to Home</Link><Link href="/trips" className="btn btn-secondary">My trips</Link></>}>The link may be wrong, or the trip may be one you are not a member of. If a friend sent you an invitation, open it from the beginning.</EmptyState></div></Page>);
}
