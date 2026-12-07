/**
 * /api/team?op=setter_* — the appointment setter portal. Only staff whose roster type is
 * appointment_setter get through; everyone else gets 403. Setters never reach /api/admin (that host
 * requires the partner/admin cookie), and handleTeam refuses them on every non-setter portal op.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { StaffUser } from "../pm/staffUserStore.js";
import {
  asPeriod,
  isSetter,
  setterCallAction,
  setterCallState,
  setterContacts,
  setterDeletePushSubscription,
  setterMyTime,
  setterOpenSlots,
  setterSaveOutcome,
  setterSavePushSubscription,
  setterSaveSettings,
  setterSendSms,
  setterSettings,
  setterStartCall,
  setterTestText,
  setterThread,
} from "./setterStore.js";

/** Portal ops a setter session may still use (auth plumbing). Everything else non-setter is refused. */
export const SETTER_ALLOWED_PORTAL_OPS = new Set(["", "bootstrap", "login", "logout", "set_password"]);

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export async function handleSetterOp(
  req: VercelRequest,
  res: VercelResponse,
  op: string,
  body: Record<string, unknown>,
  user: StaffUser,
) {
  if (!(await isSetter(user))) return res.status(403).json({ error: "Only appointment setters can use this." });

  if (req.method === "GET") {
    if (op === "setter_contacts") return res.status(200).json(await setterContacts(user));
    if (op === "setter_thread") {
      const leadId = str(req.query.lead_id);
      if (!leadId) return res.status(400).json({ error: "lead_id required." });
      return res.status(200).json(await setterThread(user, leadId));
    }
    if (op === "setter_call") {
      const call = await setterCallState(user, str(req.query.call_id));
      return call ? res.status(200).json({ call }) : res.status(404).json({ error: "Call not found." });
    }
    if (op === "setter_time") return res.status(200).json(await setterMyTime(user, asPeriod(req.query.period)));
    if (op === "setter_settings") return res.status(200).json(await setterSettings(user));
    if (op === "setter_slots") return res.status(200).json(await setterOpenSlots());
    if (op === "setter_ryan") {
      const { setterRyanStatus } = await import("./ryanDesk.js");
      const r = await setterRyanStatus();
      return r.ok ? res.status(200).json(r) : res.status(200).json({ ok: false, error: r.error });
    }
    return res.status(400).json({ error: "Unknown setter op." });
  }

  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  if (op === "setter_call_start") {
    const leadId = str(body.lead_id);
    if (!leadId) return res.status(400).json({ error: "lead_id required." });
    const r = await setterStartCall(user, leadId);
    if (!r.ok && "claimed_by" in r) return res.status(409).json({ error: `${r.claimed_by} is calling`, claimed_by: r.claimed_by, since: r.since });
    return r.ok ? res.status(200).json(r) : res.status(400).json({ error: r.error });
  }
  if (op === "setter_call_action") {
    const r = await setterCallAction(user, str(body.call_id), str(body.action), body.value);
    return r.ok ? res.status(200).json({ ok: true }) : res.status(400).json({ error: r.error || "Could not do that." });
  }
  if (op === "setter_outcome") {
    const slot =
      body.slot && typeof body.slot === "object"
        ? { start: str((body.slot as Record<string, unknown>).start), end: str((body.slot as Record<string, unknown>).end) }
        : null;
    const r = await setterSaveOutcome(user, {
      callId: str(body.call_id),
      outcome: str(body.outcome),
      note: str(body.note),
      slot,
    });
    return r.ok ? res.status(200).json(r) : res.status(400).json({ error: r.error });
  }
  if (op === "setter_ask_ryan") {
    const { setterAskRyan } = await import("./ryanDesk.js");
    const r = await setterAskRyan(user, str(body.call_id));
    return r.ok ? res.status(200).json(r) : res.status(400).json({ error: r.error });
  }
  if (op === "setter_book") {
    const slot = body.slot && typeof body.slot === "object" ? (body.slot as Record<string, unknown>) : {};
    const start = str(slot.start);
    const end = str(slot.end);
    if (!start || !end) return res.status(400).json({ error: "Pick one of Ryan's times." });
    const { setterBook } = await import("./ryanDesk.js");
    const r = await setterBook(user, {
      leadId: str(body.lead_id),
      slot: { start, end },
      note: str(body.note),
      callId: str(body.call_id) || undefined,
    });
    return r.ok ? res.status(200).json(r) : res.status(400).json({ error: r.error });
  }
  if (op === "setter_sms") {
    const r = await setterSendSms(user, str(body.lead_id), String(body.body ?? ""));
    return r.ok ? res.status(200).json({ ok: true }) : res.status(400).json({ error: r.error || "Text failed." });
  }
  if (op === "setter_settings_save") {
    const r = await setterSaveSettings(user, body);
    return r.ok ? res.status(200).json(await setterSettings(user)) : res.status(400).json({ error: r.error });
  }
  if (op === "setter_push_subscribe") {
    const r = await setterSavePushSubscription(
      user,
      (body.subscription ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } },
      String(req.headers["user-agent"] || ""),
    );
    return r.ok ? res.status(200).json({ ok: true }) : res.status(400).json({ error: r.error });
  }
  if (op === "setter_push_unsubscribe") {
    await setterDeletePushSubscription(user, str(body.endpoint));
    return res.status(200).json({ ok: true });
  }
  if (op === "setter_test_text") {
    const r = await setterTestText(user);
    return r.ok ? res.status(200).json({ ok: true }) : res.status(400).json({ error: r.error });
  }
  return res.status(400).json({ error: "Unknown setter op." });
}
