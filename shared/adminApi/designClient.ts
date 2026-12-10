/**
 * Public client confirmation API (the token in the link is the only credential).
 * Mounted at /api/design → /api/admin?section=design_client
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { clientDecide, clientView } from "../pm/designStore.js";

function readBody(req: VercelRequest): Record<string, unknown> {
  const raw = req.body;
  if (raw == null) return {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return raw as Record<string, unknown>;
}

export default async function handleDesignClient(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  const body = readBody(req);
  const token = (typeof req.query.token === "string" ? req.query.token : typeof body.token === "string" ? body.token : "").trim();
  try {
    if ((req.method || "GET").toUpperCase() === "POST") {
      const decisions = Array.isArray(body.decisions) ? (body.decisions as { id: string; decision: "yes" | "no"; comment?: string }[]) : [];
      return res.status(200).json(await clientDecide(token, decisions));
    }
    return res.status(200).json(await clientView(token));
  } catch (e) {
    return res.status(500).json({ ok: false, error: e instanceof Error ? e.message : "Something went wrong." });
  }
}
