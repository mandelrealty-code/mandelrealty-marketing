/**
 * Appointment setter: contacts, live claim, calls, outcomes, time, alerts and the partner-only numbers.
 * Every function that acts for a setter takes the signed-in StaffUser and checks ownership server-side.
 */
import { getSupabaseAdmin } from "../supabase.js";
import type { StaffUser } from "../pm/staffUserStore.js";
import { getStaffType } from "../pm/staffUserStore.js";
import { CALL_TZ, zonedTimeToUtc } from "../callSlots.js";
import { isTwilioConfigured, toE164 } from "../followUpSequences.js";
import { CLAIM_TTL_SECONDS } from "./setterTiming.js";

export type TwilioEnv = {
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_PHONE_NUMBER?: string;
};

export function twilioEnv(): TwilioEnv {
  return {
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_PHONE_NUMBER: process.env.TWILIO_PHONE_NUMBER,
  };
}

export const SETTER_TYPE = "appointment_setter";
/** A new lead stays "new" for setters until someone calls it or this many days pass. */
const NEW_LEAD_WINDOW_DAYS = 14;
/** Median speed to lead above this many minutes is marked Slow. */
export const SLOW_MINUTES = 15;

export const OUTCOMES = ["booked", "call_back", "voicemail", "no_answer", "not_interested", "wrong_number", "transferred"] as const;
export type Outcome = (typeof OUTCOMES)[number];
const UNANSWERED_OK = new Set<Outcome>(["no_answer", "voicemail"]);

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
}

export async function isSetter(user: StaffUser): Promise<boolean> {
  return (await getStaffType(user.display_name)) === SETTER_TYPE;
}

/* ------------------------------------------------------------------ periods (Toronto, Monday weeks) */

export type Period = "week" | "last" | "month";

function torontoYmd(d: Date): { y: number; m: number; day: number; wd: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CALL_TZ,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { y: Number(get("year")), m: Number(get("month")), day: Number(get("day")), wd };
}

export function periodRange(period: Period, now = new Date()): { from: string; to: string } {
  const t = torontoYmd(now);
  if (period === "month") {
    const from = zonedTimeToUtc(t.y, t.m, 1, 0, 0, CALL_TZ);
    const to = zonedTimeToUtc(t.m === 12 ? t.y + 1 : t.y, t.m === 12 ? 1 : t.m + 1, 1, 0, 0, CALL_TZ);
    return { from: from.toISOString(), to: to.toISOString() };
  }
  const sinceMonday = (t.wd + 6) % 7;
  const base = new Date(Date.UTC(t.y, t.m - 1, t.day - sinceMonday - (period === "last" ? 7 : 0)));
  const end = new Date(base.getTime() + 7 * 86_400_000);
  const from = zonedTimeToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), 0, 0, CALL_TZ);
  const to = zonedTimeToUtc(end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate(), 0, 0, CALL_TZ);
  return { from: from.toISOString(), to: to.toISOString() };
}

export function asPeriod(v: unknown): Period {
  const s = str(v);
  return s === "last" || s === "month" ? s : "week";
}

/* ------------------------------------------------------------------ contacts */

const LEAD_COLS =
  "id, created_at, name, email, phone, address, property_address, property_city, listing_title, source, status, call_booking, call_start_iso, claimed_by_user_id, claimed_by_name, claimed_at, claim_expires_at, first_setter_call_at";

type LeadLite = {
  id: string;
  created_at: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  property_address: string;
  property_city: string;
  listing_title: string;
  source: string;
  status: string;
  call_booking: string;
  call_start_iso: string | null;
  claimed_by_user_id: string | null;
  claimed_by_name: string;
  claimed_at: string | null;
  claim_expires_at: string | null;
  first_setter_call_at: string | null;
};

function liveClaim(l: LeadLite, nowMs = Date.now()) {
  if (!l.claimed_by_user_id || !l.claim_expires_at) return null;
  if (new Date(l.claim_expires_at).getTime() < nowMs) return null;
  return { user_id: l.claimed_by_user_id, name: l.claimed_by_name, since: l.claimed_at };
}

function isNewForSetters(l: LeadLite, nowMs = Date.now()): boolean {
  return (
    l.status === "new" &&
    !l.first_setter_call_at &&
    nowMs - new Date(l.created_at).getTime() < NEW_LEAD_WINDOW_DAYS * 86_400_000
  );
}

function propertyLabel(l: LeadLite): string {
  const a = str(l.property_address) || str(l.address);
  const ok = a && !/^not\s*provided$/i.test(a) ? a : "";
  return ok || str(l.listing_title) || str(l.property_city);
}

type CallLite = {
  id: string;
  lead_id: string;
  created_at: string;
  setter_user_id: string | null;
  setter_name: string;
  dial_started_at: string | null;
  answered_at: string | null;
  ended_at: string | null;
  setter_left_at: string | null;
  billable_seconds: number | null;
  talk_seconds: number | null;
  outcome: string | null;
  outcome_note: string;
  booked_slot_iso: string | null;
  status: string;
  recording_url: string | null;
};

const CALL_COLS =
  "id, lead_id, created_at, setter_user_id, setter_name, dial_started_at, answered_at, ended_at, setter_left_at, billable_seconds, talk_seconds, outcome, outcome_note, booked_slot_iso, status, recording_url";

function publicCall(c: CallLite, viewerId: string) {
  return {
    id: c.id,
    mine: c.setter_user_id === viewerId,
    by: c.setter_name || "",
    dial_started_at: c.dial_started_at || c.created_at,
    answered_at: c.answered_at,
    ended_at: c.ended_at || c.setter_left_at,
    setter_left_at: c.setter_left_at,
    billable_seconds: c.billable_seconds,
    talk_seconds: c.talk_seconds,
    outcome: c.outcome,
    outcome_note: c.outcome_note,
    booked_slot_iso: c.booked_slot_iso,
  };
}

export async function setterContacts(user: StaffUser) {
  const sb = db();
  const { data, error } = await sb.from("leads").select(LEAD_COLS).order("created_at", { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  const leads = (data ?? []) as unknown as LeadLite[];
  const ids = leads.map((l) => l.id);

  const lastSms = new Map<string, { body: string; direction: string; created_at: string; ai: boolean }>();
  const lastCall = new Map<string, CallLite>();
  if (ids.length) {
    const [sms, calls] = await Promise.all([
      sb
        .from("lead_sms_messages")
        .select("lead_id, body, direction, created_at, meta")
        .in("lead_id", ids)
        .order("created_at", { ascending: false })
        .limit(1000),
      sb.from("lead_calls").select(CALL_COLS).in("lead_id", ids).order("created_at", { ascending: false }).limit(1000),
    ]);
    for (const m of (sms.data ?? []) as { lead_id: string; body: string; direction: string; created_at: string; meta: Record<string, unknown> | null }[]) {
      if (!lastSms.has(m.lead_id) && !(m.meta && m.meta.type === "booking_confirmed")) {
        lastSms.set(m.lead_id, {
          body: str(m.body),
          direction: m.direction,
          created_at: m.created_at,
          ai: Boolean(m.meta && m.meta.ai_generated),
        });
      }
    }
    for (const c of (calls.data ?? []) as unknown as CallLite[]) {
      if (!lastCall.has(c.lead_id)) lastCall.set(c.lead_id, c);
    }
  }

  const now = Date.now();
  return {
    now: new Date(now).toISOString(),
    leads: leads.map((l) => {
      const claim = liveClaim(l, now);
      const call = lastCall.get(l.id);
      const sms = lastSms.get(l.id);
      return {
        id: l.id,
        name: str(l.name) || "Unnamed lead",
        email: str(l.email),
        phone: str(l.phone),
        property: propertyLabel(l),
        source: str(l.source),
        status: l.status,
        created_at: l.created_at,
        call_booking: str(l.call_booking),
        is_new: isNewForSetters(l, now),
        claim: claim ? { name: claim.name, since: claim.since, mine: claim.user_id === user.id } : null,
        last_sms: sms || null,
        last_call: call ? publicCall(call, user.id) : null,
      };
    }),
  };
}

export async function setterThread(user: StaffUser, leadId: string) {
  const sb = db();
  const [{ data: smsRows }, { data: callRows }] = await Promise.all([
    sb
      .from("lead_sms_messages")
      .select("id, created_at, direction, body, meta")
      .eq("lead_id", leadId)
      .order("created_at", { ascending: true })
      .limit(300),
    sb.from("lead_calls").select(CALL_COLS).eq("lead_id", leadId).order("created_at", { ascending: true }).limit(100),
  ]);
  return {
    messages: ((smsRows ?? []) as { id: string; created_at: string; direction: string; body: string; meta: Record<string, unknown> | null }[]).map(
      (m) => ({
        id: m.id,
        created_at: m.created_at,
        direction: m.direction,
        body: str(m.body),
        kind: m.meta?.type === "booking_confirmed" ? "booking" : m.meta?.booking_confirm_sms ? "confirm" : m.meta?.ai_generated ? "ai" : m.meta?.pre_call ? "pre_call" : m.direction === "outbound" ? "human" : "lead",
      }),
    ),
    calls: ((callRows ?? []) as unknown as CallLite[]).map((c) => publicCall(c, user.id)),
  };
}

/* ------------------------------------------------------------------ claim + calls */

async function setterDialPhone(user: StaffUser): Promise<string | null> {
  const sb = db();
  const { data } = await sb.from("pm_team_members").select("name, phone").limit(200);
  const row = ((data ?? []) as { name: string; phone: string | null }[]).find(
    (r) => str(r.name).toLowerCase() === user.display_name.trim().toLowerCase(),
  );
  const fromRoster = toE164(str(row?.phone));
  if (fromRoster) return fromRoster;
  const { data: me } = await sb.from("staff_users").select("alert_phone").eq("id", user.id).maybeSingle();
  return toE164(str((me as { alert_phone?: string } | null)?.alert_phone));
}

export async function claimLead(
  leadId: string,
  user: StaffUser,
): Promise<{ ok: boolean; holder: string; since: string | null }> {
  const { data, error } = await db().rpc("claim_lead_for_call", {
    p_lead_id: leadId,
    p_user_id: user.id,
    p_name: user.display_name.trim(),
    p_ttl_seconds: CLAIM_TTL_SECONDS,
  });
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { ok: boolean; holder_id: string | null; holder_name: string; holder_since: string | null }
    | undefined;
  if (!row) return { ok: false, holder: "", since: null };
  return { ok: Boolean(row.ok), holder: str(row.holder_name), since: row.holder_since };
}

async function releaseClaim(leadId: string, user: StaffUser): Promise<void> {
  await db().rpc("release_lead_claim", { p_lead_id: leadId, p_user_id: user.id });
}

export async function setterStartCall(user: StaffUser, leadId: string) {
  const env = twilioEnv();
  if (!isTwilioConfigured(env)) return { ok: false as const, error: "Calling is not set up yet." };
  const operatorPhone = await setterDialPhone(user);
  if (!operatorPhone) {
    return {
      ok: false as const,
      error: "Your phone number isn't set. Add it in Settings, or ask Ryan or Shane to add it on Team.",
    };
  }

  const claim = await claimLead(leadId, user);
  if (!claim.ok) {
    return { ok: false as const, claimed_by: claim.holder || "Another setter", since: claim.since };
  }

  // Billable time starts here: the server's clock when Call was pressed.
  const dialStartedAt = new Date().toISOString();
  const { startClickToCall } = await import("../clickToCall.js");
  const started = await startClickToCall({ leadId, operatorPhone, env });
  if (!started.ok || !started.callId) {
    await releaseClaim(leadId, user).catch(() => undefined);
    return { ok: false as const, error: started.error || "Could not start the call." };
  }

  const sb = db();
  await sb
    .from("lead_calls")
    .update({ setter_user_id: user.id, setter_name: user.display_name.trim(), dial_started_at: dialStartedAt })
    .eq("id", started.callId);
  await sb.from("leads").update({ claim_call_id: started.callId }).eq("id", leadId).eq("claimed_by_user_id", user.id);
  return { ok: true as const, call_id: started.callId, dial_started_at: dialStartedAt };
}

type OwnCall = CallLite & {
  lead_id: string;
  call_sid: string | null;
  conference_name: string | null;
  transfer_status: string | null;
  error: string | null;
  meta: Record<string, unknown> | null;
};

async function ownCall(user: StaffUser, callId: string): Promise<OwnCall | null> {
  const { data } = await db()
    .from("lead_calls")
    .select(`${CALL_COLS}, call_sid, conference_name, transfer_status, error, meta`)
    .eq("id", callId)
    .maybeSingle();
  const row = data as unknown as
    | (CallLite & {
        call_sid: string | null;
        conference_name: string | null;
        transfer_status: string | null;
        error: string | null;
        meta: Record<string, unknown> | null;
      })
    | null;
  if (!row || row.setter_user_id !== user.id) return null;
  return row;
}

export async function setterCallState(user: StaffUser, callId: string) {
  const row = await ownCall(user, callId);
  if (!row) return null;
  const m = row.meta || {};
  return {
    ...publicCall(row, user.id),
    status: row.status,
    transfer_status: row.transfer_status ?? null,
    error: row.error ?? null,
    ryan_ask_at: typeof m.ryan_ask_at === "string" ? m.ryan_ask_at : null,
    ryan_ask_body: typeof m.ryan_ask_body === "string" ? m.ryan_ask_body : "",
    ryan_reply: m.ryan_reply === "yes" || m.ryan_reply === "no" ? m.ryan_reply : null,
    server_now: new Date().toISOString(),
  };
}

export async function setterCallAction(user: StaffUser, callId: string, action: string, value?: unknown) {
  const row = await ownCall(user, callId);
  if (!row) return { ok: false, error: "Call not found." };
  const env = twilioEnv();
  const { endCrmCall, leaveCrmCall, transferCrmCall, cancelCrmTransfer } = await import("../clickToCall.js");
  if (action === "cancel_transfer") return cancelCrmTransfer({ leadId: row.lead_id, env });
  if (action === "end") return endCrmCall({ leadId: row.lead_id, env });
  if (action === "transfer") return transferCrmCall({ leadId: row.lead_id, env });
  if (action === "leave") {
    // Leaving after a transfer: Ryan keeps the call. The Twilio callback on the setter's leg stops their time.
    const left = await leaveCrmCall({ leadId: row.lead_id, env });
    if (left.ok) {
      await db()
        .from("lead_calls")
        .update({ outcome: "transferred", outcome_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("outcome", null);
    }
    return { ok: left.ok, error: left.error };
  }
  if (action === "mute") return muteSetterLeg(row, value === true);
  return { ok: false, error: "Unknown call action." };
}

async function muteSetterLeg(
  row: { call_sid: string | null; conference_name: string | null; id: string },
  muted: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  if (!sid || !token || !row.call_sid) return { ok: false, error: "Call not connected." };
  const auth = `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`;
  const base = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}`;
  const name = row.conference_name || `mrg-${row.id}`;
  const list = await fetch(
    `${base}/Conferences.json?FriendlyName=${encodeURIComponent(name)}&Status=in-progress`,
    { headers: { Authorization: auth } },
  );
  const conf = ((await list.json().catch(() => ({}))) as { conferences?: { sid: string }[] }).conferences?.[0];
  if (!conf) return { ok: false, error: "Call not connected yet." };
  const res = await fetch(`${base}/Conferences/${conf.sid}/Participants/${encodeURIComponent(row.call_sid)}.json`, {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ Muted: muted ? "true" : "false" }),
  });
  return res.ok ? { ok: true } : { ok: false, error: "Could not change mute." };
}

/* ------------------------------------------------------------------ outcome + booking */

export async function setterOpenSlots() {
  const { listCalendarSlots } = await import("../crmCalendar.js");
  const r = await listCalendarSlots();
  return { slots: r.slots.slice(0, 40), error: r.error };
}

export async function setterSaveOutcome(
  user: StaffUser,
  input: { callId: string; outcome: string; note: string; slot?: { start: string; end: string } | null },
): Promise<{ ok: boolean; error?: string; label?: string }> {
  const row = await ownCall(user, input.callId);
  if (!row) return { ok: false, error: "Call not found." };
  const outcome = input.outcome as Outcome;
  if (!(OUTCOMES as readonly string[]).includes(outcome) || outcome === "transferred") {
    return { ok: false, error: "Pick an outcome." };
  }
  if (!row.answered_at && !UNANSWERED_OK.has(outcome)) {
    return { ok: false, error: "Nobody answered, so pick No answer or Left voicemail." };
  }
  const note = str(input.note).slice(0, 1000);
  const sb = db();
  const { getLeadById, updateLeadCrm } = await import("../leadStore.js");
  const lead = await getLeadById(row.lead_id);
  if (!lead) return { ok: false, error: "Lead not found." };

  let label = "";
  let slotIso: string | null = null;
  if (outcome === "booked") {
    if (!input.slot?.start || !input.slot?.end) return { ok: false, error: "Pick one of Ryan's times." };
    const { bookCalendarSlot } = await import("../crmCalendar.js");
    const booked = await bookCalendarSlot({
      leadId: lead.id,
      slot: { start: input.slot.start, end: input.slot.end },
      leadName: lead.name,
      leadEmail: lead.email,
      leadPhone: lead.phone,
      bookedBy: "setter",
      bookedByName: user.display_name.trim(),
    });
    if (!booked.ok) return { ok: false, error: booked.error };
    label = booked.label;
    // The lead gets the confirmation text right away (Ryan availability design, board "Booked").
    const { sendBookingConfirmationSms } = await import("../crmCalendar.js");
    await sendBookingConfirmationSms({
      leadName: str(lead.name).split(/\s+/)[0] || "there",
      leadPhone: lead.phone,
      label,
      leadId: lead.id,
    }).catch(() => undefined);
    slotIso = new Date(input.slot.start).toISOString();
  }

  await sb
    .from("lead_calls")
    .update({ outcome, outcome_note: note, outcome_at: new Date().toISOString(), booked_slot_iso: slotIso })
    .eq("id", row.id);

  const LABEL: Record<Outcome, string> = {
    booked: "Booked next call",
    call_back: "Call back later",
    voicemail: "Left voicemail",
    no_answer: "No answer",
    not_interested: "Not interested",
    wrong_number: "Wrong number",
    transferred: "Transferred to Ryan",
  };
  const stamp = new Date().toLocaleString("en-CA", { timeZone: CALL_TZ });
  const line = `[Setter call ${stamp}] ${user.display_name.trim()} · ${LABEL[outcome]}${label ? ` · ${label}` : ""}${note ? ` · ${note}` : ""}`;
  const prev = str(lead.whats_next);
  const locked = lead.status === "won" || lead.status === "skip" || lead.status === "booked";
  const statusPatch =
    outcome === "not_interested" || outcome === "wrong_number"
      ? locked
        ? {}
        : { status: "low_fit" as const }
      : lead.status === "new" && outcome !== "booked"
        ? { status: "engaging" as const }
        : {};
  await updateLeadCrm(lead.id, { whatsNext: prev ? `${line}\n${prev}`.slice(0, 900) : line, ...statusPatch }).catch(
    () => undefined,
  );
  return { ok: true, label };
}

export async function setterSendSms(user: StaffUser, leadId: string, body: string) {
  const { sendCustomSmsToLead } = await import("../followUpStore.js");
  const r = await sendCustomSmsToLead(leadId, body, twilioEnv());
  if (r.ok) {
    console.info("[setter] sms sent", { by: user.id, lead: leadId });
  }
  return { ok: r.ok, error: r.error };
}

/* ------------------------------------------------------------------ my time */

async function billableSum(userId: string, from: string, to: string): Promise<number> {
  const { data, error } = await db()
    .from("lead_calls")
    .select("billable_seconds")
    .eq("setter_user_id", userId)
    .gte("dial_started_at", from)
    .lt("dial_started_at", to)
    .limit(5000);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { billable_seconds: number | null }[]).reduce((s, r) => s + (r.billable_seconds || 0), 0);
}

export async function setterMyTime(user: StaffUser, period: Period) {
  const range = periodRange(period);
  const week = period === "week" ? range : periodRange("week");
  const [seconds, weekSeconds] = await Promise.all([
    billableSum(user.id, range.from, range.to),
    period === "week" ? Promise.resolve(-1) : billableSum(user.id, week.from, week.to),
  ]);
  return {
    period,
    from: range.from,
    to: range.to,
    billable_seconds: seconds,
    week_billable_seconds: weekSeconds < 0 ? seconds : weekSeconds,
  };
}

/* ------------------------------------------------------------------ settings + alerts */

export async function setterSettings(user: StaffUser) {
  const sb = db();
  const [{ data }, { count }] = await Promise.all([
    sb.from("staff_users").select("alert_push, alert_sms, alert_phone").eq("id", user.id).maybeSingle(),
    sb.from("staff_push_subscriptions").select("id", { count: "exact", head: true }).eq("staff_user_id", user.id),
  ]);
  const row = (data ?? {}) as { alert_push?: boolean; alert_sms?: boolean; alert_phone?: string };
  const { vapidPublicKey, isWebPushConfigured } = await import("./webPush.js");
  return {
    alert_push: row.alert_push !== false,
    alert_sms: Boolean(row.alert_sms),
    alert_phone: str(row.alert_phone),
    push_devices: count || 0,
    push_public_key: isWebPushConfigured() ? vapidPublicKey() : "",
    name: user.display_name,
    email: user.email,
  };
}

export async function setterSaveSettings(
  user: StaffUser,
  input: { alert_push?: unknown; alert_sms?: unknown; alert_phone?: unknown },
): Promise<{ ok: boolean; error?: string }> {
  const patch: Record<string, unknown> = {};
  if (typeof input.alert_push === "boolean") patch.alert_push = input.alert_push;
  if (typeof input.alert_sms === "boolean") patch.alert_sms = input.alert_sms;
  if (input.alert_phone !== undefined) {
    const raw = str(input.alert_phone);
    if (raw) {
      const e164 = toE164(raw);
      if (!e164) return { ok: false, error: "Enter a valid mobile number." };
      patch.alert_phone = e164;
    } else {
      patch.alert_phone = "";
    }
  }
  if (!Object.keys(patch).length) return { ok: true };
  const { error } = await db().from("staff_users").update(patch).eq("id", user.id);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function setterSavePushSubscription(
  user: StaffUser,
  sub: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } },
  userAgent: string,
): Promise<{ ok: boolean; error?: string }> {
  const endpoint = str(sub.endpoint);
  const p256dh = str(sub.keys?.p256dh);
  const auth = str(sub.keys?.auth);
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return { ok: false, error: "Browser alert setup failed." };
  const { error } = await db()
    .from("staff_push_subscriptions")
    .upsert(
      { staff_user_id: user.id, endpoint, p256dh, auth, user_agent: userAgent.slice(0, 300), failed_at: null },
      { onConflict: "endpoint" },
    );
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function setterDeletePushSubscription(user: StaffUser, endpoint: string): Promise<void> {
  await db().from("staff_push_subscriptions").delete().eq("staff_user_id", user.id).eq("endpoint", str(endpoint));
}

export async function setterTestText(user: StaffUser): Promise<{ ok: boolean; error?: string }> {
  const env = twilioEnv();
  if (!isTwilioConfigured(env)) return { ok: false, error: "Texting is not set up yet." };
  const { data } = await db().from("staff_users").select("alert_phone").eq("id", user.id).maybeSingle();
  const to = toE164(str((data as { alert_phone?: string } | null)?.alert_phone));
  if (!to) return { ok: false, error: "Save a mobile number first." };
  const { sendTwilioSms } = await import("../twilioSms.js");
  const r = await sendTwilioSms({
    accountSid: env.TWILIO_ACCOUNT_SID!.trim(),
    authToken: env.TWILIO_AUTH_TOKEN!.trim(),
    from: env.TWILIO_PHONE_NUMBER!.trim(),
    to,
    body: "Mandel Realty: test alert. New lead texts will come to this number.",
  });
  return { ok: r.ok, error: r.ok ? undefined : r.error || "Text failed." };
}

/** Active setters: roster type appointment_setter with an active login. */
export async function listActiveSetters(): Promise<
  { id: string; display_name: string; alert_push: boolean; alert_sms: boolean; alert_phone: string; email: string; slug: string; last_login_at: string | null }[]
> {
  const sb = db();
  const { data: roster } = await sb.from("pm_team_members").select("name, staff_type").eq("staff_type", SETTER_TYPE);
  const names = new Set(((roster ?? []) as { name: string }[]).map((r) => str(r.name).toLowerCase()).filter(Boolean));
  if (!names.size) return [];
  const { data } = await sb
    .from("staff_users")
    .select("id, display_name, email, slug, last_login_at, active, deactivated_at, alert_push, alert_sms, alert_phone");
  return ((data ?? []) as Record<string, unknown>[])
    .filter((u) => u.active !== false && !u.deactivated_at && names.has(str(u.display_name).toLowerCase()))
    .map((u) => ({
      id: String(u.id),
      display_name: str(u.display_name),
      email: str(u.email),
      slug: str(u.slug),
      last_login_at: u.last_login_at ? String(u.last_login_at) : null,
      alert_push: u.alert_push !== false,
      alert_sms: Boolean(u.alert_sms),
      alert_phone: str(u.alert_phone),
    }));
}

/**
 * New lead → browser push to every active setter, plus a text to setters who turned text alerts on and
 * saved a number. Sends once per lead (setter_alert_sent_at). Never emails. Never throws.
 */
export async function alertSettersNewLead(input: { leadId: string; name: string; source?: string; city?: string }) {
  try {
    const sb = db();
    const { data: claimed } = await sb
      .from("leads")
      .update({ setter_alert_sent_at: new Date().toISOString() })
      .eq("id", input.leadId)
      .is("setter_alert_sent_at", null)
      .select("id");
    if (!(claimed ?? []).length) return;

    const setters = await listActiveSetters();
    if (!setters.length) return;
    const rawSource = str(input.source);
    const source = /^meta/i.test(rawSource) ? "Meta ad" : rawSource;
    const where = [source, str(input.city)].filter(Boolean).join(" · ");
    const title = `New lead: ${str(input.name) || "New lead"}`;
    const body = `${where ? `${where}. ` : ""}Tap to call.`;

    const { sendWebPush, isWebPushConfigured } = await import("./webPush.js");
    if (isWebPushConfigured()) {
      const pushIds = setters.filter((s) => s.alert_push).map((s) => s.id);
      if (pushIds.length) {
        const { data: subs } = await sb
          .from("staff_push_subscriptions")
          .select("id, staff_user_id, endpoint, p256dh, auth")
          .in("staff_user_id", pushIds);
        await Promise.all(
          ((subs ?? []) as { id: string; endpoint: string; p256dh: string; auth: string; staff_user_id: string }[]).map(async (s) => {
            const slug = setters.find((x) => x.id === s.staff_user_id)?.slug || "";
            const r = await sendWebPush(s, { title, body, leadId: input.leadId, url: `/team/${slug}?lead=${input.leadId}` });
            if (r.gone) await sb.from("staff_push_subscriptions").delete().eq("id", s.id);
            else if (r.ok) await sb.from("staff_push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", s.id);
            else await sb.from("staff_push_subscriptions").update({ failed_at: new Date().toISOString() }).eq("id", s.id);
          }),
        );
      }
    }

    const env = twilioEnv();
    if (isTwilioConfigured(env)) {
      const { sendTwilioSms } = await import("../twilioSms.js");
      for (const s of setters) {
        const to = s.alert_sms ? toE164(s.alert_phone) : null;
        if (!to) continue;
        await sendTwilioSms({
          accountSid: env.TWILIO_ACCOUNT_SID!.trim(),
          authToken: env.TWILIO_AUTH_TOKEN!.trim(),
          from: env.TWILIO_PHONE_NUMBER!.trim(),
          to,
          body: `Mandel Realty: ${title}. ${where ? `${where}. ` : ""}Open your portal to call.`,
        }).catch(() => undefined);
      }
    }
  } catch (err) {
    console.error("[setter-alerts]", err);
  }
}

/* ------------------------------------------------------------------ partner-only numbers */

function median(nums: number[]): number | null {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

type StatCall = {
  id: string;
  lead_id: string;
  setter_user_id: string;
  dial_started_at: string | null;
  created_at: string;
  answered_at: string | null;
  ended_at: string | null;
  setter_left_at: string | null;
  billable_seconds: number | null;
  talk_seconds: number | null;
  outcome: string | null;
  recording_url: string | null;
};

async function periodCalls(from: string, to: string, setterId?: string): Promise<StatCall[]> {
  let q = db()
    .from("lead_calls")
    .select("id, lead_id, setter_user_id, dial_started_at, created_at, answered_at, ended_at, setter_left_at, billable_seconds, talk_seconds, outcome, recording_url")
    .not("setter_user_id", "is", null)
    .gte("dial_started_at", from)
    .lt("dial_started_at", to)
    .order("dial_started_at", { ascending: false })
    .limit(5000);
  if (setterId) q = q.eq("setter_user_id", setterId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as StatCall[];
}

async function firstCalls(from: string, to: string, setterId?: string) {
  let q = db()
    .from("leads")
    .select("id, name, created_at, first_setter_call_at, first_setter_user_id")
    .not("first_setter_user_id", "is", null)
    .gte("first_setter_call_at", from)
    .lt("first_setter_call_at", to)
    .limit(5000);
  if (setterId) q = q.eq("first_setter_user_id", setterId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; name: string; created_at: string; first_setter_call_at: string; first_setter_user_id: string }[]).map(
    (l) => ({
      ...l,
      wait_seconds: Math.max(0, Math.round((new Date(l.first_setter_call_at).getTime() - new Date(l.created_at).getTime()) / 1000)),
    }),
  );
}

function summarize(calls: StatCall[], firsts: { wait_seconds: number }[]) {
  const reached = new Set(calls.filter((c) => c.answered_at).map((c) => c.lead_id));
  const booked = new Set(calls.filter((c) => c.outcome === "booked").map((c) => c.lead_id));
  const waits = firsts.map((f) => f.wait_seconds);
  const med = median(waits);
  return {
    billable_seconds: calls.reduce((s, c) => s + (c.billable_seconds || 0), 0),
    talk_seconds: calls.reduce((s, c) => s + (c.talk_seconds || 0), 0),
    calls: calls.length,
    answered: calls.filter((c) => c.answered_at).length,
    reached: reached.size,
    booked: booked.size,
    booking_rate: reached.size ? Math.round((booked.size / reached.size) * 100) : null,
    median_speed_seconds: med,
    slowest_speed_seconds: waits.length ? Math.max(...waits) : null,
    slow: med != null && med > SLOW_MINUTES * 60,
  };
}

export async function setterStats(period: Period) {
  const range = periodRange(period);
  const [setters, calls, firsts] = await Promise.all([
    listActiveSetters(),
    periodCalls(range.from, range.to),
    firstCalls(range.from, range.to),
  ]);
  return {
    period,
    from: range.from,
    to: range.to,
    slow_minutes: SLOW_MINUTES,
    setters: setters.map((s) => ({
      staff_user_id: s.id,
      name: s.display_name,
      ...summarize(
        calls.filter((c) => c.setter_user_id === s.id),
        firsts.filter((f) => f.first_setter_user_id === s.id),
      ),
    })),
  };
}

export async function setterProfile(staffUserId: string, period: Period) {
  const range = periodRange(period);
  const [calls, firsts] = await Promise.all([
    periodCalls(range.from, range.to, staffUserId),
    firstCalls(range.from, range.to, staffUserId),
  ]);
  const leadIds = [...new Set([...calls.map((c) => c.lead_id), ...firsts.map((f) => f.id)])];
  const names = new Map<string, string>();
  if (leadIds.length) {
    const { data } = await db().from("leads").select("id, name").in("id", leadIds);
    for (const l of (data ?? []) as { id: string; name: string }[]) names.set(l.id, str(l.name) || "Unnamed lead");
  }
  return {
    period,
    from: range.from,
    to: range.to,
    slow_minutes: SLOW_MINUTES,
    summary: summarize(calls, firsts),
    first_calls: firsts
      .sort((a, b) => b.wait_seconds - a.wait_seconds)
      .map((f) => ({ lead_id: f.id, lead_name: names.get(f.id) || str(f.name), arrived_at: f.created_at, first_call_at: f.first_setter_call_at, wait_seconds: f.wait_seconds })),
    calls: calls.map((c) => ({
      id: c.id,
      lead_id: c.lead_id,
      lead_name: names.get(c.lead_id) || "Lead",
      dial_started_at: c.dial_started_at || c.created_at,
      answered_at: c.answered_at,
      ended_at: c.setter_left_at || c.ended_at,
      left_at: c.setter_left_at,
      billable_seconds: c.billable_seconds,
      talk_seconds: c.talk_seconds,
      outcome: c.outcome,
      has_recording: Boolean(c.recording_url),
    })),
  };
}

/** Admin CRM "Not called yet": new leads no setter has called. */
export async function notCalledYet() {
  const since = new Date(Date.now() - NEW_LEAD_WINDOW_DAYS * 86_400_000).toISOString();
  const { data, error } = await db()
    .from("leads")
    .select("id, created_at")
    .eq("status", "new")
    .is("first_setter_call_at", null)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  return { now: new Date().toISOString(), slow_minutes: SLOW_MINUTES, leads: (data ?? []) as { id: string; created_at: string }[] };
}
