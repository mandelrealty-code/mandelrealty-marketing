Design one small addition to the Handoff stage of the Mandel Realty admin Onboarding screen. Output a single file: mrg-onboarding-handoff-fields.html.

ATTACH (match these exactly for look and components):
- mrg-onboarding-unit-one-screen.html: the approved one-screen unit view. Handoff already uses its field groups (group header with count, assignee avatar, due date, "Mark as not applicable", field rows, "Add note")
- mrg-hub_5.html: the Onboarding hub (pipeline row, expanded unit, phase strip, info bar, stage tabs, side panel)
- mrg-onboarding-whatsapp-welcome.html: the WhatsApp welcome row in Handoff
- Screenshots of the live Handoff tab (desktop and phone)

LOOK (the current admin)
- Light theme only, white and #f2f2ef. Inter. Same tokens, chips, tabs and spacing as the attached files.
- Gold #c4a35a only on the logo and the active nav item. Primary buttons near-black #18181b.
- Rows, not cards. No coloured left-border accents. No em dashes anywhere in the copy.
- Mobile first: works at 390 with no sideways scroll, 44px tap targets.

WHAT TO ADD
A new field group in Handoff called "First visit", placed after "Owner contact". It uses the same field rows as every other Handoff group: label on the left, the answer once filled, an Add or Choose button when empty, a pencil to edit, inline editing on desktop and a small bottom sheet on phone.

Fields, in this order:
1. Listing status: Live on Airbnb / Not live (choice). Pre-filled from the CRM lead.
2. Co-host access: Have it / Requested / Not yet (choice). Only shown when Listing status is Live on Airbnb.
3. Occupants: Vacant / Tenants / Family (choice), plus a short notes line under it ("Names or notes"). Pre-filled from the CRM lead, notes included.
4. Best day to go in (text, for example "Weekdays after 2 PM"). Only shown when Occupants is Tenants or Family.
5. Onboarding visit window: either a date plus a time range (from, to), or a free-text "Client agreed window" (for example "Any weekday next week, 10 to 4"). One field with a small switch between the two ways to fill it.

Pre-filled values show a small "From CRM" tag beside the label, the same size and style as the existing "From Stravo" tag. Editing a pre-filled value is allowed; once edited the tag goes away (the answer is now the Handoff's).

The group header shows the count of required fields filled, like the other groups ("3/5"). Required: Listing status, Occupants, Onboarding visit window, plus Co-host access when live and Best day when occupied.

FRAMES (desktop 1280 and phone 390, Handoff tab open on the example unit "Test House, 1 Example Street, Toronto", owner "[Owner name]")
1. Pre-filled from CRM: Listing status (Live on Airbnb) and Occupants (Tenants, "[Tenant name], moving out Dec 1") show "From CRM"; Co-host access, Best day and Visit window are empty with their Add or Choose buttons.
2. Partly filled: Co-host access = Requested, Best day filled, Visit window being edited (show the date + time range editor open; on phone, the bottom sheet).
3. Complete: every field filled, Visit window shown as "Dec 4, 10:00 AM to 1:00 PM", group header "5/5".
Also show, small, the Not live case: Co-host access is hidden and the count drops to 4.

RULES
- Reuse the existing field row, choice editor, date editor and tag. Do not invent new components.
- Nothing is sent from the app.
- Placeholder data only, clearly fake (Test House, [Owner name], [Tenant name]).
