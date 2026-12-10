Design the sign-in and first-time setup screens for the Mandel Realty Group team portal. Every employee and subcontractor uses it: onboarders, remote designers, back-office staff, bookers, operations and appointment setters. Mandel Realty Group manages short-term rentals in Toronto and runs furnishing and onboarding for new units. This replaces the current dark screens, which feel generic and cold. The new ones should feel like a calm, well-run company welcoming a new hire on their first day.

## The flow to design

1. The person gets an invite email with one button, "Set up my portal". No code, no temporary password.
2. The button opens **Welcome**. It shows their first name, their role, and their email already filled in (read only). One button: Continue.
3. **Choose your password**. New password, confirm password, show/hide on each, a live checklist of the rules (at least 10 characters, one number), and a Create password button.
4. A short **You're in** moment (about one second, with a check), then they land in their portal. They are signed in already.
5. **Returning sign-in** for every later visit: email, password, Sign in, "Forgot your password?".
6. **Forgot password**: email field, then a confirmation that says "If that email has an account, we sent a link."
7. **Link problems**: an expired or already-used invite link, and a wrong-password state. Plain words, one clear next step each ("Ask Shane or Ryan for a new invite").

## The left side: one illustration per role

The left half of the screen shows a large illustration that changes with the person's role. For the setup screens the role comes from the invite. For returning sign-in it shows a neutral team illustration, unless the role is known from the portal address.

Design a matching set, one scene per role, all in the same style: calm line art with flat colour fills, warm and human, no stock-photo feel, no faces needed. Use the brand palette only (white, warm grey #f2f2ef, near-black #18181b, gold #c4a35a as the single accent).

- **Onboarder**: a person at a front door of a condo with a phone and a checklist, a key and a lockbox in the foreground. Caption: "Walk the unit. Photograph everything."
- **Designer**: a floor plan with furniture pieces being placed, a fabric swatch, a measuring tape. Caption: "Rooms, plans and the right pieces."
- **Back office**: a desk with a laptop, an inbox, a small calendar. Caption: "Keep every unit running smoothly."
- **Booker**: a calendar with booking blocks and a chat bubble. Caption: "Fill the calendar."
- **Operations**: a map pin, a cleaning cart and a key tag. Caption: "Turnovers done right, on time."
- **Appointment setter**: a phone with a call bubble and a calendar tick. Caption: "Every call books a conversation."
- **Team (neutral)**: a row of different front doors with one key. Caption: "Tasks assigned. Hours logged."

Each caption sits bottom left over the illustration in the same style, 2 lines at most.

## The right side

White card on the warm grey page. The MRG mark and wordmark at the top. Large friendly heading ("Welcome, Sam"), one line of context under it ("You're joining Mandel Realty Group as an Onboarder"). One main action per screen. Light theme only.

## Rules

- Light theme. Inter. Primary buttons near-black #18181b with white text, 48px tall, full width on the form. Gold #c4a35a only as a small accent (the logo mark, the active step dot).
- A three-dot step indicator on setup (Welcome, Password, Done). Not on returning sign-in.
- Phones first: under 768px the illustration becomes a short banner (about 180px high) above the form, the caption hides, and the form is full width. Everything reachable with one thumb, 44px minimum tap targets.
- Show every state: empty, focused, filled, error, loading (button shows a spinner), success. Password rules tick off live, in green, as they are met.
- Errors are short, specific and polite, next to the field. Never blame the person.
- Accessible: visible focus rings, labels above fields (not placeholder-only), 4.5:1 contrast, the checklist does not rely on colour alone.
- No emojis. No stock photos. Do not invent features such as social login.

## Deliver

Desktop (1440 wide) and phone (390 wide) for: Welcome, Choose password with a few rules met, Choose password with an error, You're in, Returning sign-in, Forgot password sent, Link expired. Then one sheet with all seven role illustrations side by side so I can check they feel like one family. Use made-up sample names and data only.
