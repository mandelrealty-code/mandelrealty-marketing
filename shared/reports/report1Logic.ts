/**
 * Report 1 rules (Ryan's build spec, Report 1): comp selection, tiers, ranges and the owner's uploaded 12 months.
 * Pure functions, no database or network, so the harness can check them.
 */
import type { R1Comp, R1Data } from "./report1Pages.js";

/** One listing as the report needs it, read defensively from AirROI's raw rows. */
export type Listing = {
  id: string;
  name: string;
  url: string;
  bedrooms: number;
  bathrooms: number;
  guests: number | null;
  propertyType: string;
  locality: string;
  lat: number | null;
  lng: number | null;
  revenue: number | null; // trailing 12 months
  adr: number | null;
  occupancy: number | null; // 0..1
  reviews: number | null;
  rating: number | null;
  guestFavorite: boolean;
  photos: string[];
  photosCount: number | null;
  amenities: string[];
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown) => (v == null ? "" : String(v));
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : str(obj(x).url ?? obj(x).name ?? obj(x).label))).filter(Boolean) : [];

export function readListing(raw: Record<string, unknown>): Listing {
  const info = { ...raw, ...obj(raw.listing_info) };
  const prop = { ...raw, ...obj(raw.property_details) };
  const perf = { ...raw, ...obj(raw.performance_metrics) };
  const loc = { ...raw, ...obj(raw.location_info), ...obj(raw.location) };
  const ratings = { ...raw, ...obj(raw.ratings) };
  const id = str(info.listing_id ?? raw.id);
  let occ = num(perf.ttm_occupancy ?? perf.occupancy);
  if (occ != null && occ > 1) occ = occ / 100;
  const photos = [str(info.cover_photo_url), ...list(info.photo_urls ?? info.photos)].filter(Boolean);
  return {
    id,
    name: str(info.listing_name ?? info.name ?? raw.name) || (id ? `Listing ${id}` : "Listing"),
    url: id ? `https://www.airbnb.com/rooms/${id}` : "",
    bedrooms: num(prop.bedrooms) ?? 0,
    bathrooms: num(prop.baths ?? prop.bathrooms) ?? 0,
    guests: num(prop.guests ?? prop.accommodates),
    propertyType: str(prop.property_type ?? info.property_type ?? info.room_type_detail),
    locality: str(loc.locality ?? loc.city ?? loc.market),
    lat: num(loc.latitude ?? loc.lat),
    lng: num(loc.longitude ?? loc.lng),
    revenue: num(perf.ttm_revenue ?? perf.revenue),
    adr: num(perf.ttm_avg_rate ?? perf.adr),
    occupancy: occ,
    reviews: num(ratings.num_reviews ?? ratings.review_count),
    rating: num(ratings.rating_overall ?? ratings.rating),
    guestFavorite: info.guest_favorite === true || info.guest_favorite === "true",
    photos: [...new Set(photos)],
    photosCount: num(info.photos_count ?? info.photo_count) ?? (photos.length || null),
    amenities: list(prop.amenities ?? info.amenities),
  };
}

export function metersBetween(a: { lat: number | null; lng: number | null }, b: { lat: number | null; lng: number | null }): number | null {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Property type → "condo" (condos, apartments, rental units), "house" (houses, townhouses, cottages), "" unknown. */
export type TypeClass = "condo" | "house" | "";
export function typeClassOf(type: string): TypeClass {
  const t = String(type || "").toLowerCase();
  if (!t) return "";
  if (/condo|apartment|rental unit|loft|suite|flat|serviced|aparthotel/.test(t)) return "condo";
  if (/house|home|townhouse|town house|cottage|cabin|chalet|villa|bungalow|duplex|farm|lodge/.test(t)) return "house";
  return "";
}
/** Kept for callers that only need condo or not. */
export const isCondoLike = (type: string) => typeClassOf(type) !== "house";
export const SAME_BUILDING_M = 60;
/** The comp range picker: Auto, or a fixed radius in km. */
export const RANGE_STEPS_KM = [1, 3, 5, 10, 25] as const;
export type RangeChoice = "auto" | (typeof RANGE_STEPS_KM)[number];
/** Auto: 1 km for condos and apartments, 10 km for houses, townhouses and cottages, 3 km when the type is unknown. */
export function autoRangeKm(type: string): number {
  const c = typeClassOf(type);
  return c === "condo" ? 1 : c === "house" ? 10 : 3;
}
export function rangeKmFor(choice: unknown, type: string): { km: number; auto: boolean } {
  const n = Number(choice);
  if ((RANGE_STEPS_KM as readonly number[]).includes(n)) return { km: n, auto: false };
  return { km: autoRangeKm(type), auto: true };
}
/** The next size up for "Try a wider range" (null at the widest). */
export function widerRangeKm(km: number): number | null {
  return (RANGE_STEPS_KM as readonly number[]).find((x) => x > km) ?? null;
}
/** "Comparable 5-bed homes within 10 km". */
export function compsSubtitle(beds: number, type: string, km: number): string {
  const c = typeClassOf(type);
  const kind = c === "house" ? "homes" : c === "condo" ? "condos" : "listings";
  return `Comparable ${beds}-bed ${kind} within ${km} km`;
}

export type Subject = {
  bedrooms: number;
  bathrooms: number;
  guests: number | null;
  propertyType: string;
  locality: string;
  lat: number | null;
  lng: number | null;
  id: string;
};

export type CompPick = {
  kept: (Listing & { meters: number | null; sameBuilding: boolean })[];
  found: number;
  excluded: Record<string, number>;
  radiusLabel: string;
  rangeKm: number;
  /** How far the farthest listing AirROI returned is, so a wider range can be judged. */
  farthestKm: number | null;
};

/** Spec: same building first, then the chosen range (Auto: 1 km condos, 10 km houses, 3 km unknown); same bedrooms,
 * similar guests and bathrooms, same property type, active in the last 12 months, at least 10 reviews; ranked by
 * trailing 12-month revenue; 5 to 8 kept. */
export function pickComps(subject: Subject, rows: Listing[], opts: { rangeKm?: number; max?: number } = {}): CompPick {
  const max = opts.max ?? 8;
  const km = opts.rangeKm ?? autoRangeKm(subject.propertyType);
  const radius = km * 1000;
  const excluded: Record<string, number> = {};
  const out = (why: string) => { excluded[why] = (excluded[why] || 0) + 1; };
  const kept: CompPick["kept"] = [];
  let found = 0;
  let farthest = 0;
  for (const c of rows) {
    if (!c.id || c.id === subject.id) continue;
    const meters = metersBetween(subject, c);
    if (meters != null) farthest = Math.max(farthest, meters);
    if (meters != null && meters > radius) { out(`more than ${km} km away`); continue; }
    found++;
    if (c.bedrooms !== subject.bedrooms) { out(`${c.bedrooms} bedrooms`); continue; }
    if (subject.guests != null && c.guests != null && Math.abs(c.guests - subject.guests) > 2) { out("different guest count"); continue; }
    if (subject.bathrooms && c.bathrooms && Math.abs(c.bathrooms - subject.bathrooms) > 1) { out("different bathrooms"); continue; }
    const a = typeClassOf(subject.propertyType), b = typeClassOf(c.propertyType);
    if (a && b && a !== b) { out("different property type"); continue; }
    if (!c.revenue || !c.occupancy) { out("inactive in the last 12 months"); continue; }
    if ((c.reviews ?? 0) < 10) { out("fewer than 10 reviews"); continue; }
    kept.push({ ...c, meters, sameBuilding: meters != null && meters <= SAME_BUILDING_M });
  }
  const byRev = (a: Listing, b: Listing) => (b.revenue ?? 0) - (a.revenue ?? 0);
  const same = kept.filter((c) => c.sameBuilding).sort(byRev);
  const area = kept.filter((c) => !c.sameBuilding).sort(byRev);
  const chosen = [...same, ...area].slice(0, max).sort(byRev);
  if (kept.length > chosen.length) excluded["beyond the 8 strongest"] = kept.length - chosen.length;
  return { kept: chosen, found, excluded, radiusLabel: `within ${km} km`, rangeKm: km, farthestKm: farthest ? Math.round(farthest / 100) / 10 : null };
}

/** AI copy for page 5 may not carry figures: drop any sentence with a dollar amount (the page states the target itself). */
export function withoutDollarFigures(text: string): string {
  return String(text || "")
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !/\$\s?\d|\d\s?(k|K)\b|\bdollars?\b/.test(sentence))
    .join(" ")
    .trim();
}

/** Revenue percentile → tier index (0 Below average, 1 Average, 2 Mid to upper, 3 Upper scale / Luxury). */
export function tierOf(percentile: number): number {
  if (percentile >= 90) return 3;
  if (percentile >= 70) return 2;
  if (percentile >= 40) return 1;
  return 0;
}
/** Share of the other listings this one beats (the top of the set is 100). `all` includes the value itself. */
export function percentileOf(value: number, all: number[]): number {
  if (all.length < 2) return 0;
  const below = all.filter((x) => x < value).length;
  return Math.round((below / (all.length - 1)) * 100);
}

const k1000 = (n: number) => Math.round(n / 1000) * 1000;
export const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
export function range(low: number, high: number): string {
  let a = k1000(Math.min(low, high)), b = k1000(Math.max(low, high));
  if (a === b) b = a + 1000;
  return `${money(Math.max(0, a))} to ${money(b)}`;
}
const kShort = (n: number) => `≈ $${Math.round(n / 1000)}k`;

/** The owner's uploaded platform export (Airbnb, VRBO or Booking.com CSV): last 12 months of gross earnings and nights. */
export function parseOwnerActuals(csv: string): { revenue: number; nights: number | null; rows: number; months: number } | null {
  const lines = csv.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return null;
  const split = (l: string) => {
    const out: string[] = []; let cur = ""; let q = false;
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; }
    out.push(cur); return out.map((x) => x.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const pick = (re: RegExp) => head.findIndex((h) => re.test(h));
  const amt = [pick(/gross earnings/), pick(/^amount$/), pick(/earnings/), pick(/payout|amount|revenue|total/)].find((i) => i >= 0) ?? -1;
  const date = [pick(/start date|check-?in|arrival/), pick(/^date$/), pick(/date/)].find((i) => i >= 0) ?? -1;
  const nightsI = pick(/nights/);
  const typeI = pick(/^type$/);
  if (amt < 0) return null;
  const rows = lines.slice(1).map(split).map((r) => ({
    amount: Number(String(r[amt] ?? "").replace(/[^0-9.-]/g, "")),
    date: date >= 0 ? new Date(r[date]) : null,
    nights: nightsI >= 0 ? Number(String(r[nightsI] ?? "").replace(/[^0-9.]/g, "")) : NaN,
    type: typeI >= 0 ? String(r[typeI] ?? "").toLowerCase() : "reservation",
  })).filter((r) => Number.isFinite(r.amount) && r.amount > 0 && (!r.type || /reserv|booking|stay|^$/.test(r.type)));
  if (!rows.length) return null;
  const dated = rows.filter((r) => r.date && !isNaN(r.date.getTime()));
  let use = rows;
  let months = 12;
  if (dated.length) {
    const last = Math.max(...dated.map((r) => r.date!.getTime()));
    const from = last - 365 * 864e5;
    use = dated.filter((r) => r.date!.getTime() > from);
    const first = Math.min(...use.map((r) => r.date!.getTime()));
    months = Math.max(1, Math.round((last - first) / (30.4 * 864e5)));
  }
  const revenue = use.reduce((a, r) => a + r.amount, 0);
  const nightsList = use.map((r) => r.nights).filter((n) => Number.isFinite(n) && n > 0);
  return { revenue, nights: nightsList.length ? nightsList.reduce((a, b) => a + b, 0) : null, rows: use.length, months };
}

const AMENITY_LABEL: [RegExp, string][] = [
  [/free.*parking|parking/i, "Free parking"], [/workspace/i, "Dedicated workspace"], [/espresso|coffee/i, "Coffee setup"],
  [/blackout/i, "Blackout blinds"], [/self.?check.?in|smart lock|lockbox|keypad/i, "Self check-in"], [/board games|games/i, "Board games"],
  [/balcony|patio/i, "Balcony or patio"], [/washer/i, "In-suite washer"], [/dryer/i, "Dryer"], [/hot tub/i, "Hot tub"], [/pool/i, "Pool"],
  [/gym/i, "Gym"], [/ev charger/i, "EV charger"], [/air conditioning|central air/i, "Air conditioning"], [/dishwasher/i, "Dishwasher"],
  [/bbq|grill/i, "BBQ grill"], [/fireplace/i, "Fireplace"], [/crib/i, "Crib"], [/pets? allowed/i, "Pets allowed"], [/view/i, "A view"],
];
export function amenityLabels(list: string[]): string[] {
  const out = new Set<string>();
  for (const a of list) for (const [re, l] of AMENITY_LABEL) if (re.test(a)) out.add(l);
  return [...out];
}

export type Built = {
  doc: Omit<R1Data, "proof" | "owner" | "title" | "address" | "date" | "coverPhoto" | "page6"> & {
    page6: Omit<R1Data["page6"], "rendering" | "todayPhoto">;
  };
  twinId: string | null;
  luxury: Listing[];
  subjectRevenue: number;
  facts: Record<string, unknown>;
};

/** Numbers for pages 2 to 6 from the subject (listing or owner actuals) and the chosen comps. Ranges only. */
export function buildFigures(input: {
  subject: (Listing & { fromListing: boolean }) | null;
  bedrooms: number;
  bathrooms: number;
  comps: CompPick["kept"];
  actuals: { revenue: number; nights: number | null } | null;
}): Built {
  const C = input.comps;
  const revs = C.map((c) => c.revenue ?? 0).sort((a, b) => a - b);
  const q = (p: number) => revs[Math.min(revs.length - 1, Math.max(0, Math.round((p / 100) * (revs.length - 1))))];
  const S = input.subject;
  const hasListing = !!S?.fromListing && !!S.revenue;
  // Today: the owner's actuals, else the listing's trailing 12 months, else what comparable units earn (40th to 60th pct).
  const subjRev = input.actuals?.revenue ?? (hasListing ? S!.revenue! : (q(40) + q(60)) / 2);
  const todayLow = input.actuals ? subjRev * 0.95 : hasListing ? subjRev * 0.93 : q(40);
  const todayHigh = input.actuals ? subjRev * 1.05 : hasListing ? subjRev * 1.07 : q(60);
  const adrs = C.map((c) => c.adr ?? 0).filter(Boolean).sort((a, b) => a - b);
  const occs = C.map((c) => c.occupancy ?? 0).filter(Boolean).sort((a, b) => a - b);
  const mid = (a: number[]) => (a.length ? a[Math.floor(a.length / 2)] : 0);
  let adr = hasListing && S!.adr ? S!.adr : mid(adrs);
  let occ = hasListing && S!.occupancy ? S!.occupancy : mid(occs);
  if (input.actuals?.nights) { adr = input.actuals.revenue / input.actuals.nights; occ = Math.min(1, input.actuals.nights / 365); }
  const all = [...revs, subjRev];
  const pct = percentileOf(subjRev, all);
  const tierNum = tierOf(pct);
  const rank = [...C.map((c) => c.revenue ?? 0), subjRev].sort((a, b) => b - a).indexOf(subjRev) + 1;
  const luxury = C.slice(0, Math.min(2, C.length));
  /* The MRG target: exactly what the top comps (Upper scale / Luxury) earn, used on page 4, the gap and page 5. */
  const luxLow = Math.min(...luxury.map((c) => c.revenue ?? 0));
  const luxHigh = Math.max(...luxury.map((c) => c.revenue ?? 0));
  /* Upper tier: the comps just below the luxury benchmark (70th percentile up to the best of the rest). */
  const rest = C.filter((c) => !luxury.includes(c)).map((c) => c.revenue ?? 0).sort((a, b) => a - b);
  const restQ = (p: number) => (rest.length ? rest[Math.min(rest.length - 1, Math.max(0, Math.round((p / 100) * (rest.length - 1))))] : q(70));
  const upLow = restQ(70);
  const upHigh = Math.min(Math.max(rest[rest.length - 1] ?? upLow, upLow * 1.08), luxLow);
  const gapLow = Math.max(0, luxLow - todayHigh), gapHigh = Math.max(gapLow + 1000, luxHigh - todayLow);
  const comps: R1Comp[] = C.map((c) => ({
    name: c.name, url: c.url, beds: c.bedrooms, revenue: kShort(c.revenue ?? 0), adr: c.adr ? money(c.adr) : "—",
    occ: c.occupancy ? `${Math.round(c.occupancy * 100)}%` : "—", rating: c.rating ? c.rating.toFixed(2) : "—",
    /* The luxury benchmark (top 5 to 10%) is the top comps the luxury scenario uses. */
    tier: luxury.includes(c) ? 3 : Math.min(2, tierOf(percentileOf(c.revenue ?? 0, all))), photo: c.photos[0] || "",
  }));
  const youRow: R1Comp = {
    name: "Your property", url: "", beds: input.bedrooms, revenue: kShort(subjRev), adr: adr ? money(adr) : "—",
    occ: occ ? `${Math.round(occ * 100)}%` : "—", rating: hasListing && S!.rating ? S!.rating.toFixed(2) : "—", tier: tierNum,
    photo: S?.photos[0] || "", you: true,
  };
  const rows = [...comps];
  rows.splice(rank - 1, 0, youRow);
  // Twin: a true match only (same bedrooms and bathrooms, same area), earning more than the subject.
  const twin = hasListing ? C.find((c) => c.bedrooms === input.bedrooms && c.bathrooms === input.bathrooms && (c.revenue ?? 0) > subjRev) ?? null : null;
  const kMax = Math.ceil((luxHigh * 1.05) / 1000);
  const twinDoc = twin && S
    ? {
        name: twin.name, url: twin.url,
        rows: [
          ["12-month revenue", kShort(subjRev), kShort(twin.revenue ?? 0)],
          ["Average nightly rate", adr ? money(adr) : "—", twin.adr ? money(twin.adr) : "—"],
          ["Occupancy", occ ? `${Math.round(occ * 100)}%` : "—", twin.occupancy ? `${Math.round(twin.occupancy * 100)}%` : "—"],
          ["Rating", S.rating ? S.rating.toFixed(2) : "—", twin.rating ? twin.rating.toFixed(2) : "—"],
          ["Reviews", S.reviews != null ? String(S.reviews) : "—", twin.reviews != null ? String(twin.reviews) : "—"],
          ["Guest Favourite", S.guestFavorite ? "Yes" : "No", twin.guestFavorite ? "Yes" : "No"],
          ["Title", S.name, twin.name],
          ["Photos", S.photosCount != null ? String(S.photosCount) : "—", twin.photosCount != null ? String(twin.photosCount) : "—"],
        ] as [string, string, string][],
        theirs: amenityLabels(twin.amenities).filter((a) => !amenityLabels(S.amenities).includes(a)).slice(0, 6),
        yours: amenityLabels(S.amenities).filter((a) => !amenityLabels(twin.amenities).includes(a)).slice(0, 4),
        other: [["Design", ""], ["Furniture and decor", ""], ["Photos", ""], ["Title and description", ""]] as [string, string][],
        yourPhoto: S.photos[S.photos.length - 1] || S.photos[0] || "",
        theirPhoto: twin.photos[0] || "",
      }
    : null;
  const top = C[0];
  const gaps = top && S ? amenityLabels(top.amenities).filter((a) => !amenityLabels(S.amenities).includes(a)).slice(0, 5) : [];
  return {
    doc: {
      hasListing,
      actuals: input.actuals ? { revenue: money(input.actuals.revenue) } : null,
      today: { revenue: range(todayLow, todayHigh), adr: adr ? `${money(adr - 10)} to ${money(adr + 10)}` : "—", occ: occ ? `${Math.max(0, Math.round(occ * 100) - 3)}% to ${Math.min(100, Math.round(occ * 100) + 3)}%` : "—" },
      tierNum,
      tierLook: -1,
      comps: rows,
      scenarios: [
        ["Today", range(todayLow, todayHigh), "Where your listing sits now", `${["Below average", "Average", "Mid to upper", "Upper scale"][tierNum]} tier`],
        ["Upper tier", range(upLow, upHigh), "Cohesive design, pro photos, strong reviews", "Mid to upper tier"],
        ["Luxury tier", range(luxLow, luxHigh), `Based on the top ${luxury.length} comparable${luxury.length === 1 ? "" : "s"}`, "Top 5 to 10%"],
      ],
      bars: [
        ["Today", Math.round(todayLow / 1000), Math.round(todayHigh / 1000)],
        ["Upper tier", Math.round(upLow / 1000), Math.round(upHigh / 1000)],
        ["Luxury tier", Math.round(luxLow / 1000), Math.round(luxHigh / 1000)],
      ],
      barMax: Math.max(10, kMax),
      gap: range(gapLow, gapHigh),
      twin: twinDoc,
      page6: { topPhoto: top?.photos[0] || "", topName: top?.name || "", topUrl: top?.url || "", gaps },
    },
    twinId: twin?.id ?? null,
    luxury,
    subjectRevenue: subjRev,
    facts: {
      rank, of: rows.length, percentile: pct, tierNum,
      aboveYou: C.filter((c) => (c.revenue ?? 0) > subjRev).length,
      topVsYouPct: top?.revenue && subjRev ? Math.round(((top.revenue - subjRev) / subjRev) * 100) : null,
      twinMoreRange: twin ? range(((twin.revenue ?? 0) - subjRev) * 0.9, ((twin.revenue ?? 0) - subjRev) * 1.1) : null,
      sameBuildingCount: C.filter((c) => c.sameBuilding).length,
    },
  };
}

/**
 * Address only: a new listing that isn't live yet. Everything comes from the comps; nothing says or implies the owner
 * earns anything today. Page 2: expected range for a home like this. Page 3: comps only (no "you" row) and what they
 * earn, lowest to top. Page 4: Typical setup (average comps), Well set up (mid to upper), MRG setup (top comps).
 */
export function buildNewListingFigures(input: { bedrooms: number; comps: CompPick["kept"] }): Built {
  const C = input.comps;
  const revs = C.map((c) => c.revenue ?? 0).sort((a, b) => a - b);
  const pctile = (arr: number[], p: number) => (arr.length ? arr[Math.min(arr.length - 1, Math.max(0, Math.round((p / 100) * (arr.length - 1))))] : 0);
  const adrs = C.map((c) => c.adr ?? 0).filter(Boolean).sort((a, b) => a - b);
  const occs = C.map((c) => c.occupancy ?? 0).filter(Boolean).sort((a, b) => a - b);
  // Expected for a home like this: the middle of the comps (25th to 75th percentile).
  const expLow = pctile(revs, 25), expHigh = Math.max(pctile(revs, 75), expLow * 1.08);
  const adrLow = pctile(adrs, 25), adrHigh = pctile(adrs, 75);
  const occLow = pctile(occs, 25), occHigh = pctile(occs, 75);
  // Scenarios: typical (40th to 60th), well set up (just below the top), MRG setup (the top comps).
  const luxury = C.slice(0, Math.min(2, C.length));
  /* The MRG target: exactly what the top comps (Upper scale / Luxury) earn, used on page 4, the gap and page 5. */
  const luxLow = Math.min(...luxury.map((c) => c.revenue ?? 0));
  const luxHigh = Math.max(...luxury.map((c) => c.revenue ?? 0));
  const typLow = pctile(revs, 40), typHigh = Math.max(pctile(revs, 60), typLow * 1.08);
  const rest = C.filter((c) => !luxury.includes(c)).map((c) => c.revenue ?? 0).sort((a, b) => a - b);
  const upLow = Math.max(typHigh, pctile(rest, 70));
  const upHigh = Math.min(Math.max(rest[rest.length - 1] ?? upLow, upLow * 1.08), luxLow);
  const comps: R1Comp[] = C.map((c) => ({
    name: c.name, url: c.url, beds: c.bedrooms, revenue: kShort(c.revenue ?? 0), adr: c.adr ? money(c.adr) : "—",
    occ: c.occupancy ? `${Math.round(c.occupancy * 100)}%` : "—", rating: c.rating ? c.rating.toFixed(2) : "—",
    tier: luxury.includes(c) ? 3 : Math.min(2, tierOf(percentileOf(c.revenue ?? 0, revs))), photo: c.photos[0] || "",
  }));
  const kMax = Math.ceil((luxHigh * 1.05) / 1000);
  /* Always a real range: when the comps agree, widen by 3 points either side. */
  const pctRange = (a: number, b: number) => {
    let lo = Math.round(a * 100), hi = Math.round(Math.max(b, a) * 100);
    if (hi - lo < 4) { lo = Math.max(0, lo - 3); hi = Math.min(100, hi + 3); }
    return `${lo}% to ${hi}%`;
  };
  const top = C[0];
  const doc = {
    hasListing: false,
    newListing: true,
    earnRange: `${money(revs[0] ?? 0)} to ${money(revs[revs.length - 1] ?? 0)}`,
    actuals: null,
    today: {
      revenue: range(expLow, expHigh),
      adr: adrs.length ? `${money(adrLow)} to ${money(Math.max(adrHigh, adrLow + 10))}` : "—",
      occ: occs.length ? pctRange(occLow, occHigh) : "—",
    },
    tierNum: -1,
    tierLook: -1,
    comps,
    scenarios: [
      ["Typical setup", range(typLow, typHigh), "What an average home like this earns", "Average comps"],
      ["Well set up", range(upLow, upHigh), "Cohesive design, pro photos, strong reviews", "Mid to upper"],
      ["MRG setup", range(luxLow, luxHigh), `Based on the top ${luxury.length} comparable${luxury.length === 1 ? "" : "s"}`, "Top 5 to 10%"],
    ] as [string, string, string, string][],
    bars: [
      ["Typical setup", Math.round(typLow / 1000), Math.round(typHigh / 1000)],
      ["Well set up", Math.round(upLow / 1000), Math.round(upHigh / 1000)],
      ["MRG setup", Math.round(luxLow / 1000), Math.round(luxHigh / 1000)],
    ] as [string, number, number][],
    barMax: Math.max(10, kMax),
    gap: range(Math.max(0, luxLow - typHigh), Math.max(luxLow - typHigh + 1000, luxHigh - typLow)),
    twin: null,
    page6: { topPhoto: top?.photos[0] || "", topName: top?.name || "", topUrl: top?.url || "", gaps: [] as string[] },
  };
  return {
    doc,
    twinId: null,
    luxury,
    subjectRevenue: 0,
    facts: { newListing: true, of: C.length, lowest: revs[0] ?? 0, top: revs[revs.length - 1] ?? 0 },
  };
}
