/** Original line art: contour lines and a dashed route between two stops. Decorative only. */
export default function Illustration({ className }: { className?: string }) {
  return (<svg className={className} viewBox="0 0 520 380" fill="none" aria-hidden="true" focusable="false" style={{ width: "100%", height: "auto" }}>
    <g stroke="var(--brand)" strokeOpacity=".22" strokeWidth="1.6">
      <path d="M-10 300C70 240 130 330 230 270S400 130 540 190" /><path d="M-10 322C80 264 140 352 240 292S410 152 540 212" /><path d="M-10 278C60 218 120 308 220 248S390 108 540 168" />
      <path d="M-10 256C50 196 110 286 210 226S380 86 540 146" /><path d="M-10 234C40 174 100 264 200 204S370 64 540 124" />
      <ellipse cx="380" cy="120" rx="96" ry="52" /><ellipse cx="380" cy="120" rx="68" ry="36" /><ellipse cx="380" cy="120" rx="40" ry="20" /></g>
    <path d="M92 300C140 240 190 288 250 232S330 150 392 124" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 9" />
    <circle cx="92" cy="300" r="9" fill="var(--brand)" /><circle cx="92" cy="300" r="15" stroke="var(--brand)" strokeOpacity=".35" />
    <circle cx="392" cy="124" r="9" fill="var(--accent)" /><circle cx="392" cy="124" r="15" stroke="var(--accent)" strokeOpacity=".4" /></svg>);
}
