# Claude Design prompt: Designer workspace (furnishing and upgrades)

Paste everything below the line into Claude Design.

---

Design a **Designer workspace** for Mandel Realty Group (MRG), a short-term rental co-hosting company in Toronto. It is a screen set inside our existing admin app (admin.mandelrealtygroup.com). Match the existing admin style exactly: **light theme only**, white and #f2f2ef backgrounds, Inter font, near-black #18181b primary buttons, gold #c4a35a only for the logo and active nav, rounded cards with thin grey borders, row and list layouts, **no kanban boards**. Mobile first: every screen must work on a phone, with breakpoints at 1240, 900 and 768px. No dark backgrounds, no mock data that looks real-world sensitive.

## Who uses it

1. **Remote designer** (a junior interior designer, subcontractor, works from home). Logs in with their own account. Sees ONLY units assigned to them. Never sees owner phone or email, billing, revenue, other clients or other designers. Does the work.
2. **Shane and Ryan** (partners). Review, approve or request changes, see everything.
3. **The client (property owner)**. Gets a clean, read-only page to confirm the plan. Never sees admin.

## Two kinds of project (same workspace, different size)

- **Full furnish**: a new unit, furnishing from the checklist results (a whole shopping list, 40 to 120 lines).
- **Upgrade**: an existing client's live unit needs a small change (for example one couch and some wall art, 1 to 6 lines). Same screens, lighter. The upgrade has a reason ("Photos show a worn sofa", "Guests mention the bed") and a goal.

The type is a label at the top of the project, and the layout adapts: an upgrade hides the empty sections instead of showing a huge blank list.

## Screens to design (desktop and phone)

1. **My projects** (designer home). A simple list of units assigned to the designer, newest first. Each row: address, type chip (Full furnish / Upgrade), the one-line status in plain words ("Your move: add the living room", "Waiting for Shane and Ryan", "Waiting for the client", "Ordering", "Delivering"), budget used as a small bar, and the next due date. A filter for "Needs me now".

2. **Project page** (one page per unit, top to bottom, very clear). A sticky header with address, type, and a **7-step progress line**: Brief, Review inputs, Shopping report, Approval, Client confirms, Ordering, Delivered. The current step is obvious. Sections:
   - **Brief**: bedrooms, guests, plan, the client's **furniture budget**, the deadline, the style direction, any notes from Shane and Ryan.
   - **Inputs (read-only)**: measurements, floor plan and room photos, and the onboarding checklist results as a plain list of "what is missing" (for example "Not enough: has 2 bath towels, needs 6"). Each missing item has an **Add to shopping list** button that creates the line.
   - **Shopping report**: grouped by room. Each line: item, why it is needed, store and link, quantity, unit price, line total, status. A line has inline edit. A running total and a **budget bar** (spent, left, over) stay visible while scrolling. Over-budget is red, near budget is amber.
   - **Submit** button with a clear checklist of what is still missing ("2 lines have no store").

3. **Approval view for Shane and Ryan**: the same report, read-only, with **Approve** and **Request changes** (a note, flagging individual lines).

4. **Client confirmation page** (public link, no login, mobile first): friendly and short. Shows the plan by room with a photo or link per item, the total against their budget, and **Approve all** or **Approve or decline each line** with an optional comment. A confirmation message at the end. No admin chrome.

5. **Ordering and delivery tracker**: after approval, a list of every line with status chips: To order, Ordered, Shipped, Delivered, Problem. Each shows order number, tracking link, expected date, who receives it (unit, Ryan, Shane). A single "Delivery calendar" strip for the week so it is obvious what arrives when. Receipts upload. Overdue and problem lines rise to the top.

6. **Upgrade impact** (this matters): on any finished project, a **Before and after** panel for the **30 and 60 days** after the install date compared with the same number of days before: nightly rate, occupancy, revenue, average rating, number of reviews and any review mentioning the changed items. Show it as a simple comparison with arrows and percentages, a small trend line, and a plain sentence ("Revenue is up 12% in the 30 days after the new sofa"). Include an honest "Not enough data yet" state and a note on seasonality. A tab on the client's property too, so Shane and Ryan can show it to the client.

7. **Tracking ledger** (partners only): every project in one list with total spent, budget, status, install date and the 30 and 60 day result, so we can see what upgrades pay off. Export to CSV.

## Design priorities

- **Very clean from first stage to last**: one obvious next action per screen, plain words, no jargon, no walls of fields.
- Status always visible. Empty states that say what to do next.
- Money is always formatted in CAD, totals right-aligned, tabular numbers.
- Every state: empty, loading, error, over budget, waiting, approved, declined line, late delivery.
- Provide light desktop and phone versions of screens 1, 2, 4 and 5 at minimum, plus 6.
- Show the project page once as a full furnish (many lines) and once as an upgrade (two lines) so I can see both sizes.

Return a clickable prototype with realistic but obviously fake sample data (use "TEST Client" and a made-up address).
