/**
 * Report 1 rules (Ryan's build spec, Report 1): comp selection, tiers, ranges and the owner's uploaded 12 months.
 * Pure functions, no database or network, so the harness can check them.
 */
import type { R1Comp, R1Data, R1Feature } from "./report1Pages.js";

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


/* ---------------- v2 (mrg-report1-v2.html): one builder for both versions ---------------- */

/** "$149k". */
export const kShort = (n: number) => `$${Math.round(n / 1000)}k`;
const pctOf = (o: number) => `${Math.round(o * 100)}%`;
const pctile = (arr: number[], p: number) => (arr.length ? arr[Math.min(arr.length - 1, Math.max(0, Math.round((p / 100) * (arr.length - 1))))] : 0);
const median = (arr: number[]) => {
  if (!arr.length) return 0;
  const a = [...arr].sort((x, y) => x - y), m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
/** Always a real range: when the values agree, widen by 3 points either side. */
function pctRange(a: number, b: number): string {
  let lo = Math.round(Math.min(a, b) * 100), hi = Math.round(Math.max(a, b) * 100);
  if (hi - lo < 4) { lo = Math.max(0, lo - 3); hi = Math.min(100, hi + 3); }
  return `${lo}% to ${hi}%`;
}
function moneyRange(a: number, b: number, minGap = 10): string {
  const lo = Math.round(Math.min(a, b)), hi = Math.round(Math.max(a, b, Math.min(a, b) + minGap));
  return `${money(lo)} to ${money(hi)}`;
}

/**
 * Page 5 features: only what the data backs up. Titles (the listing names), AirROI amenities, the listing's guest count,
 * and the AI photo check for professional photos. A row is kept only when at least one of the top 3 has it.
 */
type FeatureDef = { label: string; title?: RegExp; amenity?: RegExp };
const FEATURES: FeatureDef[] = [
  { label: "Free parking", title: /parking/i, amenity: /free parking|parking on premises|free street parking/i },
  { label: "Gym", title: /\bgym\b/i, amenity: /^gym$|\bgym\b|exercise equipment/i },
  { label: "Hot tub", title: /hot ?tub|jacuzzi/i, amenity: /hot tub/i },
  { label: "Pool", title: /\bpool\b(?!\s*(table|view))/i, amenity: /^(private |shared |indoor |outdoor |heated )?pool\b(?!\s*(table|view))/i },
  { label: "Recently renovated", title: /renovat|\breno\b|newly|brand new/i },
  { label: "Near transit", title: /\bGO\b|subway|station|transit|\bTTC\b|\bLRT\b/ },
  { label: "Games and entertainment", title: /game|theat(er|re)|arcade|cinema|projector/i, amenity: /game console|pool table|ping pong|arcade|mini golf|table tennis|foosball|theat(er|re) room|movie theat/i },
  { label: "Dedicated workspace", amenity: /dedicated workspace/i },
  { label: "Self check-in", amenity: /self check-?in|smart lock|keypad|lockbox/i },
  { label: "Backyard", title: /backyard|\byard\b|garden/i, amenity: /backyard/i },
  { label: "BBQ grill", title: /\bbbq\b|barbecue/i, amenity: /bbq grill/i },
  { label: "Fireplace", title: /fireplace/i, amenity: /fireplace/i },
  { label: "Water or city view", title: /\b(lake|water|city|skyline|cn tower|ocean|river)\b.*\bviews?\b|\bviews?\b.*\b(lake|water|city|skyline|cn tower)\b/i, amenity: /(lake|water|city|skyline|ocean|beach|bay|river|harbou?r|mountain) view/i },
  { label: "Balcony or patio", title: /balcony|patio|terrace/i, amenity: /balcony|patio/i },
  { label: "Crib and high chair", amenity: /crib|high chair/i },
  { label: "EV charger", title: /\bEV\b/, amenity: /ev charger/i },
  { label: "Air conditioning", amenity: /air conditioning|central air/i },
  { label: "In-suite laundry", amenity: /washer/i },
  { label: "Pets allowed", title: /pet.?friendly|pets? (allowed|welcome)/i, amenity: /pets allowed/i },
];

export type ProPhotos = { comps: (boolean | null)[]; subject: boolean | null } | null;
export type SubjectLite = { name: string; amenities: string[]; guests: number | null } | null;

export function featureRows(comps: Listing[], subject: SubjectLite, pro: ProPhotos): R1Feature[] {
  const top = comps.slice(0, 3);
  const rows: (R1Feature & { order: number })[] = [];
  FEATURES.forEach((f, order) => {
    const hasTitle = (l: { name: string }) => !!f.title && f.title.test(l.name || "");
    const hasAmen = (l: { amenities: string[] }) => !!f.amenity && (l.amenities || []).some((a) => f.amenity!.test(a));
    const hits = comps.map((c) => hasTitle(c) || hasAmen(c));
    const fromTitle = comps.some(hasTitle), fromAmen = comps.some(hasAmen);
    let you: R1Feature["you"] = "";
    if (subject) {
      const yes = hasTitle(subject) || hasAmen(subject);
      /* "Missing" only when we could have seen it: an amenity-only feature needs the listing's amenities. */
      you = yes ? "yes" : f.title || subject.amenities.length ? "no" : "";
    }
    rows.push({
      label: f.label, order,
      source: fromTitle && fromAmen ? "From titles and amenities" : fromTitle ? "From titles" : "From amenities",
      top3: hits.slice(0, 3).filter(Boolean).length, all: hits.filter(Boolean).length, hits, you,
      titleHit: comps.slice(0, 1).some(hasTitle),
    });
  });
  /* Sleeps N+: the top home's guest count, when it's above the usual two per bedroom. */
  const g = top[0]?.guests ?? null;
  if (g && g >= Math.max(2, (top[0].bedrooms || 1) * 2)) {
    const hits = comps.map((c) => (c.guests ?? 0) >= g);
    rows.push({ label: `Sleeps ${g}+`, order: -1, source: "From listing details", top3: hits.slice(0, 3).filter(Boolean).length, all: hits.filter(Boolean).length, hits, you: subject ? (subject.guests != null ? (subject.guests >= g ? "yes" : "no") : "") : "", titleHit: /sleeps/i.test(top[0].name) });
  }
  /* Professional photos: the AI photo check of each comp's cover photo. Only when every comp was checked. */
  if (pro && pro.comps.length === comps.length && pro.comps.every((x) => typeof x === "boolean")) {
    const hits = pro.comps.map(Boolean);
    rows.push({ label: "Professional photos", order: 99, source: "From photos", top3: hits.slice(0, 3).filter(Boolean).length, all: hits.filter(Boolean).length, hits, you: subject ? (pro.subject == null ? "" : pro.subject ? "yes" : "no") : "", titleHit: false });
  }
  /* What sets the top homes apart first; a feature every home has only fills spare rows (or shows when the owner lacks it). */
  const byStrength = (a: { top3: number; all: number; order: number }, b: { top3: number; all: number; order: number }) => b.top3 - a.top3 || b.all - a.all || a.order - b.order;
  const kept = rows.filter((r) => r.top3 > 0);
  const everyone = (r: { all: number }) => r.all === comps.length;
  const lead = kept.filter((r) => !everyone(r) || r.you === "no").sort(byStrength).slice(0, 8);
  const fill = kept.filter((r) => everyone(r) && r.you !== "no").sort(byStrength);
  return [...lead, ...fill]
    .slice(0, 10)
    .sort(byStrength)
    .map(({ order: _o, ...r }) => r);
}

/** Seasonality from AirROI's market monthly metrics: average revenue per calendar month, or null when it isn't there. */
export function seasonFrom(metrics: { date: string; revenue: number | null }[] | null | undefined): number[] | null {
  if (!Array.isArray(metrics) || !metrics.length) return null;
  const last = [...metrics].filter((m) => /^\d{4}-\d{2}/.test(m.date || "") && m.revenue != null && m.revenue > 0).sort((a, b) => a.date.localeCompare(b.date)).slice(-12);
  const sum = Array(12).fill(0), n = Array(12).fill(0);
  for (const m of last) { const i = Number(m.date.slice(5, 7)) - 1; if (i >= 0 && i < 12) { sum[i] += m.revenue!; n[i]++; } }
  if (n.filter(Boolean).length < 10) return null;
  return sum.map((s, i) => (n[i] ? Math.round(s / n[i]) : 0));
}

export type Built = { doc: Omit<R1Data, "owner" | "address" | "date" | "coverPhoto" | "coverCredit" | "area" | "mapImg" | "proof" | "rendering">; luxury: Listing[]; facts: Record<string, unknown> };

/**
 * Both versions. Existing listing: today (the owner's actuals, else AirROI's estimate for the listing) against the
 * scenarios. New listing (address only): no today, nothing implies current earnings. Scenarios: Typical setup (40th to
 * 60th percentile of the comps), Well set up (the best of the rest), MRG setup = exactly the top comps' range.
 */
export function buildDoc(input: {
  newListing: boolean;
  subject: (Listing & { fromListing: boolean }) | null;
  bedrooms: number;
  comps: CompPick["kept"] | Listing[];
  rangeKm: number;
  actuals?: { revenue: number; nights: number | null } | null;
  season?: number[] | null;
  pro?: ProPhotos;
}): Built {
  const C = input.comps as Listing[];
  const revs = C.map((c) => c.revenue ?? 0).sort((a, b) => a - b);
  const adrs = C.map((c) => c.adr ?? 0).filter(Boolean).sort((a, b) => a - b);
  const occs = C.map((c) => c.occupancy ?? 0).filter(Boolean).sort((a, b) => a - b);
  const luxury = C.slice(0, Math.min(2, C.length));
  /* The MRG target: exactly what the top comps (Upper scale / Luxury) earn. Used on pages 2, 6 and 10 and in the gap. */
  const luxLow = Math.min(...luxury.map((c) => c.revenue ?? 0));
  const luxHigh = Math.max(...luxury.map((c) => c.revenue ?? 0));
  const typLow = Math.min(pctile(revs, 40), luxLow), typHigh = Math.min(Math.max(pctile(revs, 60), typLow * 1.08), luxLow);
  const rest = C.filter((c) => !luxury.includes(c)).map((c) => c.revenue ?? 0).sort((a, b) => a - b);
  const upLow = Math.min(Math.max(typHigh, pctile(rest, 70)), luxLow);
  const upHigh = Math.min(Math.max(rest[rest.length - 1] ?? upLow, upLow * 1.08), luxLow);

  const S = input.newListing ? null : input.subject;
  const hasListing = !!S?.fromListing && !!S.revenue;
  const A = input.newListing ? null : input.actuals ?? null;
  let today: R1Data["today"] = null;
  let tierNum = -1;
  if (!input.newListing) {
    const subjRev = A?.revenue ?? (hasListing ? S!.revenue! : median(revs));
    const low = A ? subjRev * 0.95 : subjRev * 0.93, high = A ? subjRev * 1.05 : subjRev * 1.07;
    let adr = hasListing && S!.adr ? S!.adr : median(adrs);
    let occ = hasListing && S!.occupancy ? S!.occupancy : median(occs);
    if (A?.nights) { adr = A.revenue / A.nights; occ = Math.min(1, A.nights / 365); }
    today = {
      revenue: range(low, high), low: Math.round(low / 1000), high: Math.round(high / 1000),
      adr: adr ? moneyRange(adr - 10, adr + 10) : "—", occ: occ ? pctRange(occ - 0.03, occ + 0.03) : "—",
      adrMid: adr || 0, occMid: occ || 0, fromActuals: !!A,
    };
    tierNum = tierOf(percentileOf(subjRev, [...revs, subjRev]));
  }
  const gap = today
    ? range(Math.max(0, luxLow - today.high * 1000), Math.max(luxLow - today.high * 1000 + 1000, luxHigh - today.low * 1000))
    : range(Math.max(0, luxLow - typHigh), Math.max(luxLow - typHigh + 1000, luxHigh - typLow));

  const comps: R1Comp[] = C.map((c) => ({
    name: c.name, url: c.url, beds: c.bedrooms, revenueK: Math.round((c.revenue ?? 0) / 1000), revenue: kShort(c.revenue ?? 0),
    adr: c.adr ? money(c.adr) : "—", occ: c.occupancy ? pctOf(c.occupancy) : "—", rating: c.rating ? c.rating.toFixed(2) : "—",
    photo: c.photos[0] || "", lat: c.lat, lng: c.lng,
  }));
  const top = C[0];
  const kind = typeClassOf(input.subject?.propertyType || C[0]?.propertyType || "") === "condo" ? "condos" : "homes";
  const ratings = C.map((c) => c.rating ?? 0).filter(Boolean);
  const subjLite: SubjectLite = S && hasListing ? { name: S.name, amenities: S.amenities || [], guests: S.guests } : null;
  const doc: Built["doc"] = {
    v: 2,
    newListing: input.newListing,
    hasListing,
    beds: input.bedrooms,
    kind,
    typeLabel: S?.propertyType ? S.propertyType.replace(/^entire\s+/i, "").toLowerCase() : "",
    actuals: A ? { revenue: money(A.revenue) } : null,
    today,
    tierNum,
    tierLook: -1,
    pot: range(typLow, luxHigh),
    scen: [
      { label: "Typical setup", low: Math.round(typLow / 1000), high: Math.round(typHigh / 1000), range: range(typLow, typHigh), desc: `What an average ${input.bedrooms}-bed ${kind === "condos" ? "condo" : "home"} nearby earns` },
      { label: "Well set up", low: Math.round(upLow / 1000), high: Math.round(upHigh / 1000), range: range(upLow, upHigh), desc: "Cohesive design, pro photos, strong reviews" },
      { label: "MRG setup", low: Math.round(luxLow / 1000), high: Math.round(luxHigh / 1000), range: range(luxLow, luxHigh), desc: `Set up like the top ${luxury.length} ${kind}` },
    ],
    luxN: luxury.length,
    gap,
    market: {
      count: C.length, rangeKm: input.rangeKm,
      medRev: money(Math.round(median(revs) / 100) * 100), revRange: `${kShort(revs[0] ?? 0)} to ${kShort(revs[revs.length - 1] ?? 0)}`,
      medAdr: money(median(adrs)), adrRange: adrs.length ? `${money(adrs[0])} to ${money(adrs[adrs.length - 1])}` : "—",
      medOcc: occs.length ? pctOf(median(occs)) : "—", occRange: occs.length ? `${pctOf(occs[0])} to ${pctOf(occs[occs.length - 1])}` : "—",
      adrRangeMid: adrs.length ? moneyRange(pctile(adrs, 25), pctile(adrs, 75)) : "—",
      occRangeMid: occs.length ? pctRange(pctile(occs, 25), pctile(occs, 75)) : "—",
      medAdrNum: median(adrs),
      topRev: top?.revenue ?? 0, topRating: top?.rating ? top.rating.toFixed(2) : "—",
      bestRating: ratings.length ? Math.max(...ratings).toFixed(2) : "—",
      lux2Adr: luxury.length && luxury.every((c) => c.adr) ? moneyRange(Math.min(...luxury.map((c) => c.adr!)), Math.max(...luxury.map((c) => c.adr!))) : "—",
      lux2Occ: luxury.length && luxury.every((c) => c.occupancy) ? pctRange(Math.min(...luxury.map((c) => c.occupancy!)), Math.max(...luxury.map((c) => c.occupancy!))) : "—",
      lux2OccLow: luxury.length ? Math.min(...luxury.map((c) => c.occupancy ?? 0)) : 0,
      over: revs.filter((r) => r > median(revs)).length,
    },
    comps,
    features: featureRows(C, subjLite, input.pro ?? null),
    season: input.season ?? null,
    top: top ? { name: top.name, url: top.url, photo: top.photos[0] || "", revenue: kShort(top.revenue ?? 0), rating: top.rating ? top.rating.toFixed(2) : "", occ: top.occupancy ? pctOf(top.occupancy) : "", guests: top.guests ?? null, beds: top.bedrooms } : null,
    thumbs: C.slice(1).map((c) => c.photos[0]).filter(Boolean).slice(0, 3),
  };
  return {
    doc,
    luxury,
    facts: { newListing: input.newListing, of: C.length, lowest: revs[0] ?? 0, top: revs[revs.length - 1] ?? 0, tierNum },
  };
}

/** Kept names: a listing link report, and an address-only (new listing) report. */
export function buildFigures(input: { subject: (Listing & { fromListing: boolean }) | null; bedrooms: number; bathrooms?: number; comps: CompPick["kept"] | Listing[]; actuals: { revenue: number; nights: number | null } | null; rangeKm?: number; season?: number[] | null; pro?: ProPhotos }): Built {
  return buildDoc({ newListing: false, subject: input.subject, bedrooms: input.bedrooms, comps: input.comps, rangeKm: input.rangeKm ?? 1, actuals: input.actuals, season: input.season, pro: input.pro });
}
export function buildNewListingFigures(input: { bedrooms: number; comps: CompPick["kept"] | Listing[]; rangeKm?: number; season?: number[] | null; pro?: ProPhotos }): Built {
  return buildDoc({ newListing: true, subject: null, bedrooms: input.bedrooms, comps: input.comps, rangeKm: input.rangeKm ?? 1, season: input.season, pro: input.pro });
}
