/** Owner report styles, from the approved Claude Design file mrg-owner-report.html (.rep scope). */
export const REPORT_CSS = `.rep{--ink:#18181b;--ink2:#3f3f46;--mut:#64748b;--line:#e6e6e3;--soft:#f2f2ef;--gold:#c4a35a;--g:#166534;--gt:#f0fdf4;--a:#92400e;--at:#fffbeb;font-family:'Plus Jakarta Sans',system-ui,sans-serif;color:var(--ink2);font-size:12px;line-height:1.5;-webkit-font-smoothing:antialiased}
.rep *{box-sizing:border-box}
.rep svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.pg{width:816px;height:1056px;background:#fff;padding:44px 56px 30px;display:flex;flex-direction:column;position:relative;overflow:hidden}
.rh{display:flex;justify-content:space-between;align-items:center;padding-bottom:14px;border-bottom:1px solid var(--line)}
.rl{display:flex;align-items:center;gap:10px}.rl img{width:30px;height:30px}.rl b{display:block;font-size:12.5px;color:var(--ink)}.rl span{font-size:11px;color:var(--mut)}
.rr{text-align:right}.rr b{display:block;font-size:12.5px;color:var(--ink)}.rr span{font-size:11px;color:var(--mut)}
.pt{margin:20px 0 4px;font-size:24px;font-weight:700;letter-spacing:-.4px;color:var(--ink)}
.pb{flex:1;min-height:0;display:flex;flex-direction:column}
.lede{margin:2px 0 16px;color:var(--mut);font-size:12.5px}
.cover{margin:22px 0 18px}.ey{margin:0;font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--gold)}
.cover h1{margin:4px 0 2px;font-size:30px;letter-spacing:-.6px;color:var(--ink)}.cv{margin:0;font-size:13px;color:var(--ink2)}.cv.sm{font-size:11.5px;color:var(--mut);margin-top:2px}
.hero{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;padding:20px 22px;border-radius:16px;background:var(--soft)}
.hero .lab{font-size:11.5px;font-weight:600;color:var(--ink2)}.big{font-size:44px;font-weight:700;letter-spacing:-1.2px;color:var(--ink);line-height:1.1;margin:2px 0}
.tie{font-size:10.5px;color:var(--mut)}
.dcs{display:flex;flex-direction:column;gap:6px;align-items:flex-end}
.dc{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:99px;background:#fff;font-size:11.5px;font-weight:600;color:var(--ink2);box-shadow:inset 0 0 0 1px var(--line)}
.dc em{font-style:normal;font-weight:500;color:var(--mut)}.dc.u svg{color:var(--g)}.dc.d svg{color:var(--mut)}
.kp{display:grid;grid-template-columns:repeat(5,1fr);margin:16px 0;border:1px solid var(--line);border-radius:14px}
.kp div{padding:12px 14px;border-left:1px solid var(--line)}.kp div:first-child{border-left:0}.kp b{display:block;font-size:18px;color:var(--ink);letter-spacing:-.3px}.kp span{font-size:10.5px;color:var(--mut)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.blk{border:1px solid var(--line);border-radius:14px;padding:14px 16px}.blk h3,.owe h3{margin:0 0 10px;font-size:12.5px;color:var(--ink)}
.bars{display:flex;align-items:flex-end;gap:5px;height:118px}.bc{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end}
.bc i{display:block;width:100%;border-radius:3px 3px 0 0;background:#d4d4d8}.bc i.cur{background:var(--ink)}.bc span{font-size:9px;color:var(--mut)}
.owe{border-radius:14px;padding:14px 16px;background:var(--soft)}.owe.ok{background:var(--gt);box-shadow:inset 0 0 0 1px #bbf7d0}.owe.bal{background:var(--at);box-shadow:inset 0 0 0 1px #fde68a}
.oh{margin:0;font-size:16px;font-weight:700;color:var(--ink);line-height:1.3}.ol{margin:6px 0 0;font-weight:600;color:var(--ink)}.os{margin:8px 0 0;font-size:11.5px;color:var(--ink2)}
.gb{margin-top:14px}.gbh{display:flex;justify-content:space-between;align-items:baseline}.gbh span{font-weight:700;color:var(--ink)}
.gbar{height:8px;border-radius:99px;background:var(--soft);overflow:hidden;margin:4px 0 10px}.gbar i{display:block;height:100%;background:var(--ink);border-radius:99px}
.gl{display:grid;grid-template-columns:1fr 1fr;gap:10px}.gl span{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;background:var(--soft);font-size:11px}.gl b{color:var(--ink)}
.note{margin:12px 0 0;font-size:11.5px;color:var(--ink2);padding:10px 12px;border-radius:10px;background:var(--soft)}
.money{border:1px solid var(--line);border-radius:14px;overflow:hidden}
.mr{display:flex;justify-content:space-between;gap:16px;padding:10px 16px;border-top:1px solid var(--line);font-size:12.5px;color:var(--ink)}.mr:first-child{border-top:0}
.mr small{display:block;font-size:10.5px;color:var(--mut)}.mr b{white-space:nowrap;font-variant-numeric:tabular-nums}
.mr.lead b{font-size:14px}.mr.sub{background:#fafafa;font-weight:600}.mr.info{color:var(--mut)}.mr.info b{color:var(--mut);font-weight:500}
.mr.tot{border-top:1.5px solid var(--ink);font-size:15px;font-weight:700;background:var(--soft)}
.h3{margin:18px 0 8px;font-size:12.5px;color:var(--ink)}.h4{margin:12px 0 6px;font-size:12px;color:var(--ink)}
.bp{display:grid;grid-template-columns:1fr 1fr;gap:10px}.bp div{border:1px solid var(--line);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:2px;font-size:11.5px}.bp b{color:var(--ink)}.bp strong{color:var(--ink)}
.how{margin:14px 0 0;font-size:11.5px;color:var(--ink2)}.how b{color:var(--ink)}
table.st,table.qc{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:11px}
.st th,.qc th{text-align:left;font-size:10px;font-weight:700;color:var(--mut);padding:7px 6px;border-bottom:1px solid var(--line);white-space:nowrap}
.st td,.qc td{padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top;color:var(--ink)}
.st td small{display:block;color:var(--mut);font-size:10px}.st .n,.qc .n{text-align:right}.st .cd{font-size:10.5px;letter-spacing:.02em}
.st tr.ph td{background:var(--soft);font-weight:700;font-size:11px}.st tr.flg td{background:#fffbeb}.mz{font-weight:700}
.st tfoot td{font-weight:700;border-top:1.5px solid var(--ink);border-bottom:0}.none{color:var(--mut)}
.cards{display:none}
.bl{margin:0;padding:0;list-style:none}.bl li{padding:8px 12px;border-radius:10px;background:var(--soft);margin-bottom:6px;font-size:11.5px}.bl b{display:block;color:var(--ink)}
.emp{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:4px;padding:56px 20px;border:1px dashed #d4d4d8;border-radius:16px;margin-top:8px}.emp b{font-size:16px;color:var(--ink)}.emp span{color:var(--mut);max-width:420px}
.exl{border:1px solid var(--line);border-radius:14px}.exr{display:flex;align-items:center;gap:14px;padding:12px 16px;border-top:1px solid var(--line)}.exr:first-child{border-top:0}
.rcp{width:52px;height:64px;border-radius:6px;border:1px solid var(--line);background:#fafafa;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:var(--mut);font-size:8.5px;flex:none}.rcp svg{width:18px;height:18px}
.ext{flex:1}.ext b{display:block;color:var(--ink);font-size:12.5px}.ext span{color:var(--mut);font-size:11px}.exr .n{color:var(--ink)}
.extot{display:flex;justify-content:space-between;margin-top:12px;padding:12px 16px;border-radius:12px;background:var(--soft);font-size:14px;color:var(--ink)}.extot b{font-size:15px}
.rsum{display:flex;gap:14px;margin-bottom:14px}.rsum>div{flex:1;border-radius:14px;padding:14px 16px;background:var(--soft);display:flex;align-items:center;gap:10px;flex-wrap:wrap}.rsum b{font-size:28px;color:var(--ink);letter-spacing:-.5px}.rsum span{font-size:11px;color:var(--mut);flex-basis:100%}
.rsum .pv{background:#fff;box-shadow:inset 0 0 0 1px var(--line)}.rsum .pv b{font-size:22px}
.stars{display:inline-flex;gap:1px}.stars i{color:#d4d4d8;display:inline-flex}.stars i.on{color:var(--gold)}.stars i.on svg{fill:currentColor}
.rvs{display:flex;flex-direction:column;gap:8px}.rv{border:1px solid var(--line);border-radius:12px;padding:10px 14px}.rv p{margin:4px 0;font-size:11.5px;color:var(--ink)}.rv>span:last-child{font-size:10.5px;color:var(--mut)}
.own{margin:10px 0;font-size:10.5px;color:var(--mut)}
.lv{margin:0;padding-left:16px}.lv li{margin-bottom:6px;color:var(--ink)}.lv small{display:block;color:var(--mut);font-size:10px}
.fx{display:flex;flex-direction:column;gap:8px}.fxr{display:grid;grid-template-columns:1fr auto;gap:2px 8px;padding-bottom:8px;border-bottom:1px solid var(--line)}.fxr:last-child{border-bottom:0}
.fxr b{color:var(--ink);font-size:11.5px}.fxr small{grid-column:1;color:var(--mut);font-size:10px}.fxr .fix{grid-column:1;font-size:11px}.fxr .chip{grid-column:2;grid-row:1}
.chip{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:99px;font-size:10px;font-weight:700;white-space:nowrap}.chip.g{background:var(--gt);color:var(--g)}.chip.a{background:var(--at);color:var(--a)}.chip.n{background:var(--soft);color:var(--ink2)}
.cmp{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:14px}
.cr{display:grid;grid-template-columns:200px 1fr;gap:16px;padding:14px 16px;border-top:1px solid var(--line);align-items:center}.cr:first-child{border-top:0}
.cl b{display:block;color:var(--ink);font-size:12.5px}
.mk{display:inline-flex;align-items:center;gap:4px;margin-top:4px;font-size:10.5px;font-weight:600;color:var(--mut)}.mk.up{color:var(--g)}.mk svg{width:12px;height:12px}
.cb>div{display:grid;grid-template-columns:60px 1fr 64px;gap:8px;align-items:center;font-size:11px;margin:3px 0}.cb i{display:block;height:10px;border-radius:99px;background:var(--ink)}.cb .ar i{background:#d4d4d8}.cb b{text-align:right;color:var(--ink);font-variant-numeric:tabular-nums}.cb span{color:var(--mut)}
.why{margin-top:14px;padding:14px 16px;border-radius:14px;background:var(--soft)}.why b{color:var(--ink);font-size:12.5px}.why p{margin:4px 0 0}
.srcn{margin-top:auto;padding-top:12px;font-size:10.5px;color:var(--mut)}
.qch{display:flex;gap:16px;height:84px;align-items:flex-end}.qg{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%}.qb{flex:1;width:100%;display:flex;align-items:flex-end;gap:4px}
.qb i{flex:1;border-radius:3px 3px 0 0;position:relative}.qb i.u{background:var(--ink)}.qb i.a{background:#d4d4d8}.qb em{position:absolute;top:-15px;left:50%;transform:translateX(-50%);font-style:normal;font-size:9px;font-weight:700;color:var(--ink);white-space:nowrap}.qg>span{font-size:10px;color:var(--mut)}
.leg{display:flex;gap:12px;margin-top:6px;font-size:10px;color:var(--mut)}.leg span{display:inline-flex;align-items:center;gap:4px}.leg i{width:10px;height:10px;border-radius:2px}.leg i.u{background:var(--ink)}.leg i.a{background:#d4d4d8}
.qc tr.you td{background:#faf6ea;font-weight:600}.ph2{width:34px;height:26px;border-radius:5px;background:linear-gradient(135deg,#e7e5df,#d6d3cb);display:grid;place-items:center;color:#8a8780}
.rec{border:1px solid var(--line);border-radius:12px}.rcr{display:grid;grid-template-columns:1fr auto auto;gap:12px;align-items:center;padding:9px 14px;border-top:1px solid var(--line)}.rcr:first-child{border-top:0}.rcr b{color:var(--ink)}.rcr span{font-size:11px;color:var(--ink2)}
.rf{padding-top:10px;border-top:1px solid var(--line);margin-top:12px}.src{margin:0 0 4px;font-size:10px;color:var(--mut)}.fl{display:flex;justify-content:space-between;font-size:10.5px;color:var(--ink2)}
/* phone */
.rep.ph{font-size:13px}
.rep.ph .pg{width:auto;height:auto;padding:20px 16px 18px;border-bottom:8px solid var(--soft)}
.rep.ph .pg:not(:first-child) .rh{display:none}
.rep.ph .pt{font-size:21px;margin-top:0}
.rep.ph .hero{flex-direction:column;align-items:flex-start}.rep.ph .dcs{align-items:flex-start}.rep.ph .big{font-size:38px}
.rep.ph .kp{grid-template-columns:1fr 1fr}.rep.ph .kp div{border-left:0;border-top:1px solid var(--line)}.rep.ph .kp div:nth-child(-n+2){border-top:0}.rep.ph .kp div:nth-child(even){border-left:1px solid var(--line)}
.rep.ph .two,.rep.ph .gl,.rep.ph .bp{grid-template-columns:1fr}
.rep.ph table.st{display:none}.rep.ph .cards{display:flex;flex-direction:column;gap:8px}
.scard{border:1px solid var(--line);border-radius:12px;padding:10px 12px}.scard.flg{background:#fffbeb;border-color:#fde68a}.sct{display:flex;justify-content:space-between}.sct b{color:var(--ink)}.scard small{color:var(--mut)}
.scard dl,.stot dl{display:grid;grid-template-columns:1fr auto;gap:3px 10px;margin:8px 0 0;font-variant-numeric:tabular-nums}.scard dt,.stot dt{color:var(--mut)}.scard dd,.stot dd{margin:0;text-align:right;color:var(--ink);font-weight:600}
.stot{border:1.5px solid var(--ink);border-radius:12px;padding:10px 12px}.stot>span{font-weight:700;color:var(--ink)}
.rep.ph .cr{grid-template-columns:1fr;gap:8px}.rep.ph .rsum{flex-direction:column}.rep.ph table.qc{display:block;overflow-x:auto}
.rep.ph .rcr{grid-template-columns:1fr}.rep.ph .fl{flex-direction:column;gap:2px}

.toc{margin-top:auto;padding-top:14px}.toc h3{margin:0 0 6px;font-size:12px;color:var(--ink)}.toc ol{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr;column-gap:24px}.toc li{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line);font-size:11.5px;color:var(--ink2)}.toc b{color:var(--ink)}
.rep.ph .toc ol{grid-template-columns:1fr}
.cmp.sm .cr{padding:9px 16px}
`;
