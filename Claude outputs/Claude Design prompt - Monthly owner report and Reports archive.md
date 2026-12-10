Attach before sending: mrg-hub_5.html (the admin design), mrg-month-end.html (Month end, already designed), a screenshot of the current owner statement (print/PDF), and a screenshot of a client's page in admin.

---

Design two things for Mandel Realty Group (MRG), a short-term rental management company in Ontario:

A. The monthly owner report: the PDF every client gets each month, whatever their plan.
B. Where reports live in the MRG admin, so Ryan and Shane can find any report in seconds.

Admin screens (B) keep the exact look of mrg-hub_5.html: light theme, white cards on #ffffff / #f2f2ef, near-black primary buttons (#18181b), Plus Jakarta Sans, hairline borders, the green/amber/red status tints already in the file. Gold #c4a35a only where the file already uses it. No new colours or fonts. Row/list layouts, no kanban. Desktop (1440) and phone (390) for every state.

The report itself (A) is client-facing: calm, premium, scannable in 60 seconds. Letter size (8.5×11) pages for the PDF, plus a phone view of the same content. MRG logo, Plus Jakarta Sans, light background. Show placeholder data only, clearly fake (e.g. "Jordan Example", "Sample Condo 1804").

Rules that must show in the design:
- Nothing is sent automatically. Every report and invoice goes out only after Ryan or Shane confirms. The admin screens must make "approved but not sent" and "sent" obvious.
- Every client gets a report every month, even when nothing is owed.

---

A. The monthly owner report (PDF)

One report per client per month. If a client has several properties, one report covers all of them, with a section per property.

Page 1: Summary
- MRG logo, "Monthly report", owner name, month, properties covered, prepared date.
- Big number: what the owner earned this month (net to owner), with change vs last month and vs the same month last year.
- Booking revenue, nights booked, occupancy %, average nightly rate, number of stays.
- A small 12-month bar chart of revenue.
- "What you owe / what we owe you" box. The content changes by plan:
  - Invoice clients: "Invoice #1042 · $612.40 · due Dec 15" (the invoice is attached separately by QuickBooks).
  - Auto-deduction (co-host payout): "MRG's fees were already taken from your Airbnb payouts. Nothing is owed." Or "Balance owed $84.00 · invoice attached" when the payout didn't cover the fees. Or "Credit $40.00 carried to next month".
  - Managed Essentials: "Essentials · $349 + HST · invoice attached". No revenue-share lines.
  - Growth plans (Aligned Growth, Confidence Partner): a benchmark bar ("88% of your $3,500 benchmark") and the base fee and growth fee shown separately.

Page 2: The money, line by line
- A clear breakdown (not a spreadsheet): booking revenue → Airbnb/Booking fees → revenue MRG's fee is based on → MRG fee(s) → cleaning → HST → expenses charged to the owner → net to owner.
- HST shown clearly: either built into the co-host payout, or billed on the invoice.
- Cleaning: "Guest cleaning fees collected", and when the guest wasn't charged one, "Cleaning not charged to guest · MRG covered $X" (never billed to the owner).

Page 3: Every stay
- One row per stay: dates, nights, channel (Airbnb / Booking / Direct), confirmation code, accommodation, cleaning fee, platform fee, payout, MRG fee on that stay.
- Totals that match page 2.
- Phone: each stay becomes a card.

Page 4: Expenses
- Every expense charged to the owner this month: date, category (Supplies, Maintenance, Repairs, Other), what it was, amount, and a receipt thumbnail.
- Total that matches the expenses line on page 2.
- "No expenses this month" when there are none (the page still shows, so the owner knows it was checked).

Page 5: Guest reviews and feedback
- Average rating this month and number of reviews, with last month's average next to it.
- Every review left this month, as written by the guest: stars, guest first name only, stay dates, channel, and the review text. Long reviews can be shortened with "…" but never reworded.
- "What guests loved": 2–3 short points, each pointing back to the review(s) it came from.
- "What guests flagged, and the fix": one row per issue: the issue ("Weak water pressure in the shower"), which reviews mentioned it (e.g. "2 reviews · Nov 4, Nov 19"), the fix ("Replace shower head · booked Dec 3"), and a status chip (Planned, Done, Owner to approve).
- "No reviews this month" state.

Page 6: How your unit compares (every month)
- A short comparison against similar units nearby (same area, similar bedrooms), from AirROI market data:
  - Occupancy: "Your unit 82% · Area 64%".
  - Average nightly rate: "Your unit $214 · Area $188".
  - Revenue this month: "Your unit $3,077 · Area $2,410".
  - Rating: "Your unit 4.91 · Area 4.72".
- Each row shows above / about the same / below the area with a quiet up/down marker, never loud red.
- When the unit is below the area, it is still shown, with a plain reason and the plan right under it, e.g. "Below the area this month: 6 nights blocked for the plumbing repair (Nov 6–12). Bookings are back on track for December." or "New listing: still building reviews; we expect to reach the area average by February."
- Footer: "Area = 24 similar 2-bedroom listings within 2 km · AirROI market data · Nov 2026".

Quarterly comps page (added to the March, June, September and December reports only)
- "Your quarter vs the area": 3-month trend of your revenue and occupancy against the area average (small line or bar chart).
- 5–8 comparable listings: photo thumbnail, bedrooms, rating, review count, average nightly rate, occupancy. Your unit highlighted in the list.
- "Where you're ahead" and "Where you're behind" (2–3 points each, e.g. "Higher rating than 7 of 8 comps", "Lower weekend rates than comps").
- "What we recommend next quarter": each recommendation with the expected impact and whether it needs the owner's approval (e.g. "Add a second TV in the bedroom · ~$180 · Owner to approve", "Raise Friday/Saturday rates by 8% · We handle it"). An "Approve / Talk to us" note for items that need the owner.

Accuracy (must be visible in the design, not just implied)
- Every total on the report ties out: page 1 net = page 2 net; page 2 stay lines = page 3 totals; page 2 expenses = page 4 total.
- Comparison data (page 6 and the quarterly page) always says where it came from and when, and never mixes in a different metric to make a weak month look better.
- Footer note on the money pages: "Figures from Airbnb/Booking payouts via Hospitable and MRG's records as of Dec 1, 2026."
- On page 5, review text is the guest's own words. The "loved / flagged / fix" summaries are written by MRG (drafted with help, then checked and edited by Ryan or Shane before sending) and never change a number or invent a review.

Last line on every page: "Questions? Reply to this email or call (647) 381-7325." Page numbers.

Boards for A: each page at letter size, and a phone scroll of the whole report, for:
1. An invoice client on Standard 20% with 2 properties.
2. An auto-deduction client, nothing owed.
3. An auto-deduction client with a balance owed and one stay where the guest wasn't charged a cleaning fee.
4. A Managed Essentials client.
5. A growth-plan client under benchmark.
6. A month with no stays ("No stays this month", with blocked nights and reasons if any).
7. A month with mixed reviews: one 5-star, one 3-star mentioning two issues, with fixes.
8. A unit above the area on every comparison (page 6).
9. A unit below the area this month, with the reason and the plan (page 6).
10. A December report that includes the quarterly comps page.

---

B. Where reports live in admin

Goal: Ryan or Shane can find "Jordan's October report" or "everything not paid" in a few seconds, from wherever they are.

1. Reports page (Business → Reports, already in the sidebar)
   - One searchable list of every report ever made, newest month first.
   - Search box that matches owner name, property name, month ("oct", "October 2026"), invoice number, and email.
   - Filters (chips): Month, Status (Not sent, Approved · not sent, Sent, Failed), Payment (Paid, Open, Overdue, Report only), Plan.
   - Each row: owner, properties, month, plan chip, what went out ("Invoice $612.40 + report" / "Report only"), QuickBooks invoice number, status ("Sent Dec 2 by Shane"), payment chip (Paid / Open / Overdue), and actions: Open report, Open in QuickBooks, Resend (asks to confirm first).
   - Group-by toggle: by month or by client.
   - Empty and loading states.

2. On each client's page in admin (a "Reports" section or tab)
   - Every month for that client in one list: month, amount, status, payment, Open report.
   - At the top: the QuickBooks customer this client is linked to ("QuickBooks · Jordan Example · Linked"), or a red "Not set up in QuickBooks · Find or create" with search and create, prefilled from the client's name and email. This link lives on the client record and is reused every month.
   - Billing email(s) the report goes to, editable.

3. Review before sending (part of the Month end review drawer)
   - An "Accuracy check" panel with green ticks or red flags:
     - Stays match Airbnb (ticked per stay on the property's Billing card) · "3 of 3 checked".
     - Totals tie out across pages.
     - Expenses have receipts · "1 missing receipt".
     - Reviews pulled from Hospitable · "4 reviews".
     - Area comparison pulled from AirROI · "24 comps · Nov 2026"; if the unit is below the area, a reason and plan must be written before Approve.
   - "Guest feedback" editor: the drafted loved / flagged / fix rows, each editable, removable, with "Add a fix", and the source reviews shown next to each row. A "Redo draft" button.
   - Approve stays disabled until the accuracy check has no red flags (or each red flag is acknowledged with a reason).

4. Report detail (opens from any list, drawer on desktop, full screen on phone)
   - The report preview (page thumbnails, Open PDF), the invoice lines and QuickBooks invoice number, the email that was sent (to, subject, message, when, by whom), and a timeline: Prepared · Approved by Ryan Dec 1 · Sent by Shane Dec 2 · Paid Dec 9.
   - Resend and Download PDF. Resend always asks to confirm first.

5. Quick find
   - The ⌘K "Jump to…" box finds reports too: typing "Jordan oct" shows "Jordan Example · October 2026 report".

Boards for B (desktop and phone):
- Reports page: a full list, a search in progress ("jordan"), filtered to Overdue, grouped by client, empty, loading.
- Client page Reports section: linked to QuickBooks, and not set up in QuickBooks (search + create open).
- Review before sending: accuracy check all green; one with red flags (a stay not checked, a missing receipt); the Guest feedback editor.
- Report detail: an invoice client that's paid, a report-only client, one that failed to send with the reason and Retry.
- ⌘K showing report results.
