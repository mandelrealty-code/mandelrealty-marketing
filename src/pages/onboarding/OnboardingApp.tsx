import { useEffect, useRef, useState } from "react";
import type { AdminProductMode } from "../clients/mode";
import { pmGet, pmPost } from "../clients/api";
import { mountOnboarding, ONBOARDING_CSS } from "./engine";
import { createStagePanels } from "./stagePanels";
import UNIT_CSS from "./unitPage.css?inline";
import PROC_CSS from "./procurement.css?inline";

/* The old unit page's sections now sit inside the stage tabs: no overlay, no own scroll, the page's background. */
const PANEL_CSS = `
.urv.urv-embed{position:static;inset:auto;z-index:auto;overflow:visible;background:transparent;font-size:var(--t-base)}
.urv.urv-embed .msg{padding:14px 0;color:var(--muted);font-size:var(--t-sm)}
.urv.urv-embed .msg.err{color:var(--redink)}
.urv.urv-embed table{min-width:0}
[data-panel]{margin-top:10px}
`;

/**
 * Onboarding, built from the design file as it was drawn (markup, colours and phone layout), with the units, tasks and
 * schedule read from and written to the app. The design runs inside its own shadow root, so its colours and class names
 * cannot touch the rest of the admin.
 */

type Data = Record<string, unknown>;

const FONT = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap";

/** What the CRM asked Onboarding to open: a unit, or the start-onboarding form for a lead. Set once, read once. */
export const ONBOARDING_OPEN_KEY = "onb-open";
export function askOnboardingToOpen(target: { unit?: string; startLead?: string }): void {
  try {
    window.sessionStorage.setItem(ONBOARDING_OPEN_KEY, JSON.stringify(target));
  } catch {
    /* The unit is one click away in the pipeline. */
  }
}
function takeOpenRequest(): { unit?: string; startLead?: string } | null {
  try {
    const raw = window.sessionStorage.getItem(ONBOARDING_OPEN_KEY);
    window.sessionStorage.removeItem(ONBOARDING_OPEN_KEY);
    return raw ? (JSON.parse(raw) as { unit?: string; startLead?: string }) : null;
  } catch {
    return null;
  }
}

/** The onboarding server call. Unlike pmPost it keeps the error body, so "already in onboarding" can carry the unit to open. */
async function onboardingAct(op: string, payload: Record<string, unknown>): Promise<Data> {
  const res = await fetch("/api/admin/pm?resource=onboarding", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...payload }),
  });
  const data = (await res.json().catch(() => ({}))) as Data & { error?: string };
  if (!res.ok) throw Object.assign(new Error(String(data.error || "Request failed.")), data);
  return data;
}

export default function OnboardingApp({
  onModeChange,
  onOpenLead,
  onNewLead,
  embedded = false,
}: {
  onModeChange: (mode: AdminProductMode, patch?: Partial<import("../../lib/adminRoute").AdminRoute>) => void;
  onOpenLead?: (leadId: string) => void;
  onNewLead?: () => void;
  /** Parent HubShell owns the product sidebar — hide Onboarding's duplicate chrome. */
  embedded?: boolean;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const warnedPlaces = useRef(false);
  const [ready, setReady] = useState(false);
  const modeRef = useRef(onModeChange);
  modeRef.current = onModeChange;
  const leadRef = useRef(onOpenLead);
  leadRef.current = onOpenLead;
  const newLeadRef = useRef(onNewLead);
  newLeadRef.current = onNewLead;

  useEffect(() => {
    if (!document.querySelector(`link[href="${FONT}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = FONT;
      document.head.appendChild(link);
    }
    document.title = "Onboarding | Mandel Realty Group";
    let cancelled = false;
    let mounted: { destroy: () => void } | null = null;
    const panels = createStagePanels({ onOpenLead: (id) => leadRef.current?.(id) });
    const load = () => pmGet<Data>("onboarding");
    load()
      .then((data) => {
        if (cancelled || !holder.current) return;
        const shadow = holder.current.shadowRoot ?? holder.current.attachShadow({ mode: "open" });
        shadow.innerHTML = "";
        const style = document.createElement("style");
        style.textContent = ONBOARDING_CSS + UNIT_CSS + PROC_CSS + PANEL_CSS;
        const root = document.createElement("div");
        root.className = embedded ? "onb embed" : "onb";
        shadow.append(style, root);
        const host = {
          data,
          load,
          act: onboardingAct,
          get: (query: Record<string, string>) => pmGet<Data>("onboarding", query),
          go: (mode: string, patch?: Record<string, unknown>) =>
            modeRef.current(mode as AdminProductMode, patch as Parameters<typeof modeRef.current>[1]),
          openLead: (id: string) => leadRef.current?.(id),
          panels: { save: () => panels.save(shadow), place: (scope: ParentNode) => panels.place(scope) },
          openCrmLeadForm: () => newLeadRef.current?.(),
          open: takeOpenRequest(),
          onError: (e: unknown) => setError(e instanceof Error ? e.message : "That did not work."),
          suggest: async (q: string) => {
            const r = await pmPost<Data>("places", { action: "autocomplete", input: q }).catch(() => ({} as Data));
            const places = r as { predictions?: { description: string }[]; errorCode?: string };
            if (places.errorCode === "MISSING_GOOGLE_MAPS_API_KEY" && !warnedPlaces.current) {
              warnedPlaces.current = true;
              setNote("Address suggestions are not set up yet: GOOGLE_MAPS_API_KEY is missing on the server. You can still type the address.");
            }
            return places.predictions ?? [];
          },
        };
        mounted = mountOnboarding(root, host);
        setReady(true);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Onboarding did not load."));
    return () => {
      cancelled = true;
      mounted?.destroy();
      panels.destroy();
    };
  }, []);

  return (
    <div
      style={{
        background: "#ffffff",
        height: embedded ? "100%" : "100dvh",
        minHeight: 0,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        position: "relative",
      }}
    >
      {error ? (
        <div role="alert" style={{ padding: "12px 20px", background: "#fdf3e3", color: "#7a4b00", fontFamily: "Inter, system-ui, sans-serif", fontSize: 14, display: "flex", gap: 12, justifyContent: "space-between", flex: "none" }}>
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} style={{ border: 0, background: "none", cursor: "pointer", color: "#7a4b00", fontSize: 13 }}>Dismiss</button>
        </div>
      ) : null}
      {note ? (
        <div role="status" style={{ padding: "12px 20px", background: "#f2f2ef", color: "#18181b", fontFamily: "Inter, system-ui, sans-serif", fontSize: 14, display: "flex", gap: 12, justifyContent: "space-between", flex: "none" }}>
          <span>{note}</span>
          <button type="button" onClick={() => setNote("")} style={{ border: 0, background: "none", cursor: "pointer", color: "#55554f", fontSize: 13 }}>Dismiss</button>
        </div>
      ) : null}
      {!ready && !error ? <div style={{ padding: 24, fontFamily: "Inter, system-ui, sans-serif", color: "#6b6b66" }}>Loading Onboarding…</div> : null}
      <div ref={holder} style={{ flex: 1, minHeight: 0, height: "100%" }} />
    </div>
  );
}
