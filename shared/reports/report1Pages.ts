/**
 * Report 1 (Revenue Potential Report) pages, from the approved mrg-report1-v2.html: 10 US Letter pages, Existing listing
 * and New listing (address only). Only data, photos and text change. The design's "If available" tags, "example" labels
 * and "Illustrative" notes are design notes and never appear here.
 *
 * Used by the review screen (preview) and the PDF (the browser prints documentHtml). Every value is escaped; editable
 * text is marked data-edit + data-k so the review screen saves it by key (page_text), never as HTML. Every design class
 * is prefixed "r2-" at the end (see prefixClasses), matching the generated CSS in report1Design.ts.
 */
import { R1_CSS, R1_LOGO } from "./report1Design.js";

export const TIERS = ["Below average", "Average", "Mid to upper", "Upper scale / Luxury"] as const;
/** On every page with figures, exactly as in the design. */
export const DISCLAIMER =
  "Estimates are based on third-party market data and MRG’s analysis and may differ from actual results. Share your last 12 months of booking data and we’ll build a more accurate picture.";
export const CONTACT = { name: "Mandel Realty Group", phone: "(647) 381-7325", email: "host@mandelrealtygroup.com", web: "mandelrealtygroup.com" };
/** The real client result on the proof page (their own Airbnb dashboard), by month. */
export const PROOF_2025 = [0, 0, 1305.62, 1015.59, 1885.68, 0, 5370.4, 5729.5, 5082.8, 2225.18, 2147.29, 2233.72];
export const PROOF_2026 = [1305.62, 725.56, 4500.8, 2514.24, 3748.08, 8755.22, 10235.44, 12689.92, 7641.37, 7751.55, 4587.5, 5429.96];
/** The shared real MRG before and after room photos (from the approved design). Set afterIsRendering if the after is ever swapped for a rendering. */
export const PROOF_ROOMS = { before: "/report1/proof-room-before.jpg", after: "/report1/proof-room-after.jpg", afterIsRendering: false };

export type R1Comp = {
  name: string;
  url: string;
  beds: number;
  revenueK: number;
  revenue: string; // "$149k"
  adr: string;
  occ: string;
  rating: string;
  photo: string;
  lat?: number | null;
  lng?: number | null;
};

export type R1Feature = {
  label: string;
  source: string; // "From titles", "From amenities", "From titles and amenities", "From listing details", "From photos"
  top3: number;
  all: number;
  hits: boolean[]; // per comp, in comp order
  you: "yes" | "no" | ""; // existing listing only; "" when we can't tell
  titleHit: boolean; // the top home says it in its title
};

export type R1Scenario = { label: string; low: number; high: number; range: string; desc: string };

export type R1Data = {
  v: 2;
  newListing: boolean;
  hasListing: boolean;
  owner: string;
  address: string;
  date: string;
  /** "Richmond Hill"; "" when unknown. */
  area: string;
  beds: number;
  kind: "homes" | "condos";
  typeLabel: string;
  coverPhoto: string;
  /** "© Google" on a Street View cover; "" otherwise. */
  coverCredit?: string;
  actuals: { revenue: string } | null;
  /** Existing listing only. New listing: null (nothing implies current earnings). */
  today: { revenue: string; low: number; high: number; adr: string; occ: string; adrMid: number; occMid: number; fromActuals: boolean } | null;
  tierNum: number;
  tierLook: number;
  /** Typical setup low to MRG setup high. */
  pot: string;
  scen: R1Scenario[]; // Typical setup, Well set up, MRG setup (= the top comps' range)
  luxN: number;
  gap: string;
  market: {
    count: number;
    rangeKm: number;
    medRev: string;
    revRange: string;
    medAdr: string;
    adrRange: string;
    medOcc: string;
    occRange: string;
    adrRangeMid: string;
    occRangeMid: string;
    medAdrNum: number;
    topRev: number;
    topRating: string;
    bestRating: string;
    lux2Adr: string;
    lux2Occ: string;
    lux2OccLow: number;
    over: number;
  };
  comps: R1Comp[];
  features: R1Feature[];
  /** Average market revenue per calendar month (Jan to Dec) from AirROI; null hides the chart. */
  season: number[] | null;
  top: { name: string; url: string; photo: string; revenue: string; rating: string; occ: string; guests: number | null; beds: number } | null;
  thumbs: string[];
  /** Google Static Map (stored copy), "" when not available. */
  mapImg: string;
  /** A concept rendering of the owner's room, when one exists (not set up yet). */
  rendering: string;
  proof: {
    beforeLabel: string;
    beforeAmount: string;
    afterLabel: string;
    afterAmount: string;
    /** The host's 2025 and 2026 Airbnb dashboard screenshots (shared proof uploads). */
    chart25: string;
    chart26: string;
    roomBefore: string;
    roomAfter: string;
    afterIsRendering: boolean;
  };
};

/** Editable copy, by key. */
export type R1Text = Record<string, string>;

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const cssUrl = (u: string) => String(u || "").replace(/["'()\\\s]/g, (c) => encodeURIComponent(c));
const bg = (u: string) => (u ? ` style="background-image:url('${cssUrl(u)}')"` : "");
const shortLink = (u: string) => String(u || "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
const k = (n: number) => `$${Math.round(n)}k`;
const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const joinAnd = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) && !/^(EV|BBQ)\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** Prefix every class token with "r2-" (the generated CSS is prefixed the same way). Escaped text can't contain `class="`. */
function prefixClasses(html: string): string {
  return html.replace(/class="([^"]*)"/g, (_m, c: string) => `class="${c.split(/\s+/).filter(Boolean).map((x) => `r2-${x}`).join(" ")}"`);
}

/** Whether page 5 (features) is merged into page 4: fewer than 4 rows we can back up. */
export const featuresMerged = (D: R1Data) => (D.features || []).length < 4;

export function pageNames(D: R1Data): string[] {
  const all = ["Cover", "At a glance", "Your market", "Top homes near you", "What top homes have", "Revenue potential", "Your home, the MRG version", "Why MRG", "Proof", "Next steps"];
  return featuresMerged(D) ? all.filter((n) => n !== "What top homes have") : all;
}

export function pages(D: R1Data, T: R1Text): string[] {
  const ex = !D.newListing;
  const merged = featuresMerged(D);
  const total = merged ? 9 : 10;
  let n = 1; // the cover carries no page number; page 2 is "2 / 10"
  const ed = (key: string, fallback: string, tag = "span", cls = "") =>
    `<${tag}${cls ? ` class="${cls}"` : ""} data-edit data-k="${key}">${esc(T[key] ?? fallback)}</${tag}>`;
  const ptop = (t: string) => `<div class="top"><img src="${R1_LOGO}" alt="MRG"><span>${esc(t)}</span><b>${++n} / ${total}</b></div>`;
  const foot = () => `<p class="disc">${esc(DISCLAIMER)}</p><div class="foot"><span>Mandel Realty Group · Revenue Potential Report · ${esc(D.address)}</span><span>${CONTACT.web}</span></div>`;
  const chk = `<svg viewBox="0 0 24 24" class="ck"><path d="m5 12 5 5 9-10"/></svg>`;
  const xx = `<svg viewBox="0 0 24 24" class="ck x"><path d="M7 7l10 10M17 7 7 17"/></svg>`;
  const Mk = D.market;
  const near = D.area ? `near ${D.area}` : "near you";
  const kindOne = D.kind === "condos" ? "condo" : "home";
  const homes = `${D.beds}-bed ${D.kind}`;
  const [typ, , mrg] = D.scen;
  const C = D.comps;
  const P: string[] = [];

  /* 1 cover: listing photo, uploaded photo or Street View ("© Google"); plain dark with none. */
  P.push(`<section class="pg cover">${D.coverPhoto ? `<div class="cimg"${bg(D.coverPhoto)}>${D.coverCredit ? `<span class="phl">${esc(D.coverCredit)}</span>` : ""}</div><div class="cgrad"></div>` : ""}
 <div class="cbody"${D.coverPhoto ? "" : ' style="top:30%"'}><img class="clogo" src="${R1_LOGO}" alt="Mandel Realty Group"><span class="kick">Revenue Potential Report · ${ex ? "Existing listing" : "New listing"}</span>
 <h1>Homes like yours earn <em>${esc(D.pot)}</em> a year ${esc(near)}.</h1><p class="caddr">${esc([D.address, `${D.beds} bedrooms`, D.typeLabel].filter(Boolean).join(" · "))}</p>
 <div class="cstats"><div><b>${Mk.count}</b><span>active ${esc(homes)} nearby</span></div><div><b>${esc(Mk.medAdr)}</b><span>median nightly rate</span></div><div><b>${esc(k(Mk.topRev / 1000))}</b><span>top earner nearby</span></div><div><b>${esc(Mk.bestRating)}</b><span>top-rated nearby</span></div></div>
 <p class="cfor">Prepared for ${esc(D.owner || "the owner")} by Mandel Realty Group · ${esc(D.date)}</p></div><p class="disc light">${esc(DISCLAIMER)}</p></section>`);

  /* 2 at a glance */
  /* What the top homes lead with: features most of the top 3 have that not every home has. */
  const strong = D.features.filter((f) => f.top3 >= 2);
  const leaders = [...strong.filter((f) => f.all < C.length), ...strong.filter((f) => f.all >= C.length)].slice(0, 4).map((f) => lower(f.label));
  const leadLine = leaders.length ? `They lead with ${joinAnd(leaders)}.` : "Their design, photos and listing do the work.";
  const t = D.today;
  const take: [string, string][] = ex && t
    ? [
        t.occMid && Mk.lux2OccLow && t.occMid < Mk.lux2OccLow - 0.05 && t.adrMid >= Mk.medAdrNum * 0.9
          ? ["You’re priced in the right band, but you sell fewer nights.", `Your ${t.fromActuals ? "" : "estimated "}occupancy is ${t.occ}. The top two ${D.kind} fill ${Mk.lux2Occ} of nights.`]
          : t.adrMid && t.adrMid < Mk.medAdrNum * 0.9
            ? ["Your nightly rate sits below the homes that earn most.", `You charge about ${t.adr} a night. The top two ${D.kind} charge ${Mk.lux2Adr}.`]
            : ["You’re close on price and nights. Setup is the difference.", `Yours: ${t.occ} of nights at ${t.adr}. The top two ${D.kind}: ${Mk.lux2Occ} at ${Mk.lux2Adr}.`],
        ["The top earners win on setup, not size.", `Same bedroom count. ${leadLine}`],
        [`The gap is worth ${D.gap} a year.`, `That’s the difference between your ${t.fromActuals ? "own numbers" : "estimate"} today and what the top ${D.kind} nearby earn.`],
      ]
    : [
        [`Demand is real: ${Mk.count} active ${homes} nearby.`, `${Mk.over >= Mk.count / 2 - 0.5 ? "Half" : `${Mk.over}`} of them earn more than ${Mk.medRev} a year at a median nightly rate of ${Mk.medAdr}.`],
        ["Launch setup decides where you land.", `The top two ${D.kind} ${leaders.length ? `lead with ${joinAnd(leaders)}` : "win on design, photos and the listing"}.`],
        ["Set up right from day one.", `${D.kind === "condos" ? "Condos" : "Homes"} like yours that launch well earn ${mrg.range} a year.`],
      ];
  const kpis: [string, string, string][] = ex && t
    ? [["Nightly rate", t.adr, `top ${D.kind} ${Mk.lux2Adr}`], ["Occupancy", t.occ, `top ${D.kind} ${Mk.lux2Occ}`], ["Active comps", String(Mk.count), `${D.beds}-bed, within ${Mk.rangeKm} km`], ["Top earner nearby", k(Mk.topRev / 1000), `${Mk.topRating} rating`]]
    : [["Nightly rate", Mk.adrRangeMid, `across active ${D.kind}`], ["Occupancy", Mk.occRangeMid, `across active ${D.kind}`], ["Active comps", String(Mk.count), `${D.beds}-bed, within ${Mk.rangeKm} km`], ["Top earner nearby", k(Mk.topRev / 1000), `${Mk.topRating} rating`]];
  const strip = () => {
    const vals = [...C.map((c) => c.revenueK), ...(t ? [t.low, t.high] : []), typ.low, mrg.high];
    const lo = Math.max(0, Math.floor((Math.min(...vals) - 10) / 10) * 10), hi = Math.ceil((Math.max(...vals) + 10) / 10) * 10;
    const px = (v: number) => (((v - lo) / (hi - lo)) * 100).toFixed(1);
    return `<div class="strip"><div class="sline"></div><div class="band" style="left:${px(typ.low)}%;width:${(Number(px(mrg.high)) - Number(px(typ.low))).toFixed(1)}%"></div>
 ${C.map((c, i) => `<span class="dot ${i < D.luxN ? "g" : ""}" style="left:${px(c.revenueK)}%"><i>${esc(c.revenue)}</i></span>`).join("")}
 ${t ? `<span class="you" style="left:${px(t.low)}%;width:${(Number(px(t.high)) - Number(px(t.low))).toFixed(1)}%"><i>You today</i></span>` : ""}
 <div class="axis"><span>${k(lo)}</span><span>${k(Math.round((lo + hi) / 20) * 10)}</span><span>${k(hi)}</span></div></div>`;
  };
  P.push(`<section class="pg">${ptop("At a glance")}${ed("p2.h", ex ? "Where you are vs where you could be" : "What your home could earn", "h2")}
 ${ex && t
    ? `<div class="vs"><div class="vsc"><span>${t.fromActuals ? "Today · your last 12 months" : "Today · AirROI estimate for your listing"}</span><b>${esc(t.revenue)}</b><small>per year</small></div><div class="arr">→</div><div class="vsc gd"><span>Set up like the top ${D.kind}</span><b>${esc(mrg.range)}</b><small>per year</small></div></div><div class="gapbar"><span>Your yearly gap</span><b>${esc(D.gap)}</b></div>`
    : `<div class="hero"><span>${D.kind === "condos" ? "Condos" : "Homes"} like yours earn</span><b>${esc(D.pot)}</b><small>a year ${esc(near)}</small></div>`}
 <div class="kpis">${kpis.map(([l, v, s]) => `<div><span>${esc(l)}</span><b>${esc(v)}</b><small>${esc(s)}</small></div>`).join("")}</div>
 <h3>Where ${D.kind} like yours land</h3>${strip()}
 <h3>Three takeaways</h3><ol class="take grow">${take.map(([h, p], i) => `<li><span>${i + 1}</span><div>${ed(`p2.t${i + 1}h`, h, "b")}${ed(`p2.t${i + 1}p`, p, "p")}</div></li>`).join("")}</ol>${foot()}</section>`);

  /* 3 market: Google Static Map; seasonality only from AirROI monthly data (hidden when there is none). */
  const S = D.season;
  const season = () => {
    const mx = Math.max(...S!) || 1;
    const peak = [...S!].map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 4).map((x) => x[1]);
    return `<div class="season"${D.mapImg ? "" : ' style="height:540px"'}>${S!.map((v, i) => `<div><i style="height:${((v / mx) * 100).toFixed(1)}%;${peak.includes(i) ? "background:#c4a35a" : ""}"></i><span>${M[i][0]}</span></div>`).join("")}</div>
 <p class="sm">Gold marks the four busiest months. Monthly market revenue for ${esc(homes)} from AirROI, last 12 months.</p>`;
  };
  const meds: [string, string, string][] = [
    ["Median yearly revenue", Mk.medRev, `range ${Mk.revRange}`],
    ["Median nightly rate", Mk.medAdr, `range ${Mk.adrRange}`],
    ["Median occupancy", Mk.medOcc, `range ${Mk.occRange}`],
    ...(S ? [] : [["Top earner nearby", k(Mk.topRev / 1000), `★ ${Mk.topRating} rating`] as [string, string, string]]),
  ];
  const compared = `<h3>What we compared</h3><ul class="dl">${[`Same bedroom count: ${D.beds}`, `${D.kind === "condos" ? "Condos and apartments" : "Houses"}, similar guest counts`, `Within ${Mk.rangeKm} km`, "Active in the last 12 months", "10+ reviews each", "Ranked by 12-month revenue"].map((x) => `<li>${chk}${esc(x)}</li>`).join("")}</ul>`;
  P.push(`<section class="pg">${ptop("Your market")}${ed("p3.h", `${Mk.count} active ${homes} around ${D.area || "you"}`, "h2")}
 ${D.mapImg ? `<div class="mapw grow"><img class="map" src="${esc(D.mapImg)}" alt="Map of the ${Mk.count} comparable ${esc(D.kind)} and the address"><span class="phl dk">Gold pin: the address · numbers: rank by revenue</span></div>` : ""}
 <div class="meds"${S ? "" : ' style="grid-template-columns:repeat(4,1fr)"'}>${meds.map(([l, v, s]) => `<div><span>${esc(l)}</span><b>${esc(v)}</b><small>${esc(s)}</small></div>`).join("")}</div>
 ${S ? `<div class="two${D.mapImg ? "" : " grow"}"><div><h3>Seasonality</h3>${season()}</div><div>${compared}</div></div>` : `<div class="${D.mapImg ? "" : "grow"}">${compared}</div>`}${foot()}</section>`);

  /* 4 top homes (with the features list folded in when there are fewer than 4 rows we can back up) */
  const F = D.features;
  P.push(`<section class="pg">${ptop("Top homes near you")}${ed("p4.h", `The ${["", "one", "two", "three"][Math.min(3, C.length)]} ${D.kind} setting the bar`, "h2")}
 <div class="cards">${C.slice(0, 3).map((c, i) => `<a class="card" href="${esc(c.url)}"><div class="cph"${bg(c.photo)}><span class="rk">${i + 1}</span></div><div class="cb"><b>${esc(c.name)}</b><div class="cs"><span><em>${esc(c.revenue)}</em>a year</span><span><em>${esc(c.adr)}</em>a night</span><span><em>${esc(c.occ)}</em>booked</span><span><em>★ ${esc(c.rating)}</em>rating</span></div><small>${esc(shortLink(c.url))}</small></div></a>`).join("")}</div>
 ${C.length > 3 ? `<table class="tb${merged ? "" : " grow"}"><thead><tr><th>#</th><th>Home</th><th>Beds</th><th>Revenue</th><th>Nightly</th><th>Occ.</th><th>Rating</th></tr></thead><tbody>${C.slice(3).map((c, i) => `<tr><td>${i + 4}</td><td><span class="tw"><i${bg(c.photo)}></i><span><b>${esc(c.name)}</b><a href="${esc(c.url)}">${esc(shortLink(c.url))}</a></span></span></td><td>${c.beds}</td><td>${esc(c.revenue)}</td><td>${esc(c.adr)}</td><td>${esc(c.occ)}</td><td>${esc(c.rating)}</td></tr>`).join("")}</tbody></table>` : ""}
 ${merged && F.length ? `<h3>What the top ${D.kind} have in common</h3><ul class="dl grow">${F.map((f) => `<li>${chk}${esc(f.label)}: ${f.top3} of the top 3 <span class="src">${esc(f.source)}</span></li>`).join("")}</ul>` : ""}${foot()}</section>`);

  /* 5 features: only rows we can back up; "N must-haves" counts the rows shown. */
  if (!merged) {
    const missing = F.filter((f) => f.you === "no");
    const known = F.filter((f) => f.you !== "");
    const must = F.filter((f) => f.top3 >= 2);
    const sumB = ex ? `${missing.length} of ${known.length} missing.` : `${must.length} must-have${must.length === 1 ? "" : "s"}.`;
    const sumP = ex
      ? missing.length ? `The biggest gaps: ${joinAnd(missing.slice(0, 3).map((f) => lower(f.label)))}.` : "You match the top homes on every feature listed here."
      : "MRG’s investment of up to $5,000 goes toward the furniture, decor and amenities on this list.";
    P.push(`<section class="pg">${ptop(ex ? "What top earners have" : "What to have at launch")}${ed("p5.h", ex ? `What the top ${D.kind} have, and what you have` : `What the top ${D.kind} have in common`, "h2")}
 ${ed("p5.intro", ex ? "Where you match the top 3 is ticked. Every cross is a reason a guest picks them over you." : "Launch with these and your listing competes with the top 3 from day one.", "p", "lead")}
 <table class="ft grow"><thead><tr><th>Feature</th><th>Top 3 ${esc(D.kind)}</th><th>All ${C.length} ${esc(D.kind)}</th><th>${ex ? "Your listing" : "At launch"}</th></tr></thead><tbody>${F.map((f) => `<tr><td><b>${esc(f.label)}</b><span class="src">${esc(f.source)}</span></td><td><span class="pips">${[0, 1, 2].map((j) => `<i class="${j < f.top3 ? "on" : ""}"></i>`).join("")}</span>${f.top3} of 3</td><td>${f.all}/${C.length}</td><td>${ex ? (f.you === "yes" ? `<span class="yes">${chk}Yes</span>` : f.you === "no" ? `<span class="no">${xx}Missing</span>` : "—") : f.top3 >= 2 ? '<span class="must">Must have</span>' : '<span class="nice">Nice to have</span>'}</td></tr>`).join("")}</tbody></table>
 <div class="sum2"><b>${esc(sumB)}</b> ${ed("p5.sum", sumP)}</div>${foot()}</section>`);
  }

  /* 6 potential: the MRG setup is exactly the top comps' range. */
  const maxK = Math.max(mrg.high, t ? t.high : 0);
  const step = Math.max(10, Math.ceil(maxK / 4 / 10) * 10);
  const axMax = step * 4;
  const px6 = (v: number) => ((v / axMax) * 100).toFixed(1);
  const bar = (cls: string, name: string, sub: string, a: number, b: number) =>
    `<div class="crow ${cls}"><span>${esc(name)}<small>${esc(sub)}</small></span><div class="trk"><i style="left:${px6(a)}%;width:${Math.max(0.8, Number(px6(b)) - Number(px6(a))).toFixed(1)}%"></i></div><b>${k(a)} to ${k(b)}</b></div>`;
  P.push(`<section class="pg">${ptop("Your revenue potential")}${ed("p6.h", ex ? `You’re leaving about ${D.gap} a year on the table` : `Set up right, ${D.kind} like yours earn about ${mrg.range} a year`, "h2")}
 <div class="chart grow">${t ? bar("cur", "Your listing today", t.fromActuals ? "Your own booking data" : "AirROI estimate", t.low, t.high) : ""}${D.scen.map((s, i) => bar(i === 2 ? "gold" : "", s.label, s.desc, s.low, s.high)).join("")}
 <div class="crow ax"><span></span><div class="trk0">${[0, 1, 2, 3, 4].map((i) => `<em style="left:${i * 25}%">${k(i * step)}</em>`).join("")}</div><b></b></div></div>
 <div class="scen">${D.scen.map((s, i) => `<div class="${i === 2 ? "dk" : ""}"><span>${esc(s.label)}</span><b>${esc(s.range)}</b><small>per year</small><p>${esc(s.desc)}</p></div>`).join("")}</div>
 ${ex
    ? `<div class="gap"><span>The yearly gap</span><b>${esc(D.gap)}</b><p>Your ${t?.fromActuals ? "numbers" : "estimate"} today against the MRG setup range. A range, not a promise.</p></div>`
    : `<div class="gap"><span>Your starting point</span><b>No guest history yet</b><p>New listings take 2 to 4 months to build reviews. Launching with the top ${D.kind}’ setup is the fastest way into this range.</p></div>`}
 <div class="diff">${[["Typical setup", "Basic furniture, phone photos, set prices", "A clean, generic home that blends in with the other listings"], ["Well set up", "One design look, pro photos, strong reviews", "Gets picked over average homes, books more weekends"], ["MRG setup", "Top-home design, pro photos, daily pricing", `Matches the top ${D.luxN} ${D.kind} on what guests pay for`]].map(([h, a, b]) => `<div><b>${esc(h)}</b><p>${esc(a)}</p><small>${esc(b)}</small></div>`).join("")}</div>
 <p class="sm">How we got these numbers: ${Mk.count} active ${esc(homes)} from AirROI, ranked by 12-month revenue. The MRG setup range uses the top ${D.luxN} ${esc(D.kind)}.</p>${foot()}</section>`);

  /* 7 MRG version: a labelled concept rendering when there is one, else the top home nearby. */
  const top = D.top;
  /* The top home's rarest features first (what sets it apart), from titles and amenities. */
  const topFeats = top ? D.features.filter((f) => f.hits[0] && f.label !== "Professional photos" && !/^Sleeps/.test(f.label)).sort((a, b) => Number(b.titleHit) - Number(a.titleHit) || a.all - b.all).slice(0, 2) : [];
  const wins = top
    ? [
        `Earns about ${top.revenue} a year, the highest of the ${C.length}`,
        top.rating && top.occ ? `★ ${top.rating} rating with ${top.occ} of nights booked` : "",
        top.guests ? `Sleeps ${top.guests} across ${top.beds} bedrooms` : "",
        topFeats.length ? `${joinAnd(topFeats.map((f, i) => (i ? lower(f.label) : f.label)))}${topFeats.every((f) => f.titleHit) ? ", right in the title" : ""}` : "",
        D.features.find((f) => f.label === "Professional photos")?.hits[0] ? "Professional photos" : "",
      ].filter(Boolean)
    : [];
  const ours = ["Furnish and style every room to one look", top?.guests && top.guests > D.beds * 2 ? `Set up to sleep ${top.guests} where the layout allows` : "", "Lead the title with what guests search for", "Professional photos and a new listing", "Pricing that adjusts every day"].filter(Boolean);
  P.push(`<section class="pg">${ptop("Your home, the MRG version")}${ed("p7.h", `The setup we’d build for your ${kindOne}`, "h2")}
 <div class="big grow"${bg(D.rendering || top?.photo || "")}><span class="lbl">${D.rendering ? "Concept rendering – for illustration" : `Top ${kindOne} nearby · ${esc(top?.name || "")}`}</span></div>
 <div class="two"><div><h3>What makes it win</h3><ul class="dl">${wins.map((x) => `<li>${chk}${esc(x)}</li>`).join("")}</ul></div>
 <div><h3>What we’d do for yours</h3><ul class="dl">${ours.map((x) => `<li>${chk}${esc(x)}</li>`).join("")}</ul></div></div>
 ${D.thumbs.length ? `<div class="thumbs">${D.thumbs.map((u) => `<div${bg(u)}></div>`).join("")}</div>` : ""}${foot()}</section>`);

  /* 8 why MRG */
  P.push(`<section class="pg">${ptop("Why MRG")}<h2>The only manager that invests in your property</h2>
 <div class="inv"><div><span>MRG invests</span><b>Up to $5,000</b><p>in furniture, decor and amenities when you sign a 24-month management agreement (eligible properties).</p></div>
 <ol><li><span>1</span>Sign a 24-month agreement</li><li><span>2</span>MRG invests up to $5,000 in your home</li><li><span>3</span>Complete 24 months and the furniture is yours, free</li></ol></div>
 <p class="sm">Certain exceptions may apply. If your property doesn’t qualify, MRG may offer a smaller amount or adjusted terms at its discretion. We’ll always try to make something work.</p>
 <div class="buys"><span>What the investment can cover</span>${["Furniture and beds", "Decor and lighting", "Linens and kitchen kit", "Guest amenities", "Smart lock and Wi-Fi", "Professional photos"].map((x) => `<b>${x}</b>`).join("")}</div><div class="why grow">${[["Renovation and financing", "Contractors and experience for bigger upgrades. Financing through MRG and/or its partners for owners who qualify."], ["Upgrade in stages, or all at once", "See results from the first stage before you spend more, or do everything in one go."], ["10+ years of professional management", "Professional photography, a digital guidebook, cleaning standards, dynamic pricing, and constant data tracking and testing."], ["A partnership, not a service", "We’re selective and only take homes we can grow. No other manager invests in your property like this."]].map(([h, p], i) => `<div><span class="wn">0${i + 1}</span><b>${h}</b><p>${p}</p></div>`).join("")}</div>${foot()}</section>`);

  /* 9 proof: the real client result */
  const Q = D.proof;
  const mx = Math.max(...PROOF_2025, ...PROOF_2026) * 1.02;
  const roomCap = (after: boolean) => (after ? (Q.afterIsRendering ? "Concept rendering – for illustration" : "After MRG") : "Before");
  P.push(`<section class="pg">${ptop("Proof")}<h2>8 months with MRG more than doubled the host’s entire 2025. Same unit, same platform.</h2>
 <div class="pr"><div><span>${esc(Q.beforeLabel)}</span><b>${esc(Q.beforeAmount)}</b></div><div class="g"><span>${esc(Q.afterLabel)}</span><b>${esc(Q.afterAmount)}</b></div></div>
 <div class="mo"><div class="mol"><span><i class="a"></i>2025</span><span><i class="b"></i>2026 before MRG</span><span><i class="c"></i>2026 with MRG</span></div><div class="mob">${M.map((m, i) => `<div><div class="pair"><i class="a" style="height:${((PROOF_2025[i] / mx) * 100).toFixed(1)}%"></i><i class="${i >= 4 ? "c" : "b"}" style="height:${((PROOF_2026[i] / mx) * 100).toFixed(1)}%"></i></div><span>${m}</span></div>`).join("")}</div></div>
 ${Q.chart25 || Q.chart26 ? `<div class="shots">${Q.chart25 ? `<figure><img src="${esc(Q.chart25)}" alt="2025 Airbnb earnings chart"><figcaption>2025, host dashboard</figcaption></figure>` : ""}${Q.chart26 ? `<figure><img src="${esc(Q.chart26)}" alt="2026 Airbnb earnings chart"><figcaption>2026, host dashboard</figcaption></figure>` : ""}</div>` : ""}
 ${Q.roomBefore && Q.roomAfter ? `<div class="ba grow"><figure><img src="${esc(Q.roomBefore)}" alt="Living room before MRG"><figcaption>${roomCap(false)}</figcaption></figure><figure><img src="${esc(Q.roomAfter)}" alt="Same living room after MRG"><figcaption>${roomCap(true)}</figcaption></figure></div>` : ""}
 <p class="sm">Real client result, pulled from their own Airbnb dashboard. Results vary by unit and market.</p>${foot()}</section>`);

  /* 10 next steps */
  const both = Q.roomBefore && Q.roomAfter;
  P.push(`<section class="pg p10">${ptop("Next steps")}
 <div class="rec"><div class="rl"><span class="kick">Your opportunity</span><p class="rh">${D.kind === "condos" ? "Condos" : "Homes"} like yours earn <em>${esc(D.pot)}</em> a year. Set up right, yours can aim for <em>${esc(mrg.range)}</em>.</p><p class="rs">Ranges from ${Mk.count} active ${esc(homes)} ${esc(near)}. Not a promise of earnings.</p></div>
 <div class="rr"><span class="kick">MRG invests</span><b>Up to $5,000</b><p>in your home when you sign a 24-month management agreement (eligible properties).</p></div></div>
 <div class="close"><h2>Ready to start? Reply to us and we’ll send your agreement.</h2><p>One reply is all it takes. We’ll answer your questions, confirm your home is eligible and send the agreement to review.</p>
 <div class="cl"><div><span>Call or text</span><b>${CONTACT.phone}</b></div><div><span>Email</span><b>${CONTACT.email}</b></div><div><span>Website</span><b><a href="https://${CONTACT.web}">${CONTACT.web}</a></b></div></div></div>
 <h3 class="nh">What happens next</h3>
 <ol class="hsteps">${[["Sign", "Sign your management agreement."], ["On-site assessment", "We visit, check every room and draw your floor plan."], ["Your custom upgrade plan", "We plan it room by room, with your budget in mind."], [ex ? "Relaunch" : "Launch", "New design, pro photos, a new listing and smart pricing."]].map(([h, p], i) => `<li><span>${i + 1}</span><b>${h}</b><p>${p}</p></li>`).join("")}</ol>
 <div class="pre grow"${both ? "" : ' style="grid-template-columns:1fr"'}><div class="pt"><span class="kick">Optional first step</span><h3>Want to see your home, the MRG version first?</h3><p>Send a few phone photos of each room and we’ll add a concept rendering of your own space to this report.</p><ul class="dl"><li>${chk}Phone photos are fine</li><li>${chk}Every room, plus the outside</li><li>${chk}Reply by text or email</li></ul></div>
 ${both ? `<div class="pv"><figure><img src="${esc(Q.roomBefore)}" alt=""><figcaption>Before</figcaption></figure><span class="ar">→</span><figure><img src="${esc(Q.roomAfter)}" alt=""><figcaption>${Q.afterIsRendering ? "Concept rendering" : "MRG version"}</figcaption></figure><p class="ex">${Q.afterIsRendering ? "Concept rendering – for illustration." : "Real MRG before and after."}</p></div>` : ""}</div>
 <div class="sig"><img src="${R1_LOGO}" alt=""><div><b>${CONTACT.name}</b><p>Toronto and the GTA · Short-term rental management</p></div></div>${foot()}</section>`);

  return P.map(prefixClasses);
}

/**
 * The design's fill(): stretch each page's ".grow" block so the page reaches its disclaimer. Works on a scaled preview
 * (sizes are divided by the page's scale) and on the print frame.
 */
/* The few DOM members fillPages uses (this file also builds on the server, without the DOM types). */
type Box = { top: number; bottom: number; height: number; width: number };
type El = {
  getBoundingClientRect(): Box;
  querySelector(sel: string): El | null;
  querySelectorAll(sel: string): { forEach(cb: (e: El) => void): void };
  closest(sel: string): El | null;
  classList: { contains(c: string): boolean };
  offsetWidth?: number;
  style: { minHeight: string };
};
export function fillPages(root: { querySelectorAll(sel: string): { forEach(cb: (e: El) => void): void } }) {
  root.querySelectorAll(".r2-pg:not(.r2-cover)").forEach((pg) => {
    const g = pg.querySelector(".r2-grow");
    if (!g) return;
    g.style.minHeight = "";
    const r = pg.getBoundingClientRect();
    const sc = r.width / (pg.offsetWidth || r.width || 1) || 1;
    let max = 0;
    pg.querySelectorAll("*").forEach((e) => {
      if (e.closest(".r2-foot") || e.classList.contains("r2-disc")) return;
      const q = e.getBoundingClientRect();
      if (q.height) max = Math.max(max, (q.bottom - r.top) / sc);
    });
    const d = pg.querySelector(".r2-disc");
    const lim = (d ? (d.getBoundingClientRect().top - r.top) / sc : 1030) - 18;
    const delta = lim - max;
    if (delta > 4) g.style.minHeight = `${g.getBoundingClientRect().height / sc + delta}px`;
  });
}

/** Extra CSS on top of the design: the map is a real image, and edited text keeps the design's look. */
export const R1_EXTRA_CSS =
  `.r2-mapw img.r2-map{object-fit:cover;min-height:240px}.r2-mapw .r2-phl.r2-dk{left:12px;right:auto}` +
  `.r2-cover .r2-cimg .r2-phl{top:auto;bottom:10px}.r2-cover h1{color:#fff}.r2-dl .r2-src{margin-left:6px}` +
  `.r2-pg [data-edit]{color:inherit}`;

/** A full printable document (the PDF and the review preview use the same pages). */
export function documentHtml(D: R1Data, T: R1Text): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Revenue Potential Report</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet"><style>html,body{margin:0;background:#fff;font-family:Inter,system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}${R1_CSS}${R1_EXTRA_CSS}</style></head><body>${pages(D, T).join("")}</body></html>`;
}

export { R1_CSS, R1_LOGO };
