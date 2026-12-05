import type { VercelRequest, VercelResponse } from "@vercel/node";
import { processDueFollowups } from "../../shared/followUpStore.js";
import { processUnansweredReviews } from "../../shared/pm/reviewReply/store.js";
import { runNightlyDream } from "../../shared/copilot/memoryFiles.js";
import { runScheduledSkills } from "../../shared/copilot/skillRunner.js";
import { runWatch } from "../../shared/copilot/watch.js";
import { runCopilotPass } from "../../shared/copilot/pass.js";
import { withCopilotScope } from "../../shared/copilot/hospitableConnection.js";
import { syncHospitableReservations } from "../../shared/pm/reservationStore.js";

// Saved skills run inside this call, so it gets the longest limit the plan allows.
export const config = { maxDuration: 300 };

function authorized(req: VercelRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    // Allow Vercel Cron invocations without secret only if CRON_SECRET unset (dev).
    // Prefer setting CRON_SECRET in production.
    const vercelCron = req.headers["x-vercel-cron"];
    return Boolean(vercelCron) || process.env.NODE_ENV !== "production";
  }
  const header = String(req.headers.authorization ?? "");
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  const query = typeof req.query.secret === "string" ? req.query.secret : "";
  return bearer === secret || query === secret;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!authorized(req)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  // The watch loop (vercel.json, every 15 minutes): the agent looks over the business and surfaces what needs a partner.
  // It only proposes. Items land in the Overview's Decisions queue; nothing is sent.
  if (req.query.job === "watch") {
    return withCopilotScope(async () => {
      try {
        return res.status(200).json({ ok: true, watch: await runWatch(undefined, { adaptive: true }) });
      } catch (err) {
        const error = err instanceof Error ? err.message : "The watch loop failed";
        console.error("[cron/follow-ups] watch", error);
        return res.status(500).json({ ok: false, error });
      }
    });
  }

  // Daily Hospitable sync (vercel.json, 08:00 UTC = 3:00 AM Toronto EST): last month, this month and the
  // months ahead, so new, changed and cancelled bookings land in earnings and billing without opening each property.
  if (req.query.job === "hospitable") {
    try {
      return res.status(200).json({ ok: true, hospitable: await syncHospitableReservations({ lookbackMonths: 2 }) });
    } catch (err) {
      const error = err instanceof Error ? err.message : "Hospitable sync failed";
      console.error("[cron/follow-ups] hospitable", error);
      return res.status(500).json({ ok: false, error });
    }
  }

  // Copilot cron (vercel.json): 5:00 AM and 1:00 PM Toronto (EDT), via 09:00 and 17:00 UTC.
  // Skills start once that morning. Checks and connector health run both times. Nothing is sent.
  if (req.query.job === "copilot") {
    return withCopilotScope(async () => {
    try {
      const copilot = await runScheduledSkills();
      const checks = await runCopilotPass().then(() => ({ ok: true })).catch((err: unknown) => ({
        ok: false,
        error: err instanceof Error ? err.message : "Copilot checks failed",
      }));
      const dream = await runNightlyDream().catch(() => ({ wrote: null }));
      return res.status(200).json({ ok: true, copilot, checks, dream });
    } catch (err) {
      const error = err instanceof Error ? err.message : "Copilot skills failed";
      console.error("[cron/follow-ups] copilot", error);
      return res.status(500).json({ ok: false, error });
    }
    });
  }

  const followUps = await processDueFollowups({
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_PHONE_NUMBER: process.env.TWILIO_PHONE_NUMBER,
    limit: 30,
  });

  // Same Hobby function as follow-ups — avoid a 13th serverless route.
  let reviews: { synced?: number; drafted?: number; skipped?: number; error?: string } =
    {};
  try {
    reviews = await processUnansweredReviews({
      notify: true,
      skipSync: false,
      syncMode: "full",
      maxDrafts: 4,
      skipContext: false,
    });
  } catch (err) {
    reviews = {
      error: err instanceof Error ? err.message : "Review reply cron failed",
    };
    console.error("[cron/follow-ups] review replies", reviews.error);
  }

  return res.status(200).json({ ok: true, follow_ups: followUps, reviews });
}
