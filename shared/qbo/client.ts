/**
 * QuickBooks Online (Intuit Accounting API) — server only.
 *
 * Commitments made in the Intuit app assessment (keep them true):
 * - OAuth endpoints come from Intuit's discovery document, never hard-coded.
 * - Tokens come from our Connect button only (no OAuth playground), stored encrypted, never sent to the browser.
 * - Every QuickBooks error keeps its intuit_tid.
 * - QuickBooks data is never passed to Copilot or any AI model.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { getSupabaseAdmin } from "../supabase.js";

export type QboEnv = "sandbox" | "production";
export const QBO_SCOPE = "com.intuit.quickbooks.accounting";
export const QBO_REDIRECT = "https://admin.mandelrealtygroup.com/api/admin/qbo/callback";
const MINOR_VERSION = "75";

export function qboEnv(): QboEnv {
  return process.env.QBO_ENV?.trim().toLowerCase() === "production" ? "production" : "sandbox";
}

function clientId(): string {
  return process.env.QBO_CLIENT_ID?.trim() ?? "";
}

function clientSecret(): string {
  return process.env.QBO_CLIENT_SECRET?.trim() ?? "";
}

export function qboKeysReady(): boolean {
  return Boolean(clientId() && clientSecret());
}

function apiBase(env: QboEnv): string {
  return env === "production" ? "https://quickbooks.api.intuit.com" : "https://sandbox-quickbooks.api.intuit.com";
}

/* ---------------- discovery document ---------------- */

type Discovery = { authorization_endpoint: string; token_endpoint: string; revocation_endpoint: string };
let discoveryCache: { env: QboEnv; at: number; doc: Discovery } | null = null;

export async function discovery(env: QboEnv = qboEnv()): Promise<Discovery> {
  if (discoveryCache && discoveryCache.env === env && Date.now() - discoveryCache.at < 6 * 60 * 60 * 1000) {
    return discoveryCache.doc;
  }
  const url =
    env === "production"
      ? "https://developer.api.intuit.com/.well-known/openid_configuration"
      : "https://developer.api.intuit.com/.well-known/openid_sandbox_configuration";
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("Couldn't reach Intuit. Try again in a minute.");
  const doc = (await res.json()) as Partial<Discovery>;
  if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.revocation_endpoint) {
    throw new Error("Intuit's sign-in settings were incomplete. Try again in a minute.");
  }
  const clean = {
    authorization_endpoint: doc.authorization_endpoint,
    token_endpoint: doc.token_endpoint,
    revocation_endpoint: doc.revocation_endpoint,
  };
  discoveryCache = { env, at: Date.now(), doc: clean };
  return clean;
}

/* ---------------- token encryption (AES-256-GCM) ---------------- */

function tokenKey(): Buffer {
  const secret = process.env.QBO_TOKEN_KEY?.trim() || process.env.ADMIN_SESSION_SECRET?.trim() || process.env.ADMIN_PASSWORD?.trim() || "";
  if (!secret) throw new Error("Server secret missing.");
  return createHash("sha256").update(`qbo-token:${secret}`).digest();
}

export function sealToken(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function openToken(sealed: string): string {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("Stored token unreadable.");
  const decipher = createDecipheriv("aes-256-gcm", tokenKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

/* ---------------- stored connection ---------------- */

export type QboDefaults = {
  items?: Partial<Record<InvoiceLineKey, string>>;
  tax_code?: string;
  /** Tax code for lines with no HST (owner expenses, the Airbnb-paid credit). */
  tax_code_exempt?: string;
  term?: string;
};

export const INVOICE_LINES = [
  ["management", "Management fee"],
  ["base", "Base fee"],
  ["growth", "Growth fee"],
  ["essentials", "Essentials flat fee"],
  ["cleaning", "Cleaning"],
  ["launch", "Launch Package"],
  ["expenses", "Owner expenses"],
  ["withheld", "Paid through Airbnb"],
] as const;
export type InvoiceLineKey = (typeof INVOICE_LINES)[number][0];

type Row = {
  env: QboEnv;
  realm_id: string;
  company_name: string | null;
  refresh_token_enc: string;
  refresh_expires_at: string | null;
  access_token_enc: string | null;
  access_expires_at: string | null;
  connected_by: string | null;
  connected_at: string;
  defaults: QboDefaults | null;
  last_error: string | null;
  last_intuit_tid: string | null;
};

function db() {
  const client = getSupabaseAdmin();
  if (!client) throw new Error("Database not configured.");
  return client;
}

export async function readConnection(): Promise<Row | null> {
  const { data, error } = await db().from("qbo_connection").select("*").eq("id", 1).maybeSingle();
  if (error) throw new Error("Couldn't read the QuickBooks connection.");
  return (data as Row | null) ?? null;
}

export async function clearConnection(): Promise<void> {
  const { error } = await db().from("qbo_connection").delete().eq("id", 1);
  if (error) throw new Error("Couldn't remove the QuickBooks connection.");
}

type TokenSet = {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  x_refresh_token_expires_in?: number;
};

function inSeconds(sec: number | undefined, fallback: number): string {
  return new Date(Date.now() + (Number(sec) > 0 ? Number(sec) : fallback) * 1000).toISOString();
}

async function saveTokens(tokens: TokenSet, extra: Record<string, unknown> = {}): Promise<void> {
  const { error } = await db()
    .from("qbo_connection")
    .update({
      refresh_token_enc: sealToken(tokens.refresh_token),
      refresh_expires_at: inSeconds(tokens.x_refresh_token_expires_in, 100 * 24 * 3600),
      access_token_enc: sealToken(tokens.access_token),
      access_expires_at: inSeconds(tokens.expires_in, 3600),
      updated_at: new Date().toISOString(),
      ...extra,
    })
    .eq("id", 1);
  if (error) throw new Error("Couldn't save the QuickBooks sign-in.");
}

function basicAuth(): string {
  return `Basic ${Buffer.from(`${clientId()}:${clientSecret()}`).toString("base64")}`;
}

async function tokenCall(env: QboEnv, body: URLSearchParams): Promise<{ ok: true; tokens: TokenSet } | { ok: false; status: number; error: string; tid: string }> {
  const { token_endpoint } = await discovery(env);
  const res = await fetch(token_endpoint, {
    method: "POST",
    headers: { Authorization: basicAuth(), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const tid = res.headers.get("intuit_tid") ?? "";
  const data = (await res.json().catch(() => ({}))) as Partial<TokenSet> & { error?: string };
  if (res.ok && data.access_token && data.refresh_token) return { ok: true, tokens: data as TokenSet };
  return { ok: false, status: res.status, error: data.error || `HTTP ${res.status}`, tid };
}

/** Exchange the sign-in code and store the connection. Defaults survive a reconnect to the same company. */
export async function finishConnect(code: string, realmId: string, by: string): Promise<void> {
  const env = qboEnv();
  const got = await tokenCall(env, new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: QBO_REDIRECT }));
  if (!got.ok) {
    console.warn(`[qbo] token exchange failed ${got.status} ${got.error} intuit_tid=${got.tid}`);
    throw new Error("QuickBooks didn't accept the sign-in. Try Connect again.");
  }
  const previous = await readConnection().catch(() => null);
  const keepDefaults = previous && previous.realm_id === realmId && previous.env === env ? previous.defaults ?? {} : {};
  const row = {
    id: 1,
    env,
    realm_id: realmId,
    company_name: null as string | null,
    refresh_token_enc: sealToken(got.tokens.refresh_token),
    refresh_expires_at: inSeconds(got.tokens.x_refresh_token_expires_in, 100 * 24 * 3600),
    access_token_enc: sealToken(got.tokens.access_token),
    access_expires_at: inSeconds(got.tokens.expires_in, 3600),
    connected_by: by,
    connected_at: new Date().toISOString(),
    defaults: keepDefaults,
    last_error: null,
    last_intuit_tid: null,
    last_error_at: null,
    updated_at: new Date().toISOString(),
  };
  const { error } = await db().from("qbo_connection").upsert(row, { onConflict: "id" });
  if (error) throw new Error("Couldn't save the QuickBooks sign-in.");
  try {
    const info = await qboGet<{ CompanyInfo?: { CompanyName?: string } }>(`/companyinfo/${encodeURIComponent(realmId)}`);
    const name = info.CompanyInfo?.CompanyName?.trim();
    if (name) await db().from("qbo_connection").update({ company_name: name }).eq("id", 1);
  } catch {
    /* Name is cosmetic; the connection still works. */
  }
}

export class QboReauth extends Error {
  constructor() {
    super("QuickBooks needs you to sign in again. Press Reconnect in Settings.");
  }
}

/** A valid access token, refreshing (and saving the rotated refresh token) when needed. */
async function accessToken(row: Row, force = false): Promise<string> {
  const fresh = row.access_token_enc && row.access_expires_at && new Date(row.access_expires_at).getTime() - Date.now() > 120_000;
  if (fresh && !force) return openToken(row.access_token_enc as string);
  const got = await tokenCall(row.env, new URLSearchParams({ grant_type: "refresh_token", refresh_token: openToken(row.refresh_token_enc) }));
  if (!got.ok) {
    await noteError(`Token refresh failed: ${got.error}`, got.tid);
    if (got.status === 400 || got.status === 401 || got.error === "invalid_grant") throw new QboReauth();
    throw new Error("Couldn't reach QuickBooks. Try again in a minute.");
  }
  await saveTokens(got.tokens);
  return got.tokens.access_token;
}

async function noteError(message: string, tid: string): Promise<void> {
  console.warn(`[qbo] ${message} intuit_tid=${tid || "none"}`);
  try {
    await db()
      .from("qbo_connection")
      .update({ last_error: message.slice(0, 500), last_intuit_tid: tid || null, last_error_at: new Date().toISOString() })
      .eq("id", 1);
  } catch {
    /* logging only */
  }
}

export class QboError extends Error {
  readonly tid: string;
  readonly status: number;
  constructor(message: string, tid: string, status: number) {
    super(message);
    this.tid = tid;
    this.status = status;
  }
}

type Fault = { Fault?: { Error?: { Message?: string; Detail?: string }[] } };

async function qboRequest<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const row = await readConnection();
  if (!row) throw new Error("QuickBooks isn't connected.");
  const url = `${apiBase(row.env)}/v3/company/${encodeURIComponent(row.realm_id)}${path}${path.includes("?") ? "&" : "?"}minorversion=${MINOR_VERSION}`;
  const send = async (token: string) =>
    fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  let res = await send(await accessToken(row));
  if (res.status === 401) res = await send(await accessToken(row, true));
  const tid = res.headers.get("intuit_tid") ?? "";
  lastTid = tid;
  const data = (await res.json().catch(() => ({}))) as T & Fault;
  if (!res.ok || data.Fault) {
    const e = data.Fault?.Error?.[0];
    const message = e?.Detail || e?.Message || `QuickBooks returned ${res.status}`;
    await noteError(`${method} ${path.split("?")[0]}: ${message}`, tid);
    if (res.status === 401) throw new QboReauth();
    throw new QboError(message, tid, res.status);
  }
  return data;
}

/** The intuit_tid of the most recent QuickBooks response (kept on a send record so Intuit support can trace it). */
let lastTid = "";
export function lastIntuitTid(): string {
  return lastTid;
}

/** For calls that aren't plain JSON (file upload, send). `make` builds the request fresh so a 401 retry can resend it. */
async function qboRawRequest<T>(path: string, make: (token: string) => RequestInit): Promise<T> {
  const row = await readConnection();
  if (!row) throw new Error("QuickBooks isn't connected.");
  const url = `${apiBase(row.env)}/v3/company/${encodeURIComponent(row.realm_id)}${path}${path.includes("?") ? "&" : "?"}minorversion=${MINOR_VERSION}`;
  let res = await fetch(url, make(await accessToken(row)));
  if (res.status === 401) res = await fetch(url, make(await accessToken(row, true)));
  const tid = res.headers.get("intuit_tid") ?? "";
  lastTid = tid;
  const data = (await res.json().catch(() => ({}))) as T & Fault;
  if (!res.ok || data.Fault) {
    const e = data.Fault?.Error?.[0];
    const message = e?.Detail || e?.Message || `QuickBooks returned ${res.status}`;
    await noteError(`${path.split("?")[0]}: ${message}`, tid);
    if (res.status === 401) throw new QboReauth();
    throw new QboError(message, tid, res.status);
  }
  return data;
}

/** Attach a PDF to an invoice. IncludeOnSend puts it on the email QuickBooks sends. */
export function qboAttachPdf(invoiceId: string, filename: string, bytes: Buffer): Promise<unknown> {
  const meta = {
    AttachableRef: [{ EntityRef: { type: "Invoice", value: invoiceId }, IncludeOnSend: true }],
    FileName: filename,
    ContentType: "application/pdf",
  };
  return qboRawRequest("/upload", (token) => {
    const form = new FormData();
    form.append("file_metadata_01", new Blob([JSON.stringify(meta)], { type: "application/json" }), "attachment.json");
    form.append("file_content_01", new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), filename);
    return { method: "POST", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, body: form };
  });
}

/** QuickBooks emails the invoice (with its attachments) to this address. */
export function qboSendInvoice(invoiceId: string, to: string): Promise<{ Invoice?: { EmailStatus?: string } }> {
  return qboRawRequest(`/invoice/${encodeURIComponent(invoiceId)}/send?sendTo=${encodeURIComponent(to)}`, (token) => ({
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/octet-stream" },
  }));
}

export function qboGet<T>(path: string): Promise<T> {
  return qboRequest<T>("GET", path);
}

export function qboPost<T>(path: string, body: unknown): Promise<T> {
  return qboRequest<T>("POST", path, body);
}

export async function qboQuery<T>(sql: string): Promise<T> {
  return qboGet<T>(`/query?query=${encodeURIComponent(sql)}`);
}

/** Revoke at Intuit (best effort) and forget the connection. */
export async function disconnect(): Promise<void> {
  const row = await readConnection().catch(() => null);
  if (row) {
    try {
      const { revocation_endpoint } = await discovery(row.env);
      await fetch(revocation_endpoint, {
        method: "POST",
        headers: { Authorization: basicAuth(), "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ token: openToken(row.refresh_token_enc) }),
      });
    } catch {
      /* Already revoked or unreachable: still forget it locally. */
    }
  }
  await clearConnection();
}

/* ---------------- what Settings shows ---------------- */

export type QboStatus =
  | { state: "no_keys" }
  | { state: "not_connected"; env: QboEnv }
  | {
      state: "connected" | "needs_reauth";
      env: QboEnv;
      company: string;
      connected_by: string;
      connected_at: string;
      expires_in_days: number | null;
      defaults: QboDefaults;
      last_error: string | null;
    };

export async function qboStatus(): Promise<QboStatus> {
  if (!qboKeysReady()) return { state: "no_keys" };
  const row = await readConnection();
  if (!row) return { state: "not_connected", env: qboEnv() };
  let state: "connected" | "needs_reauth" = "connected";
  try {
    await accessToken(row);
  } catch (e) {
    if (e instanceof QboReauth) state = "needs_reauth";
  }
  const latest = (await readConnection()) ?? row;
  const exp = latest.refresh_expires_at ? new Date(latest.refresh_expires_at).getTime() : NaN;
  return {
    state,
    env: latest.env,
    company: latest.company_name || "QuickBooks company",
    connected_by: latest.connected_by || "Admin",
    connected_at: latest.connected_at,
    expires_in_days: Number.isFinite(exp) ? Math.max(0, Math.floor((exp - Date.now()) / 86_400_000)) : null,
    defaults: latest.defaults ?? {},
    last_error: latest.last_error,
  };
}

export type QboOption = { id: string; name: string };

/** Products, tax codes and terms for the Invoice defaults dropdowns. */
export async function qboOptions(): Promise<{ items: QboOption[]; tax_codes: QboOption[]; terms: QboOption[] }> {
  const [items, taxes, terms] = await Promise.all([
    qboQuery<{ QueryResponse?: { Item?: { Id: string; Name: string; Type?: string }[] } }>(
      "select Id, Name, Type from Item where Active = true maxresults 1000",
    ),
    qboQuery<{ QueryResponse?: { TaxCode?: { Id: string; Name: string }[] } }>("select Id, Name from TaxCode where Active = true maxresults 1000"),
    qboQuery<{ QueryResponse?: { Term?: { Id: string; Name: string }[] } }>("select Id, Name from Term where Active = true maxresults 1000"),
  ]);
  const opt = (list: { Id: string; Name: string; Type?: string }[] | undefined) =>
    (list ?? [])
      .map((x) => ({ id: String(x.Id), name: x.Type ? `${x.Name} (${x.Type})` : String(x.Name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  return {
    items: opt(items.QueryResponse?.Item),
    tax_codes: opt(taxes.QueryResponse?.TaxCode),
    terms: opt(terms.QueryResponse?.Term),
  };
}

export async function saveDefaults(input: QboDefaults): Promise<QboDefaults> {
  const keys = new Set<string>(INVOICE_LINES.map(([k]) => k));
  const items: Partial<Record<InvoiceLineKey, string>> = {};
  for (const [k, v] of Object.entries(input.items ?? {})) {
    if (keys.has(k) && typeof v === "string" && /^\d{1,20}$/.test(v)) items[k as InvoiceLineKey] = v;
  }
  const clean: QboDefaults = {
    items,
    tax_code: typeof input.tax_code === "string" && /^[\w-]{1,20}$/.test(input.tax_code) ? input.tax_code : undefined,
    tax_code_exempt:
      typeof input.tax_code_exempt === "string" && /^[\w-]{1,20}$/.test(input.tax_code_exempt) ? input.tax_code_exempt : undefined,
    term: typeof input.term === "string" && /^\d{1,20}$/.test(input.term) ? input.term : undefined,
  };
  const { error } = await db().from("qbo_connection").update({ defaults: clean, updated_at: new Date().toISOString() }).eq("id", 1);
  if (error) throw new Error("Couldn't save the invoice defaults.");
  return clean;
}
