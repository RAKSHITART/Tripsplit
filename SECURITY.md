# 🔐 Security

## Your data
- **Private expenses** are visible only to their owner, not even to the trip admin.
- **Trip data** is visible only to approved members.
- These rules are enforced by the database (Row Level Security).

## Accounts
- Optional two-step sign-in with an authenticator app.
- Repeated sign-in attempts are limited.
- Changing your password signs out your other sessions.

## Money
- Amounts are stored as whole paise, so there are no rounding errors from decimals.
- A payment counts only after it is confirmed.
- TripSplit never moves money.

## App protection
- The app never uses the Supabase `service_role` key. Only the optional demo data script does.
- A Content-Security-Policy limits which scripts can run.
- Uploaded images are checked, and location data is removed from JPEG photos.

## Known limits
- App rate limits do not cover direct calls to Supabase.
- Repeated wrong passwords can lock an account out for 15 minutes.
- PNG and WebP images keep their metadata.
- Amounts assume two decimal places.

## Reporting a problem
Please contact me privately through my GitHub profile instead of opening a public issue.
