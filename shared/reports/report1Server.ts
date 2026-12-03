/**
 * Reports tab, Report 1 (Revenue Potential Report): saved reports, the generate steps, uploads, PDF export and Mark as
 * sent. Admin only: reached through /api/admin/pm (partner session). Nothing is emailed from here.
 *
 * AirROI is the only market data source. Every AirROI call made by a report is logged (airroi_calls, source "report")
 * and reports have their own monthly cap (REPORTS_AIRROI_MONTHLY_LIMIT, default 150), so they can't use up the
 * website's free report allowance on the same key. A report makes 2 calls with a listing link (the listing, its
 * comparables) or 1 with an address only (comparables; the address is geocoded with Google, not AirROI).
 */
import { getSupabaseAdmin } from "../supabase.js";
import { airroiRawGet, extractAirbnbListingId, mapAirroiListing } from "../airroi.js";
import { R1_LOGO, type R1Data, type R1Text } from "./report1Pages.js";
import { RANGE_STEPS_KM, buildFigures, buildNewListingFigures, withoutDollarFigures, compsSubtitle, parseOwnerActuals, pickComps, rangeKmFor, readListing, typeClassOf, type Listing } from "./report1Logic.js";

export const BUCKET = "client-reports";
const PROOF_BEFORE = "proof/before";
const PROOF_AFTER = "proof/after";

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}
const str = (v: unknown) => (v == null ? "" : String(v).trim());
const missingSql = (e: { message?: string }) =>
  /client_reports|airroi_calls|does not exist|schema cache|bucket/i.test(e.message || "")
    ? new Error("Run supabase/client_reports_v1.sql in the admin Supabase first.")
    : new Error(e.message || "Database error.");

export type ReportStatus = "draft" | "needs_data" | "ready" | "sent";
export type ReportInputs = {
  mode: "link" | "addr";
  link?: string;
  address?: string;
  bedrooms?: number;
  bathrooms?: number;
  guests?: number;
  owner?: string;
  ownerEmail?: string;
  /** Comp range: "auto" (1 km condos, 10 km houses, 3 km unknown) or 1, 3, 5, 10, 25 km. */
  rangeKm?: "auto" | number;
  /** From the address suggestion picked on the New report screen (Google Places), so no second lookup is needed. */
  lat?: number;
  lng?: number;
  city?: string;
};
type Row = {
  id: string;
  created_at: string;
  updated_at: string;
  created_by: string;
  status: ReportStatus;
  sent_at: string | null;
  sent_by: string;
  lead_id: string | null;
  client_id: string | null;
  inputs: ReportInputs & Record<string, unknown>;
  airroi_results: Record<string, unknown>;
  airroi_calls: number;
  comps: unknown[];
  tiers: Record<string, unknown>;
  page_text: R1Text;
  rendering_status: "not_set_up" | "awaiting_approval" | "approved";
  rendering: Record<string, unknown>;
  internal_notes: string;
  files: { photos?: string[]; actuals?: string; actualsName?: string } & Record<string, unknown>;
  pdf_path: string;
  pdf_generated_at: string | null;
};

async function row(id: string): Promise<Row> {
  const { data, error } = await db().from("client_reports").select("*").eq("id", id).maybeSingle();
  if (error) throw missingSql(error);
  if (!data) throw new Error("Report not found.");
  return data as Row;
}
async function patch(id: string, p: Partial<Row>) {
  const { error } = await db().from("client_reports").update({ ...p, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw missingSql(error);
}

/* ---------------- storage ---------------- */
async function put(path: string, bytes: Uint8Array, contentType: string) {
  const { error } = await db().storage.from(BUCKET).upload(path, bytes, { contentType, upsert: true });
  if (error) throw missingSql(error);
}
async function signed(path: string, seconds = 3600): Promise<string> {
  if (!path) return "";
  const { data } = await db().storage.from(BUCKET).createSignedUrl(path, seconds);
  return data?.signedUrl || "";
}
async function exists(path: string): Promise<boolean> {
  const dir = path.split("/").slice(0, -1).join("/");
  const name = path.split("/").pop() || "";
  const { data } = await db().storage.from(BUCKET).list(dir, { search: name });
  return !!data?.some((f) => f.name === name);
}
function fromDataUrl(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl || "");
  if (!m) throw new Error("That file couldn't be read.");
  const mime = m[1] || "application/octet-stream";
  const bytes = m[2] ? Uint8Array.from(Buffer.from(m[3], "base64")) : new TextEncoder().encode(decodeURIComponent(m[3]));
  return { bytes, mime };
}

/* ---------------- AirROI budget and log ---------------- */
export function reportsAirroiMonthlyLimit(): number {
  const n = Number(process.env.REPORTS_AIRROI_MONTHLY_LIMIT ?? "150");
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 150;
}
export async function reportsAirroiUsedThisMonth(): Promise<number> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const { count, error } = await db().from("airroi_calls").select("id", { count: "exact", head: true }).eq("source", "report").gte("at", start.toISOString());
  if (error) throw missingSql(error);
  return count ?? 0;
}
async function airroiCall(reportId: string, path: string, params: Record<string, string | number | undefined>) {
  const used = await reportsAirroiUsedThisMonth();
  if (used >= reportsAirroiMonthlyLimit()) {
    throw new Error(`Reports have used this month's AirROI allowance (${used} calls), so the website's free report keeps its share. It resets on the 1st.`);
  }
  let ok = true;
  try {
    return await airroiRawGet(path, params);
  } catch (e) {
    ok = false;
    throw e;
  } finally {
    await db().from("airroi_calls").insert({ source: "report", report_id: reportId, endpoint: path, ok });
    const { count } = await db().from("airroi_calls").select("id", { count: "exact", head: true }).eq("report_id", reportId);
    await patch(reportId, { airroi_calls: count ?? 0 });
  }
}

/* ---------------- Google geocode (address only) ---------------- */
async function geocode(address: string): Promise<{ lat: number; lng: number; locality: string } | null> {
  const key = String(process.env.GOOGLE_MAPS_API_KEY || "").trim();
  if (!key) throw new Error("Address lookups need GOOGLE_MAPS_API_KEY on the server.");
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", address);
  url.searchParams.set("key", key);
  const res = await fetch(url.toString());
  const data = (await res.json().catch(() => ({}))) as {
    results?: { geometry?: { location?: { lat?: number; lng?: number } }; address_components?: { long_name: string; types: string[] }[] }[];
  };
  const r = data.results?.[0];
  const loc = r?.geometry?.location;
  if (typeof loc?.lat !== "number" || typeof loc?.lng !== "number") return null;
  const locality = r?.address_components?.find((c) => c.types.includes("locality"))?.long_name || "";
  return { lat: loc.lat, lng: loc.lng, locality };
}

/* ---------------- Claude ---------------- */
type Img = { url: string };
async function claudeJson<T>(system: string, text: string, images: Img[] = []): Promise<T | null> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set on the server.");
  const model = process.env.REPORTS_AI_MODEL?.trim() || "claude-sonnet-4-6";
  const content: unknown[] = [
    ...images.filter((i) => /^https:\/\//.test(i.url)).slice(0, 12).map((i) => ({ type: "image", source: { type: "url", url: i.url } })),
    { type: "text", text },
  ];
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 2000, system, messages: [{ role: "user", content }] }),
    signal: AbortSignal.timeout(120_000),
  });
  const data = (await res.json().catch(() => ({}))) as { content?: { type: string; text?: string }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(`Claude: ${data.error?.message || res.status}`);
  const out = (data.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("");
  const m = out.match(/\{[\s\S]*\}/);
  try {
    return m ? (JSON.parse(m[0]) as T) : null;
  } catch {
    return null;
  }
}
const RULES =
  "You write for Mandel Realty Group, a short-term rental manager in Ontario. Plain, warm, short sentences. Never promise or predict a dollar figure; if you mention money, only repeat ranges you are given. Never mention any other owner's private data or name; comparable listings are public Airbnb listings and may be named by their listing title only. No em dashes. Answer with JSON only.";

/* ---------------- list, get, create ---------------- */
export async function listReports() {
  const { data, error } = await db()
    .from("client_reports")
    .select("id, created_at, status, sent_at, inputs, report_type")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw missingSql(error);
  return (data ?? []).map((r) => {
    const i = (r.inputs || {}) as ReportInputs & { subjectTitle?: string; resolvedAddress?: string };
    return {
      id: String(r.id),
      property: i.resolvedAddress || i.address || i.subjectTitle || i.link || "Report",
      owner: i.owner || "",
      type: "Revenue Potential",
      date: String(r.created_at),
      status: r.status as ReportStatus,
      sentAt: r.sent_at,
    };
  });
}

export async function createReport(inputs: ReportInputs, by: string, links: { leadId?: string; clientId?: string }) {
  const mode = inputs.mode === "addr" ? "addr" : "link";
  const clean: ReportInputs = {
    mode,
    link: str(inputs.link),
    address: str(inputs.address),
    bedrooms: Number(inputs.bedrooms) || undefined,
    bathrooms: Number(inputs.bathrooms) || undefined,
    guests: Number(inputs.guests) || undefined,
    owner: str(inputs.owner),
    ownerEmail: str(inputs.ownerEmail),
    rangeKm: (RANGE_STEPS_KM as readonly number[]).includes(Number(inputs.rangeKm)) ? Number(inputs.rangeKm) : "auto",
    ...(Number.isFinite(Number(inputs.lat)) && Number.isFinite(Number(inputs.lng)) && (Number(inputs.lat) || Number(inputs.lng))
      ? { lat: Number(inputs.lat), lng: Number(inputs.lng), city: str(inputs.city) }
      : {}),
  };
  if (mode === "link") {
    if (!clean.link) throw new Error("Paste the listing link.");
    if (!extractAirbnbListingId(clean.link)) {
      throw new Error("Only Airbnb listing links work for now (airbnb.ca/rooms/…). For a VRBO or Booking.com listing, use Address only.");
    }
  } else {
    if (!clean.address) throw new Error("Enter the address.");
    if (!clean.bedrooms || !clean.bathrooms || !clean.guests) throw new Error("Enter bedrooms, bathrooms and max guests.");
  }
  const { data, error } = await db()
    .from("client_reports")
    .insert({ created_by: by, status: "draft", inputs: clean, lead_id: links.leadId || null, client_id: links.clientId || null })
    .select("id")
    .single();
  if (error) throw missingSql(error);
  return { id: String(data.id) };
}

export async function uploadReportFile(reportId: string, kind: "photo" | "actuals" | "proof_before" | "proof_after", name: string, dataUrl: string) {
  const { bytes, mime } = fromDataUrl(dataUrl);
  if (bytes.byteLength > 4_000_000) throw new Error("That file is over 4 MB. Try a smaller one.");
  if (kind === "proof_before" || kind === "proof_after") {
    if (!/^image\//.test(mime)) throw new Error("The dashboard screenshot must be an image.");
    await put(kind === "proof_before" ? PROOF_BEFORE : PROOF_AFTER, bytes, mime);
    return { ok: true };
  }
  const r = await row(reportId);
  const files = { ...(r.files || {}) };
  if (kind === "photo") {
    if (!/^image\//.test(mime)) throw new Error("Photos must be images.");
    const photos = [...(files.photos || [])];
    if (photos.length >= 10) throw new Error("Up to 10 photos.");
    const path = `${reportId}/photos/${Date.now()}-${photos.length}.jpg`;
    await put(path, bytes, mime);
    photos.push(path);
    files.photos = photos;
  } else {
    const text = new TextDecoder().decode(bytes);
    if (!parseOwnerActuals(text)) throw new Error("That file has no earnings rows we can read. Upload the CSV export from Airbnb, VRBO or Booking.com.");
    const path = `${reportId}/owner-12-months.csv`;
    await put(path, bytes, "text/csv");
    files.actuals = path;
    files.actualsName = name || "owner-12-months.csv";
  }
  await patch(reportId, { files });
  return { ok: true };
}

export async function removeReportFile(reportId: string, kind: "photo" | "actuals", index?: number) {
  const r = await row(reportId);
  const files = { ...(r.files || {}) };
  if (kind === "actuals") {
    if (files.actuals) await db().storage.from(BUCKET).remove([files.actuals]);
    delete files.actuals;
    delete files.actualsName;
  } else {
    const photos = [...(files.photos || [])];
    const [gone] = photos.splice(Number(index) || 0, 1);
    if (gone) await db().storage.from(BUCKET).remove([gone]);
    files.photos = photos;
  }
  await patch(reportId, { files });
}

/* ---------------- generate (one step per request, so each stays well inside the function time limit) ---------------- */
export const STEPS = ["data", "comps", "score", "write", "render"] as const;
export type Step = (typeof STEPS)[number];

export async function runStep(reportId: string, step: Step): Promise<{ status: ReportStatus; message?: string }> {
  const r = await row(reportId);
  if (r.tiers?.stopped) throw Object.assign(new Error("This report was stopped. Resume it to carry on."), { stopped: true });
  const I = r.inputs;
  const res = { ...(r.airroi_results || {}) } as Record<string, unknown>;
  const tiers = { ...(r.tiers || {}) } as Record<string, unknown>;

  if (step === "data") {
    let subject: (Listing & { fromListing: boolean }) | null = null;
    let lat: number | null = null, lng: number | null = null, locality = "";
    if (I.mode === "link") {
      const id = extractAirbnbListingId(I.link || "")!;
      const raw = await airroiCall(reportId, "/listings", { id, listing_id: id, currency: "native" });
      const snap = mapAirroiListing(raw);
      const L = readListing({ ...raw, ...((raw.listing as object) || {}) });
      subject = {
        ...L,
        id: snap.listingId || id,
        name: snap.name || L.name,
        url: `https://www.airbnb.com/rooms/${id}`,
        bedrooms: snap.bedrooms || L.bedrooms,
        bathrooms: snap.bathrooms || L.bathrooms,
        guests: snap.guests || L.guests,
        lat: snap.latitude ?? L.lat,
        lng: snap.longitude ?? L.lng,
        revenue: snap.annualRevenue ?? L.revenue,
        adr: snap.adr ?? L.adr,
        occupancy: snap.occupancy != null ? (snap.occupancy > 1 ? snap.occupancy / 100 : snap.occupancy) : L.occupancy,
        reviews: snap.reviewCount ?? L.reviews,
        rating: snap.ratingOverall ?? L.rating,
        guestFavorite: snap.guestFavorite || L.guestFavorite,
        photos: L.photos.length ? L.photos : snap.photoUrl ? [snap.photoUrl] : [],
        photosCount: snap.photosCount ?? L.photosCount,
        amenities: snap.amenities.length ? snap.amenities : L.amenities,
        locality: snap.locality || L.locality,
        fromListing: true,
      };
      lat = subject.lat; lng = subject.lng; locality = subject.locality;
      if (lat == null || lng == null) throw new Error("AirROI has no location for this listing, so comparables can't be found. Try Address only.");
    } else if (Number.isFinite(Number(I.lat)) && Number.isFinite(Number(I.lng)) && (Number(I.lat) || Number(I.lng))) {
      lat = Number(I.lat); lng = Number(I.lng); locality = String(I.city || "");
    } else {
      const g = await geocode(I.address || "");
      if (!g) throw new Error("That address couldn't be found on the map. Check it and try again.");
      lat = g.lat; lng = g.lng; locality = g.locality;
    }
    const beds = subject?.bedrooms || Number(I.bedrooms) || 1;
    const baths = subject?.bathrooms || Number(I.bathrooms) || 1;
    const guests = subject?.guests || Number(I.guests) || beds * 2;
    const compsRaw = await airroiCall(reportId, "/listings/comparables", { latitude: lat, longitude: lng, bedrooms: beds, baths, guests, currency: "native", room_type: "entire_home" });
    const arr = ([compsRaw.comparables, compsRaw.comparable_listings, compsRaw.comps, compsRaw.results, compsRaw.listings].find(Array.isArray) || []) as Record<string, unknown>[];
    res.subject = subject;
    res.lat = lat; res.lng = lng; res.locality = locality;
    res.bedrooms = beds; res.bathrooms = baths; res.guests = guests;
    res.comparables = arr.map(readListing);
    await patch(reportId, { airroi_results: res, inputs: { ...I, subjectTitle: subject?.name || "", resolvedAddress: I.address || "" } });
    return { status: r.status };
  }

  if (step === "comps") {
    const subject = res.subject as (Listing & { fromListing: boolean }) | null;
    const type = subject?.propertyType || "";
    const range = rangeKmFor(I.rangeKm, type);
    const pick = pickComps(
      { id: subject?.id || "", bedrooms: Number(res.bedrooms), bathrooms: Number(res.bathrooms), guests: Number(res.guests) || null, propertyType: subject?.propertyType || "", locality: String(res.locality || ""), lat: Number(res.lat), lng: Number(res.lng) },
      (res.comparables as Listing[]) || [],
      { rangeKm: range.km },
    );
    tiers.pick = {
      found: pick.found, kept: pick.kept.length, excluded: pick.excluded, radiusLabel: pick.radiusLabel,
      rangeKm: range.km, rangeAuto: range.auto, typeClass: typeClassOf(type), farthestKm: pick.farthestKm,
      returned: ((res.comparables as Listing[]) || []).length,
    };
    if (pick.kept.length < 5) {
      await patch(reportId, { comps: pick.kept, tiers, status: "needs_data" });
      return { status: "needs_data", message: "Not enough comparable listings" };
    }
    /* Address only = a new listing that isn't live yet: figures come from the comps alone (no owner earnings). */
    if (I.mode === "addr") {
      const built = buildNewListingFigures({ bedrooms: Number(res.bedrooms), comps: pick.kept });
      tiers.doc = built.doc;
      tiers.facts = built.facts;
      tiers.twinId = null;
      delete tiers.actuals;
      await patch(reportId, { comps: pick.kept, tiers });
      return { status: r.status };
    }
    let actuals: { revenue: number; nights: number | null } | null = null;
    if (r.files?.actuals) {
      const { data } = await db().storage.from(BUCKET).download(r.files.actuals);
      const parsed = data ? parseOwnerActuals(await data.text()) : null;
      if (parsed) actuals = { revenue: parsed.revenue, nights: parsed.nights };
      tiers.actuals = parsed;
    }
    const built = buildFigures({ subject, bedrooms: Number(res.bedrooms), bathrooms: Number(res.bathrooms), comps: pick.kept, actuals });
    tiers.doc = built.doc;
    tiers.facts = built.facts;
    tiers.twinId = built.twinId;
    await patch(reportId, { comps: pick.kept, tiers });
    return { status: r.status };
  }

  if (step === "score") {
    const doc = tiers.doc as R1Data;
    const comps = (r.comps || []) as Listing[];
    const subject = res.subject as Listing | null;
    const own = await Promise.all((r.files?.photos || []).map((p) => signed(p)));
    const subjectPhotos = (own.length ? own : subject?.photos || []).slice(0, 6);
    const twin = comps.find((c) => c.id === tiers.twinId) || null;
    const compPhotos = comps.slice(0, 3).map((c) => c.photos[0]).filter(Boolean);
    if (!subjectPhotos.length) {
      tiers.look = { tier: -1, byLook: "Add photos of the unit to score its look." };
    } else {
      const ask = `Images 1 to ${subjectPhotos.length} are the owner's unit. ${compPhotos.length ? `The next ${compPhotos.length} are the cover photos of the top comparable listings nearby, best first.` : ""}${twin ? ` The last image is the cover photo of "${twin.name}", a listing with the same bedrooms and bathrooms that earns more.` : ""}
Score the owner's unit by look against short-term rental listings: 0 Below average, 1 Average, 2 Mid to upper, 3 Upper scale / Luxury.
Return {"tier":0-3,"byLook":"one or two sentences on how it looks to a guest","weakestPhoto":index from 1,"gaps":["up to 5 short visual changes that would close the gap with the top listings"]${twin ? `,"twin":{"design":"one sentence","furniture":"one sentence","photos":"one sentence","title":"one sentence comparing titles: theirs \\"${twin.name}\\", the owner's \\"${subject?.name || ""}\\"","caption":"one sentence comparing the owner's weakest photo to their cover photo"}` : ""}}`;
      const out = await claudeJson<{ tier?: number; byLook?: string; weakestPhoto?: number; gaps?: string[]; twin?: Record<string, string> }>(
        RULES,
        ask,
        [...subjectPhotos, ...compPhotos, ...(twin?.photos[0] ? [twin.photos[0]] : [])].map((url) => ({ url })),
      );
      const t = Math.max(0, Math.min(3, Math.round(Number(out?.tier ?? 1))));
      tiers.look = { tier: t, byLook: out?.byLook || "", weakest: Math.max(0, (Number(out?.weakestPhoto) || 1) - 1), gaps: (out?.gaps || []).slice(0, 5), twin: out?.twin || null };
    }
    const look = tiers.look as { tier: number };
    doc.tierLook = look.tier;
    tiers.doc = doc;
    await patch(reportId, { tiers });
    return { status: r.status };
  }

  if (step === "write") {
    const doc = tiers.doc as R1Data;
    const F = (tiers.facts || {}) as Record<string, unknown>;
    const look = (tiers.look || {}) as { byLook?: string; gaps?: string[]; twin?: Record<string, string> | null };
    const pick = (tiers.pick || {}) as { radiusLabel?: string; kept?: number; rangeKm?: number };
    if (doc.newListing) {
      /* A new listing: the copy may only describe what homes like this earn and how setup changes it. */
      const ask = `Facts: a new short-term rental that is not listed yet, ${res.bedrooms} bedrooms. Similar homes ${pick.radiusLabel} earn ${doc.earnRange} a year (lowest to top). Typical setup: ${doc.scenarios[0][1]}. Well set up: ${doc.scenarios[1][1]}. MRG setup: ${doc.scenarios[2][1]}. Visual changes noted: ${(look.gaps || []).join("; ") || "none"}.
Never say or imply the owner earns anything today or has a listing. Do not mention any dollar amounts. Return {"changes":"one sentence on what an MRG setup includes for a home like this"}`;
      const out = await claudeJson<Record<string, string>>(RULES, ask);
      const T: R1Text = { ...(r.page_text || {}) };
      const set = (k: string, v: string | undefined) => { if (v && !T[k]) T[k] = v; };
      set("p3.title", compsSubtitle(Number(res.bedrooms), "home", Number(pick.rangeKm) || 1));
      set("p6.changes", withoutDollarFigures(out?.changes || ""));
      doc.page6.gaps = [...new Set([...(look.gaps || []), ...doc.page6.gaps])].slice(0, 5);
      tiers.doc = doc;
      tiers.written = true;
      await patch(reportId, { tiers, page_text: T });
      return { status: r.status };
    }
    const ask = `Facts: the owner's place ranks ${F.rank} of ${F.of} comparable ${res.bedrooms}-bedroom listings ${pick.radiusLabel} by 12-month revenue (about the ${F.percentile}th percentile). ${F.aboveYou} listings earn more; the top one earns about ${F.topVsYouPct}% more. Today: ${doc.today.revenue}. Upper tier: ${doc.scenarios[1][1]}. Luxury tier: ${doc.scenarios[2][1]}. Yearly gap: ${doc.gap}.${doc.twin ? ` A twin listing (${doc.twin.name}) with the same bedrooms and bathrooms earns ${F.twinMoreRange} more per year.` : ""} Visual gaps: ${(look.gaps || []).join("; ") || "none noted"}.
Return {"byNumbers":"one sentence on where it ranks by revenue","rank":"one or two sentences for 'Where you rank'","changes":"one sentence on what changes in the MRG version, with no dollar amounts"${doc.twin ? `,"twinLead":"two sentences: on paper it's the same unit, yet it earns ${F.twinMoreRange} more per year; here's why"` : ""}}`;
    const out = await claudeJson<Record<string, string>>(RULES, ask);
    const T: R1Text = { ...(r.page_text || {}) };
    const set = (k: string, v: string | undefined) => { if (v && !T[k]) T[k] = v; };
    set("p2.byNumbers", out?.byNumbers || `Ranks ${F.rank} of ${F.of} comparables by 12-month revenue (about the ${F.percentile}th percentile).`);
    set("p2.byLook", look.byLook || "");
    set("p3.rank", out?.rank || `${F.rank} of ${F.of}.`);
    /* The comps page title states the range used, e.g. "Comparable 5-bed homes within 10 km". */
    set("p3.title", compsSubtitle(Number(res.bedrooms), String((res.subject as Listing | null)?.propertyType || ""), Number(pick.rangeKm) || 1));
    set("p6.changes", withoutDollarFigures(out?.changes || ""));
    if (doc.twin) {
      set("p5.lead", out?.twinLead || "");
      const tw = look.twin || {};
      doc.twin.other = [["Design", tw.design || ""], ["Furniture and decor", tw.furniture || ""], ["Photos", tw.photos || ""], ["Title and description", tw.title || ""]];
      set("p5.caption", tw.caption || "");
      const w = (r.files?.photos || [])[Number((tiers.look as { weakest?: number }).weakest) || 0];
      if (w) doc.twin.yourPhoto = `file:${w}`;
    }
    doc.page6.gaps = [...new Set([...(look.gaps || []), ...doc.page6.gaps])].slice(0, 5);
    tiers.doc = doc;
    tiers.written = true;
    await patch(reportId, { tiers, page_text: T });
    return { status: r.status };
  }

  // Renderings aren't set up yet: page 6 uses the spec's fallback (top comp photo + gap list).
  await patch(reportId, { rendering_status: "not_set_up", status: r.status === "sent" ? "sent" : "ready" });
  return { status: r.status === "sent" ? "sent" : "ready" };
}

/* ---------------- the review screen and the PDF use the same document ---------------- */
const PROOF_DEFAULT = {
  beforeLabel: "2025 total, before MRG",
  beforeAmount: "$26,995",
  afterLabel: "May to Dec 2026, with MRG",
  afterAmount: "$60,839",
  listings: [] as [string, string, string, string][],
};

/**
 * Street View for the cover, when there's no uploaded photo and no AirROI cover photo. The metadata endpoint is checked
 * first (free, no image charge) so we only fetch a picture that exists. The image is fetched once on the server and kept
 * in the private bucket, so the Google key never appears in the page or the PDF. The result is remembered on the report.
 */
type StreetView = { status: string; path?: string; date?: string; checkedAt: string };
async function streetViewCover(r: Row): Promise<StreetView> {
  const known = r.tiers?.streetview as StreetView | undefined;
  /* Remember a found image or a definite "no imagery here"; retry anything else (a refused key, a timeout). */
  if (known && ((known.status === "OK" && known.path) || known.status === "ZERO_RESULTS" || known.status === "NOT_FOUND")) return known;
  const key = String(process.env.GOOGLE_MAPS_API_KEY || "").trim();
  const now = new Date().toISOString();
  let out: StreetView;
  if (!key) out = { status: "NO_KEY", checkedAt: now };
  else {
    const lat = Number(r.airroi_results?.lat), lng = Number(r.airroi_results?.lng);
    const location = Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? `${lat},${lng}` : String(r.inputs.address || "");
    if (!location) out = { status: "NO_LOCATION", checkedAt: now };
    else {
      try {
        const meta = new URL("https://maps.googleapis.com/maps/api/streetview/metadata");
        meta.searchParams.set("location", location);
        meta.searchParams.set("source", "outdoor");
        meta.searchParams.set("key", key);
        const m = (await (await fetch(meta.toString(), { signal: AbortSignal.timeout(15_000) })).json().catch(() => ({}))) as { status?: string; date?: string };
        const status = String(m.status || "ERROR");
        if (status !== "OK") out = { status, checkedAt: now };
        else {
          const img = new URL("https://maps.googleapis.com/maps/api/streetview");
          img.searchParams.set("size", "640x640");
          img.searchParams.set("scale", "2");
          img.searchParams.set("location", location);
          img.searchParams.set("source", "outdoor");
          img.searchParams.set("fov", "80");
          img.searchParams.set("key", key);
          const res = await fetch(img.toString(), { signal: AbortSignal.timeout(20_000) });
          const type = res.headers.get("content-type") || "";
          if (!res.ok || !type.startsWith("image/")) out = { status: `IMAGE_${res.status}`, checkedAt: now };
          else {
            const path = `${r.id}/cover-streetview.jpg`;
            await put(path, new Uint8Array(await res.arrayBuffer()), type);
            out = { status: "OK", path, date: m.date || "", checkedAt: now };
          }
        }
      } catch {
        out = { status: "ERROR", checkedAt: now };
      }
    }
  }
  r.tiers = { ...(r.tiers || {}), streetview: out };
  await patch(r.id, { tiers: r.tiers });
  return out;
}

/** Cover order: first uploaded photo, the listing's AirROI cover photo, Street View of the address, then plain dark.
 * "none" (set on the review screen) forces the plain dark cover. */
async function chooseCover(r: Row, own: string[], subject: Listing | null): Promise<{ url: string; source: "uploaded" | "listing" | "streetview" | "none"; credit: string; streetview?: StreetView }> {
  if (r.tiers?.cover === "none") return { url: "", source: "none", credit: "" };
  if (own[0]) return { url: own[0], source: "uploaded", credit: "" };
  if (subject?.photos?.[0]) return { url: subject.photos[0], source: "listing", credit: "" };
  const sv = await streetViewCover(r);
  if (sv.status === "OK" && sv.path) return { url: await signed(sv.path), source: "streetview", credit: "© Google", streetview: sv };
  return { url: "", source: "none", credit: "", streetview: sv };
}

/** "Try a wider range": set the range and start again from picking comps. The AirROI listings already fetched are reused,
 * so this makes no new AirROI call. */
export async function setReportRange(id: string, km: number): Promise<{ rangeKm: number }> {
  if (!(RANGE_STEPS_KM as readonly number[]).includes(km)) throw new Error("Pick 1, 3, 5, 10 or 25 km.");
  const r = await row(id);
  const tiers = { ...(r.tiers || {}) };
  for (const k of ["pick", "doc", "facts", "twinId", "look", "actuals", "stopped", "written"]) delete tiers[k];
  await patch(id, { inputs: { ...r.inputs, rangeKm: km }, tiers, page_text: {}, comps: [], status: "draft" });
  return { rangeKm: km };
}

/** Stop: no further step runs (a step already running finishes). Resume clears it. */
export async function setReportStopped(id: string, stopped: boolean) {
  const r = await row(id);
  const tiers = { ...(r.tiers || {}) };
  if (stopped) tiers.stopped = true;
  else delete tiers.stopped;
  await patch(id, { tiers });
}

/** Delete: the report and every file kept for it (photos, owner data, Street View cover). Shared proof screenshots stay. */
export async function deleteReport(id: string) {
  await row(id);
  const paths: string[] = [];
  for (const dir of [id, `${id}/photos`]) {
    const { data } = await db().storage.from(BUCKET).list(dir, { limit: 1000 });
    for (const f of data ?? []) if (f.id) paths.push(`${dir}/${f.name}`);
  }
  if (paths.length) await db().storage.from(BUCKET).remove(paths);
  const { error } = await db().from("client_reports").delete().eq("id", id);
  if (error) throw missingSql(error);
}

/** Where generating stopped: the first step whose output isn't saved yet. */
function nextStep(r: Row): Step | null {
  if (!Array.isArray(r.airroi_results?.comparables)) return "data";
  if (!r.tiers?.pick) return "comps";
  if (r.status === "needs_data") return null;
  if (!r.tiers?.look) return "score";
  if (!r.tiers?.written && !r.page_text?.["p2.byNumbers"]) return "write";
  if (r.status === "draft") return "render";
  return null;
}

export async function setReportCover(id: string, choice: "none" | "auto") {
  const r = await row(id);
  await patch(id, { tiers: { ...(r.tiers || {}), cover: choice === "none" ? "none" : "auto" } });
}

async function resolve(url: string): Promise<string> {
  return url.startsWith("file:") ? signed(url.slice(5)) : url;
}

export async function reportDocument(r: Row): Promise<{ data: R1Data | null; text: R1Text; proofMissing: string[]; cover?: Awaited<ReturnType<typeof chooseCover>> }> {
  const doc = (r.tiers?.doc || null) as R1Data | null;
  const [beforeOk, afterOk] = await Promise.all([exists(PROOF_BEFORE), exists(PROOF_AFTER)]);
  const proofMissing = [!beforeOk ? "Before dashboard screenshot" : "", !afterOk ? "After dashboard screenshot" : ""].filter(Boolean);
  if (!doc) return { data: null, text: r.page_text || {}, proofMissing };
  const own = await Promise.all((r.files?.photos || []).map((p) => signed(p)));
  const subject = (r.airroi_results?.subject || null) as Listing | null;
  const coverPick = await chooseCover(r, own, subject);
  const cover = coverPick.url;
  const data: R1Data = {
    ...doc,
    owner: r.inputs.owner || "the owner",
    title: r.inputs.subjectTitle ? String(r.inputs.subjectTitle) : r.inputs.address || "",
    address: r.inputs.address || String(r.inputs.subjectTitle || ""),
    date: new Date(r.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Toronto" }),
    coverPhoto: cover,
    coverCredit: coverPick.credit,
    page6: { ...doc.page6, rendering: "", todayPhoto: own[0] || subject?.photos?.[0] || "" },
    proof: { ...PROOF_DEFAULT, beforeImg: beforeOk ? await signed(PROOF_BEFORE) : "", afterImg: afterOk ? await signed(PROOF_AFTER) : "" },
  };
  /* The twin page compares the owner's own photos only; a Street View shot isn't one of them. */
  const ownPhoto = own[0] || subject?.photos?.[0] || "";
  if (data.twin) data.twin = { ...data.twin, yourPhoto: await resolve(data.twin.yourPhoto || ownPhoto), theirPhoto: data.twin.theirPhoto };
  return { data, text: r.page_text || {}, proofMissing, cover: coverPick };
}

export async function getReport(id: string) {
  const r = await row(id);
  const { data, text, proofMissing, cover } = await reportDocument(r);
  const photos = await Promise.all((r.files?.photos || []).map((p) => signed(p)));
  return {
    id: r.id,
    status: r.status,
    sentAt: r.sent_at,
    sentBy: r.sent_by,
    createdAt: r.created_at,
    inputs: r.inputs,
    leadId: r.lead_id,
    clientId: r.client_id,
    airroiCalls: r.airroi_calls,
    bedrooms: Number(r.airroi_results?.bedrooms) || Number(r.inputs?.bedrooms) || null,
    pick: r.tiers?.pick || null,
    actuals: r.tiers?.actuals || null,
    look: r.tiers?.look || null,
    renderingStatus: r.rendering_status,
    notes: r.internal_notes,
    files: { photos, actualsName: r.files?.actualsName || "" },
    data,
    text,
    proofMissing,
    pdfAt: r.pdf_generated_at,
    stopped: !!r.tiers?.stopped,
    nextStep: nextStep(r),
    cover: cover ? { source: cover.source, choice: r.tiers?.cover === "none" ? "none" : "auto", streetview: cover.streetview?.status || (r.tiers?.streetview as StreetView | undefined)?.status || "" } : null,
    logo: R1_LOGO,
  };
}

export async function saveReportText(id: string, text: R1Text, notes?: string) {
  const r = await row(id);
  const T: R1Text = { ...(r.page_text || {}) };
  for (const [k, v] of Object.entries(text || {})) if (/^p\d\.[a-zA-Z0-9]+$/.test(k)) T[k] = String(v).slice(0, 2000);
  await patch(id, { page_text: T, ...(notes !== undefined ? { internal_notes: String(notes).slice(0, 10000) } : {}) });
}

export async function markReportSent(id: string, by: string) {
  const r = await row(id);
  if (r.status !== "ready" && r.status !== "sent") throw new Error("Only a ready report can be marked as sent.");
  const { proofMissing } = await reportDocument(r);
  if (proofMissing.length) throw new Error(`Add the proof page screenshots first: ${proofMissing.join(", ")}.`);
  const at = new Date().toISOString();
  await patch(id, { status: "sent", sent_at: at, sent_by: by });
  return { sentAt: at };
}

/** Export PDF: the browser prints the approved template ("Save as PDF", as in mrg-report1-pdf.html). The server only
 * checks the report can go out and records when it was exported. */
export async function markReportExported(id: string): Promise<{ filename: string; exportedAt: string }> {
  const r = await row(id);
  if (r.status !== "ready" && r.status !== "sent") throw new Error("Generate the report before exporting it.");
  const { data, proofMissing } = await reportDocument(r);
  if (!data) throw new Error("Generate the report before exporting it.");
  if (proofMissing.length) throw new Error(`Add the proof page screenshots first: ${proofMissing.join(", ")}.`);
  const at = new Date().toISOString();
  await patch(id, { pdf_generated_at: at });
  const slug = String(r.inputs.address || r.inputs.subjectTitle || "report").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60);
  return { filename: `Revenue Potential Report - ${slug}`, exportedAt: at };
}

export async function reportsUsage() {
  return { used: await reportsAirroiUsedThisMonth(), limit: reportsAirroiMonthlyLimit() };
}
