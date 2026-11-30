/**
 * "From Stravo" values for the onboarding one screen (App Setup): counts read from the cleaner Supabase with the
 * service key, server-side only. Counts only, no rows leave the server. Missing tables or columns show as null.
 */
import { getUnitIntakeLink } from "./intakeProgress.js";
import { CLEANER_REST, cleanerKey } from "./ownerReview.js";

async function count(table: string, filter: string): Promise<number | null> {
  try {
    const key = cleanerKey();
    const res = await fetch(`${CLEANER_REST}/rest/v1/${table}?select=id&${filter}`, {
      method: "HEAD",
      headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: "count=exact", Range: "0-0" },
    });
    if (!res.ok && res.status !== 206) return null;
    const total = (res.headers.get("content-range") || "").split("/")[1];
    const n = Number(total);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export type AppSetupCounts = {
  linked: boolean;
  spots: number | null;
  inventory: number | null;
  inventoryWithThresholds: number | null;
  maintenance: number | null;
  guideEntries: number | null;
  guideWithVideo: number | null;
};

export async function appSetupCounts(unitId: string): Promise<AppSetupCounts> {
  const link = await getUnitIntakeLink(unitId);
  const pid = link.cleanerPropertyId;
  if (!pid) return { linked: false, spots: null, inventory: null, inventoryWithThresholds: null, maintenance: null, guideEntries: null, guideWithVideo: null };
  const p = `property_id=eq.${encodeURIComponent(pid)}`;
  const [spots, inventory, inventoryWithThresholds, maintenance, guideEntries, guideWithVideo] = await Promise.all([
    count("property_unit_items", p),
    count("inventory_items", p),
    count("inventory_items", `${p}&or=(threshold_count.not.is.null,threshold_value.not.is.null)`),
    count("property_preventative_maintenance", `${p}&enabled=is.true`),
    count("property_guide_entries", p),
    count("property_guide_entries", `${p}&video_url=not.is.null`),
  ]);
  return { linked: true, spots, inventory, inventoryWithThresholds, maintenance, guideEntries, guideWithVideo };
}
