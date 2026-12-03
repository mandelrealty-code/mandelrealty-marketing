/** Report 1 rules and pages. No database, no network. Placeholder listings only (Test House, example ids). */
import { autoRangeKm, buildFigures, buildNewListingFigures, withoutDollarFigures, compsSubtitle, parseOwnerActuals, pickComps, rangeKmFor, readListing, widerRangeKm, type Listing } from "./report1Logic.js";
import { DISCLAIMER, documentHtml, pages, type R1Data } from "./report1Pages.js";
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

const subj = { ...readListing(raw("999", { rev: 41000, amen: ["Balcony", "Washer"] })), fromListing: true };
const figs = buildFigures({ subject: subj, bedrooms: 2, bathrooms: 2, comps: pick.kept, actuals: null });
const D = figs.doc;
for (const v of [D.today.revenue, D.today.adr, D.today.occ, D.gap, ...D.scenarios.map((s) => s[1])]) if (!/ to /.test(v)) fail("a figure isn't a range: " + v);
eq(D.comps.filter((c) => c.you).length, 1, "the subject is one row in the comps table");
eq(D.comps.length, 7, "6 comps + the subject");
{ const lo = (r: string) => Number(r.split(" to ")[0].replace(/[^0-9]/g, "")); if (lo(D.scenarios[1][1]) >= lo(D.scenarios[2][1])) fail("Upper tier must sit below the luxury tier: " + D.scenarios.map((x) => x[1]).join(" | ")); }
eq(D.tierNum, 0, "41k beats 2 of the other 6 (about the 33rd percentile): Below average by numbers");
eq(D.comps.filter((c) => c.tier === 3).map((c) => c.name), ["Listing 10", "Listing 11"], "the top 2 comps are the luxury benchmark");
if (!D.twin || D.twin.name !== "Listing 10") fail("twin is the strongest same-bed same-bath listing earning more");
const noTwin = buildFigures({ subject: { ...subj, fromListing: false }, bedrooms: 2, bathrooms: 2, comps: pick.kept, actuals: null }).doc;
if (noTwin.twin) fail("no twin page without a listing");
const withActuals = buildFigures({ subject: subj, bedrooms: 2, bathrooms: 2, comps: pick.kept, actuals: { revenue: 41260, nights: 240 } }).doc;
eq(withActuals.actuals, { revenue: "$41,260" }, "owner actuals are used as-is");

const csv = "Date,Type,Confirmation Code,Start Date,Nights,Guest,Listing,Amount,Gross Earnings\n" +
  "2026-01-05,Reservation,HM1,2026-01-05,3,[Guest],Test House,500,600\n" +
  "2025-06-10,Reservation,HM2,2025-06-10,4,[Guest],Test House,800,900\n" +
  "2024-01-01,Reservation,HM3,2024-01-01,2,[Guest],Test House,400,450\n" +
  "2026-01-06,Payout,,,,,,1300,\n";
const parsed = parseOwnerActuals(csv);
if (!parsed || parsed.revenue !== 1500 || parsed.nights !== 7) fail("owner CSV: last 12 months of gross earnings and nights: " + JSON.stringify(parsed));
if (parseOwnerActuals("hello\nworld")) fail("an unreadable file is refused");

const data: R1Data = {
  ...D, owner: "[Owner name]", title: "Test House", address: "1 Example Street, Toronto", date: "December 2, 2026", coverPhoto: "",
  page6: { ...D.page6, rendering: "", todayPhoto: "" },
  proof: { beforeLabel: "2025 total, before MRG", beforeAmount: "$26,995", afterLabel: "May to Dec 2026, with MRG", afterAmount: "$60,839", beforeImg: "", afterImg: "", listings: [] },
};
const P = pages(data, {});
eq(P.length, 9, "9 pages with a twin");
eq(pages({ ...data, twin: null }, {}).length, 8, "8 pages without a twin");
const figurePages = [1, 2, 3, 4, 6, 7]; // 2 today, 3 comps, 4 potential, 5 twin, 7 why MRG, 8 proof
for (const i of figurePages) if (!P[i].includes(DISCLAIMER.replace(/’/g, "&#39;").slice(0, 40)) && !P[i].includes(DISCLAIMER.slice(0, 40))) fail(`disclaimer missing on page ${i + 1}`);
const last = P[8];
for (const must of ["Ready to start? Reply to us and we'll send your agreement.", "Mandel Realty Group", "Phone: (647) 381-7325", "Email: host@mandelrealtygroup.com", "Website: mandelrealtygroup.com"]) {
  if (!last.includes(must.replace(/'/g, "'"))) fail("page 9 is missing: " + must);
}
if (/Ryan|Shane|book a call|\/book/i.test(last)) fail("page 9 names a person or links to booking");
{
  const doc = documentHtml(data, {});
  const body = doc.slice(doc.indexOf("<body>"));
  if (/Mock photo|Placeholder|placeholder|mockPhoto|data:image\/svg/i.test(body)) fail("a design sample image or placeholder label is in the pages");
  if (!/\.rp-cover \.rp-img\.cov::after\{content:none!important/.test(doc)) fail("the design's 'Mock photo' cover label isn't switched off at its own specificity");
  if (!/\.rp-cv h1\{color:#fff!important\}/.test(doc)) fail("the cover title isn't forced white");
  if (/rp-img cov/.test(pages({ ...data, coverPhoto: "" }, {})[0])) fail("no photo should give a plain dark cover");
  if (!/rp-img cov/.test(pages({ ...data, coverPhoto: "https://example.com/c.jpg" }, {})[0])) fail("the listing photo is used on the cover");
}
const T = pages(data, { "p3.rank": "<b>x</b>" })[2];
if (T.includes("<b>x</b>")) fail("edited text is escaped");

// Reports are behind the partner-only admin session, and every AirROI call is logged and capped.
const pm = readFileSync(new URL("../adminApi/pm.ts", import.meta.url), "utf8");
const server = readFileSync(new URL("./report1Server.ts", import.meta.url), "utf8");
if (pm.indexOf('resource === "reports"') < pm.indexOf("verifyAdminSessionToken(token)")) fail("reports route sits before the admin session check");
if (!/airroi_calls/.test(server) || !/reportsAirroiMonthlyLimit\(\)/.test(server)) fail("report AirROI calls aren't logged and capped");
if (/sendResendEmail|sendEmail|resend/i.test(server)) fail("reports must not email anything");
if (/browserbase|playwright/i.test(server)) fail("reports don't use Browserbase: the browser prints the template");

// Street View cover: credited, and the Google key never reaches the page (the image is stored and served signed).
if (!pages({ ...data, coverPhoto: "https://example.com/sv.jpg", coverCredit: "© Google" }, {})[0].includes("© Google")) fail("Street View cover is credited");
if (pages({ ...data, coverPhoto: "https://example.com/c.jpg" }, {})[0].includes("© Google")) fail("no Google credit on a listing photo");
if (/url:\s*img\.toString\(\)|coverPhoto:\s*img/.test(server) || !/streetview\/metadata/.test(server)) fail("Street View: metadata first, and only a stored copy is shown");
const order = server.slice(server.indexOf("async function chooseCover"), server.indexOf("export async function setReportCover"));
const at = (t: string) => order.indexOf(t);
if (!(at('cover === "none"') < at("own[0]") && at("own[0]") < at("subject?.photos?.[0]") && at("subject?.photos?.[0]") < at("streetViewCover("))) fail("cover order: no-photo choice, uploaded, listing, Street View");

// Stop and delete: a stopped report runs no further step (so no more AirROI or AI calls); delete removes its files too.
const step = server.slice(server.indexOf("export async function runStep"), server.indexOf('if (step === "data")'));
if (!/tiers\?\.stopped/.test(step)) fail("a stopped report must refuse the next step before any AirROI or AI call");
const del = server.slice(server.indexOf("export async function deleteReport"), server.indexOf("function nextStep"));
if (!/storage\.from\(BUCKET\)\.remove/.test(del) || !/from\("client_reports"\)\.delete/.test(del)) fail("delete removes the files and the row");
if (/PROOF_BEFORE|PROOF_AFTER|proof\//.test(del)) fail("delete must not touch the shared proof screenshots");
// A picked address suggestion skips the server geocode.
if (!/Number\(I\.lat\)/.test(server)) fail("the picked address location is used");

// New listing (address): what a home like this could earn; never what the owner earns now.
{
  const nl = buildNewListingFigures({ bedrooms: 2, comps: pick.kept }).doc;
  const nlData: R1Data = { ...data, ...nl, hasListing: false, newListing: true, title: "", address: "1 Example Street, Toronto", page6: { ...nl.page6, rendering: "", todayPhoto: "" } };
  const NP = pages(nlData, {});
  const all = NP.join(" ");
  if (NP.length !== 8) fail("a new listing has no twin page");
  if (!NP[1].includes("What your property could earn") || !NP[1].includes("Expected 12-month revenue")) fail("new listing page 2");
  if (/rp-ladder|By numbers|Where you rank|Your property today|stands today/.test(all)) fail("a new listing shows no ranking or current standing");
  if (/class="you"|This report/.test(NP[2])) fail("a new listing has no 'Your property' row in the comps table");
  if (!/What similar homes earn:/.test(NP[2])) fail("page 3 says what similar homes earn");
  if (!/Typical setup/.test(NP[3]) || !/Well set up/.test(NP[3]) || !/MRG setup/.test(NP[3]) || !/Set up right, homes like yours earn about .* a year/.test(NP[3])) fail("page 4 launch scenarios and headline");
  if (/on the table|yearly gap|earns today|where your place earns|you earn|currently earn/i.test(all)) fail("a new listing never implies current earnings");
  for (const v of [nl.today.revenue, nl.today.adr, nl.today.occ, ...nl.scenarios.map((x) => x[1])]) if (!/ to /.test(v)) fail("new listing figures are ranges: " + v);
  // Listing-link reports keep their pages.
  const LP = pages(data, {});
  if (!/Where you rank/.test(LP[2]) || !/on the table/.test(LP[3]) || !/Your property today/.test(LP[1])) fail("listing-link pages are unchanged");
}
// The MRG target is exactly the top comps' range (Upper scale / Luxury): page 4, the gap and page 5 agree.
{
  const lux = pick.kept.slice(0, 2).map((c) => c.revenue ?? 0);
  const target = `$${Math.min(...lux).toLocaleString("en-US")} to $${Math.max(...lux).toLocaleString("en-US")}`;
  eq(D.scenarios[2][1], target, "listing report: luxury scenario is the top comps' range");
  const nlDoc = buildNewListingFigures({ bedrooms: 2, comps: pick.kept }).doc;
  eq(nlDoc.scenarios[2][1], target, "new listing: MRG setup is the top comps' range");
  const P6 = pages(data, {})[5];
  if (!P6.includes(`MRG target:</b> ${target}`)) fail("page 5 (MRG version) states the top comps' range as the target");
  const hi = Math.max(...lux), todayLow = Number(D.today.revenue.split(" to ")[0].replace(/[^0-9]/g, ""));
  const gapHigh = Number(D.gap.split(" to ")[1].replace(/[^0-9]/g, ""));
  if (Math.abs(gapHigh - Math.round((hi - todayLow * 1) / 1000) * 1000) > 2000) fail("the gap uses the same top comps range: " + D.gap);
  eq(withoutDollarFigures("It moves your listing into the $64,000 to $65,000 tier. Warmer lighting and art."), "Warmer lighting and art.", "AI page 5 text drops sentences with dollar figures");
  const NL6 = pages({ ...data, ...nlDoc, hasListing: false, newListing: true, page6: { ...nlDoc.page6, rendering: "", todayPhoto: "" } }, {})[4];
  if (!NL6.includes("This is the top home near you, and what makes it earn more.")) fail("new listing page 5 wording");
  if (/rp-small|doesn’t yet|Today, from your photos/.test(NL6)) fail("new listing page 5 has no empty photo box and no 'yours doesn't yet'");
  const NL6p = pages({ ...data, ...nlDoc, hasListing: false, newListing: true, page6: { ...nlDoc.page6, rendering: "", todayPhoto: "https://example.com/p.jpg" } }, {})[4];
  if (!/rp-small/.test(NL6p)) fail("new listing page 5 shows the photo slot when a photo was uploaded");
}

// The range is exactly the one picked (never widened on its own) and the bedroom count is the one entered.
{
  const step = server.slice(server.indexOf("export async function runStep"), server.indexOf('if (step === "score")'));
  if (/widerRangeKm|rangeKm:\s*\w+\s*\+|RANGE_STEPS_KM\.find/.test(step)) fail("runStep must never widen the range itself");
  if (!/rangeKmFor\(I\.rangeKm/.test(step)) fail("the comps step uses the picked range");
  if (!/subject\?\.bedrooms \|\| Number\(I\.bedrooms\)/.test(step)) fail("address reports use the bedrooms entered");
}

console.log("Report 1 harness passed.");
