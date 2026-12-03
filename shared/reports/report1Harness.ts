/** Report 1 rules and pages (v2, mrg-report1-v2.html). No database, no network. Placeholder listings only (Test House, example ids). */
import { autoRangeKm, buildFigures, buildNewListingFigures, compsSubtitle, featureRows, parseOwnerActuals, pickComps, rangeKmFor, readListing, seasonFrom, widerRangeKm, type Listing } from "./report1Logic.js";
import { DISCLAIMER, documentHtml, featuresMerged, pageNames, pages, type R1Data } from "./report1Pages.js";
import { readFileSync } from "node:fs";

function fail(label: string): never {
  throw new Error("Report 1 harness failed: " + label);
}
const eq = (a: unknown, b: unknown, label: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) fail(`${label}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`); };

// Raw AirROI-shaped rows (nested), read defensively.
const raw = (id: string, o: Partial<{ beds: number; baths: number; guests: number; type: string; lat: number; lng: number; rev: number; occ: number; reviews: number; amen: string[] }> = {}) => ({
  listing_info: { listing_id: id, listing_name: `Listing ${id}`, cover_photo_url: `https://example.com/${id}.jpg` },
  property_details: { bedrooms: o.beds ?? 2, baths: o.baths ?? 2, guests: o.guests ?? 6, property_type: o.type ?? "Entire condo", amenities: o.amen ?? [] },
  location_info: { latitude: o.lat ?? 43.6445, longitude: o.lng ?? -79.3958, locality: "Toronto" },
  performance_metrics: { ttm_revenue: o.rev ?? 50000, ttm_occupancy: o.occ ?? 0.7, ttm_avg_rate: 200 },
  ratings: { num_reviews: o.reviews ?? 40, rating_overall: 4.9 },
});
const L = readListing(raw("1", { rev: 61000 }));
eq([L.id, L.bedrooms, L.revenue, L.occupancy, L.reviews, L.photos[0]], ["1", 2, 61000, 0.7, 40, "https://example.com/1.jpg"], "reads nested AirROI rows");

const subject = { id: "999", bedrooms: 2, bathrooms: 2, guests: 6, propertyType: "Entire condo", locality: "Toronto", lat: 43.6445, lng: -79.3958 };
const rows: Listing[] = [
  raw("10", { rev: 76000, lat: 43.64452 }), // same building
  raw("11", { rev: 71000, lat: 43.648 }),
  raw("12", { rev: 57000, lat: 43.646 }),
  raw("13", { rev: 52000, lat: 43.641 }),
  raw("14", { rev: 39000, lat: 43.647 }),
  raw("15", { rev: 31000, lat: 43.642 }),
  raw("20", { rev: 90000, beds: 3 }), // wrong bedrooms
  raw("21", { rev: 80000, reviews: 4 }), // too few reviews
  raw("22", { rev: 0, occ: 0 }), // inactive
  raw("23", { rev: 85000, lat: 43.70 }), // ~6 km away
  raw("24", { rev: 60000, type: "Entire house" }), // different type
  raw("999", { rev: 99999 }), // the subject itself
].map(readListing);
const pick = pickComps(subject, rows);
eq(pick.kept.map((c) => c.id), ["10", "11", "12", "13", "14", "15"], "comp rules keep the right listings, ranked by revenue");
eq(pick.kept[0].sameBuilding, true, "same building is recognised");
eq(Object.fromEntries(Object.entries(pick.excluded).sort()), Object.fromEntries(Object.entries({ "more than 1 km away": 1, "3 bedrooms": 1, "different property type": 1, "inactive in the last 12 months": 1, "fewer than 10 reviews": 1 }).sort()), "exclusion reasons are counted");
if (pickComps(subject, rows.slice(0, 4)).kept.length >= 5) fail("4 rows can't make 5 comps");
eq(pickComps(subject, [...rows, ...["30", "31", "32"].map((id) => readListing(raw(id, { rev: 45000 })))]).kept.length, 8, "at most 8 comps");
// Comp range: Auto by type, a picked size, the next size up, and the comps page subtitle.
eq([autoRangeKm("Entire condo"), autoRangeKm("Entire rental unit"), autoRangeKm("Entire home"), autoRangeKm("Entire townhouse"), autoRangeKm("Entire cottage"), autoRangeKm("")], [1, 1, 10, 10, 10, 3], "Auto: condos 1 km, houses 10 km, unknown 3 km");
eq([rangeKmFor("auto", "Entire home"), rangeKmFor(5, "Entire home"), rangeKmFor(7, "Entire condo")], [{ km: 10, auto: true }, { km: 5, auto: false }, { km: 1, auto: true }], "picked sizes win; anything else is Auto");
eq([widerRangeKm(1), widerRangeKm(3), widerRangeKm(10), widerRangeKm(25)], [3, 5, 25, null], "the next size up");
eq(compsSubtitle(5, "Entire home", 10), "Comparable 5-bed homes within 10 km", "comps page subtitle");
if (pickComps(subject, rows).rangeKm !== 1) fail("a condo uses 1 km on Auto");
{ const far = pickComps(subject, rows, { rangeKm: 10 }); if (!far.kept.some((c) => c.id === "23")) fail("10 km takes in the listing about 6 km away"); }
{ const unknown = pickComps({ ...subject, propertyType: "" }, rows); if (unknown.rangeKm !== 3 || unknown.radiusLabel !== "within 3 km") fail("unknown type uses 3 km"); }
eq(pickComps(subject, rows).farthestKm != null, true, "the farthest listing returned is measured");


/* ---------------- v2 figures ---------------- */
const subj = { ...readListing(raw("999", { rev: 41000, amen: ["Balcony", "Washer"] })), fromListing: true };
const figs = buildFigures({ subject: subj, bedrooms: 2, comps: pick.kept, actuals: null, rangeKm: 1 });
const D0 = figs.doc;
if (!D0.today) fail("an existing listing has today's figures");
for (const v of [D0.today.revenue, D0.today.adr, D0.today.occ, D0.gap, D0.pot, ...D0.scen.map((s) => s.range)]) if (!/ to /.test(v)) fail("a figure isn't a range: " + v);
eq(D0.scen.map((s) => s.label), ["Typical setup", "Well set up", "MRG setup"], "three scenarios, as designed");
{ const lo = (r: string) => Number(r.split(" to ")[0].replace(/[^0-9]/g, "")); if (lo(D0.scen[1].range) > lo(D0.scen[2].range) || lo(D0.scen[0].range) > lo(D0.scen[1].range)) fail("scenarios rise: " + D0.scen.map((x) => x.range).join(" | ")); }
const withActuals = buildFigures({ subject: subj, bedrooms: 2, comps: pick.kept, actuals: { revenue: 41260, nights: 240 } }).doc;
eq(withActuals.actuals, { revenue: "$41,260" }, "owner actuals are used as-is");
if (!withActuals.today?.fromActuals) fail("today says it's from the owner's own data");

const csv = "Date,Type,Confirmation Code,Start Date,Nights,Guest,Listing,Amount,Gross Earnings\n" +
  "2026-01-05,Reservation,HM1,2026-01-05,3,[Guest],Test House,500,600\n" +
  "2025-06-10,Reservation,HM2,2025-06-10,4,[Guest],Test House,800,900\n" +
  "2024-01-01,Reservation,HM3,2024-01-01,2,[Guest],Test House,400,450\n" +
  "2026-01-06,Payout,,,,,,1300,\n";
const parsed = parseOwnerActuals(csv);
if (!parsed || parsed.revenue !== 1500 || parsed.nights !== 7) fail("owner CSV: last 12 months of gross earnings and nights: " + JSON.stringify(parsed));
if (parseOwnerActuals("hello\nworld")) fail("an unreadable file is refused");

/* The MRG target is exactly the top comps' range, everywhere it appears. */
const lux = pick.kept.slice(0, 2).map((c) => c.revenue ?? 0);
const target = `$${Math.min(...lux).toLocaleString("en-US")} to $${Math.max(...lux).toLocaleString("en-US")}`;
eq(D0.scen[2].range, target, "existing: MRG setup is the top comps' range");
const NL0 = buildNewListingFigures({ bedrooms: 2, comps: pick.kept, rangeKm: 1 }).doc;
eq(NL0.scen[2].range, target, "new listing: MRG setup is the top comps' range");
{
  const hi = Math.max(...lux);
  const gapHigh = Number(D0.gap.split(" to ")[1].replace(/[^0-9]/g, ""));
  if (Math.abs(gapHigh - (hi - D0.today!.low * 1000)) > 2000) fail("the gap uses the same top comps range: " + D0.gap);
}

/* ---------------- features: only what we can back up ---------------- */
const fc = (id: string, name: string, amen: string[], guests = 6, rev = 50000) => ({ ...readListing(raw(id, { rev, guests, amen })), name });
const FC = [
  fc("a", "Luxury 2BR Sleeps 8, Gym, Free Parking", ["Gym", "Free parking on premises", "Self check-in", "Wifi"], 8, 90000),
  fc("b", "Modern 2BR | Free Parking | New Reno", ["Free parking on premises", "Dedicated workspace"], 6, 80000),
  fc("c", "2BR near GO Station", ["Self check-in", "Dedicated workspace"], 6, 70000),
  fc("d", "Quiet 2BR", ["Hot tub"], 6, 60000),
  fc("e", "Cozy 2BR", [], 6, 50000),
];
{
  const rows = featureRows(FC, null, null);
  const by = Object.fromEntries(rows.map((r) => [r.label, r]));
  eq([by["Free parking"]?.top3, by["Free parking"]?.source], [2, "From titles and amenities"], "parking from titles and amenities");
  eq(by["Near transit"]?.source, "From titles", "transit only from titles");
  eq(by["Sleeps 8+"]?.top3, 1, "sleeps from the listing's guest count");
  if (by["Hot tub"]) fail("a feature none of the top 3 has is dropped");
  if (by["Professional photos"]) fail("no photo check, no professional photos row");
  if (rows.some((r) => /Wi-?Fi|Mbps/i.test(r.label))) fail("no Wi-Fi speed claim we can't back up");
  const withPro = featureRows(FC, null, { comps: [true, true, false, false, false], subject: null });
  eq(withPro.find((r) => r.label === "Professional photos")?.top3, 2, "professional photos from the photo check");
  const partial = featureRows(FC, null, { comps: [true, true], subject: null });
  if (partial.some((r) => r.label === "Professional photos")) fail("an incomplete photo check gives no row");
  const mine = featureRows(FC, { name: "My 2BR", amenities: [], guests: 6 }, null);
  eq(mine.find((r) => r.label === "Dedicated workspace")?.you, "", "amenity-only feature without the listing's amenities: unknown, not 'Missing'");
  eq(mine.find((r) => r.label === "Free parking")?.you, "no", "a title feature can be marked missing");
}
eq(seasonFrom(null), null, "no AirROI monthly data: no chart");
eq(seasonFrom([{ date: "2026-01", revenue: 100 }, { date: "2026-02", revenue: 200 }]), null, "a few months isn't a seasonality chart");
{
  const m = Array.from({ length: 12 }, (_, i) => ({ date: `2026-${String(i + 1).padStart(2, "0")}-01`, revenue: (i + 1) * 100 }));
  eq(seasonFrom(m)?.[6], 700, "seasonality by calendar month");
}

/* ---------------- pages ---------------- */
const base = (d: typeof D0): R1Data => ({
  ...d, owner: "[Owner name]", address: "1 Example Street, Toronto", date: "December 3, 2026", area: "Toronto", coverPhoto: "", mapImg: "", rendering: "",
  proof: { beforeLabel: "2025 total, before MRG", beforeAmount: "$26,995", afterLabel: "May to Dec 2026, with MRG", afterAmount: "$60,839", chart25: "", chart26: "", roomBefore: "/report1/proof-room-before.jpg", roomAfter: "/report1/proof-room-after.jpg", afterIsRendering: false },
});
const exDoc = buildFigures({ subject: { ...subj, name: "My 2BR with parking" }, bedrooms: 2, comps: FC as never, actuals: null, rangeKm: 3, pro: { comps: [true, true, false, true, false], subject: false } }).doc;
const EX = base(exDoc);
const NLD = base(buildNewListingFigures({ bedrooms: 2, comps: FC as never, rangeKm: 3, pro: { comps: [true, true, false, true, false], subject: null } }).doc);
const PE = pages(EX, {}), PN = pages(NLD, {});
eq([PE.length, PN.length], [10, 10], "10 pages for both versions when there are 4+ feature rows");
eq(pageNames(EX).length, 10, "page list matches");
const disc = DISCLAIMER.slice(0, 40).replace(/’/g, "’");
PE.forEach((p, i) => { if (!p.includes(disc)) fail(`disclaimer missing on existing page ${i + 1}`); });
PN.forEach((p, i) => { if (!p.includes(disc)) fail(`disclaimer missing on new-listing page ${i + 1}`); });
for (const P of [PE, PN]) {
  const all = P.join(" ");
  if (/If available|\(example\)|example image|Illustrative|shape shown is an example|Example only|data:image\/jpeg/i.test(all)) fail("a design note or sample image reached the pages");
  if (/Ryan|Shane|book a call|\/book/i.test(all)) fail("a person is named or a booking link is shown");
  const last = P[P.length - 1];
  for (const must of ["Ready to start? Reply to us and we’ll send your agreement.", "(647) 381-7325", "host@mandelrealtygroup.com", "mandelrealtygroup.com", "Up to $5,000", "Optional first step", "Real MRG before and after."]) if (!last.includes(must)) fail("page 10 is missing: " + must);
  if (/\b(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\b|\bDay \d|\bweek \d/i.test(last)) fail("page 10 steps carry no dates");
  if (!all.includes(target.replace(/\$/g, "$"))) { /* FC comps, not pick.kept */ }
  if (!/class="r2-pg/.test(P[0])) fail("design classes are prefixed");
  if (/class="(?!r2-)[a-z]/.test(all)) fail("an unprefixed class slipped through");
}
{
  const nlAll = PN.join(" ");
  if (/on the table|yearly gap|You today|Your listing today|you earn|currently earn|earns today|Your listing</i.test(nlAll)) fail("a new listing never says or implies current earnings");
  if (!/No guest history yet/.test(PN[5])) fail("new listing page 6 starting point");
  if (!/Launch<\/b>/.test(PN[9]) || /Relaunch/.test(PN[9])) fail("new listing step 4 is Launch");
  if (!/Relaunch<\/b>/.test(PE[9])) fail("existing step 4 is Relaunch");
  if (!/on the table/.test(PE[5]) || !/Your listing today/.test(PE[5])) fail("existing page 6");
  if (!/Missing/.test(PE[4]) || !/Must have/.test(PN[4])) fail("page 5 columns per version");
  const shown = (PN[4].match(/Must have/g) || []).length;
  if (!PN[4].includes(`${shown} must-have`)) fail("'N must-haves' counts the rows shown");
  /* MRG target = the top comps' range on pages 2, 6 and 10 */
  const t2 = exDoc.scen[2].range;
  for (const i of [1, 5, 9]) if (!PE[i].includes(t2)) fail(`existing page ${i + 1} shows the MRG target ${t2}`);
}
/* Seasonality: hidden with no AirROI data, and the market stats widen to 4 */
if (/Seasonality/.test(PE[2]) || !/repeat\(4,1fr\)/.test(PE[2])) fail("no AirROI monthly data: chart hidden, stats widened");
{ const withS = pages({ ...EX, season: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }, {})[2]; if (!/Seasonality/.test(withS) || /shape shown is an example/i.test(withS)) fail("seasonality from AirROI data"); }
/* Map: Google static map when we have one */
if (/r2-mapw/.test(PE[2])) fail("no map image, no map block");
if (!/r2-mapw/.test(pages({ ...EX, mapImg: "https://example.com/m.png" }, {})[2])) fail("map shown when there is one");
/* Fewer than 4 feature rows: merged into page 4, 9 pages */
{
  const few = { ...EX, features: EX.features.slice(0, 3) };
  if (!featuresMerged(few) || pages(few, {}).length !== 9 || !/have in common/.test(pages(few, {})[3])) fail("fewer than 4 feature rows fold into page 4");
}
/* Proof captions: real photos vs a rendering */
if (!pages({ ...EX, proof: { ...EX.proof, afterIsRendering: true } }, {}).join(" ").includes("Concept rendering – for illustration")) fail("a rendering after is labelled");
if (pages({ ...EX, proof: { ...EX.proof, afterIsRendering: true } }, {})[9].includes("Real MRG before and after")) fail("no 'Real MRG' caption on a rendering");
/* Cover */
if (/r2-cimg/.test(PE[0])) fail("no photo: plain dark cover");
if (!pages({ ...EX, coverPhoto: "https://example.com/sv.jpg", coverCredit: "© Google" }, {})[0].includes("© Google")) fail("Street View cover is credited");
if (pages({ ...EX, coverPhoto: "https://example.com/c.jpg" }, {})[0].includes("© Google")) fail("no Google credit on a listing photo");
if (pages(EX, { "p2.h": "<b>x</b>" })[1].includes("<b>x</b>")) fail("edited text is escaped");
{ const doc = documentHtml(EX, {}); if (!/\.r2-pg\{/.test(doc) || /\.bar\{/.test(doc)) fail("print document carries the design CSS, not its toolbar"); }

/* ---------------- server rules ---------------- */
const pm = readFileSync(new URL("../adminApi/pm.ts", import.meta.url), "utf8");
const server = readFileSync(new URL("./report1Server.ts", import.meta.url), "utf8");
if (pm.indexOf('resource === "reports"') < pm.indexOf("verifyAdminSessionToken(token)")) fail("reports route sits before the admin session check");
if (!/airroi_calls/.test(server) || !/reportsAirroiMonthlyLimit\(\)/.test(server)) fail("report AirROI calls aren't logged and capped");
if (/sendResendEmail|sendEmail|resend/i.test(server)) fail("reports must not email anything");
if (/browserbase|playwright/i.test(server)) fail("reports don't use Browserbase: the browser prints the template");
if (!/airroiCall\(reportId, "\/markets\/metrics\/all"/.test(server)) fail("seasonality comes from AirROI through the logged, capped call");
if (/url:\s*img\.toString\(\)|coverPhoto:\s*img/.test(server) || !/streetview\/metadata/.test(server)) fail("Street View: metadata first, and only a stored copy is shown");
if (!/staticmap/.test(server) || /mapImg:\s*u\.toString/.test(server)) fail("the static map is stored, never linked with the key");
const order = server.slice(server.indexOf("async function chooseCover"), server.indexOf("async function staticMap"));
const at = (t: string) => order.indexOf(t);
if (!(at('cover === "none"') < at("subject?.photos?.[0]") && at("subject?.photos?.[0]") < at("own[0]") && at("own[0]") < at("streetViewCover("))) fail("cover order: no-photo choice, listing photo, uploaded photo, Street View");
const step = server.slice(server.indexOf("export async function runStep"), server.indexOf('if (step === "data")'));
if (!/tiers\?\.stopped/.test(step)) fail("a stopped report must refuse the next step before any AirROI or AI call");
const del = server.slice(server.indexOf("export async function deleteReport"), server.indexOf("function nextStep"));
if (!/storage\.from\(BUCKET\)\.remove/.test(del) || !/from\("client_reports"\)\.delete/.test(del)) fail("delete removes the files and the row");
if (/PROOF_BEFORE|PROOF_AFTER|proof\//.test(del)) fail("delete must not touch the shared proof screenshots");
if (!/Number\(I\.lat\)/.test(server)) fail("the picked address location is used");
{
  const st = server.slice(server.indexOf("export async function runStep"), server.indexOf('if (step === "score")'));
  if (/widerRangeKm|rangeKm:\s*\w+\s*\+|RANGE_STEPS_KM\.find/.test(st)) fail("runStep must never widen the range itself");
  if (!/rangeKmFor\(I\.rangeKm/.test(st)) fail("the comps step uses the picked range");
  if (!/subject\?\.bedrooms \|\| Number\(I\.bedrooms\)/.test(st)) fail("address reports use the bedrooms entered");
}

console.log("Report 1 harness passed.");
