import { useEffect, useRef, useState } from "react";
import { pmGet, pmPost } from "../clients/api";
import { REPORTS_CSS } from "./reportsDesign";
import { R1_CSS, R1_EXTRA_CSS } from "../../../shared/reports/report1Pages";
import { mountReports } from "./engine";

/**
 * Reports tab (Report 1, Revenue Potential Report), built from mrg-reports-tab.html. Runs in its own shadow root so the
 * design's class names can't touch the rest of the admin. Partners only: the server checks the admin session.
 */
const FONT = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap";

/* The design's page-level rules, scoped to this shadow root. */
const SCOPED_CSS =
  REPORTS_CSS.replace(/:root\{/g, ":host{").replace(/html,body\{/g, ".rpt{").replace(/(^|\n)body\{[^}]*\}/g, "$1") +
  R1_CSS.replace(/(^|\})html,body\{[^}]*\}/g, "$1") +
  R1_EXTRA_CSS +
  `:host{display:block;height:100%}.rpt{height:100%;overflow-y:auto;background:var(--bg)}.pscale{transform-origin:0 0}` +
  /* Address suggestions under the Address field. */
  `.rsug{position:absolute;left:0;right:0;top:100%;z-index:5;margin-top:4px;background:var(--bg);border:1px solid var(--line);border-radius:var(--r-ctl);box-shadow:0 10px 30px rgb(0 0 0 / .1);overflow:hidden}` +
  `.rsug button{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:8px 12px;border:0;background:none;text-align:left;font-size:var(--t-sm);color:var(--ink)}` +
  `.rsug button:hover,.rsug button:focus{background:var(--hover);outline:0}.rsug svg{color:var(--muted);flex:none}`;

export default function ReportsApp() {
  const holder = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!document.querySelector(`link[href="${FONT}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = FONT;
      document.head.appendChild(link);
    }
    if (!holder.current) return;
    const shadow = holder.current.shadowRoot ?? holder.current.attachShadow({ mode: "open" });
    shadow.innerHTML = "";
    const style = document.createElement("style");
    style.textContent = SCOPED_CSS;
    const root = document.createElement("div");
    root.className = "rpt";
    shadow.append(style, root);
    const mounted = mountReports(root, {
      get: (q: Record<string, string>) => pmGet<Record<string, unknown>>("reports", q),
      post: (body: Record<string, unknown>) => pmPost<Record<string, unknown>>("reports", body),
      /* Address suggestions: the same Google Places lookup the rest of the admin uses. */
      places: async (input: string) => {
        const r = await pmPost<{ predictions?: { description: string; place_id: string }[] }>("places", { action: "autocomplete", input });
        return r.predictions ?? [];
      },
      placeDetails: (placeId: string) => pmPost<Record<string, unknown>>("places", { action: "details", placeId }),
      onError: (e: unknown) => setError(e instanceof Error ? e.message : "That did not work."),
    });
    return () => mounted.destroy();
  }, []);
  return (
    <div style={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column", background: "#fff" }}>
      {error ? (
        <div role="alert" style={{ padding: "12px 20px", background: "#fdf3e3", color: "#7a4b00", fontFamily: "Inter, system-ui, sans-serif", fontSize: 14 }}>
          {error}
        </div>
      ) : null}
      <div ref={holder} style={{ flex: 1, minHeight: 0, height: "100%" }} />
    </div>
  );
}
