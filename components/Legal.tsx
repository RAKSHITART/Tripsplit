import type { ReactNode } from "react";
import Page from "./Page";
export default function Legal({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (<Page narrow><article className="prose"><h1>{title}</h1><p className="mute">Last updated {updated}</p>
    <p className="notice notice-info" role="note">This text describes how this version of TripSplit works. The person or organisation running the site should read it, fill in their details, and have it checked by a legal professional. It is not legal advice.</p>{children}</article></Page>);
}
