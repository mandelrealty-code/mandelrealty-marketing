Attach before sending: mrg-hub_5.html (the admin design), a screenshot of OPS → Revenue → Month close as it is now, and a screenshot of one owner statement (the print/PDF version).

---

Design a Month-end screen in the MRG admin (attached design, mrg-hub_5.html), plus a one-time "Connect QuickBooks" card in Settings. Keep the exact look of the attached file: light theme, white cards on #ffffff / #f2f2ef, near-black primary buttons (#18181b), Plus Jakarta Sans, hairline borders, and the green/amber/red status tints already in the file. Gold #c4a35a only where the file already uses it. No new colours or fonts. Row/list layouts only, no kanban. Desktop (1440) and phone (390) boards for every state.

Who uses it: Ryan and Shane, in the first days of each month. Nothing is ever sent automatically. They check each client, then press Send.

Goal: every client gets a monthly report, whatever their plan. Clients who owe money also get a QuickBooks invoice with the report attached. The screen shows exactly who gets what, and lets them review, approve and send in one place.

1. Connect QuickBooks (Settings → Integrations)
   - Not connected: short explanation ("Creates draft invoices in QuickBooks and attaches each owner's monthly report. Nothing sends until you press Send.") and a "Connect QuickBooks" button.
   - Connected: company name, "Connected by Shane · Dec 8", "Disconnect", and a warning state "Connection expires in 9 days · Reconnect".
   - Defaults (set once):
     - The QuickBooks product used for each invoice line: Management fee, Base fee, Growth fee, Essentials flat fee, Cleaning, Launch Package.
     - HST tax code (e.g. "HST ON 13%").
     - Payment terms (Net 7).

2. Month-end screen (OPS → Revenue → Month end)
   - Header: ‹ November 2026 › month picker, plus a progress line: "18 clients · 11 ready · 4 need a look · 3 sent".
   - Filter chips: All / Needs a look / Ready / Sent / Report only.
   - Primary button "Send ready (11)" with a confirm sheet that lists who will get what before anything is sent.

3. Client rows (one per client, grouped by owner if they have several properties)
   Each row shows:
   - Owner name, their properties, and a plan chip (Standard 20%, Full Service 25%, Aligned Growth, Confidence Partner, Managed Essentials, Custom).
   - Payment chip: "Invoice" or "Auto-deduction".
   - What goes out, as one clear label:
     - "Invoice $612.40 + report"
     - "Balance owed $84.00 · invoice + report" (auto-deduction with a shortfall)
     - "Report only · nothing owed" or "Report only · credit $40"
     - "Essentials $299 + report"
   - QuickBooks customer match: green "Matched · Abid Khan" / amber "Pick customer" / red "No customer in QuickBooks · Create".
   - Status: Not prepared / Draft ready / Needs a look (reason in plain words, e.g. "1 stay had no cleaning fee", "Stays not ticked against Airbnb", "No customer match") / Sent Dec 2 · Paid / Overdue.
   - Actions: Review, Preview report, Open in QuickBooks, Send.

4. Review drawer (opens from a row; full screen on phone)
   - Invoice preview: the exact lines that will go to QuickBooks (fees, cleaning, Launch Package, HST, total, due date), each line showing which QuickBooks product it maps to.
   - The attached report: thumbnail of the first page, file name ("Mandel Realty - Abid Khan - November 2026.pdf"), and "Open report".
   - Email: To (owner email from the client record, editable), subject, and a short message.
   - Customer match picker: search QuickBooks customers, or "Create new customer" with the name and email prefilled.
   - Buttons: "Approve" (marks it ready), "Send now", "Save draft".
   - Link to the property Billing card for this month ("Check stays").

5. Report-only clients (auto-deduction, nothing owed)
   Same row and drawer, but no invoice section. The drawer shows only the report and the email, sent from MRG, not QuickBooks.

6. States to show
   - QuickBooks not connected: the screen still lists clients and reports, with a banner "Connect QuickBooks to create invoices" (report-only sending still works).
   - Month not finished yet ("November closes in 3 days · Preview").
   - A mixed month: invoice client, auto-deduction with a balance, auto-deduction with nothing owed, Essentials, and a client with no customer match.
   - The confirm sheet before "Send ready".
   - Sending in progress, sent, and one failed ("QuickBooks rejected this invoice · Retry", with the reason).
   - Everything sent ("All 18 clients sent for November").
   - Loading, and "Couldn't load November" with Retry.

Boards needed: desktop and phone for the Settings card (3 states), the month-end list (each state in section 6), and the review drawer (invoice client and report-only client).
