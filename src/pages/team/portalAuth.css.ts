export const PORTAL_AUTH_CSS = `*{box-sizing:border-box;min-width:0}
.root{display:block;font:16px/1.5 Inter,system-ui,-apple-system,sans-serif;color:#18181b;background:#f2f2ef;-webkit-font-smoothing:antialiased}
.i{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.pg{min-height:100vh;display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:24px;padding:24px}
.art{position:relative;border-radius:28px;background:#faf9f6;border:1px solid #e4e2dc;display:flex;align-items:center;justify-content:center;overflow:hidden;min-height:calc(100vh - 48px)}
.aw{width:min(78%,560px)}.aw svg{display:block;width:100%;height:auto}
.cap{position:absolute;left:36px;bottom:32px;margin:0;max-width:22ch;font-size:24px;line-height:1.25;font-weight:600;letter-spacing:-.3px;color:#18181b}
.side{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px 0}
.card{width:100%;max-width:440px;background:#fff;border:1px solid #e4e2dc;border-radius:24px;padding:32px 32px 28px;box-shadow:0 1px 2px rgb(0 0 0/.04),0 12px 32px rgb(0 0 0/.05)}
.brand{display:flex;align-items:center;gap:10px;margin-bottom:28px}.brand b{font-size:15px;letter-spacing:-.1px}
.card h1{margin:0 0 6px;font-size:30px;line-height:1.15;letter-spacing:-.6px;font-weight:700}.card h1:focus{outline:none}
.ctx{margin:0 0 22px;color:#52525b;font-size:15.5px}.ctx.sm{font-size:14px;margin-top:-12px}
.stp{list-style:none;margin:0 0 22px;padding:0;display:flex;gap:18px}.stp li{display:flex;align-items:center;gap:7px;font-size:12.5px;color:#71717a;font-weight:500}
.stp i{width:9px;height:9px;border-radius:50%;background:#d4d4d0}.stp li.ok i{background:#18181b}.stp li.on i{background:#c4a35a;box-shadow:0 0 0 4px rgb(196 163 90/.22)}.stp li.on{color:#18181b;font-weight:700}
.f{margin-bottom:16px}.f label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}
.ib{position:relative;display:flex;align-items:center}
.ib input{width:100%;height:48px;border:1.5px solid #d4d4d0;border-radius:12px;padding:0 14px;font:16px Inter,system-ui,sans-serif;color:#18181b;background:#fff;transition:border-color .15s,box-shadow .15s}
.ib input:hover{border-color:#a1a1aa}.ib input:focus{outline:none;border-color:#18181b;box-shadow:0 0 0 4px rgb(24 24 27/.1)}
.ib input[readonly]{background:#f2f2ef;border-color:#e4e2dc;color:#3f3f46;padding-left:40px}.ib .lk{position:absolute;left:14px;color:#71717a}
.ib .eye{position:absolute;right:4px;height:40px;min-width:64px;padding:0 10px;border:0;border-radius:9px;background:none;display:inline-flex;align-items:center;gap:6px;font:600 13px Inter,sans-serif;color:#3f3f46;cursor:pointer}
.ib .eye:hover{background:#f2f2ef}.ib input[type=password],.ib input#p1,.ib input#p2,.ib input#sp{padding-right:84px}
.f.bad input{border-color:#b42318}.f.bad input:focus{box-shadow:0 0 0 4px rgb(180 35 24/.12)}
.fe{display:flex;gap:6px;align-items:flex-start;margin:6px 0 0;font-size:13.5px;color:#b42318}.fe .i{width:16px;height:16px;margin-top:2px}
.fh{margin:6px 0 0;font-size:13px;color:#71717a}
.rules{list-style:none;margin:2px 0 20px;padding:12px 14px;border-radius:12px;background:#f7f6f2;display:grid;gap:6px}.rules li{display:flex;align-items:center;gap:8px;font-size:14px;color:#52525b}
.rules li .i{width:18px;height:18px;color:#a1a1aa}.rules li.ok{color:#18181b}.rules li.ok .i{color:#fff;background:#15803d;border-radius:50%;padding:3px;stroke-width:3}
.btn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:48px;border:0;border-radius:12px;background:#18181b;color:#fff;font:600 15.5px Inter,sans-serif;cursor:pointer;text-decoration:none;transition:background .15s}
.btn:hover{background:#2e2e33}.btn[disabled]{cursor:progress;background:#3f3f46}.btn.sec{background:#fff;color:#18181b;border:1.5px solid #d4d4d0}
:host{display:block}
:focus-visible{outline:3px solid #c4a35a;outline-offset:2px}.ib input:focus-visible{outline:none}
.spin{width:18px;height:18px;border-radius:50%;border:2.5px solid rgb(255 255 255/.35);border-top-color:#fff;animation:sp .8s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}
.alt{margin:16px 0 0;text-align:center;font-size:14.5px;color:#52525b}.alt.sm{font-size:13.5px}
.ln{border:0;background:none;padding:0 4px;min-height:44px;font:600 14.5px Inter,sans-serif;color:#18181b;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.done{text-align:center;padding:12px 0 8px}.done .ctx{margin-bottom:8px}
.dk{width:64px;height:64px;border-radius:50%;background:#15803d;color:#fff;display:inline-grid;place-items:center;margin-bottom:16px;animation:pop .45s cubic-bezier(.2,1.4,.4,1)}.dk .i{width:30px;height:30px;stroke-width:3}
.dk.soft{background:#f2f2ef;color:#18181b;animation:none;width:56px;height:56px}.dk.soft .i{width:24px;height:24px;stroke-width:2}
@keyframes pop{from{transform:scale(.4);opacity:0}}
.foot{margin:16px 0 0;font-size:13px;color:#71717a;text-align:center}
.mpage_unused{min-height:100vh;padding:32px 16px;background:#f2f2ef}.mail{max-width:600px;margin:0 auto;background:#fff;border:1px solid #e4e2dc;border-radius:16px;overflow:hidden}
.mh{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:12px 18px;border-bottom:1px solid #e4e2dc;font-size:13px;color:#71717a}.mh b{color:#18181b}
.mb{padding:28px 28px 24px}.mb h1{font-size:24px;letter-spacing:-.4px;margin:16px 0 8px}.mb p{color:#3f3f46}.mb .btn{width:auto;display:inline-flex;padding:0 24px;margin:8px 0 14px}.mb .sm{font-size:13px;color:#71717a}
@media(max-width:1240px){.cap{font-size:21px}}
@media(max-width:900px){.pg{grid-template-columns:1fr 1fr;gap:16px;padding:16px}.card{padding:26px 22px}.cap{left:22px;bottom:22px;font-size:18px}}
@media(max-width:768px){.pg{display:block;padding:0}.art{min-height:0;height:180px;border-radius:0;border:0;border-bottom:1px solid #e4e2dc}.aw{width:auto;height:180px}.aw svg{height:200px;width:auto;margin-top:-6px}.cap{display:none}
 .side{padding:0;display:block}.card{max-width:none;border:0;border-radius:0;box-shadow:none;padding:24px 20px 28px}.brand{margin-bottom:22px}.card h1{font-size:27px}.foot{padding:0 20px 24px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;
