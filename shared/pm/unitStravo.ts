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

async function rows<T>(table: string, query: string): Promise<T[] | null> {
  try {
    const key = cleanerKey();
    const res = await fetch(`${CLEANER_REST}/rest/v1/${table}?${query}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!res.ok) return null;
    return (await res.json()) as T[];
  } catch {
    return null;
  }
}

export type LaunchInfo = {
  linked: boolean;
  /** Channels with an iCal feed set on the cleaner property: Airbnb, Booking.com, VRBO. Null when unreadable. */
  icalChannels: string[] | null;
  /** The first real (not test) cleaning task, earliest scheduled. */
  firstTask: { date: string; cleaner: string | null } | null;
  /** Reference photos for the cleaners (task_reference_photos). */
  refPhotos: number | null;
};

/** Install and Live "From Stravo" values. Only flags, a date, a name and counts leave the server. */
export async function launchInfo(unitId: string): Promise<LaunchInfo> {
  const link = await getUnitIntakeLink(unitId);
  const pid = link.cleanerPropertyId;
  if (!pid) return { linked: false, icalChannels: null, firstTask: null, refPhotos: null };
  const id = encodeURIComponent(pid);
  const [prop, task, refPhotos] = await Promise.all([
    rows<Record<string, string | null>>("properties", `id=eq.${id}&select=airbnb_ical_url,booking_ical_url,vrbo_ical_url&limit=1`),
    rows<{ scheduled_date: string; cleaner_id: string | null }>(
      "cleaning_tasks",
      `property_id=eq.${id}&is_test=is.false&select=scheduled_date,cleaner_id&order=scheduled_date.asc&limit=1`,
    ),
    count("task_reference_photos", `property_id=eq.${id}`),
  ]);
  const p = prop?.[0];
  const has = (v: string | null | undefined) => !!(v && v.trim());
  const icalChannels = p
    ? [has(p.airbnb_ical_url) ? "Airbnb" : "", has(p.booking_ical_url) ? "Booking.com" : "", has(p.vrbo_ical_url) ? "VRBO" : ""].filter(Boolean)
    : null;
  let firstTask: LaunchInfo["firstTask"] = null;
  const t = task?.[0];
  if (t) {
    let cleaner: string | null = null;
    if (t.cleaner_id) {
      const pr = await rows<{ full_name: string | null }>("profiles", `id=eq.${encodeURIComponent(t.cleaner_id)}&select=full_name&limit=1`);
      cleaner = pr?.[0]?.full_name?.trim() || null;
    }
    firstTask = { date: t.scheduled_date, cleaner };
  }
  return { linked: true, icalChannels, firstTask, refPhotos };
}
