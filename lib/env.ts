export function publicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase is not configured. Copy .env.example to .env.local and fill in your project URL and anon key.");
  return { url, key }; // The service-role key is deliberately never read anywhere in this app.
}
