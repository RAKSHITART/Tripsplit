# Test checklist for YOUR hosted Supabase project
These checks have **not** been run by the author against a hosted project. Do them once after setup and note PASS or FAIL. You need two accounts (use two browsers, or one normal and one private window). Use fictional data only.

**A. Database**
1. [ ] Ran migrations 0001 to 0007 in order. 2. [ ] `supabase/verify.sql` first row says ALL CHECKS PASSED.
**B. Accounts**
3. [ ] Create account A. (If Confirm email is on: the email arrives, the link signs you in at the Home page.) 4. [ ] Sign out, sign in again. 5. [ ] "Forgot your password?" email arrives and lets you set a new password. 6. [ ] A wrong password shows a clear message.
**C. Trip and invitation**
7. [ ] **Create Your Trip** with a name, dates and description. You land on the trip with "Your trip is ready" and an **Invitation link** that starts with your site address (not localhost, unless you are testing locally).
8. [ ] **Copy link** works. **Share** appears on a phone. 9. [ ] Open the link in another browser while signed out: you are asked to sign in or create an account, and afterwards you return to the invitation showing the trip name.
10. [ ] **Ask to join this trip.** As admin, Members shows the request with a display name only. **Approve**. The new member sees the trip.
11. [ ] **Create a new link**: the old link says it was not recognised. **Turn invitations off**: the link says it was turned off.
**D. Money**
12. [ ] Add a shared expense; the **Split preview** matches the saved shares. Try equal, exact, percentage and shares; untick someone. 13. [ ] Add the same expense again: a duplicate warning appears. 14. [ ] Attach a receipt photo; other members can open it.
15. [ ] **Balances** match your hand calculation. 16. [ ] The person who owes opens **Pay**: with a UPI ID the **Pay with UPI** link shows the right amount (on a phone with a UPI app it opens the app). Opening it records nothing.
17. [ ] **I have paid** makes a *pending* payment. The other person confirms in **Settlements**; balances change only then.
**E. Privacy (most important)**
18. [ ] Member B adds a private expense with a receipt. As admin A: it is not in My private expenses, not in totals, not in CSV downloads, and the receipt address returns "not found".
19. [ ] Shared totals and balances do not change when private expenses are added.
**F. Other**
20. [ ] Expense inbox: add a note, convert it to shared. 21. [ ] End-of-day review opens and shows today's expenses. 22. [ ] Reminders list shows waiting items; dismiss and mark-read work. 23. [ ] Both CSV downloads open in Excel and contain only what they should.
**G. Phone and desktop**
24. [ ] On a phone: bottom menu works, tables scroll sideways inside their box, buttons are easy to tap, no text is cut off. 25. [ ] On a computer: top menu and trip tabs work; active page is highlighted.
**H. Website basics**
26. [ ] `/privacy`, `/terms`, `/contact` open. 27. [ ] `/robots.txt` and `/sitemap.xml` open. 28. [ ] An unknown address shows the friendly "We could not find that page". 29. [ ] The browser tab shows the TripSplit icon.
**I. Two-step sign-in (automated tests use a stand-in, so check this on real Supabase)**
30. [ ] Settings > Set up two-step sign-in: the QR code scans and the 6-digit code turns it on. 31. [ ] Sign out and in again: you are asked for the code, a wrong code is refused, and `/dashboard` cannot be opened before entering it.
32. [ ] "Forgot your password?" for that account asks for the code before the new password. 33. [ ] Turn it off; the next sign-in asks for the password only. (Lost phone: delete the user's factor in the Supabase dashboard.)
**J. Security**
37. [ ] With an MFA account, a token from password sign-in only (no code) is refused by `/rest/v1/trips`.
34. [ ] Migration `0008` applied and `verify.sql` passes. 35. [ ] The browser console shows no Content-Security-Policy errors on any page. 36. [ ] Changing the password signs out your other device.
