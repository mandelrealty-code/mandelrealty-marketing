#!/usr/bin/env node
/**
 * Regenerates shared/reports/report1Design.ts from the approved Report 1 design (mrg-report1-v2.html), and copies the
 * design's real MRG before/after room photos to public/report1/. Run: node scripts/gen-report1-design.mjs
 *
 * Every design class is prefixed "r2-" (report1Pages.ts prefixes the markup the same way), so the report's generic class
 * names (.card, .two, .sm, .pv …) can't collide with the Reports tab around the preview. The design's toolbar, sample
 * images and example data are not copied.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const html = readFileSync(new URL("../mrg-report1-v2.html", import.meta.url), "utf8");
let css = html.slice(html.indexOf("<style>") + 7, html.indexOf("</style>"));

/* Drop the design's viewer chrome (toolbar, page stack, version switch); keep the page rules. */
css = css
  .split("\n")
  .filter((l) => !/^\.bar|^\.pages\{|^@media print\{\.bar|^@media \(max-width:860px\)/.test(l))
  .join("\n")
  .replace(/html,body\{[^}]*\}/, "");
css += "\n@media print{.pg{box-shadow:none;break-after:page}}";
css = css.replace(/\.([a-zA-Z_][\w-]*)/g, ".r2-$1").replace(/(^|\n|\})figcaption\{/g, "$1.r2-pg figcaption{");

const logo = /const LOGO='([^']+)'/.exec(html)[1];
const img = JSON.parse(/const IMG=(\{.*?\});/.exec(html)[1]);
mkdirSync(new URL("../public/report1/", import.meta.url), { recursive: true });
for (const [k, file] of [["before", "proof-room-before.jpg"], ["after", "proof-room-after.jpg"]]) {
  writeFileSync(new URL(`../public/report1/${file}`, import.meta.url), Buffer.from(img[k].split(",")[1], "base64"));
}

writeFileSync(
  new URL("../shared/reports/report1Design.ts", import.meta.url),
  `/* Generated from mrg-report1-v2.html (approved Report 1 design) by scripts/gen-report1-design.mjs. Do not edit by hand. */\n` +
    `export const R1_CSS = ${JSON.stringify(css)};\n` +
    `export const R1_LOGO = ${JSON.stringify(logo)};\n`,
);
console.log("report1Design.ts regenerated:", css.length, "chars of CSS");
