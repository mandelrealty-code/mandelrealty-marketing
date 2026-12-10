import type { VercelRequest, VercelResponse } from "@vercel/node";
import handleDashboard from "../shared/adminApi/dashboard.js";
import handleKnowledge from "../shared/adminApi/knowledge.js";
import handleLeads from "../shared/adminApi/leads.js";
import handleOpsHubWebhook from "../shared/adminApi/opsHubWebhook.js";
import handleCopilot from "../shared/adminApi/copilot.js";
import handleGmail from "../shared/adminApi/gmail.js";
import handleOutlook from "../shared/adminApi/outlook.js";
import handlePm from "../shared/adminApi/pm.js";
import handleQbo from "../shared/adminApi/qbo.js";
import handleSession from "../shared/adminApi/session.js";
import handleSettings from "../shared/adminApi/settings.js";
import handleSign from "../shared/adminApi/sign.js";
import handleDesignClient from "../shared/adminApi/designClient.js";
import { rejectIfNotAdminHost } from "../shared/adminHost.js";

/** Hobby allows 5 minutes. Opening the live browser needs more than a minute. */
export const config = { maxDuration: 300 };
/**
 * Single admin serverless function (Hobby plan ≤12 functions).
 * Paths are rewritten in vercel.json:
 *   /api/admin/leads|settings|knowledge|session|pm → /api/admin?section=…
 *   /api/webhooks/ops-hub → /api/admin?section=ops_hub
 * Bound to admin hostname only — never on marketing www (VA / public).
 */

function sectionOf(req: VercelRequest): string {
  const q = req.query.section;
  if (typeof q === "string" && q.trim()) return q.trim().toLowerCase();

  const url = String(req.url || "");
  if (url.includes("ops_hub") || url.includes("ops-hub")) return "ops_hub";
  if (url.includes("knowledge")) return "knowledge";
  if (url.includes("settings")) return "settings";
  if (url.includes("session") || url.includes("login") || url.includes("logout")) {
    return "session";
  }
  if (url.includes("/pm") || url.includes("section=pm")) return "pm";
  if (url.includes("copilot")) return "copilot";
  if (url.includes("dashboard")) return "dashboard";
  if (url.includes("leads")) return "leads";
  if (url.includes("section=design_client")) return "design_client";
  if (url.includes("/sign") || url.includes("section=sign")) return "sign";

  // Clients app hits /api/admin/pm?resource=… — after rewrite section=pm is preferred
  const resource = req.query.resource;
  if (typeof resource === "string" && resource.trim()) return "pm";

  return "";
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (rejectIfNotAdminHost(req, res)) return;

  const section = sectionOf(req);
  switch (section) {
    case "session":
      return handleSession(req, res);
    case "leads":
      return handleLeads(req, res);
    case "settings":
      return handleSettings(req, res);
    case "knowledge":
      return handleKnowledge(req, res);
    case "pm":
      return handlePm(req, res);
    case "copilot":
      return handleCopilot(req, res);
    case "dashboard":
      return handleDashboard(req, res);
    case "gmail":
      return handleGmail(req, res);
    case "outlook":
      return handleOutlook(req, res);
    case "qbo":
      return handleQbo(req, res);
    case "ops_hub":
      return handleOpsHubWebhook(req, res);
    case "sign":
      return handleSign(req, res);
    case "design_client":
      return handleDesignClient(req, res);
    default:
      return res.status(404).json({ error: "Unknown admin section." });
  }
}
