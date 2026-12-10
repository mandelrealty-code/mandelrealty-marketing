# Handoff for the next session (written 2026-12-08)

Paste this as the first message, then say what to build.

---

Repo: ~/Documents/Stravo-CleanerDashboard-Git/mandelrealty-marketing (MRG admin, main branch). Read CLAUDE.md first. Always commit and push finished work to main without asking. Never send anything to clients automatically.

## Done and pushed
- Monthly owner report (real data): `shared/pm/monthlyReport*.ts`, preview from client Owner statement.
- Month end page `/ops/month/end` (Revenue → Month end): per-client status, problems/checks, invoice lines, QBO customer search/link/create, email draft, approve. Invoice builder `shared/pm/monthEndInvoice.ts`, page logic `shared/pm/monthEnd.ts`, SQL `supabase/month_end_v1.sql` (applied).
- QuickBooks connected in production (Mandel Realty Group). Items created in QBO: Management Fee, Base Fee, Growth Fee, Essentials Flat Fee, Cleaning, Launch Package, Owner Expenses, Paid Through Airbnb; tax HST ON / Exempt; term Due on receipt. Shane maps them in Settings → Connectors → Invoice defaults.
- Client-facing email is host@mandelrealtygroup.com everywhere.
- Email signature images at www.mandelrealtygroup.com/email/{logo,shane,ryan}.png.
- Phone scroll fix for OPS pages (d4e084a).

## Next, in order
1. Monthly report: Guest reviews and feedback page (design is in ~/Downloads/mrg-owner-report.html: rating vs last month, reviews, "What guests flagged, and the fix", "What we recommend next quarter" with We handle it / Owner to approve). Reviews from Hospitable; Claude drafts flagged issues + fixes from review text only (never QuickBooks data to AI); partner edits them in the Month end drawer; report shows only saved items. Then "How your unit compares" (AirROI).
2. Month end confirmed Send: server PDF (Browserbase), create QBO invoice at confirmed Send, attach PDF, QBO emails it; $0-owed = report-only email from MRG; status lock (sending/sent), retry, intuit_tid. Confirm sheet lists everything going out.
3. Connect the apps: cleaner app sends onboarding events to admin (visit submitted, client approved, install done, live); admin auto-fills guidebook link by Hospitable ID and shows guidebook status; guidebook publish retries; no silent skip when Hospitable ID missing.
4. Cleaner app: Step 3 go-live check, Step 0 Shane call form, Ryan's tester notes.
5. Reports: Upgrade Roadmap, paid $99 Report 1, reports A–D.
6. Remove committed .env from the cleaner repo and rotate TURNOVER_API_KEY; MCP/GPT connector.

## Open follow-ups
- UI to set bill_missed_cleaning per client.
- Decide: nightly-rate properties and the Airbnb host fee (shows amber warning now).
- Vercel: if RESEND_FROM / RESEND_REPLY_TO are set to info@, change to host@.
