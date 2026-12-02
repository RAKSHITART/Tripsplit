"use client";
import { useEffect, useRef, useState } from "react";
import { Copy, Share2, Check } from "lucide-react";
/** Copy / share the invitation. Works without clipboard or share support (select the text and copy by hand). */
export default function InvitePanel({ link, code, tripName, expires }: { link: string; code: string; tripName: string; expires?: string }) {
  const [done, setDone] = useState(""); const [canShare, setCanShare] = useState(false); const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"); }, []);
  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); } catch { const el = input.current; if (el) { el.focus(); el.select(); try { document.execCommand("copy"); } catch { /* user can copy by hand */ } } }
    setDone(what); setTimeout(() => setDone(""), 2500);
  }
  async function share() { try { await navigator.share({ title: `Join ${tripName} on TripSplit`, text: `Join our trip "${tripName}" on TripSplit:`, url: link }); } catch { /* cancelled */ } }
  return (<div>
    <label htmlFor="invite-link" style={{ marginTop: 0 }}>Invitation link</label>
    <div className="invite-box"><input id="invite-link" ref={input} readOnly value={link} onFocus={e => e.currentTarget.select()} />
      <button type="button" className="btn" onClick={() => copy(link, "link")}>{done === "link" ? <><Check size={18} aria-hidden="true" />Copied</> : <><Copy size={18} aria-hidden="true" />Copy link</>}</button>
      {canShare && <button type="button" className="btn btn-secondary" onClick={share}><Share2 size={18} aria-hidden="true" />Share</button>}</div>
    <p className="hint">Send this link to your friends. They sign in or create an account, then ask to join. You approve each person.</p>
    <p style={{ margin: "10px 0 0" }}>Or share the code: <code>{code}</code> <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(code, "code")} aria-label="Copy invitation code">{done === "code" ? "Copied" : "Copy code"}</button></p>
    {expires && <p className="hint">{expires}</p>}
    <p className="sr-only" role="status" aria-live="polite" style={{ position: "absolute", left: -9999 }}>{done ? `${done === "link" ? "Link" : "Code"} copied to the clipboard` : ""}</p></div>);
}
