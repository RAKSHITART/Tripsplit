# Publishing TripSplit (example: Vercel)
You need: a GitHub account, a Vercel account (free tier is fine), and your Supabase project from `SETUP-WINDOWS.md` with all migrations applied and `verify.sql` passing.

1. **Put the code on GitHub.** Upload the project folder to a **private** repository. Do **not** upload `.env.local` or `node_modules` (the included `.gitignore` already excludes them).
2. **Import into Vercel:** Vercel > Add New > Project > pick the repository. Framework: Next.js (auto-detected).
3. **Environment variables** (Vercel > Settings > Environment Variables): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, **`NEXT_PUBLIC_APP_URL`** = your final address (for example `https://trips.example.com`), optionally `NEXT_PUBLIC_CONTACT_EMAIL`, `APP_TIMEZONE`, `OCR_*`. Never add the service_role key.
4. **Deploy.** Then open the address Vercel gives you.
5. **Tell Supabase the real address:** Authentication > URL Configuration: set **Site URL** to your address and add `https://YOUR-ADDRESS/auth/callback` to **Redirect URLs**. Without this, email links will not work.
6. **Turn "Confirm email" on** (Authentication > Sign In / Providers > Email) and consider your own email provider (Authentication > Emails > SMTP) because the free built-in sender is very limited.
7. **HTTPS:** Vercel serves HTTPS automatically. The app also redirects plain http to https and sends HSTS and other security headers in production. Auth cookies are `HttpOnly`, `Secure` and `SameSite=Lax`.
8. **Fill in the legal pages:** set `NEXT_PUBLIC_CONTACT_EMAIL`, read `/privacy` and `/terms`, add your legal details (governing law, operator name) and have a professional review them. The text is a starting point, not legal advice.
9. **Check it:** work through `HOSTED_TEST_CHECKLIST.md` against the live address, on a phone and on a computer.

Other hosts: any Node.js 20+ host works: `npm ci && npm run build && npm start`, with the same environment variables, behind HTTPS. Set `NEXT_PUBLIC_APP_URL`.

## Analytics and cookies
The app uses **no analytics, no advertising and no tracking**, and sets only the sign-in cookies it needs, so no cookie-consent banner is required. If you add analytics later, ask for consent before loading it and never send expense titles, amounts, notes, names or emails to it.
