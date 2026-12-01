/**
 * Submit stage: which required fields of a stage are still empty, by the same rules the one-screen view counts
 * (src/pages/onboarding/engine.ts fieldFilled / fieldUnits). The field list is shared (stageFields.ts).
 *
 * A field that can't apply (optional, Not applicable section, the unit not linked to Stravo for a From Stravo or
 * owner report field, an approval) is skipped, as on screen. Cleaner-app data is read only for the stage asked about.
 */
import { getSupabaseAdmin } from "../supabase.js";
import { FS, PLATS, type Field } from "./stageFields.js";
import { getIntakeProgress } from "./intakeProgress.js";
import { appSetupCounts, launchInfo } from "./unitStravo.js";
import { getClientReview, getGoLive } from "./ownerReview.js";
import { getProcurement } from "./procurement.js";
import type { ProcLine } from "./procurementParts.js";

/** Stage names in onboarding_unit_stages → the one-screen stage ids. */
export const STAGE_ID: Record<string, string> = {
  Audit: "audit",
  Furniture: "furniture",
  "Furniture Plan": "furniture",
  "Client Approval": "client",
  Procurement: "procurement",
  Photography: "photo",
  Install: "install",
  "App Setup": "app",
  Benchmark: "benchmark",
  "Benchmark Setup": "benchmark",
  Software: "software",
  "Software Setup": "software",
  Live: "live",
};

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

const blank = (v: unknown) => v == null || v === "" || (Array.isArray(v) && v.length === 0);
const RANK = ["authorized", "ordered", "delivered", "bought", "received", "installed", "labelled"];
const atLeast = (s: string | null, t: string) => !!s && RANK.indexOf(s) >= RANK.indexOf(t);
const received = (l: ProcLine) => (l.onboarderToBuy ? !!l.boughtAt : atLeast(l.status, "received"));
const installed = (l: ProcLine) => l.returnStatus !== "open" && (l.status === "labelled" || (l.status === "installed" && !l.needsLabel));

export type Ctx = {
  unitId: string;
  sid: string;
  linked: boolean;
  fields: Record<string, unknown>;
  docTypes: Set<string>;
  lines: { qty: number; price: number; ryan: boolean; client: string }[];
  unit: { airbnb_url: string; hospitable_property_id: string; furniture: string; furniture_budget: number | null };
};

/** Loads only what this stage's fields need from the cleaner app (failures count as "can't tell", like on screen). */
async function cleanerData(ctx: Ctx): Promise<CleanerData> {
  const types = new Set(FS[ctx.sid].flatMap((g) => g.f.map((f) => `${f[2]}:${f[0]}`)));
  const has = (t: string) => [...types].some((x) => x.startsWith(t));
  const safe = <T,>(p: Promise<T>) => p.catch(() => null);
  const needProc = has("panel:orders") || has("stravo:inst") || FS[ctx.sid].some((g) => g.f.some((f) => f[3]?.when === "officeLines"));
  const [intake, app, launch, review, golive, proc] = await Promise.all([
    ctx.linked && has("stravo:prog") ? safe(getIntakeProgress(ctx.unitId)) : null,
    ctx.linked && ctx.sid === "app" ? safe(appSetupCounts(ctx.unitId)) : null,
    ctx.linked && (has("stravo:refs") || has("stravo:ical")) ? safe(launchInfo(ctx.unitId)) : null,
    ctx.linked && has("owner:") ? safe(getClientReview(ctx.unitId)) : null,
    ctx.linked && has("panel:check") ? safe(getGoLive(ctx.unitId)) : null,
    ctx.linked && needProc ? safe(getProcurement(ctx.unitId)) : null,
  ]);
  return { intake, app, launch, review, golive, proc };
}

export type CleanerData = {
  intake: Awaited<ReturnType<typeof getIntakeProgress>> | null;
  app: Awaited<ReturnType<typeof appSetupCounts>> | null;
  launch: Awaited<ReturnType<typeof launchInfo>> | null;
  review: Awaited<ReturnType<typeof getClientReview>> | null;
  golive: Awaited<ReturnType<typeof getGoLive>> | null;
  proc: Awaited<ReturnType<typeof getProcurement>> | null;
};

/** true = filled, false = missing, null = doesn't count. */
function filled(ctx: Ctx, cd: CleanerData, f: Field): boolean | null {
  const [k, , t, o] = f;
  const sid = ctx.sid;
  if (o?.opt || t === "approval") return null;
  if (o?.when === "officeLines" && !(cd.proc?.lines ?? []).some((l) => l.deliveredTo === "office")) return null;
  const fv = (key: string) => {
    const v = ctx.fields[key] as { v?: unknown } | null | undefined;
    return v && typeof v === "object" && "v" in v ? v.v : null;
  };
  switch (t) {
    case "upload":
      return ctx.docTypes.has(`field:${sid}.${k}`);
    case "sourcing":
      return ctx.lines.length > 0;
    case "months": {
      const v = fv(`${sid}.${k}`);
      return Array.isArray(v) && v.length === 12 && v.every((x) => x != null && x !== "");
    }
    case "calc": {
      if (sid === "furniture" && k === "tot") {
        if (!ctx.lines.length) return false;
        const budget = ctx.unit.furniture === "client" ? Number(ctx.unit.furniture_budget) || 0 : 0;
        const total = ctx.lines.filter((l) => l.client !== "declined").reduce((a, l) => a + l.qty * l.price, 0);
        return !budget || total <= budget;
      }
      if (sid === "client" && k === "lines") return ctx.lines.length > 0 && ctx.lines.every((l) => l.ryan);
      if (sid === "live" && k === "channels") return platformDone(ctx, PLATS[0]);
      return null;
    }
    case "owner": {
      if (!ctx.linked || !cd.review) return null;
      const rep = cd.review.report;
      if (k === "resp") return !!rep?.respondedAt;
      return !!rep?.ccAuthorized;
    }
    case "panel": {
      if (!ctx.linked) return false;
      if (o?.panel === "golive") return !!cd.golive?.signoff;
      const L = cd.proc?.lines ?? [];
      return L.length > 0 && L.every(received);
    }
    case "stravo":
      return stravoFilled(ctx, cd, k);
    default:
      return !blank(fv(`${sid}.${k}`));
  }
}

function stravoFilled(ctx: Ctx, cd: CleanerData, k: string): boolean | null {
  if (!ctx.linked) return null;
  if (k === "prog" || k === "rooms") {
    /* The finished audit is recorded on the Audit field when the checklist completes. */
    if (k === "prog" && !blank((ctx.fields["audit.prog"] as { v?: unknown } | undefined)?.v)) return true;
    const L = cd.intake;
    if (!L) return false;
    const done = L.totalItems > 0 && L.answeredItems >= L.totalItems;
    if (k === "prog") return done;
    const rooms = Object.values(L.sectionProgress || {}).filter((r) => r && r.total > 0);
    return rooms.length > 0 && rooms.every((r) => (r.answered || 0) >= r.total);
  }
  if (k === "inst") {
    const L = cd.proc?.lines ?? [];
    if (!L.length) return null;
    return L.every(installed);
  }
  if (k === "refs") return cd.launch?.refPhotos == null ? null : cd.launch.refPhotos > 0;
  if (k === "ical") return !!cd.launch && (cd.launch.icalChannels ?? []).length > 0 && !!cd.launch.firstTask;
  const a = cd.app;
  if (!a || !a.linked) return null;
  if (k === "spots") return a.spots == null ? null : a.spots > 0;
  if (k === "inv") return a.inventory == null ? null : a.inventory > 0 && a.inventoryWithThresholds === a.inventory;
  if (k === "mnt") return a.maintenance == null ? null : a.maintenance > 0;
  if (k === "clips") return a.guideEntries == null ? null : (a.guideWithVideo || 0) > 0;
  return null;
}

function platformDone(ctx: Ctx, p: (typeof PLATS)[number]): boolean {
  const [k, , , , subs] = p;
  const val =
    k === "airbnb" ? ctx.unit.airbnb_url : k === "hosp" ? ctx.unit.hospitable_property_id : (ctx.fields[`software.${k}`] as { v?: unknown } | undefined)?.v;
  const sv = ((ctx.fields[`software.${k}_subs`] as { v?: Record<string, boolean> } | undefined)?.v) || {};
  return !blank(val) && subs.every((x) => sv[x]);
}

/** Labels of the required fields still empty in this stage. Empty list = ready to submit. */
export async function stageGaps(unitId: string, stageName: string): Promise<string[]> {
  const sid = STAGE_ID[stageName];
  if (!sid || !FS[sid]) return [];
  const sb = db();
  const [unit, fields, docs, lines] = await Promise.all([
    sb.from("onboarding_units").select("airbnb_url, hospitable_property_id, furniture, furniture_budget, cleaner_property_id").eq("id", unitId).maybeSingle(),
    sb.from("onboarding_unit_fields").select("field_key, value").eq("unit_id", unitId),
    sb.from("onboarding_unit_docs").select("doc_type").eq("unit_id", unitId),
    sb.from("onboarding_line_items").select("qty, price, ryan_ok, client_status").eq("unit_id", unitId),
  ]);
  for (const r of [unit, fields, docs, lines]) if (r.error) throw r.error;
  const u = (unit.data ?? {}) as Record<string, unknown>;
  const ctx: Ctx = {
    unitId,
    sid,
    linked: !!String(u.cleaner_property_id ?? "").trim(),
    fields: Object.fromEntries(((fields.data ?? []) as { field_key: string; value: unknown }[]).map((r) => [r.field_key, r.value])),
    docTypes: new Set(((docs.data ?? []) as { doc_type: string | null }[]).map((d) => String(d.doc_type ?? ""))),
    lines: ((lines.data ?? []) as { qty: number; price: number; ryan_ok: boolean; client_status: string }[]).map((l) => ({
      qty: Number(l.qty) || 1,
      price: Number(l.price) || 0,
      ryan: l.ryan_ok === true,
      client: String(l.client_status || "pending"),
    })),
    unit: {
      airbnb_url: String(u.airbnb_url ?? ""),
      hospitable_property_id: String(u.hospitable_property_id ?? ""),
      furniture: String(u.furniture ?? ""),
      furniture_budget: u.furniture_budget == null ? null : Number(u.furniture_budget),
    },
  };
  return gapsFrom(ctx, await cleanerData(ctx));
}

/** The pure check: labels of required fields still empty, given the unit's data. */
export function gapsFrom(ctx: Ctx, cd: CleanerData): string[] {
  const sid = ctx.sid;
  const missing: string[] = [];
  let counted = 0;
  FS[sid].forEach((g, i) => {
    const meta = ctx.fields[`sec:${sid}:${i}`] as { na?: boolean } | undefined;
    if (meta?.na) return;
    for (const f of g.f) {
      if (f[2] === "platforms") {
        for (const p of PLATS) {
          counted++;
          if (!platformDone(ctx, p)) missing.push(`${p[1]}`);
        }
        continue;
      }
      const r = filled(ctx, cd, f);
      if (r === null) continue;
      counted++;
      if (!r) missing.push(f[1]);
    }
  });
  /* As on screen: a stage with nothing to count isn't ready. */
  if (!counted) return ["at least one field"];
  return missing;
}
