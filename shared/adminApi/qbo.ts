import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getSessionFromRequest, loadPartnerFromSessionToken, verifyAdminSessionToken } from "../adminAuth.js";
import {
  QBO_REDIRECT,
  QBO_SCOPE,
  QboReauth,
  discovery,
  disconnect,
  finishConnect,
  qboKeysReady,
  qboOptions,
  qboStatus,
  saveDefaults,
  type QboDefaults,
} from "../qbo/client.js";

/**
 * /api/admin/qbo/{connect|callback|disconnect|status|options|save_defaults|disconnect_now|customers|link_customer|create_customer|unlink_customer}
 * Partners only (admin session). QuickBooks data handled here never goes to Copilot.
 */

const BACK = "https://admin.mandelrealtygroup.com/settings?tab=connectors";

function secret(): string {
  return process.env.ADMIN_SESSION_SECRET?.trim() || process.env.ADMIN_PASSWORD?.trim() || "";
}

function signState(): string {
  const payload = `${Date.now()}.${randomBytes(9).toString("base64url")}`;
  return `${payload}.${createHmac("sha256", secret()).update(`qbo:${payload}`).digest("hex")}`;
}

function stateOk(state: string): boolean {
  const key = secret();
  const parts = state.split(".");
  if (!key || parts.length !== 3) return false;
  const [ts, nonce, sig] = parts;
  const age = Date.now() - Number(ts);
  if (!Number.isFinite(age) || age < 0 || age > 15 * 60 * 1000) return false;
  const expected = createHmac("sha256", key).update(`qbo:${ts}.${nonce}`).digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function signedIn(req: VercelRequest): boolean {
  return verifyAdminSessionToken(getSessionFromRequest(typeof req.headers.cookie === "string" ? req.headers.cookie : undefined));
}

async function partnerFirstName(req: VercelRequest): Promise<string> {
  try {
    const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
    return (partner?.name || "").trim().split(/\s+/)[0] || "Admin";
  } catch {
    return "Admin";
  }
}

function go(res: VercelResponse, outcome: string) {
  res.setHeader("Location", `${BACK}&qbo=${encodeURIComponent(outcome)}`);
  return res.status(302).end();
}

function fail(res: VercelResponse, e: unknown, fallback: string) {
  if (e instanceof QboReauth) return res.status(409).json({ error: e.message, reauth: true });
  return res.status(502).json({ error: e instanceof Error ? e.message : fallback });
}

export default async function handleQbo(req: VercelRequest, res: VercelResponse) {
  const op = String(req.query.op ?? "");
  res.setHeader("Cache-Control", "no-store");

  // Browser redirects (connect / callback / Intuit's disconnect link).
  if (op === "connect" || op === "callback" || op === "disconnect") {
    if (!signedIn(req)) {
      res.setHeader("Location", "https://admin.mandelrealtygroup.com/settings");
      return res.status(302).end();
    }
    if (!qboKeysReady()) return go(res, "nokeys");

    if (op === "connect") {
      try {
        const { authorization_endpoint } = await discovery();
        const url = new URL(authorization_endpoint);
        url.searchParams.set("client_id", process.env.QBO_CLIENT_ID?.trim() ?? "");
        url.searchParams.set("redirect_uri", QBO_REDIRECT);
        url.searchParams.set("response_type", "code");
        url.searchParams.set("scope", QBO_SCOPE);
        url.searchParams.set("state", signState());
        res.setHeader("Location", url.toString());
        return res.status(302).end();
      } catch {
        return go(res, "unreachable");
      }
    }

    if (op === "callback") {
      if (req.query.error) return go(res, "cancelled");
      const code = String(req.query.code ?? "");
      const realmId = String(req.query.realmId ?? "");
      if (!code || !/^\d{1,30}$/.test(realmId) || !stateOk(String(req.query.state ?? ""))) return go(res, "failed");
      try {
        await finishConnect(code, realmId, await partnerFirstName(req));
        return go(res, "connected");
      } catch (e) {
        console.warn("[qbo] connect failed", e instanceof Error ? e.message : e);
        return go(res, "failed");
      }
    }

    // Intuit sends people here after they disconnect the app from inside QuickBooks. Their tokens are already
    // revoked, so Settings will show "Reconnect". Nothing is deleted on a GET (a link can't disconnect us).
    return go(res, "disconnected");
  }

  if (!signedIn(req)) return res.status(401).json({ error: "Sign in again." });

  try {
    if (req.method === "GET" && op === "status") return res.status(200).json(await qboStatus());
    if (req.method === "GET" && op === "options") return res.status(200).json(await qboOptions());
    if (req.method === "POST" && op === "save_defaults") {
      const body = (typeof req.body === "object" && req.body ? req.body : {}) as QboDefaults;
      return res.status(200).json({ defaults: await saveDefaults(body) });
    }
    // Customers: find, create, link to an admin client. Partners only (checked above).
    if (req.method === "GET" && op === "customers") {
      const { searchCustomers } = await import("../qbo/customers.js");
      return res.status(200).json({ customers: await searchCustomers(String(req.query.q ?? "")) });
    }
    if (req.method === "POST" && (op === "link_customer" || op === "create_customer" || op === "unlink_customer")) {
      const body = (typeof req.body === "object" && req.body ? req.body : {}) as Record<string, unknown>;
      const clientId = typeof body.client_id === "string" ? body.client_id.trim() : "";
      if (!/^[0-9a-f-]{36}$/i.test(clientId)) return res.status(400).json({ error: "client_id required." });
      const c = await import("../qbo/customers.js");
      if (op === "unlink_customer") {
        await c.unlinkClient(clientId);
        return res.status(200).json({ ok: true });
      }
      let customerId = typeof body.customer_id === "string" ? body.customer_id.trim() : "";
      if (op === "create_customer") {
        const made = await c.createCustomer({ name: String(body.name ?? ""), email: String(body.email ?? "") });
        customerId = made.id;
      }
      if (!customerId) return res.status(400).json({ error: "customer_id required." });
      const customer = await c.linkClient(clientId, customerId, await partnerFirstName(req));
      return res.status(200).json({ customer });
    }
    if (req.method === "POST" && op === "disconnect_now") {
      await disconnect();
      return res.status(200).json({ ok: true });
    }
  } catch (e) {
    return fail(res, e, "QuickBooks request failed.");
  }
  return res.status(404).json({ error: "Unknown QuickBooks action." });
}
