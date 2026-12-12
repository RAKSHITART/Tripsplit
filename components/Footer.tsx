import Link from "next/link";
import Brand from "./Brand";
export default function Footer() {
  return (<footer className="footer"><div className="container"><div><Link href="/" className="brand" style={{ fontSize: "1.1rem" }}><Brand size={24} />TripSplit</Link><p className="mute small" style={{ margin: "8px 0 0", maxWidth: "40ch" }}>Group trip expenses, split fairly. Personal spending stays private.</p></div>
    <nav aria-label="Footer"><Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms and conditions</Link><Link href="/contact">Contact</Link><Link href="/login">Sign in</Link></nav></div></footer>);
}
