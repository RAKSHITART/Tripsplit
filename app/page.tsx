import type { Metadata } from "next";
import Link from "next/link";
import { Users, Lock, Scale, HandCoins, Receipt, Share2, ArrowRight } from "lucide-react";
import Illustration from "@/components/Illustration";
export const metadata: Metadata = {
  title: { absolute: "TripSplit: plan the trip together, split the expenses fairly" },
  description: "Keep track of group spending, manage personal expenses privately, and see exactly who owes whom. Spend less time calculating and more time enjoying your trip.",
  alternates: { canonical: "/" },
};
export default function Landing() {
  return (<>
    <section className="hero"><div className="container">
      <div><h1>Plan the trip together. Split the expenses fairly.</h1>
        <p className="lead">Keep track of group spending, manage personal expenses privately, and see exactly who owes whom. Spend less time calculating and more time enjoying your trip.</p>
        <div className="row" style={{ marginTop: 24 }}><Link href="/signup?next=%2Ftrips%2Fnew" className="btn" style={{ minHeight: 52, padding: "12px 24px", fontSize: "1.05rem" }}>Create Your Trip<ArrowRight size={18} aria-hidden="true" /></Link>
          <Link href="/login?next=%2Fjoin" className="btn btn-secondary" style={{ minHeight: 52, padding: "12px 24px" }}>Join a Trip</Link></div>
        <p className="hint" style={{ marginTop: 14 }}>Free to use. You need an account so each person sees only what they should.</p></div>
      <div style={{ position: "relative" }}><Illustration />
        <figure className="card pad" style={{ position: "absolute", left: "6%", right: "6%", top: "14%", margin: 0 }} aria-label="Example of the Balances screen">
          <figcaption className="row between small" style={{ marginBottom: 8 }}><strong>Balances</strong><span className="badge">Example, not real data</span></figcaption>
          <ul className="list" style={{ fontSize: ".95rem" }}>
            <li className="row between"><span>Meera pays Asha</span><strong className="tnum">₹2,650.00</strong></li>
            <li className="row between"><span>Ravi pays Asha</span><strong className="tnum">₹550.00</strong></li></ul>
          <p className="small mute" style={{ margin: "8px 0 0" }}>Suggested transfers settle everyone with the fewest payments.</p></figure></div></div></section>

    <section className="band" aria-labelledby="how"><div className="container"><h2 id="how">How it works</h2>
      <ol className="steps">
        <li><h3>Create a trip and invite friends</h3><p className="mute" style={{ margin: 0 }}>Name the trip, then share one invitation link. People ask to join and you approve each one.</p></li>
        <li><h3>Add expenses as you go</h3><p className="mute" style={{ margin: 0 }}>Record who paid and who shared the cost. Split equally, by exact amounts, percentages or shares. Snap a receipt if you like.</p></li>
        <li><h3>See who owes whom</h3><p className="mute" style={{ margin: 0 }}>TripSplit works out the balances and suggests the fewest transfers. Pay by UPI or any way you like, then confirm it.</p></li></ol></div></section>

    <section className="band soft" aria-labelledby="sp"><div className="container"><h2 id="sp">Shared and private, kept apart</h2>
      <div className="grid-2">
        <div className="card pad"><Users size={26} aria-hidden="true" style={{ color: "var(--brand)" }} /><h3>Shared expenses</h3><p className="mute" style={{ margin: 0 }}>Dinners, hotels and taxis the group splits. Every approved member can see them, and they decide the balances.</p></div>
        <div className="card pad"><Lock size={26} aria-hidden="true" style={{ color: "var(--accent)" }} /><h3>Private expenses</h3><p className="mute" style={{ margin: 0 }}>Your own spending on the trip. Only you can see it, not other members and not the trip admin. It never affects anyone’s balance.</p></div></div></div></section>

    <section className="band" aria-labelledby="bs"><div className="container"><h2 id="bs">Clear balances and honest settlements</h2>
      <div className="grid-3">
        <div><Scale size={24} aria-hidden="true" style={{ color: "var(--brand)" }} /><h3>Exact money</h3><p className="mute">Amounts are calculated in whole paise or cents, so the numbers always add up.</p></div>
        <div><HandCoins size={24} aria-hidden="true" style={{ color: "var(--brand)" }} /><h3>You confirm payments</h3><p className="mute">TripSplit never moves money. Opening a UPI app does not mark anything as paid. The person who receives the money confirms it.</p></div>
        <div><Receipt size={24} aria-hidden="true" style={{ color: "var(--brand)" }} /><h3>Receipts and a forgotten-expense inbox</h3><p className="mute">Keep receipts with the expense, and jot down things to add later so nothing is missed.</p></div></div></div></section>

    <section className="band soft"><div className="container row between" style={{ alignItems: "center" }}>
      <div><h2 style={{ marginBottom: 4 }}>Ready for your next trip?</h2><p className="mute" style={{ margin: 0 }}>Create the trip first. Invite people when you are ready.</p></div>
      <Link href="/signup?next=%2Ftrips%2Fnew" className="btn" style={{ minHeight: 52, padding: "12px 24px" }}><Share2 size={18} aria-hidden="true" />Create Your Trip</Link></div></section></>);
}
