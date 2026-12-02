import { ImageResponse } from "next/og";
export const alt = "TripSplit: plan the trip together, split the expenses fairly"; export const size = { width: 1200, height: 630 }; export const contentType = "image/png";
export default function Og() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", background: "#f6f1e8", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, color: "#1f2a2e" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 36 }}><div style={{ width: 64, height: 64, borderRadius: 14, background: "#0d5b63", display: "flex" }} /><div style={{ fontSize: 44, fontWeight: 700, color: "#0d5b63" }}>TripSplit</div></div>
      <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.1, maxWidth: 980 }}>Plan the trip together. Split the expenses fairly.</div>
      <div style={{ fontSize: 32, color: "#4f5d63", marginTop: 32, maxWidth: 900 }}>Group spending, private personal expenses, and a clear view of who owes whom.</div></div>, size);
}
