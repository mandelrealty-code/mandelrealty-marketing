Redesign the Onboarding unit view in the Mandel Realty admin as ONE screen per unit. Each stage holds fields that get filled in, not a checklist.

ATTACH (match these exactly for look and components):
- mrg-hub_5.html: the current Onboarding hub (pipeline row, expanded unit, phase strip, info bar, stage tabs, side panel)
- mrg-onboarding-procurement-tab_1.html: Procurement (deposit, orders by store, flags, invoice)
- mrg-onboarding-client-review-tab.html: Client review
- mrg-onboarding-go-live-check.html: Go-live check
- mrg-onboarding-whatsapp-welcome.html: Handoff with the WhatsApp welcome row
- Screenshots of the live app: the expanded unit on the Procurement stage, and the separate unit page

THE PROBLEM
Right now a unit has two places to work:
1. The expanded unit in the pipeline. Its stage tabs (Handoff, Audit, Furniture Plan, Client Approval, Procurement, Photography, Install, App Setup, Software Setup, Live) each show a tick-box checklist ("Place orders", "Confirm delivery dates", "Receive and photograph all delivered items"…).
2. A separate unit page with its own tabs (Audit, Client review, Procurement, Go-live check) where the real work happens.
Ticking "Place orders" says nothing. The order numbers, prices and dates live on the other page.

WHAT I WANT
- One screen: the expanded unit, with its stage tabs. Remove the separate unit page. Its four tabs become the content of the matching stage tabs (Audit → Audit, Client review → Client Approval, Procurement → Procurement, Go-live check → Live).
- No tick-box checklists. Each stage tab shows the information that stage needs, as fields to fill in (dates, names, amounts, links, uploads, choices). Once filled, the field shows the answer. That answer is the record.
- Anything the cleaner app already knows shows read-only with a small "From Stravo" tag: audit progress, install status, spots, inventory, guide clips, first cleaning task. Nobody types it twice.
- A stage is complete when its required fields are filled (and approved where the stage needs Ryan or Shane). The stage dot, the phase strip ("0/3") and the header ("Stage 4 of 9 · 2 of 5 filled") count filled fields, not ticks.
- Keep what works today: phase strip, info bar, side panel (Owner, Plan, Onboarding day, Stage due, Cleaner, Handoff details), assignee avatar and due date per field group, Approve / Request changes on submitted stages, "Mark as not applicable", notes, history, the Deliver to pills, the WhatsApp welcome row in Handoff.

FIELDS PER STAGE (from today's checklists; group them into short sections with an assignee and due date each)
- Handoff: keep the current details form (owner contact, access, building, parking, wifi, listings, licensing and furniture, fee) plus the WhatsApp welcome row.
- Audit: onboarder visit 1 (date, who) · audit progress From Stravo (answered x of y, submitted date) · audit report PDF (upload) · review: Approve or Request changes with a note. Fold in today's Audit tab (intake progress by room).
- Furniture Plan: room illustrations (uploads) · sourcing list (room, item, store, estimate) · total vs budget (calculated, red if over) · furniture report PDF · internal approval (by, date).
- Client Approval: furniture plan PDF · Ryan's line approvals (approved / declined counts) · sent to client (date, marked by hand) · client response From the owner report (status, authorized date). Fold in today's Client review tab.
- Procurement: today's Procurement tab as it is (deposit, orders grouped by store, over-budget flags, onboarder to buy, returns, final invoice) plus the Deliver to pills. No checklist above it.
- Photography: shoot date · photographer · photos (link or upload) · edited and uploaded date.
- Install: pickup from office (if any lines went there) · install status From Stravo (x of y installed, open returns) · reference photos From Stravo · cleaner for first turnover (name, contact) · final walkthrough (by, date).
- App Setup: onboarder visit 2 (date, who) · spots, inventory items with thresholds, maintenance checks, guide clips filmed and published: all From Stravo counts · guide clips reviewed and published (by, date).
- Benchmark (Growth plan only): 12 monthly revenue benchmarks in a grid · source (owner history) · confirmed by.
- Software Setup: one row per platform, with status and the key value: Airbnb (listing URL; photos/title/rules/pricing/stay settings done), Hospitable (property ID, owner accepted, messaging and review templates), Booking.com (live), VRBO (owner authorized), PriceLabs (base and min price, orphan days), cleaning fees on all channels, guidebook URL, test booking result.
- Live: today's Go-live check (Part A purchased and supplied items, the other parts, sign-off) · live date · channels live (from Software Setup) · iCal sync and first cleaning task From Stravo · client notified (date, marked by hand).

FRAMES (desktop 1280 and phone 390)
1. Handoff, partly filled
2. Audit in progress (From Stravo progress, report not uploaded)
3. Client Approval waiting on the client
4. Procurement, ordering in progress (prove the checklist is gone)
5. Install, 6 of 9 installed, one open return
6. Software Setup, half the platforms done
7. Live, ready for sign-off
8. A future stage in preview (read-only, fields shown empty) and a past stage (read-only, answers shown)
Show an empty field, a filled field, a From Stravo field, an editing field, and a stage waiting for approval.

RULES
- Same look as mrg-hub_5.html: light theme, Inter, the same tokens, chips, tabs, cards and spacing. Gold only on the logo and active nav. Primary #18181b. No kanban, no new colours.
- Fill a field in place (inline edit or a small sheet on phone). No modal wizards.
- Nothing is sent from the app. Dates like "sent to client" or "client notified" are marked by hand.
- Placeholder data only, clearly fake (Test House, [Owner name]).
- Mobile first: every frame works at 390 with no sideways scroll; 44px tap targets.
