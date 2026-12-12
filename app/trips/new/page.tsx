import type { Metadata } from "next";
import Link from "next/link";
import Page from "@/components/Page";
import TripForm from "@/components/TripForm";
import { PageHead } from "@/components/ui";
import { createTrip } from "../../actions";
export const metadata: Metadata = { title: "Create a trip", robots: { index: false } };
export default function NewTrip() {
  return (<Page narrow><p><Link href="/trips">← My trips</Link></p>
    <PageHead title="Create a trip" subtitle="You become the trip admin. After this you get an invitation link to share with your friends." />
    <div className="card pad"><TripForm action={createTrip} submitLabel="Create trip" initial={{ name: "", destination: "", start: "", end: "", currency: "INR", description: "" }} /></div></Page>);
}
