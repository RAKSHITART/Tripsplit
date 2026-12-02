import type { Metadata } from "next";
import Page from "@/components/Page";
export const metadata: Metadata = { title: "Contact", description: "How to reach the people who run this TripSplit site.", alternates: { canonical: "/contact" } };
export default function Contact() {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim();
  return (<Page narrow><div className="prose"><h1>Contact</h1>
    {email ? <><p>Questions about your account, your data or this site? Email <a href={`mailto:${email}`}>{email}</a>.</p><p className="mute">To delete your account, say so in your message from the email address you signed up with.</p></>
      : <p>The person who runs this TripSplit site has not published a contact address yet. If you are the site owner, set <code>NEXT_PUBLIC_CONTACT_EMAIL</code> in your environment settings and redeploy.</p>}</div></Page>);
}
