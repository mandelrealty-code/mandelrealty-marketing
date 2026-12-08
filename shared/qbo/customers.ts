/**
 * QuickBooks customers ↔ admin clients. The link lives on pm_clients (qbo_customer_id + realm), so a client
 * that isn't set up in QuickBooks shows that right in admin. QuickBooks data here never goes to Copilot or any AI.
 */
import { getSupabaseAdmin } from "../supabase.js";
import { QboError, qboGet, qboPost, qboQuery, readConnection } from "./client.js";

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

export type QboCustomer = {
  id: string;
  name: string;
  email: string;
  company: string;
  balance_cents: number;
  active: boolean;
};

type RawCustomer = {
  Id: string;
  DisplayName?: string;
  CompanyName?: string;
  PrimaryEmailAddr?: { Address?: string };
  Balance?: number;
  Active?: boolean;
};

const toCustomer = (c: RawCustomer): QboCustomer => ({
  id: String(c.Id),
  name: c.DisplayName || c.CompanyName || `Customer ${c.Id}`,
  email: c.PrimaryEmailAddr?.Address || "",
  company: c.CompanyName || "",
  balance_cents: Math.round((Number(c.Balance) || 0) * 100),
  active: c.Active !== false,
});

/** QuickBooks query strings: escape backslash and single quote; drop % and _ wildcards typed by the user. */
function qstr(s: string): string {
  return s.replace(/[%_]/g, " ").replace(/\\/g, "\\\\").replace(/'/g, "\\'").trim();
}

export async function searchCustomers(q: string): Promise<QboCustomer[]> {
  const term = qstr(q).slice(0, 60);
  const fields = "Id, DisplayName, CompanyName, PrimaryEmailAddr, Balance, Active";
  const queries = term
    ? [
        `select ${fields} from Customer where DisplayName like '%${term}%' maxresults 20`,
        `select ${fields} from Customer where CompanyName like '%${term}%' maxresults 20`,
      ]
    : [`select ${fields} from Customer where Active = true orderby DisplayName maxresults 50`];
  const results = await Promise.all(queries.map((sql) => qboQuery<{ QueryResponse?: { Customer?: RawCustomer[] } }>(sql)));
  const seen = new Map<string, QboCustomer>();
  for (const r of results) for (const c of r.QueryResponse?.Customer ?? []) seen.set(String(c.Id), toCustomer(c));
  return [...seen.values()].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}

export async function getCustomer(id: string): Promise<QboCustomer | null> {
  if (!/^\d{1,20}$/.test(id)) return null;
  try {
    const r = await qboGet<{ Customer?: RawCustomer }>(`/customer/${id}`);
    return r.Customer ? toCustomer(r.Customer) : null;
  } catch (e) {
    if (e instanceof QboError && (e.status === 400 || e.status === 404)) return null;
    throw e;
  }
}

export async function createCustomer(input: { name: string; email: string }): Promise<QboCustomer> {
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 100);
  const email = input.email.trim();
  if (!name) throw new Error("Name is required.");
  if (/[:\t\n]/.test(name)) throw new Error("Name can’t contain a colon or line breaks.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("That email doesn’t look right.");
  try {
    const r = await qboPost<{ Customer: RawCustomer }>("/customer", {
      DisplayName: name,
      ...(email ? { PrimaryEmailAddr: { Address: email } } : {}),
    });
    return toCustomer(r.Customer);
  } catch (e) {
    if (e instanceof QboError && /6240|Duplicate Name/i.test(e.message)) {
      throw new Error(`QuickBooks already has a customer named “${name}”. Search for it and pick it instead.`);
    }
    throw e;
  }
}

export type ClientQboLink = {
  customer_id: string | null;
  customer_name: string | null;
  /** True only when the link was made in the QuickBooks company that's connected now. */
  linked: boolean;
};

type ClientRow = { id: string; qbo_customer_id: string | null; qbo_customer_name: string | null; qbo_realm_id: string | null };

/** Links for many clients at once (Month end list). A link from another company (e.g. sandbox) counts as not linked. */
export async function clientLinks(clientIds?: string[]): Promise<Map<string, ClientQboLink>> {
  const conn = await readConnection().catch(() => null);
  let q = db().from("pm_clients").select("id, qbo_customer_id, qbo_customer_name, qbo_realm_id");
  if (clientIds?.length) q = q.in("id", clientIds);
  const { data, error } = await q;
  if (error) throw error;
  const out = new Map<string, ClientQboLink>();
  for (const r of (data ?? []) as ClientRow[]) {
    const linked = Boolean(r.qbo_customer_id && conn && r.qbo_realm_id === conn.realm_id);
    out.set(r.id, { customer_id: linked ? r.qbo_customer_id : null, customer_name: linked ? r.qbo_customer_name : null, linked });
  }
  return out;
}

export async function linkClient(clientId: string, customerId: string, by: string): Promise<QboCustomer> {
  const conn = await readConnection();
  if (!conn) throw new Error("Connect QuickBooks first.");
  const customer = await getCustomer(customerId);
  if (!customer) throw new Error("That customer isn’t in QuickBooks anymore.");
  if (!customer.active) throw new Error("That customer is inactive in QuickBooks. Make it active there first.");
  const { error } = await db()
    .from("pm_clients")
    .update({
      qbo_customer_id: customer.id,
      qbo_customer_name: customer.name,
      qbo_realm_id: conn.realm_id,
      qbo_linked_at: new Date().toISOString(),
      qbo_linked_by: by || null,
    })
    .eq("id", clientId);
  if (error) throw new Error("Couldn’t save the link.");
  return customer;
}

export async function unlinkClient(clientId: string): Promise<void> {
  const { error } = await db()
    .from("pm_clients")
    .update({ qbo_customer_id: null, qbo_customer_name: null, qbo_realm_id: null, qbo_linked_at: null, qbo_linked_by: null })
    .eq("id", clientId);
  if (error) throw new Error("Couldn’t remove the link.");
}
