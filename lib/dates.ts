/** Today's date (YYYY-MM-DD) in the app's time zone. Set APP_TIMEZONE (default Asia/Kolkata) so "today" is right for the travellers, not the server. */
export const todayIn = (tz = process.env.APP_TIMEZONE || "Asia/Kolkata") => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
