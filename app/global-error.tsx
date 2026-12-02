"use client";
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (<html lang="en"><body style={{ fontFamily: "system-ui, sans-serif", padding: 24, maxWidth: 560, margin: "40px auto" }}><h1>TripSplit hit a problem</h1><p>Please try again. If it continues, contact the site owner.</p><button onClick={() => reset()} style={{ padding: "10px 16px", fontSize: 16 }}>Try again</button></body></html>);
}
