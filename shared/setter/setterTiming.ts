/**
 * Setter call timing. Every time here is server time recorded when Twilio reports a status callback
 * (or when the setter pressed Call, recorded by the server). The browser never supplies a time.
 *
 *   billable = dial_started_at → setter_left_at   (unanswered attempts count)
 *   talk     = answered_at     → setter_left_at   (0 if the lead never answered)
 *
 * setter_left_at is the setter's own phone leg reaching a final status: they hung up, pressed End call,
 * or left after a transfer to Ryan. The lead and Ryan may stay on after that; it doesn't count.
 */
import { getSupabaseAdmin } from "../supabase.js";
import { updateTwilioCall } from "../twilioVoice.js";

export const CLAIM_TTL_SECONDS = 60 * 60;

const TERMINAL = new Set(["completed", "busy", "no-answer", "failed", "canceled"]);
const ANSWERED = new Set(["in-progress", "answered"]);

type SetterCallRow = {
  id: string;
  lead_id: string;
  call_sid: string | null;
  dial_call_sid: string | null;
  transfer_call_sid: string | null;
  setter_user_id: string | null;
  dial_started_at: string | null;
  answered_at: string | null;
  setter_left_at: string | null;
  ended_at: string | null;
};

export function secondsBetween(fromIso: string | null, toIso: string | null): number {
  if (!fromIso || !toIso) return 0;
  const ms = new Date(toIso).getTime() - new Date(fromIso).getTime();
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 1000)) : 0;
}

/** Billable and talk seconds for a finished setter leg. */
export function setterSeconds(row: {
  dial_started_at: string | null;
  answered_at: string | null;
  setter_left_at: string | null;
}): { billable: number; talk: number } {
  const billable = secondsBetween(row.dial_started_at, row.setter_left_at);
  const talk =
    row.answered_at && row.setter_left_at && row.answered_at < row.setter_left_at
      ? secondsBetween(row.answered_at, row.setter_left_at)
      : 0;
  return { billable, talk };
}

async function releaseClaimForCall(leadId: string, callId: string): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) return;
  await sb
    .from("leads")
    .update({
      claimed_by_user_id: null,
      claimed_by_name: "",
      claimed_at: null,
      claim_expires_at: null,
      claim_call_id: null,
    })
    .eq("id", leadId)
    .eq("claim_call_id", callId);
}

/**
 * Called from the Twilio status webhook after the existing CRM handling. No-op for calls that a
 * setter didn't start (Ryan / Shane click-to-call is untouched).
 */
export async function applySetterTiming(input: {
  callId: string;
  callStatus: string;
  leg?: string;
}): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) return;
  const { data, error } = await sb
    .from("lead_calls")
    .select(
      "id, lead_id, call_sid, dial_call_sid, transfer_call_sid, setter_user_id, dial_started_at, answered_at, setter_left_at, ended_at",
    )
    .eq("id", input.callId)
    .maybeSingle();
  if (error || !data) return;
  const row = data as SetterCallRow;
  if (!row.setter_user_id) return;

  const status = input.callStatus.toLowerCase();
  const isLead = input.leg === "lead";
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  let release = false;
  let hangUpSetter = false;

  if (isLead && ANSWERED.has(status) && !row.answered_at) {
    patch.answered_at = now;
  }

  if (!isLead && TERMINAL.has(status) && !row.setter_left_at) {
    const left = { ...row, setter_left_at: now };
    const secs = setterSeconds(left);
    patch.setter_left_at = now;
    patch.billable_seconds = secs.billable;
    patch.talk_seconds = secs.talk;
    // The lead was never dialed (setter didn't pick up) or already gone: the call is over.
    if (!row.dial_call_sid || row.ended_at) {
      release = true;
      if (!row.ended_at) patch.ended_at = now;
    }
  }

  if (isLead && TERMINAL.has(status)) {
    if (!row.ended_at) patch.ended_at = now;
    release = true;
    // Lead rang out or hung up and nobody else is on: drop the setter's leg so their time stops.
    if (!row.setter_left_at && !(row.transfer_call_sid || "").trim()) hangUpSetter = true;
  }

  if (Object.keys(patch).length) {
    await sb.from("lead_calls").update(patch).eq("id", row.id);
  }

  if (release) {
    await releaseClaimForCall(row.lead_id, row.id);
  } else {
    // Any callback proves the call is alive: push the safety timeout out.
    await sb
      .from("leads")
      .update({ claim_expires_at: new Date(Date.now() + CLAIM_TTL_SECONDS * 1000).toISOString() })
      .eq("id", row.lead_id)
      .eq("claim_call_id", row.id);
  }

  if (hangUpSetter && row.call_sid) {
    const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    if (accountSid && authToken) {
      await updateTwilioCall({ accountSid, authToken, callSid: row.call_sid, status: "completed" }).catch(
        () => undefined,
      );
    }
  }
}
