/** TripSplit mark: a route line between two stops. Decorative; the text next to it names the product. */
export default function Brand({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="7" fill="#0d5b63" />
      <path d="M8 22c3-8 6 1 9-7 1.6-4.2 4-4.6 7-3" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="0.1 4.2" />
      <circle cx="9" cy="22.5" r="3" fill="#fff" /><circle cx="24" cy="11.5" r="3" fill="#e9895f" />
    </svg>
  );
}
