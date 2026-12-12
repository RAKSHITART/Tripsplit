"use client";
import { useState } from "react";
export default function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (<><button type="button" className="secondary" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2500); } catch { window.prompt("Copy this:", text); }
  }}>{done ? "Copied ✓" : label}</button><span role="status" className="mute" style={{ marginLeft: 6 }}>{done ? "Copied to clipboard" : ""}</span></>);
}
