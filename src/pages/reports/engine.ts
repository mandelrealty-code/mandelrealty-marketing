// @ts-nocheck
/**
 * Reports tab (mrg-reports-tab.html): list, New report, Generating, Not enough comps, and the review screen with the
 * page preview (shared/reports/report1Pages.ts, the same pages the PDF prints). Real data only, from /api/admin/pm
 * resource=reports (partners only). Nothing is emailed: Export PDF downloads it, Mark as sent records the date.
 */
import { ICONS } from './reportsDesign';
import { pages, documentHtml, fillPages, pageNames, TIERS } from '../../../shared/reports/report1Pages';

const ic = (n, c = '') => `<svg class="i ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const ok = (h, c, L = .6, a) => `oklch(${L} ${c} ${h}${a != null ? ` / ${a}` : ''})`;
const chip = (txt, h, c) => `<span class="chip" style="background:${ok(h, c, .6, .15)};color:${ok(h, c * .9, .45)}">${txt}</span>`;
const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const STS = { draft: ['Draft', 270, .02], ready: ['Ready', 255, .14], sent: ['Sent', 155, .13], needs_data: ['Needs data', 65, .14] };
const STEPS = [['data', 'Pulling AirROI data'], ['comps', 'Picking comps'], ['score', 'Scoring'], ['write', 'Writing'], ['render', 'Rendering']];
const fmtDate = iso => iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Toronto' }) : '';

export function mountReports(root, host) {
  const S = { view: 'loading', reports: [], usage: null, q: '', fStatus: '', mode: 'link', form: {}, files: { photos: [], actuals: null }, cur: null, page: 0, edit: false, step: 0, el: 0, err: '', busy: false };
  const $ = sel => root.querySelector(sel);
  let tt, timer, saveT, sugT;
  const toast = m => { const t = $('#rtoast'); if (!t) return; t.innerHTML = ic('check', 'sm') + esc(m); t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2400); };
  const fail = e => { S.busy = false; S.err = e && e.message ? e.message : 'That did not work.'; draw(); };

  const ahead = (title, acts, crumb) => `<div class="phead"><div>${crumb ? `<button class="lnk mut" data-a="r-list">${ic('back', 'xs')}Reports</button>` : `<div class="date">${esc(new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Toronto' }))}</div>`}<h1>${esc(title)}</h1></div><div class="headacts">${acts || ''}</div></div>`;
  const errBox = () => S.err ? `<div class="blk" role="alert" style="margin-bottom:12px"><span class="bi">${ic('circ', 'sm')}</span><div><b>That didn’t work</b><p>${esc(S.err)}</p></div></div>` : '';

  /* ---------------- list ---------------- */
  function list() {
    const acts = `<button class="btn primary" data-a="r-new">${ic('plus', 'sm')}New report</button>`;
    if (!S.reports.length) return ahead('Reports', acts) + errBox() + `<section class="card"><div class="empty"><span class="eic">${ic('rep')}</span><b>No reports yet</b><span>Paste a listing link or an address and get a branded Revenue Potential Report in about 5 minutes.</span><button class="btn primary" data-a="r-new" style="margin-top:10px">${ic('plus', 'sm')}New report</button></div></section>`;
    const q = S.q.trim().toLowerCase();
    const rows = S.reports.filter(r => (!q || `${r.property} ${r.owner}`.toLowerCase().includes(q)) && (!S.fStatus || r.status === S.fStatus));
    return ahead('Reports', acts) + errBox() + `<div class="filters"><div class="search">${ic('search', 'sm')}<input class="input" data-k="q" value="${esc(S.q)}" placeholder="Search property or owner" aria-label="Search reports"></div><select class="input fsel" data-k="fStatus" aria-label="Status" style="width:auto"><option value="">All statuses</option>${Object.entries(STS).map(([k, v]) => `<option value="${k}" ${S.fStatus === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>
 <section class="card"><table class="pt"><thead><tr><th>Property</th><th>Owner</th><th>Type</th><th>Date</th><th>Status</th><th></th></tr></thead><tbody>
 ${rows.map(r => `<tr class="clk" data-a="r-open" data-id="${esc(r.id)}"><td><b>${esc(r.property)}</b></td><td>${esc(r.owner)}</td><td>${esc(r.type)}</td><td>${esc(fmtDate(r.date))}</td><td>${chip(STS[r.status][0], ...STS[r.status].slice(1))}</td><td class="n"><span class="chev">${ic('chev', 'sm')}</span></td></tr>`).join('') || `<tr><td colspan="6" class="mut">No reports match.</td></tr>`}</tbody></table></section>
 <p class="meta">Nothing is emailed from here; Mark as sent records the date.${S.usage ? ` AirROI this month: ${S.usage.used} of ${S.usage.limit} calls set aside for reports.` : ''}</p>`;
  }

  /* ---------------- new report ---------------- */
  function form() {
    const A = S.mode === 'addr', F = S.form;
    const photos = S.files.photos;
    return ahead('New report', '', true) + errBox() + `<section class="card frm"><h2>Revenue Potential Report</h2><p class="lede">One input is enough. More gives a sharper report.</p>
 <div class="seg2" role="group" aria-label="Start from"><button data-a="r-mode" data-v="link" aria-pressed="${!A}">Listing link</button><button data-a="r-mode" data-v="addr" aria-pressed="${A}">New listing (address)</button></div>
 ${A ? `<div class="fg2"><div class="field full" style="position:relative"><label for="ad">Address</label><input class="input" id="ad" data-f="address" value="${esc(F.address || '')}" placeholder="Start typing the address" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="adSug"><div id="adSug" role="listbox" class="rsug" hidden></div></div>
  <div class="field"><label for="bd">Bedrooms</label><input class="input" id="bd" data-f="bedrooms" inputmode="numeric" value="${esc(F.bedrooms || '')}"></div><div class="field"><label for="ba">Bathrooms</label><input class="input" id="ba" data-f="bathrooms" inputmode="decimal" value="${esc(F.bathrooms || '')}"></div><div class="field"><label for="gu">Max guests</label><input class="input" id="gu" data-f="guests" inputmode="numeric" value="${esc(F.guests || '')}"></div></div>
  <p class="hint">${ic('circ', 'xs')}For a home that isn’t listed yet: the report shows what a home like this could earn, from comparable homes nearby.</p>`
      : `<div class="field"><label for="ln">Listing link</label><input class="input" id="ln" data-f="link" value="${esc(F.link || '')}" placeholder="Airbnb listing link"></div>`}
 <div class="field"><label for="rg">Comp range</label><select class="input" id="rg" data-f="rangeKm" style="max-width:280px">${[['auto', 'Auto'], ['1', '1 km'], ['3', '3 km'], ['5', '5 km'], ['10', '10 km'], ['25', '25 km']].map(([v, l]) => `<option value="${v}" ${String(F.rangeKm || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select><p class="hint">${ic('circ', 'xs')}Auto: 1 km for condos and apartments, 10 km for houses, townhouses and cottages, 3 km when the type isn’t known.</p></div>
 <div class="field"><label>Photos <em>(optional, up to 10)</em></label><div class="phs">${photos.map((p, i) => `<span class="pth" style="background:#ddd url('${p.preview}') center/cover"><button class="iconbtn" data-a="r-rmphoto" data-i="${i}" aria-label="Remove photo" style="width:22px;height:22px;background:#fff;float:right;margin:3px">${ic('x', 'xs')}</button></span>`).join('')}${photos.length < 10 ? `<label class="upl">${ic('img', 'sm')}Add photos<input type="file" accept="image/*" multiple data-k="photos" hidden></label>` : ''}<span class="mut sm">${photos.length}/10</span></div></div>
 ${A ? '' : `<div class="field"><label>Owner’s last 12 months <em>(optional)</em></label>${S.files.actuals ? `<div class="up ok">${ic('file', 'sm')}<span><b>${esc(S.files.actuals.name)}</b><small>The report will use these actuals instead of estimates, and say so on page 2.</small></span><button class="lnk mut" data-a="r-noact">Remove</button></div>` : `<label class="upl">${ic('upload', 'sm')}Upload platform export<input type="file" accept=".csv,text/csv" data-k="actuals" hidden></label>`}</div>`}
 <div class="fg2"><div class="field"><label for="on">Owner name</label><input class="input" id="on" data-f="owner" value="${esc(F.owner || '')}"></div><div class="field"><label for="oe">Owner email</label><input class="input" id="oe" data-f="ownerEmail" value="${esc(F.ownerEmail || '')}"></div></div>
 <div class="gen"><button class="btn primary big" data-a="r-gen" ${S.busy ? 'disabled' : ''}>Generate report</button><span class="mut sm">About 5 minutes. Nothing is sent to the owner.</span></div></section>`;
  }

  /* ---------------- generating ---------------- */
  function gen() {
    const r = S.cur || {};
    const pct = Math.round((S.step / STEPS.length) * 100);
    const pick = r.pick;
    return ahead('Generating report', '', true) + errBox() + `<section class="card frm"><h2>${esc(r.title || 'New report')}</h2><p class="lede">${esc(r.owner || '')}${r.owner ? ' · ' : ''}Revenue Potential Report</p>
 <div class="gbar"><i style="width:${pct}%"></i></div><p class="mut sm">${Math.floor(S.el / 60)}:${String(S.el % 60).padStart(2, '0')} elapsed · usually under 5 minutes</p>
 <ol class="gsteps">${STEPS.map(([, s], i) => `<li class="${i < S.step ? 'ok' : i === S.step && !S.err ? 'now' : ''}"><span class="gi">${i < S.step ? ic('check', 'xs') : i === S.step && !S.err ? '<i class="spin"></i>' : i + 1}</span>${s}${i === 1 && S.step > 1 && pick ? `<small>${pick.kept} comps kept, ${Object.values(pick.excluded || {}).reduce((a, b) => a + b, 0)} excluded</small>` : ''}${i === 4 && S.step >= 4 ? '<small>Rendering not set up yet: page 7 uses the top home’s photo</small>' : ''}</li>`).join('')}</ol>
 ${S.err ? `<div class="gen"><button class="btn primary" data-a="r-retry">Try again</button><button class="btn" data-a="r-list">Back to reports</button>${delBtn()}</div>` : `<div class="gen">${S.stopping ? `<span class="mut sm"><i class="spin"></i> Stopping after this step…</span>` : `<button class="btn" data-a="r-stop">Stop</button>`}${delBtn()}</div><p class="mut sm">Stop ends it after the step that’s running, so no more AirROI or AI calls are made.</p>`}${delAsk()}</section>`;
  }
  /* Delete, with a plain confirmation first (it can't be undone). */
  function delBtn() { return S.delAsk ? '' : `<button class="btn dangerline" data-a="r-del">Delete report</button>`; }
  function delAsk() {
    return S.delAsk ? `<div class="blk" role="alertdialog" aria-label="Delete report" style="margin-top:12px"><span class="bi">${ic('trash', 'sm')}</span><div><b>Delete this report?</b><p>It’s removed with its uploaded photos and files. This can’t be undone.</p><div class="gen" style="margin-top:8px"><button class="btn danger" data-a="r-del-yes">Delete</button><button class="btn" data-a="r-del-no">Cancel</button></div></div></div>` : '';
  }
  function stopped() {
    const r = S.cur;
    return ahead(r.title || 'Report', '', true) + errBox() + `<section class="card frm"><div class="blk"><span class="bi">${ic('circ', 'sm')}</span><div><b>${r.stopped ? 'Generation stopped' : 'Generation didn’t finish'}</b><p>${r.stopped ? 'Nothing more ran after you stopped it.' : 'It stopped part way, so no PDF yet.'} Resume to carry on from where it stopped, or delete it.</p></div></div>
 <div class="gen"><button class="btn primary" data-a="r-resume">Resume</button><button class="btn" data-a="r-list">Back to reports</button>${delBtn()}</div>${delAsk()}</section>`;
  }

  /* ---------------- not enough comps ---------------- */
  function few() {
    const r = S.cur, p = r.pick || {};
    const ex = Object.entries(p.excluded || {});
    const exN = ex.reduce((a, [, n]) => a + n, 0);
    return ahead(r.title || 'Report', '', true) + errBox() + `<section class="card frm"><div class="blk"><span class="bi">${ic('circ', 'sm')}</span><div><b>Not enough comparable listings</b><p>AirROI found ${p.kept || 0} active ${esc(r.beds || '')}-bed listing${p.kept === 1 ? '' : 's'} ${esc(p.radiusLabel || 'nearby')}. A report needs at least 5, so this one can’t be generated yet.</p></div></div>
 <h3 class="h3">What AirROI found</h3><dl class="kv2"><div><dt>Listings ${esc(p.radiusLabel || 'nearby')}</dt><dd>${p.found ?? 0}</dd></div><div><dt>Kept as comps</dt><dd>${p.kept || 0}</dd></div><div><dt>Excluded</dt><dd>${exN}${ex.length ? ': ' + ex.map(([k, n]) => `${esc(k)} (${n})`).join(', ') : ''}</dd></div></dl>
 ${(() => { const next = [1, 3, 5, 10, 25].find(k => k > (p.rangeKm || 0)); const far = p.farthestKm; return `<p class="mut sm" style="margin:10px 0 0">Range used: ${esc(p.rangeKm || '?')} km${p.rangeAuto ? ' (Auto)' : ''}.${p.returned != null ? ` AirROI returned ${p.returned} listing${p.returned === 1 ? '' : 's'}${far != null ? `, the farthest ${far} km away` : ''}.` : ''}${next && far != null && far <= (p.rangeKm || 0) ? ' Everything AirROI returned is already inside this range, so a wider one may not find more.' : ''}</p>${next ? `<div class="gen" style="margin-top:10px"><button class="btn primary" data-a="r-wider" data-v="${next}">Try a wider range (${next} km)</button></div>` : ''}`; })()}
 <div class="gen"><button class="btn${[1, 3, 5, 10, 25].some(k => k > (p.rangeKm || 0)) ? '' : ' primary'}" data-a="r-edit-inputs">Edit inputs</button><button class="btn" data-a="r-list">Back to reports</button>${delBtn()}</div>${delAsk()}<p class="mut sm">Adding a listing link or the owner’s 12 months of data can help. Nothing was sent.</p></section>`;
  }

  /* ---------------- review ---------------- */
  function pageList() {
    const D = S.cur.data;
    return D ? pageNames(D) : [];
  }
  function review() {
    const r = S.cur, D = r.data;
    if (!D && r.oldLayout) return ahead(r.title || 'Report', '', true) + errBox() + `<section class="card frm"><div class="blk"><span class="bi">${ic('circ', 'sm')}</span><div><b>Made with the old layout</b><p>This report was generated before the 10-page redesign. Rebuild it to get the new pages. It reuses the AirROI listings already pulled; seasonality adds up to 2 AirROI calls, and the photo check runs again.</p></div></div><div class="gen"><button class="btn primary" data-a="r-rebuild">Rebuild with the new layout</button><button class="btn" data-a="r-list">Back to reports</button>${delBtn()}</div>${delAsk()}</section>`;
    if (!D) return ahead(r.title || 'Report', '', true) + errBox() + `<section class="card frm"><p>This report hasn’t been generated yet.</p><div class="gen"><button class="btn primary" data-a="r-retry">Generate report</button></div></section>`;
    const P = pages(D, r.text || {});
    const names = pageList();
    const proofOk = !(r.proofMissing || []).length;
    const canExport = proofOk && (r.status === 'ready' || r.status === 'sent');
    const acts = `${S.delAsk ? '' : `<button class="btn dangerline" data-a="r-del">Delete</button>`}<button class="btn ${S.edit ? 'on' : ''}" data-a="r-editmode">${ic('pen', 'sm')}${S.edit ? 'Done editing' : 'Edit text'}</button><button class="btn" data-a="r-export" ${canExport && !S.busy ? '' : 'disabled'}>${S.busy === 'export' ? '<i class="spin"></i>' : ic('dl', 'sm')}Export PDF</button>${r.status === 'sent' ? `<span class="tagr g">${ic('check', 'xs')}Sent ${esc(fmtDate(r.sentAt))}</span>` : `<button class="btn primary" data-a="r-sent" ${r.status === 'ready' && proofOk ? '' : 'disabled'}>Mark as sent</button>`}`;
    const pagesNav = `<nav class="pnav" aria-label="Pages">${names.map((n, i) => `<button class="${S.page === i ? 'on' : ''}" data-a="r-page" data-v="${i}"><span class="pn">${i + 1}</span><span class="pt">${n}</span>${n === 'Proof' ? (proofOk ? `<span class="pst g">${ic('check', 'xs')}</span>` : '<span class="pst a">Missing</span>') : ''}</button>`).join('')}</nav>`;
    const name = names[S.page];
    const cv = r.cover || {};
    const SRC = { uploaded: 'First uploaded photo', listing: 'The listing’s Airbnb cover photo (from AirROI)', streetview: 'Google Street View of the address', none: 'No photo: plain dark cover' };
    const mapNote = r.map === 'OK' ? '' : r.map === 'HTTP_403' ? 'The Maps Static API isn’t enabled on the Google key, so page 3 has no map.' : r.map === 'NO_KEY' ? 'GOOGLE_MAPS_API_KEY isn’t set, so page 3 has no map.' : r.map ? `The map couldn’t be made (${r.map}), so page 3 has no map.` : '';
    const svNote = cv.streetview === 'REQUEST_DENIED' ? 'Street View isn’t enabled on the Google key, so it was skipped.' : cv.streetview === 'ZERO_RESULTS' || cv.streetview === 'NOT_FOUND' ? 'Google has no Street View image at this address.' : cv.streetview === 'NO_KEY' ? 'GOOGLE_MAPS_API_KEY isn’t set, so Street View was skipped.' : '';
    const coverBox = name === 'Cover'
      ? `<div class="rbox"><div class="rbh"><b>Cover photo</b><span class="tagr n">${esc(SRC[cv.source] || SRC.none)}</span></div>
         <p class="mut sm" style="margin:6px 0 8px">Order: the listing’s cover photo, the first uploaded photo, Street View of the address, then a plain dark cover.${svNote ? ' ' + svNote : ''}</p>
         <div class="rba" style="justify-content:flex-start">${cv.choice === 'none' ? `<button class="btn" data-a="r-cover" data-v="auto">Use the photo again</button>` : cv.source !== 'none' ? `<button class="btn" data-a="r-cover" data-v="none">Use no photo</button>` : ''}</div></div>`
      : '';
    const extraBox = coverBox ? coverBox : name === 'Your market' && mapNote
      ? `<div class="rbox"><div class="rbh"><b>Map</b><span class="tagr a">Not shown</span></div><p class="mut sm" style="margin:6px 0 0">${esc(mapNote)}${D.season ? '' : ' AirROI has no monthly data for this market, so the seasonality chart is hidden.'}</p></div>`
      : name === 'Your market' && !D.season
      ? `<div class="rbox"><div class="rbh"><b>Seasonality</b><span class="tagr n">Hidden</span></div><p class="mut sm" style="margin:6px 0 0">AirROI has no monthly data for this market, so the chart is hidden and the market stats are widened.</p></div>`
      : name === 'Your home, the MRG version'
      ? `<div class="rbox"><div class="rbh"><b>Rendering</b><span class="tagr n">Rendering not set up yet</span></div><p class="mut sm" style="margin:6px 0 0">Until a rendering tool is chosen, this page shows the top home nearby. Nothing to approve.</p></div>`
      : name === 'Proof'
        ? `<div class="rbox ${proofOk ? 'ok' : ''}"><div class="rbh"><b>Proof screenshots</b>${proofOk ? `<span class="tagr g">${ic('check', 'xs')}Added</span>` : '<span class="tagr a">Missing</span>'}</div>
           <p class="mut sm" style="margin:6px 0 8px">The host’s 2025 and 2026 Airbnb dashboard screenshots. Used on every report. Export stays locked until both are added. The before and after room photos are MRG’s real ones, the same on every report.</p>
           <div class="rba" style="justify-content:flex-start"><label class="btn">${ic('upload', 'sm')}${(r.proofMissing || []).includes('2025 dashboard screenshot') ? 'Add 2025' : 'Replace 2025'}<input type="file" accept="image/*" data-k="proof_before" hidden></label><label class="btn">${ic('upload', 'sm')}${(r.proofMissing || []).includes('2026 dashboard screenshot') ? 'Add 2026' : 'Replace 2026'}<input type="file" accept="image/*" data-k="proof_after" hidden></label></div></div>`
        : '';
    const pick = r.pick || {};
    const ex = Object.entries(pick.excluded || {});
    const mapShort = r.map === 'HTTP_403' ? 'Maps Static API not enabled on the key' : r.map === 'NO_KEY' ? 'No Google key' : r.map && r.map !== 'OK' ? `Not shown (${r.map})` : '';
    const subjBasis = D.newListing ? 'Comparable homes nearby (new listing, not live yet)' : D.actuals ? `Owner actuals: ${r.actuals ? `${r.actuals.rows} stays over about ${r.actuals.months} months` : '12 months uploaded'}, used on page 2` : D.hasListing ? 'AirROI estimate for this listing' : 'Comparable estimate (no listing)';
    const checks = [
      [pick.kept >= 5, '5 or more comps'],
      [true, `Listing ${D.hasListing ? 'link' : 'address'} found`],
      [true, 'Disclaimer on every page with numbers'],
      [true, 'No promised dollar figure'],
      [proofOk, proofOk ? 'Proof screenshots added' : 'Proof screenshots missing'],
    ];
    const notes = `<aside class="notes"><div class="nh"><b>Internal notes</b><span class="tagr n">${ic('lock2', 'xs')}MRG only</span></div>
  <h4>AirROI coverage</h4><dl class="kv2"><div><dt>Listings found</dt><dd>${pick.found ?? 0} ${esc(pick.radiusLabel || '')}</dd></div><div><dt>Comps used</dt><dd>${pick.kept ?? 0} (${esc(r.beds || '')}-bed)</dd></div><div><dt>Excluded</dt><dd>${ex.reduce((a, [, n]) => a + n, 0)}${ex.length ? ': ' + ex.map(([k, n]) => `${esc(k)} (${n})`).join(', ') : ''}</dd></div><div><dt>Revenue basis</dt><dd>${esc(subjBasis)}</dd></div>${D.newListing ? `<div><dt>Report type</dt><dd>New listing (address): nothing about current earnings</dd></div>` : `<div><dt>Tier</dt><dd>By numbers: ${TIERS[D.tierNum] || '—'} · By look: ${D.tierLook >= 0 ? TIERS[D.tierLook] : 'no photos to score'}</dd></div>`}<div><dt>MRG target</dt><dd>${esc(D.scen[2].range)} (the top ${D.luxN} comps)</dd></div><div><dt>Features page</dt><dd>${D.features.length} row${D.features.length === 1 ? '' : 's'} backed by data${D.features.length < 4 ? ', so it’s folded into page 4' : ''}${r.proChecked ? '' : ' · photo check incomplete, so no professional photos row'}</dd></div><div><dt>Seasonality</dt><dd>${D.season ? 'AirROI monthly data' : 'Hidden: no AirROI monthly data'}</dd></div><div><dt>Map</dt><dd>${r.map === 'OK' ? 'Google Static Maps' : esc(mapShort || 'Not shown')}</dd></div><div><dt>Comp range</dt><dd>${esc(pick.rangeKm || '?')} km${pick.rangeAuto ? ` (Auto: ${pick.typeClass === 'house' ? 'house' : pick.typeClass === 'condo' ? 'condo or apartment' : 'type unknown'})` : ' (picked)'}</dd></div><div><dt>AirROI calls</dt><dd>${r.airroiCalls}</dd></div><div><dt>Cover</dt><dd>${esc(({ uploaded: 'Uploaded photo', listing: 'Listing photo', streetview: 'Street View', none: 'No photo' })[(r.cover || {}).source] || 'No photo')}${(r.cover || {}).streetview === 'REQUEST_DENIED' ? ' · Street View not enabled on the key' : ''}</dd></div></dl>
  <h4>Checks</h4><ul class="qc">${checks.map(([okk, t]) => `<li class="${okk ? '' : 'w'}">${okk ? ic('check', 'xs') : ic('circ', 'xs')}${esc(t)}</li>`).join('')}</ul>
  <label for="nt" class="h4">Notes</label><textarea class="input" id="nt" data-k="notes" placeholder="Only MRG sees this">${esc(r.notes || '')}</textarea></aside>`;
    const status = r.status === 'sent' ? chip('Sent', 155, .13) : proofOk ? chip('Ready to send', 255, .14) : chip('Ready for review', 65, .14);
    const statusNote = r.status === 'sent' ? `Marked as sent ${esc(fmtDate(r.sentAt))}${r.sentBy ? ` by ${esc(r.sentBy)}` : ''}. Nothing was emailed.` : proofOk ? 'Export the PDF and send it yourself.' : 'The proof screenshots are missing. Export unlocks once both are added.';
    return ahead(`${r.title || 'Report'}${r.owner ? ' · ' + r.owner : ''}`, acts, true) + errBox() + `<div class="rv"><div class="sb"><span>${status}</span><span class="mut sm">${statusNote}</span></div>
${delAsk()} <div class="rgrid">${pagesNav}<div class="pv"><div class="pframe ${S.edit ? 'editing' : ''}"><div class="pscale">${P[S.page] || ''}</div></div>${S.edit ? `<p class="mut sm">${ic('pen', 'xs')}Click any highlighted text to edit it. Changes save as you type.</p>` : ''}${extraBox}</div>${notes}</div></div>`;
  }

  function draw() {
    let c = '';
    if (S.view === 'loading') c = `<p class="mut" style="padding:24px">Loading reports…</p>`;
    else if (S.view === 'list') c = list();
    else if (S.view === 'new') c = form();
    else if (S.view === 'gen') c = gen();
    else if (S.view === 'stopped') c = stopped();
    else if (S.view === 'few') c = few();
    else c = review();
    root.innerHTML = `<div class="content">${c}</div><div class="toast" id="rtoast"></div>`;
    if (S.view === 'review') fit();
  }
  function fit() {
    const f = $('.pframe'); if (!f) return;
    const sc = f.clientWidth / 816;
    f.style.height = (1056 * sc) + 'px';
    const p = $('.pscale'); if (p) { p.style.transform = `scale(${sc})`; p.style.transformOrigin = '0 0'; p.style.width = '816px'; }
    root.querySelectorAll('.pscale [data-edit]').forEach(e => { e.contentEditable = S.edit ? 'true' : 'false'; });
    const sc2 = $('.pscale'); if (sc2) { fillPages(sc2); document.fonts && document.fonts.ready.then(() => { if ($('.pscale') === sc2) fillPages(sc2); }); sc2.querySelectorAll('img').forEach(im => { if (!im.complete) im.addEventListener('load', () => fillPages(sc2), { once: true }); }); }
  }
  const onResize = () => { if (S.view === 'review') fit(); };
  addEventListener('resize', onResize);

  /* ---------------- data ---------------- */
  const summary = rep => ({
    ...rep,
    title: rep.inputs?.resolvedAddress || rep.inputs?.address || rep.inputs?.subjectTitle || rep.inputs?.link || 'Report',
    owner: rep.inputs?.owner || '',
    beds: rep.bedrooms || rep.inputs?.bedrooms || '',
  });
  async function loadList() {
    const d = await host.get({});
    S.reports = d.reports || []; S.usage = d.usage || null;
  }
  async function open(id, view) {
    S.err = ''; S.page = 0; S.edit = false;
    const d = await host.get({ id });
    S.cur = summary(d.report);
    S.delAsk = false;
    S.view = view || (S.cur.status === 'needs_data' ? 'few' : S.cur.stopped ? 'stopped' : (S.cur.data || S.cur.oldLayout) && !S.cur.nextStep ? 'review' : 'stopped');
    draw();
  }
  async function runSteps(from = 0) {
    S.view = 'gen'; S.err = ''; S.step = from; S.el = S.el || 0; draw();
    clearInterval(timer); timer = setInterval(() => { S.el++; const s = root.querySelector('.gbar + p'); if (s && S.view === 'gen') s.textContent = `${Math.floor(S.el / 60)}:${String(S.el % 60).padStart(2, '0')} elapsed · usually under 5 minutes`; }, 1000);
    try {
      for (let i = from; i < STEPS.length; i++) {
        if (S.stopping) { clearInterval(timer); S.stopping = false; await open(S.cur.id, 'stopped'); return; }
        S.step = i; draw();
        const out = await host.post({ op: 'step', id: S.cur.id, step: STEPS[i][0] });
        if (i === 1) { const d = await host.get({ id: S.cur.id }); S.cur = summary(d.report); }
        if (out.status === 'needs_data') { clearInterval(timer); await open(S.cur.id, 'few'); return; }
      }
      clearInterval(timer);
      S.step = STEPS.length;
      await open(S.cur.id, 'review');
      S.page = 0; draw(); toast('Report ready to review');
      loadList().catch(() => {});
    } catch (e) {
      clearInterval(timer);
      if (e && /stopped/i.test(e.message || '')) { S.stopping = false; await open(S.cur.id, 'stopped').catch(fail); return; }
      if (S.deleted) return;
      S.cur.failedStep = S.step; fail(e);
    }
  }
  const STEP_INDEX = Object.fromEntries(STEPS.map(([k], i) => [k, i]));
  const readDataUrl = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file); });
  /* Photos are resized on this device first, so uploads stay small. */
  const shrink = (file, max = 1600) => new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const im = new Image();
    im.onload = () => { const s = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.85)); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That photo couldn’t be read.')); };
    im.src = url;
  });

  /* The approved template, printed by the browser in a hidden frame (US Letter, one report page per sheet). */
  function printReport(html, title) {
    return new Promise((resolve) => {
      const f = document.createElement('iframe');
      f.setAttribute('aria-hidden', 'true');
      f.style.cssText = 'position:fixed;left:-10000px;top:0;width:816px;height:1056px;border:0;visibility:hidden';
      document.body.appendChild(f);
      const done = () => { setTimeout(() => f.remove(), 1000); resolve(); };
      f.onload = async () => {
        const d = f.contentDocument;
        d.title = title;
        const imgs = [...d.querySelectorAll('img')];
        const bgs = [...d.querySelectorAll('[style*="url("]')].map(el => (/url\('([^']+)'\)/.exec(el.getAttribute('style') || '') || [])[1]).filter(Boolean);
        await Promise.all([
          ...imgs.map(i => i.complete ? null : new Promise(r => { i.onload = i.onerror = r; })),
          ...bgs.map(u => new Promise(r => { const im = new Image(); im.onload = im.onerror = r; im.src = u.replace(/%20/g, ' '); })),
          d.fonts ? d.fonts.ready : null,
        ]);
        fillPages(d);
        f.contentWindow.focus();
        f.contentWindow.print();
        done();
      };
      f.srcdoc = html;
    });
  }

  async function generate() {
    const F = S.form, A = S.mode === 'addr';
    S.err = ''; S.busy = true; draw();
    try {
      const made = await host.post({ op: 'create', inputs: { mode: A ? 'addr' : 'link', link: F.link, address: F.address, bedrooms: Number(F.bedrooms), bathrooms: Number(F.bathrooms), guests: Number(F.guests), owner: F.owner, ownerEmail: F.ownerEmail, rangeKm: F.rangeKm && F.rangeKm !== 'auto' ? Number(F.rangeKm) : 'auto', ...(A && F.lat != null ? { lat: F.lat, lng: F.lng, city: F.city } : {}) } });
      for (const p of S.files.photos) await host.post({ op: 'upload', id: made.id, kind: 'photo', name: p.name, data_url: p.data });
      if (S.files.actuals && !A) await host.post({ op: 'upload', id: made.id, kind: 'actuals', name: S.files.actuals.name, data_url: S.files.actuals.data });
      S.busy = false;
      S.cur = { id: made.id, title: A ? F.address : F.link, owner: F.owner || '' };
      S.files = { photos: [], actuals: null }; S.el = 0;
      await runSteps(0);
    } catch (e) { fail(e); }
  }

  /* ---------------- events ---------------- */
  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'r-list') { S.view = 'list'; S.err = ''; draw(); loadList().then(draw).catch(fail); return; }
    if (a === 'r-new') { S.view = 'new'; S.err = ''; S.mode = 'link'; S.form = {}; S.files = { photos: [], actuals: null }; draw(); return; }
    if (a === 'r-mode') { S.mode = b.dataset.v; draw(); return; }
    if (a === 'r-rmphoto') { S.files.photos.splice(+b.dataset.i, 1); draw(); return; }
    if (a === 'r-noact') { S.files.actuals = null; draw(); return; }
    if (a === 'r-gen') { generate(); return; }
    if (a === 'r-open') { open(b.dataset.id).catch(fail); return; }
    if (a === 'r-retry') { runSteps(S.cur.failedStep ?? STEP_INDEX[S.cur.nextStep] ?? 0); return; }
    if (a === 'r-wider') {
      try { await host.post({ op: 'range', id: S.cur.id, range_km: Number(b.dataset.v) }); S.el = 0; S.cur.pick = null; runSteps(1); }
      catch (err) { fail(err); }
      return;
    }
    if (a === 'r-rebuild') {
      try { await host.post({ op: 'rebuild', id: S.cur.id }); S.el = 0; S.cur.pick = null; runSteps(1); }
      catch (err) { fail(err); }
      return;
    }
    if (a === 'r-stop') { S.stopping = true; draw(); host.post({ op: 'stop', id: S.cur.id }).catch(fail); return; }
    if (a === 'r-resume') {
      try { await host.post({ op: 'resume', id: S.cur.id }); S.el = 0; runSteps(STEP_INDEX[S.cur.nextStep] ?? 0); } catch (err) { fail(err); }
      return;
    }
    if (a === 'r-del') { S.delAsk = true; draw(); return; }
    if (a === 'r-del-no') { S.delAsk = false; draw(); return; }
    if (a === 'r-del-yes') {
      try {
        S.deleted = true; S.stopping = true; clearInterval(timer);
        await host.post({ op: 'delete', id: S.cur.id });
        S.delAsk = false; S.cur = null; S.view = 'list'; S.stopping = false; S.deleted = false;
        await loadList(); draw(); toast('Report deleted');
      } catch (err) { S.deleted = false; fail(err); }
      return;
    }
    if (a === 'r-pick') {
      const box = root.querySelector('#adSug'); if (box) box.hidden = true;
      const inp = root.querySelector('#ad'); if (inp) inp.setAttribute('aria-expanded', 'false');
      S.form.address = b.dataset.d; S.form.lat = undefined; S.form.lng = undefined; S.form.city = undefined;
      if (inp) inp.value = b.dataset.d;
      try {
        const d = await host.placeDetails(b.dataset.id);
        const pl = (d && d.place) || {};
        if (pl.formatted_address) { S.form.address = pl.formatted_address; if (inp) inp.value = pl.formatted_address; }
        if (typeof pl.latitude === 'number' && typeof pl.longitude === 'number') { S.form.lat = pl.latitude; S.form.lng = pl.longitude; S.form.city = pl.city || ''; }
      } catch { /* the server geocodes the typed address instead */ }
      return;
    }
    if (a === 'r-edit-inputs') { const I = S.cur.inputs || {}; S.mode = I.mode === 'addr' ? 'addr' : 'link'; S.form = { ...I }; S.files = { photos: [], actuals: null }; S.view = 'new'; S.err = ''; draw(); return; }
    if (a === 'r-page') { S.page = +b.dataset.v; draw(); return; }
    if (a === 'r-editmode') { S.edit = !S.edit; draw(); return; }
    if (a === 'r-export') {
      S.busy = 'export'; S.err = ''; draw();
      try {
        const out = await host.post({ op: 'export', id: S.cur.id });
        await printReport(documentHtml(S.cur.data, S.cur.text || {}), out.filename);
        S.busy = false; draw(); toast('Choose “Save as PDF” to download it · not sent');
      } catch (err) { fail(err); }
      return;
    }
    if (a === 'r-cover') {
      try { await host.post({ op: 'cover', id: S.cur.id, choice: b.dataset.v }); await open(S.cur.id, 'review'); S.page = 0; draw(); toast(b.dataset.v === 'none' ? 'Cover set to no photo' : 'Cover photo back'); }
      catch (err) { fail(err); }
      return;
    }
    if (a === 'r-sent') {
      try { const out = await host.post({ op: 'mark_sent', id: S.cur.id }); S.cur.status = 'sent'; S.cur.sentAt = out.sentAt; draw(); toast(`Marked as sent ${fmtDate(out.sentAt)}. Nothing was emailed.`); loadList().catch(() => {}); }
      catch (err) { fail(err); }
      return;
    }
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset && t.dataset.f) {
      S.form[t.dataset.f] = t.value;
      if (t.dataset.f === 'address') {
        /* A typed change drops a location picked earlier; suggestions follow the typing. */
        S.form.lat = undefined; S.form.lng = undefined; S.form.city = undefined;
        clearTimeout(sugT);
        const q = t.value.trim();
        const box = root.querySelector('#adSug');
        if (q.length < 3 || !host.places) { if (box) box.hidden = true; t.setAttribute('aria-expanded', 'false'); return; }
        sugT = setTimeout(async () => {
          let list = [];
          try { list = await host.places(q); } catch { list = []; }
          if (!box || root.querySelector('#ad')?.value.trim() !== q) return;
          box.innerHTML = list.slice(0, 6).map(p => `<button type="button" role="option" data-a="r-pick" data-id="${esc(p.place_id)}" data-d="${esc(p.description)}">${ic('pin', 'xs')}${esc(p.description)}</button>`).join('');
          box.hidden = !list.length; t.setAttribute('aria-expanded', String(!!list.length));
        }, 250);
      }
      return;
    }
    if (t.dataset && t.dataset.k === 'q') { S.q = t.value; const pos = t.selectionStart; draw(); const n = root.querySelector('[data-k="q"]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } return; }
    if (t.dataset && t.dataset.k === 'notes') { S.cur.notes = t.value; clearTimeout(saveT); saveT = setTimeout(() => host.post({ op: 'save', id: S.cur.id, notes: S.cur.notes }).catch(fail), 700); return; }
    const ed = t.closest && t.closest('.pscale [data-edit]');
    if (ed) {
      S.cur.text = S.cur.text || {};
      S.cur.text[ed.dataset.k] = ed.textContent;
      const key = ed.dataset.k, val = ed.textContent;
      clearTimeout(saveT); saveT = setTimeout(() => host.post({ op: 'save', id: S.cur.id, text: { [key]: val } }).catch(fail), 700);
    }
  });
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape') { const box = root.querySelector('#adSug'); if (box && !box.hidden) { box.hidden = true; root.querySelector('#ad')?.setAttribute('aria-expanded', 'false'); } }
  });
  root.addEventListener('change', async e => {
    const t = e.target;
    if (t.dataset && t.dataset.k === 'fStatus') { S.fStatus = t.value; draw(); return; }
    if (t.dataset && t.dataset.k === 'photos') {
      try { for (const f of [...t.files].slice(0, 10 - S.files.photos.length)) { const data = await shrink(f); S.files.photos.push({ name: f.name, data, preview: data }); } draw(); } catch (err) { fail(err); }
      return;
    }
    if (t.dataset && t.dataset.k === 'actuals') {
      const f = t.files[0]; if (!f) return;
      if (f.size > 3_500_000) { fail(new Error('That file is over 3.5 MB.')); return; }
      S.files.actuals = { name: f.name, data: await readDataUrl(f) }; draw(); return;
    }
    if (t.dataset && (t.dataset.k === 'proof_before' || t.dataset.k === 'proof_after')) {
      const f = t.files[0]; if (!f) return;
      try {
        S.err = ''; const data = await shrink(f, 2000);
        await host.post({ op: 'upload_proof', id: S.cur.id, kind: t.dataset.k, name: f.name, data_url: data });
        await open(S.cur.id, 'review'); S.page = pageList().indexOf('Proof'); draw(); toast('Screenshot added');
      } catch (err) { fail(err); }
    }
  });

  loadList().then(() => { S.view = 'list'; draw(); }).catch(e => { S.view = 'list'; fail(e); });
  draw();
  return { destroy() { removeEventListener('resize', onResize); clearInterval(timer); clearTimeout(saveT); } };
}
