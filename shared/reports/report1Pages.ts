/**
 * Report 1 (Revenue Potential Report) pages, from the approved mrg-report1-pdf.html. Only data, photos and text change.
 * Used by the review screen (preview) and the server (PDF). Every value is escaped; editable text is marked
 * data-edit + data-k so the review screen saves it by key (page_text), never as HTML.
 */
import { R1_CSS, R1_LOGO } from "./report1Design.js";

export const TIERS = ["Below average", "Average", "Mid to upper", "Upper scale / Luxury"] as const;
export const TIER_BANDS = ["Bottom 40% by revenue", "40 to 70%", "70 to 90%", "Top 5 to 10%"];
/** On every page with figures, exactly as in the design. */
export const DISCLAIMER =
  "Estimates are based on third-party market data and MRG’s analysis and may differ from actual results. Share your last 12 months of booking data and we’ll build a more accurate picture.";

export type R1Comp = {
  name: string;
  url: string; // full https link, "" for the subject
  beds: number;
  revenue: string; // "≈ $76k"
  adr: string;
  occ: string;
  rating: string;
  tier: number; // index into TIERS
  photo: string; // image URL or ""
  you?: boolean;
};

export type R1Data = {
  owner: string;
  title: string;
  address: string;
  date: string;
  hasListing: boolean;
  /** Address only: a new listing that isn't live yet. No current revenue, no ranking, no "you" row anywhere. */
  newListing?: boolean;
  /** New listing: what similar homes earn, lowest to top ("$31,000 to $76,000"). */
  earnRange?: string;
  coverPhoto: string;
  /** "© Google" on a Street View cover; "" otherwise. */
  coverCredit?: string;
  /** Owner's uploaded 12 months, when present (a real figure, not an estimate). */
  actuals: { revenue: string } | null;
  today: { revenue: string; adr: string; occ: string };
  tierNum: number;
  tierLook: number;
  comps: R1Comp[];
  scenarios: [string, string, string, string][]; // label, range, line, tier label
  bars: [string, number, number][]; // label, low $k, high $k
  barMax: number;
  gap: string;
  twin: null | {
    name: string;
    url: string;
    rows: [string, string, string][];
    theirs: string[];
    yours: string[];
    other: [string, string][];
    yourPhoto: string;
    theirPhoto: string;
  };
  page6: { topPhoto: string; topName: string; topUrl: string; gaps: string[]; todayPhoto: string; rendering: string };
  proof: {
    beforeLabel: string;
    beforeAmount: string;
    afterLabel: string;
    afterAmount: string;
    beforeImg: string;
    afterImg: string;
    listings: [string, string, string, string][]; // name, rating, reviews, url
  };
};

/** Editable copy, by key. Defaults come from the generator (AI copy) and can be edited on the review screen. */
export type R1Text = Record<string, string>;

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const cssUrl = (u: string) => String(u || "").replace(/["'()\\\s]/g, (c) => encodeURIComponent(c));
const shortLink = (u: string) => String(u || "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");

export function pages(D: R1Data, T: R1Text): string[] {
  const twin = !!D.twin;
  const total = twin ? 9 : 8;
  const n = (page: number) => (twin || page < 5 ? page : page - 1);
  const ed = (key: string, fallback: string, tag = "span", cls = "") =>
    `<${tag}${cls ? ` class="${cls}"` : ""} data-edit data-k="${key}">${esc(T[key] ?? fallback)}</${tag}>`;
  const foot = (page: number, disc: boolean) =>
    `${disc ? `<p class="rp-disc">${esc(DISCLAIMER)}</p>` : ""}<div class="rp-foot"><span>Mandel Realty Group · Revenue Potential Report</span><span>${n(page)} / ${total}</span></div>`;
  const head = (kicker: string, key: string, title: string) =>
    `<div class="rp-top"><img src="${R1_LOGO}" alt="MRG"><span>${esc(kicker)}</span></div>${ed(key, title, "h2", "rp-h")}`;
  const img = (url: string, label = "", cls = "") =>
    `<div class="rp-img ${cls}" style="background:#e4e4e0${url ? ` url('${cssUrl(url)}') center/cover no-repeat` : ""}"><span class="rp-ph">${esc(label)}</span></div>`;
  const P: string[] = [];
  const nl = !D.hasListing;

  /* The listing's own photo (uploaded first photo, else AirROI's cover photo); none at all: a plain dark cover. */
  P.push(`<section class="rp-page rp-cover${D.coverPhoto ? "" : " nophoto"}">${D.coverPhoto ? img(D.coverPhoto, "", "cov").replace('</div>', `${D.coverCredit ? `<span class="rp-credit">${esc(D.coverCredit)}</span>` : ""}</div>`) : ""}<div class="rp-cv"><img class="rp-logo" src="${R1_LOGO}" alt="Mandel Realty Group"><span class="rp-kick">Revenue Potential Report</span>${ed("p1.title", nl ? D.address : D.title, "h1")}${nl ? "" : `<p class="rp-addr">${esc(D.address)}</p>`}<div class="rp-rule"></div><p class="rp-for">Prepared for ${esc(D.owner)} by Mandel Realty Group</p><p class="rp-date">${esc(D.date)}</p></div></section>`);

  const statLabel = D.actuals ? "Your last 12 months (your actuals)" : nl ? "Comparable estimate, 12 months" : "Estimated 12-month revenue";
  const noteDefault = D.actuals
    ? "These are your real numbers, from the 12 months of booking data you shared."
    : nl
      ? "There is no live listing yet, so these are estimates from similar units nearby."
      : "Estimated from AirROI data for your listing. Send your last 12 months and we’ll use your real numbers.";
  if (D.newListing) {
    P.push(`<section class="rp-page">${head("Your property’s potential", "p2.title", "What your property could earn")}
  <div class="rp-stats">${[["Expected 12-month revenue", D.today.revenue], ["Nightly rate", D.today.adr], ["Occupancy", D.today.occ]].map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join("")}</div>
  ${ed("p2.note", "There is no live listing yet. These ranges are for a home like this, from similar homes nearby with the same number of bedrooms that are booking today.", "p", "rp-note")}
  ${foot(2, true)}</section>`);
  } else {
  P.push(`<section class="rp-page">${head("Your property today", "p2.title", "Where your place stands today")}
  <div class="rp-stats">${[[statLabel, D.actuals ? D.actuals.revenue : D.today.revenue], ["Average nightly rate", D.today.adr], ["Occupancy", D.today.occ]].map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join("")}</div>
  ${ed("p2.note", noteDefault, "p", "rp-note")}
  <h3 class="rp-h3">Your tier among nearby comparables</h3>
  <div class="rp-ladder">${TIERS.slice().reverse().map((t, ri) => { const i = 3 - ri; return `<div class="rp-rung ${i === 3 ? "top" : ""}"><span class="rp-tn">${t}</span><span class="rp-tw">${TIER_BANDS[i]}</span><span class="rp-mk">${D.tierNum === i ? '<i class="n">By numbers</i>' : ""}${D.tierLook === i ? '<i class="l">By look</i>' : ""}</span></div>`; }).join("")}</div>
  <div class="rp-two"><div><b>By numbers</b>${ed("p2.byNumbers", "", "p")}</div><div><b>By look</b>${ed("p2.byLook", "", "p")}</div></div>
  ${foot(2, true)}</section>`);
  }

  P.push(`<section class="rp-page">${head("Your market and comparables", "p3.title", "Comparable listings nearby")}
  ${ed("p3.note", "Active in the last 12 months, 10+ reviews, same bedroom count, similar guests and bathrooms. Ranked by 12-month revenue.", "p", "rp-note")}
  <table class="rp-tbl"><thead><tr><th>Listing</th><th>Beds</th><th>Revenue</th><th>ADR</th><th>Occ.</th><th>Rating</th><th>Tier</th></tr></thead><tbody>
  ${D.comps.map((c) => `<tr class="${c.you ? "you" : ""}"><td><span class="rp-cm"><i style="background:#e4e4e0${c.photo ? ` url('${cssUrl(c.photo)}') center/cover` : ""}"></i><span><b>${esc(c.name)}</b>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(shortLink(c.url))}</a>` : "<em>This report</em>"}</span></span></td><td>${esc(c.beds)}</td><td>${esc(c.revenue)}</td><td>${esc(c.adr)}</td><td>${esc(c.occ)}</td><td>${esc(c.rating)}</td><td><span class="rp-tier t${c.tier}">${TIERS[c.tier]}</span></td></tr>`).join("")}</tbody></table>
  ${D.newListing
    ? `<div class="rp-rank"><b>What similar homes earn:</b> ${ed("p3.earn", `${D.earnRange || ""} a year, from the lowest to the top of these listings.`)}</div>`
    : `<div class="rp-rank"><b>Where you rank:</b> ${ed("p3.rank", "")}</div>`}${foot(3, true)}</section>`);

  P.push(`<section class="rp-page">${D.newListing
    ? `${head("Your revenue potential", "p4.title", `Set up right, homes like yours earn about ${D.scenarios[2] ? D.scenarios[2][1] : ""} a year`)}
  ${ed("p4.note", "Three ways to launch, for the first 12 months. The MRG setup uses what the top comparable homes earn today.", "p", "rp-note")}`
    : `${head("Your revenue potential", "p4.title", `You’re leaving about ${D.gap} per year on the table`)}
  ${ed("p4.note", "Three scenarios for the next 12 months. The luxury scenario uses what the top comparables earn today.", "p", "rp-note")}`}
  <div class="rp-scen">${D.scenarios.map((s, i) => `<div class="rp-sc ${i === 2 ? "lux" : ""}"><span class="rp-sk">${esc(s[0])}</span><b>${esc(s[1])}</b><small>per year</small><p>${esc(s[2])}</p><span class="rp-st">${esc(s[3])}</span></div>`).join("")}</div>
  <div class="rp-bars">${D.bars.map(([l, a, b]) => `<div class="rp-bar"><span>${esc(l)}</span><span class="rp-tr"><i style="left:${(a / D.barMax) * 100}%;width:${((b - a) / D.barMax) * 100}%"></i></span><span>$${a}k to $${b}k</span></div>`).join("")}</div>
  ${D.newListing
    ? `<div class="rp-gap"><span>What setup is worth</span><b>${esc(D.gap)}</b>${ed("p4.gap", "The difference between a typical setup and an MRG setup for a home like this, a range and not a promise.", "p")}</div>`
    : `<div class="rp-gap"><span>The yearly gap</span><b>${esc(D.gap)}</b>${ed("p4.gap", "That’s the difference between where your place earns today and what the top listings next to you earn, a range and not a promise.", "p")}</div>`}${foot(4, true)}</section>`);

  if (D.twin) {
    const W = D.twin;
    P.push(`<section class="rp-page">${head("Same unit, different results", "p5.title", `Why ${W.name} earns more`)}
  ${ed("p5.lead", "", "p", "rp-lead")}
  <table class="rp-tbl tw"><thead><tr><th></th><th>Your place</th><th>${esc(W.name)}</th></tr></thead><tbody>${W.rows.map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td><b>${esc(r[2])}</b></td></tr>`).join("")}</tbody></table>
  <div class="rp-two"><div><b>They have, you don’t</b><ul>${W.theirs.map((x) => `<li>${esc(x)}</li>`).join("") || "<li>Nothing stands out</li>"}</ul></div><div><b>You have, they don’t</b><ul>${W.yours.map((x) => `<li>${esc(x)}</li>`).join("") || "<li>Nothing stands out</li>"}</ul></div></div>
  <dl class="rp-dl">${W.other.map(([k, v], i) => `<div><dt>${esc(k)}</dt>${ed(`p5.other${i}`, v, "dd")}</div>`).join("")}</dl>
  <div class="rp-pair"><figure>${img(W.yourPhoto, "Your listing")}<figcaption>Your weakest photo</figcaption></figure><figure>${img(W.theirPhoto, W.name)}<figcaption>Top listing · <a href="${esc(W.url)}">${esc(shortLink(W.url))}</a></figcaption></figure></div>
  ${ed("p5.caption", "", "p", "rp-cap")}${foot(5, true)}</section>`);
  }

  const R = D.page6;
  P.push(`<section class="rp-page">${head("Your unit, the MRG version", "p6.title", R.rendering ? "Your living room, redesigned" : "What the top listing does differently")}
  <div class="rp-rend">${img(R.rendering || R.topPhoto, "", "big")}${R.rendering ? '<span class="rp-lbl">Concept rendering – for illustration</span>' : `<span class="rp-lbl">${esc(R.topName)}</span>`}</div>
  ${ed("p6.lead", R.rendering ? "This is what we can create from your unit, built to compete with or outperform the top listing above." : D.newListing ? "This is the top home near you, and what makes it earn more." : "This is the top listing near you. Here’s what it does that yours doesn’t yet.", "p", "rp-lead")}
  ${D.scenarios[2] ? `<div class="rp-rank"><b>MRG target:</b> ${esc(D.scenarios[2][1])} a year, the range the top ${D.newListing ? "homes" : "listings"} nearby are earning (Upper scale / Luxury).</div>` : ""}
  <div class="rp-two"><div><b>Same as today</b><p>Walls, windows and layout stay exactly as they are. No construction.</p></div><div><b>What changes</b>${R.gaps.length ? `<ul>${R.gaps.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}${ed("p6.changes", "", "p")}</div></div>
  ${D.newListing && !R.todayPhoto
    ? (R.topUrl && !R.rendering ? `<p class="rp-cap">Top listing: <a href="${esc(R.topUrl)}">${esc(shortLink(R.topUrl))}</a></p>` : "")
    : `<div class="rp-small">${img(R.todayPhoto)}<span>${D.newListing ? "Your place, from your photos" : "Today, from your photos"}${R.topUrl && !R.rendering ? ` · Top listing: <a href="${esc(R.topUrl)}">${esc(shortLink(R.topUrl))}</a>` : ""}</span></div>`}${foot(6, false)}</section>`);

  P.push(`<section class="rp-page">${head("Why MRG", "p7.title", "The only manager that invests in your property")}
  <div class="rp-inv"><b>Up to $5,000 invested in your property</b><p>When you sign a 24-month management agreement (eligible properties), MRG invests up to $5,000 in furniture, decor and amenities. Complete the 24 months and the furniture transfers to you free. Certain exceptions may apply.</p><small>If your property doesn’t qualify, MRG may offer a smaller amount or adjusted terms at its discretion. We’ll always try to make something work.</small></div>
  <div class="rp-grid">${[["Renovation and financing", "Contractors and experience for bigger upgrades. Financing through MRG and/or its partners for owners who qualify."], ["Upgrade in stages, or all at once", "See results from the first stage before you spend more, or do everything in one go."], ["Professional management", "10+ years of experience, professional photography, a digital guidebook, cleaning standards, dynamic pricing, and constant data tracking and testing."], ["A partnership, not a service", "We’re selective and only take properties we can grow. No other management company invests in your property like this."]].map(([h, p], i) => `<div><b>${esc(h)}</b>${ed(`p7.grid${i}`, p, "p")}</div>`).join("")}</div>${foot(7, true)}</section>`);

  const Q = D.proof;
  const num = (s: string) => Number(String(s).replace(/[^0-9.]/g, "")) || 0;
  const bw = num(Q.afterAmount) ? Math.min(100, (num(Q.beforeAmount) / num(Q.afterAmount)) * 100) : 0;
  const shot = (url: string, label: string) =>
    url ? `<div class="rp-img" style="background:#fff url('${cssUrl(url)}') center/contain no-repeat;aspect-ratio:16/9"></div>` : `<div class="rp-shot">${esc(label)}</div>`;
  P.push(`<section class="rp-page">${head("Proof", "p8.title", "8 months with MRG more than doubled the host’s entire 2025. Same unit, same platform.")}
  <div class="rp-proof"><div><span>${esc(Q.beforeLabel)}</span><b>${esc(Q.beforeAmount)}</b></div><div class="g"><span>${esc(Q.afterLabel)}</span><b>${esc(Q.afterAmount)}</b></div></div>
  <div class="rp-pbar"><div><span>2025 · 12 months</span><i style="width:${bw}%"></i></div><div><span>2026 · 8 months</span><i class="g" style="width:100%"></i></div></div>
  <div class="rp-pair"><figure>${shot(Q.beforeImg, "Before: host dashboard")}</figure><figure>${shot(Q.afterImg, "After: host dashboard")}</figure></div>
  <p class="rp-cap">Real client result, pulled from their own Airbnb dashboard. Results vary by unit and market.</p>
  ${Q.listings.length ? `<h3 class="rp-h3">MRG listings that are Guest Favourites today</h3>
  <div class="rp-gf">${Q.listings.map(([nm, r, c, u]) => `<a href="${esc(u || "https://mandelrealtygroup.com")}" target="_blank" rel="noopener"><b>${esc(nm)}</b><span>★ ${esc(r)} · ${esc(c)} reviews · Guest Favourite</span><em>View listing →</em></a>`).join("")}</div>` : ""}
  ${foot(8, true)}</section>`);

  P.push(`<section class="rp-page">${head("Next steps", "p9.title", "From here to relaunch")}
  <ol class="rp-steps">${[["Sign", "Choose your plan and sign your management agreement."], ["On-site assessment", "We visit, check every room and draw your floor plan."], ["Your custom upgrade plan", "MRG builds the plan room by room, with your budget in mind."], ["Relaunch", "New design, new photos, new listing, and pricing that keeps learning."]].map(([h, p], i) => `<li><span>${i + 1}</span><div><b>${esc(h)}</b><p>${esc(p)}</p></div></li>`).join("")}</ol>
  <div class="rp-cta"><b>Ready to start? Reply to us and we'll send your agreement.</b></div>
  <div class="rp-contact" style="grid-template-columns:1fr"><div><span>Contact</span><b>Mandel Realty Group</b><p>Phone: (647) 381-7325</p><p>Email: host@mandelrealtygroup.com</p><p>Website: mandelrealtygroup.com</p></div></div>${foot(9, false)}</section>`);
  return P;
}

/** Extra CSS on top of the design: drop the design's sample-only marks. */
export const R1_EXTRA_CSS =
  /* No sample marks from the design ("Mock photo"), at the design's own specificity. */
  `.rp-img.cov::after,.rp-cover .rp-img.cov::after{content:none!important;display:none!important}` +
  /* The cover title is white on the dark band, as designed, even where the app's heading colour would apply. */
  `.rp-cv h1{color:#fff!important}.rp-cover.nophoto .rp-cv{height:100%;padding-top:200px}.rp-cover.nophoto .rp-logo{top:150px}` +
  `.rp-two ul{margin:4px 0 0;padding-left:16px}` +
  `.rp-credit{position:absolute;right:12px;bottom:10px;font-size:9px;font-weight:600;color:#fff;background:rgb(0 0 0 / .45);padding:2px 7px;border-radius:99px}`;

/** A full printable document (the PDF and the review preview use the same pages). */
export function documentHtml(D: R1Data, T: R1Text): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Revenue Potential Report</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet"><style>${R1_CSS}${R1_EXTRA_CSS}@media print{.pages{zoom:1!important}}</style></head><body><div class="pages">${pages(D, T).join("")}</div></body></html>`;
}

export { R1_CSS, R1_LOGO };
