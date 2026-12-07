/**
 * Setter portal: is Ryan free right now (from the connected Google Calendar), "Text Ryan" during a call with
 * his YES/NO reply routed back to the setter's call, and booking a time with an instant confirmation text.
 * Ryan's ask and reply live on lead_calls.meta (ryan_ask_at, ryan_reply, ryan_reply_at); no new tables.
 */
import { getSupabaseAdmin } from "../supabase.js";
import type { StaffUser } from "../pm/staffUserStore.js";
import { CALL_TZ } from "../callSlots.js";
import { isTwilioConfigured, toE164 } from "../followUpSequences.js";
import { twilioEnv } from "./setterStore.js";

const db = () => {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Database is not configured.");
  return sb;
};
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** How long a "Text Ryan" ask stays open for his reply. The portal shows "no reply" after 2 minutes. */
const ASK_OPEN_MS = 15 * 60_000;

export function ryanPhone(): string {
  return toE164(process.env.CRM_TRANSFER_PHONE?.trim() || process.env.RYAN_CALLBACK_PHONE?.trim() || "") || "";
}

/* ------------------------------------------------------------------ Ryan right now */

export type RyanBlock = "free" | "busy" | "call";
type Span = { start: number; end: number; kind: "busy" | "call" };

const SLOT_MS = 30 * 60_000;
const STRIP_BLOCKS = 6;

export async function setterRyanStatus(nowDate = new Date()) {
  const now = nowDate.getTime();
  const stripStart = Math.floor(now / SLOT_MS) * SLOT_MS;
  const { listRawCalendarEvents } = await import("../crmCalendar.js");
  // Look 8 hours ahead so "Free until" and "Blocked until" can reach past the 3-hour strip.
  const r = await listRawCalendarEvents(new Date(stripStart), new Date(now + 8 * 3600_000));
  if (!r.ok) return { ok: false as const, error: r.error };

  const spans: Span[] = [];
  for (const e of r.events) {
    if (e.status === "cancelled" || e.transparency === "transparent") continue;
    if (e.eventType === "workingLocation") continue;
    if (!e.start?.dateTime || !e.end?.dateTime) continue; // all-day events don't block calls
    if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) continue;
    const start = new Date(e.start.dateTime).getTime();
    const end = new Date(e.end.dateTime).getTime();
    if (!(end > start)) continue;
    const call = Boolean(e.hangoutLink) || Boolean(e.conferenceData?.entryPoints?.length);
    spans.push({ start, end, kind: call ? "call" : "busy" });
  }

  const at = (t: number) => spans.filter((s) => s.start <= t && s.end > t);
  const current = at(now);
  let state: RyanBlock = "free";
  let until: number | null = null;
  if (current.length) {
    state = current.some((s) => s.kind === "call") ? "call" : "busy";
    // Blocked until the end of this run of back-to-back or overlapping events.
    until = Math.max(...current.map((s) => s.end));
    for (let moved = true; moved; ) {
      moved = false;
      for (const s of spans) {
        if (s.start <= until && s.end > until) {
          until = s.end;
          moved = true;
        }
      }
    }
  } else {
    const next = spans.filter((s) => s.start > now).sort((a, b) => a.start - b.start)[0];
    until = next ? next.start : null;
  }

  const strip: RyanBlock[] = [];
  for (let i = 0; i < STRIP_BLOCKS; i++) {
    const a = stripStart + i * SLOT_MS;
    const b = a + SLOT_MS;
    const hit = spans.filter((s) => s.start < b && s.end > a);
    strip.push(hit.some((s) => s.kind === "call") ? "call" : hit.length ? "busy" : "free");
  }

  return {
    ok: true as const,
    state,
    until_iso: until ? new Date(until).toISOString() : null,
    strip,
    strip_start_iso: new Date(stripStart).toISOString(),
    now_pct: Math.round(((now - stripStart) / (STRIP_BLOCKS * SLOT_MS)) * 1000) / 10,
  };
}

/* ------------------------------------------------------------------ Text Ryan */

type CallRow = {
  id: string;
  lead_id: string;
  setter_user_id: string | null;
  answered_at: string | null;
  setter_left_at: string | null;
  meta: Record<string, unknown> | null;
};

async function ownCallRow(user: StaffUser, callId: string): Promise<CallRow | null> {
  const { data } = await db()
    .from("lead_calls")
    .select("id, lead_id, setter_user_id, answered_at, setter_left_at, meta")
    .eq("id", callId)
    .maybeSingle();
  const row = data as CallRow | null;
  return row && row.setter_user_id === user.id ? row : null;
}

export async function setterAskRyan(user: StaffUser, callId: string): Promise<{ ok: boolean; error?: string; asked_at?: string }> {
  const row = await ownCallRow(user, callId);
  if (!row) return { ok: false, error: "Call not found." };
  if (!row.answered_at || row.setter_left_at) return { ok: false, error: "You can text Ryan once the lead is on the line." };
  const to = ryanPhone();
  if (!to) return { ok: false, error: "Ryan's phone isn't set (CRM_TRANSFER_PHONE)." };
  const env = twilioEnv();
  if (!isTwilioConfigured(env)) return { ok: false, error: "Texting is not set up yet." };

  const { getLeadById } = await import("../leadStore.js");
  const lead = await getLeadById(row.lead_id);
  const who = str(user.first_name) || str(user.display_name).split(" ")[0] || "Your setter";
  const place = lead ? str(lead.property_city) || str(lead.property_address) : "";
  const leadBit = lead ? `${str(lead.name) || "a lead"}${place ? `, ${place}` : ""}` : "a lead";
  const body = `IMPORTANT: ${who} is on the phone with a new lead (${leadBit}) who wants to chat with you. Are you available? Reply YES or NO.`;

  const { sendTwilioSms } = await import("../twilioSms.js");
  const sent = await sendTwilioSms({
    accountSid: env.TWILIO_ACCOUNT_SID!.trim(),
    authToken: env.TWILIO_AUTH_TOKEN!.trim(),
    from: env.TWILIO_PHONE_NUMBER!.trim(),
    to,
    body,
  });
  if (!sent.ok) return { ok: false, error: sent.error || "Could not text Ryan." };

  const asked = new Date().toISOString();
  const meta = { ...(row.meta || {}), ryan_ask_at: asked, ryan_ask_body: body, ryan_reply: null, ryan_reply_at: null };
  await db().from("lead_calls").update({ meta }).eq("id", row.id);
  return { ok: true, asked_at: asked };
}

const YES = /^\s*(y|yes|yeah|yep|yup|sure|ok|okay|k|ready|send it|go)\b/i;
const NO = /^\s*(n|no|nope|nah|busy|can'?t|cannot|not now|later)\b/i;

/**
 * Twilio inbound SMS: a text from Ryan's phone that answers an open ask. Returns true when handled so the
 * webhook doesn't file it in a lead's conversation or let the AI reply to it.
 */
export async function maybeHandleRyanReply(fromPhone: string, text: string): Promise<boolean> {
  const ryan = ryanPhone();
  if (!ryan || toE164(fromPhone) !== ryan) return false;
  const reply = YES.test(text) ? "yes" : NO.test(text) ? "no" : null;
  if (!reply) return false;

  const since = new Date(Date.now() - ASK_OPEN_MS).toISOString();
  const { data } = await db()
    .from("lead_calls")
    .select("id, meta, created_at")
    .gte("created_at", new Date(Date.now() - 6 * 3600_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(50);
  const open = ((data ?? []) as { id: string; meta: Record<string, unknown> | null }[])
    .filter((r) => {
      const m = r.meta || {};
      return typeof m.ryan_ask_at === "string" && m.ryan_ask_at >= since && !m.ryan_reply;
    })
    .sort((a, b) => String(b.meta!.ryan_ask_at).localeCompare(String(a.meta!.ryan_ask_at)))[0];
  if (!open) return false;

  await db()
    .from("lead_calls")
    .update({ meta: { ...(open.meta || {}), ryan_reply: reply, ryan_reply_at: new Date().toISOString(), ryan_reply_text: text.slice(0, 300) } })
    .eq("id", open.id);
  return true;
}

/* ------------------------------------------------------------------ Book a time (during a call or from the header) */

export async function setterBook(
  user: StaffUser,
  input: { leadId: string; slot: { start: string; end: string }; note: string; callId?: string },
): Promise<{ ok: boolean; error?: string; label?: string; sms_sent?: boolean; sms_error?: string }> {
  const { getLeadById, updateLeadCrm } = await import("../leadStore.js");
  const lead = await getLeadById(input.leadId);
  if (!lead) return { ok: false, error: "Lead not found." };
  const call = input.callId ? await ownCallRow(user, input.callId) : null;
  if (input.callId && !call) return { ok: false, error: "Call not found." };
  if (call && call.lead_id !== lead.id) return { ok: false, error: "That call is with another lead." };

  const { bookCalendarSlot, sendBookingConfirmationSms } = await import("../crmCalendar.js");
  const booked = await bookCalendarSlot({
    leadId: lead.id,
    slot: input.slot,
    leadName: lead.name,
    leadEmail: lead.email,
    leadPhone: lead.phone,
    bookedBy: "setter",
    bookedByName: user.display_name.trim(),
  });
  if (!booked.ok) return { ok: false, error: booked.error };

  const sms = await sendBookingConfirmationSms({
    leadName: str(lead.name).split(/\s+/)[0] || "there",
    leadPhone: lead.phone,
    label: booked.label,
    leadId: lead.id,
  }).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : "Could not send the text." }));

  const note = str(input.note).slice(0, 1000);
  if (call) {
    await db()
      .from("lead_calls")
      .update({
        outcome: "booked",
        outcome_note: note,
        outcome_at: new Date().toISOString(),
        booked_slot_iso: new Date(input.slot.start).toISOString(),
      })
      .eq("id", call.id);
  }
  const stamp = new Date().toLocaleString("en-CA", { timeZone: CALL_TZ });
  const line = `[Setter ${call ? "call" : "booking"} ${stamp}] ${user.display_name.trim()} · Booked next call · ${booked.label}${note ? ` · ${note}` : ""}`;
  const prev = str(lead.whats_next);
  await updateLeadCrm(lead.id, { whatsNext: prev ? `${line}\n${prev}`.slice(0, 900) : line }).catch(() => undefined);

  return { ok: true, label: booked.label, sms_sent: sms.ok, sms_error: sms.ok ? undefined : sms.error };
}
