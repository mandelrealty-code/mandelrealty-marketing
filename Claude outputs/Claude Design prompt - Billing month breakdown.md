Attach before sending: mrg-hub_5.html (the admin design), plus screenshots of a property's Billing card (the right column "December 2026 · This month · Preview") and the property page's Stays list.

---

Extend the property Billing card in the MRG admin (attached design, mrg-hub_5.html). Keep its exact look: light theme, white cards on #ffffff / #f2f2ef, near-black primary buttons (#18181b), Plus Jakarta Sans, hairline borders, the green/amber/red status tints already in the file. Gold #c4a35a only where the file already uses it. No new colours or fonts. Desktop (1440) and phone (390) boards for every state.

Who uses it: Ryan and Shane, at month end, to check exactly what to charge each owner and to match it line by line against Airbnb. It must be easy to scan and to tick off against Airbnb.

Goal: see any month (not just this one), with every stay broken down, a clear flag on stays where the guest cleaning fee was not charged (MRG paid the cleaner out of pocket), and a total that changes with the property's plan.

1. Month picker on the Billing card (right column)
   Replace the fixed "December 2026 · This month · Preview" with ‹ Month Year › arrows and a month dropdown. Past months show "Closed" (or "Not sent yet"); the current month shows "Preview · so far". Keep "Synced … · Refresh".

2. Month summary (top of the right column)
   - Net Booking Revenue for the month, big number.
   - For growth plans (Aligned Growth, Confidence Partner): the benchmark bar ("88% of benchmark · Benchmark $3,500"), with blocked nights noted if they lowered it.
   - Fee lines, by plan:
     - Standard 20% / Full Service 25% / Custom: "Commission · 20% of $3,077".
     - Aligned Growth / Confidence Partner: "Base fee · 5% of $3,077" and "Growth fee · 45% of $0 above benchmark".
     - Managed Essentials: "Flat fee · Essentials · per month" (no % lines, no benchmark).
   - Cleaning lines (see 4).
   - HST line, then "Already withheld by Airbnb" if paid by automatic deduction.
   - Bold total: "Invoice for November" (or "Balance owed / Credit").

3. Stays table (below the summary, full width of the card or its own section)
   One row per reservation in the month, in date order, so it can be checked against Airbnb:
   - Dates and nights, guest or confirmation code (e.g. HMC3X2RRYN), channel (Airbnb / Booking / Direct).
   - Accommodation, Airbnb host fee, cleaning fee charged to the guest, payout.
   - The revenue that counts toward MRG's fee for that stay, and MRG's fee on it.
   - A cleaning status chip per stay:
     - Green "Cleaning fee charged $260".
     - Red "No cleaning fee charged" with "MRG paid the cleaner $X" underneath.
   - A copy button on the confirmation code.
   - Footer row with column totals that match the summary above.
   Phone: each stay becomes a stacked card with the same fields and the chip on top.

4. Cleaning section in the summary
   - "Cleaning fees charged to guests · 3 of 4 stays · $780".
   - Red line: "Missed cleaning fees · 1 stay · MRG paid $85". With a toggle or button "Bill to owner" that adds it to this month's invoice as its own line ("Cleaning not charged to guest · Nov 14–18").
   - If the plan says the host keeps the cleaning fee and MRG cleans: keep the current "Cleaning to bill · N turnovers × $rate" line.

5. States to show
   - A growth-plan month under benchmark, a growth-plan month over benchmark, a Standard 20% month, a Managed Essentials month.
   - A month with one stay missing the cleaning fee (red flag, "Bill to owner" off and on).
   - A month with no stays ("No stays in November").
   - Loading and "Couldn't load this month" with Retry.

Boards needed: desktop and phone for each state in section 5.
