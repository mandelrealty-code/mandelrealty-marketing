Attach before sending: mrg-setter-portal_1.html (the current setter portal design) and a screenshot of the live Contacts screen with a lead open.

---

Extend the Appointment setter portal (attached design, file mrg-setter-portal_1.html). Keep its exact look: light theme, white cards on #ffffff, near-black primary buttons (#18181b), Plus Jakarta Sans, 10px control radius, 16px card radius, flat cards with hairline borders, amber/red/green status tints already used in the file. No new colours or fonts. Desktop (1440) and phone (390) boards for every state.

Who uses it: Jean, an appointment setter who is not technical. Every state must be obvious at a glance, with one clear next action. Plain words, no jargon.

Goal: while Jean is on a call with a lead, she can see if Ryan is free right now, ask him by text, and transfer only when he says yes. If he's not free, she books the lead a time on the spot and the lead gets a confirmation text right away.

1. "Ryan right now" card (lead panel, right column, above "Calling tips")
   Live from Ryan's connected Google Calendar. Three states:
   - Free: green dot, "Free until 2:30 PM".
   - On a call: red dot, "On a call until 2:15 PM" (a calendar event with a Google Meet link happening now).
   - Busy: amber dot, "Blocked off until 3:00 PM".
   Under it, a tiny strip of the next 3 hours in 30-minute blocks (free / busy / on a call), with "now" marked.

2. During a live call (the existing call bar with Mute, Transfer to Ryan, End call)
   - Ryan free: show a "Text Ryan" button next to Transfer. Pressing it sends Ryan: "IMPORTANT: Jean is on the phone with a new lead (Name, City) who wants to chat with you. Are you available? Reply YES or NO." Then show the states:
     - "Asked Ryan · waiting 0:24" (amber)
     - "Ryan said YES" (green). Transfer to Ryan becomes the primary button.
     - "Ryan said NO" or no reply after 2 minutes: "Ryan can't take it. Book a time instead." with a primary "Book a time" button.
   - Ryan on a call or busy: Transfer to Ryan and Text Ryan are greyed out, with the line "Ryan's on another call until 2:15 PM. Book a time instead." and a primary "Book a time" button. Include a short suggested line Jean can say to the lead, e.g. "Ryan's just finishing another call. Let's get you booked in."

3. Book a time during the call
   Opens inside the call bar (she stays on the phone): Ryan's next open times as large tappable chips (first 4, then "More times"), a "Note for Ryan" field, and a "Book and text confirmation" button. After booking: green "Booked with Ryan, Tue Dec 8, 2:00 PM. Confirmation text sent to the lead." Show the confirmation text as a sent bubble in the thread.

4. Transfer states
   - "Ringing Ryan…" with a timer.
   - "Ryan joined" with the "Ryan joined, leave call" button.
   - "Ryan didn't answer" with "Back to the call" and "Book a time". Jean must never be stuck with no way out.

5. Ryan's replies
   Ryan answers by text from his phone. His YES/NO shows in the call bar above, plus a toast on Jean's screen ("Ryan replied: YES"). Ryan's texts never show in the lead's conversation.

6. Book without a call
   Add a "Book a time" button to the lead header (next to Call), for leads who only text. Same slot picker and the same instant confirmation text.

Boards needed: the Ryan card in all 3 states; the call bar in each state from sections 2 to 4; booking open and booked; "Book a time" from the lead header; phone versions of all of these.
