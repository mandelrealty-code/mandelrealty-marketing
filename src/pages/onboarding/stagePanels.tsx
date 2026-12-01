/**
 * The old unit page's tabs (Audit, Client review, Procurement, Go-live check), shown inside the Onboarding stage tabs
 * (mrg-onboarding-unit-one-screen.html). The engine renders a placeholder `<div data-panel="<kind>|<unitId>">`; each
 * panel is one long-lived React root that is moved into its placeholder after every engine render, so its state,
 * open forms and focus survive the engine redrawing around it.
 */
import { useCallback, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { pmGet } from "../clients/api";
import IntakeProgress from "./IntakeProgress";
import ProcurementTab from "./ProcurementTab";
import { ClientReview, GoLiveCheck, useToast, type Data } from "./UnitPage";

export type PanelKind = "audit" | "review" | "procurement" | "golive";

/** Tell the engine something changed (reload its data) or ask it to open a stage tab. */
function tellEngine(el: HTMLElement | null, name: "onb-reload" | "onb-tab", detail?: Record<string, string>) {
  el?.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail }));
}

function StagePanel({ kind, unitId, cleanerPropertyId, address, host, onOpenLead }: {
  kind: PanelKind;
  unitId: string;
  cleanerPropertyId: string;
  address: string;
  host: HTMLElement;
  onOpenLead: (id: string) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [toastEl, toast] = useToast();

  const fetchData = useCallback(async () => {
    try {
      setData(await pmGet<Data>("onboarding", { op: "unit_review", unitId }));
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load this section.");
    }
  }, [unitId]);
  /* After a change here, the stage counts and status in the engine need the new data too. */
  const reload = useCallback(async () => {
    await fetchData();
    tellEngine(host, "onb-reload");
  }, [fetchData, host]);

  useEffect(() => {
    if (kind !== "audit") void fetchData();
  }, [kind, fetchData]);
  /* A client's answers and Stravo progress show up without reloading the page. */
  useEffect(() => {
    if (kind === "audit") return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible" && host.isConnected) void fetchData();
    }, 20000);
    return () => window.clearInterval(id);
  }, [kind, fetchData, host]);

  if (kind === "audit") {
    return <IntakeProgress unitId={unitId} cleanerPropertyId={cleanerPropertyId} address={address} onOpenLead={onOpenLead} />;
  }
  return (
    <>
      {err && !data ? (
        <div className="msg err" role="alert">{err}</div>
      ) : !data ? (
        <div className="msg">Loading…</div>
      ) : kind === "procurement" ? (
        <ProcurementTab proc={data.procurement} unitId={unitId} reload={reload} toast={toast} />
      ) : kind === "review" ? (
        <ClientReview data={data} unitId={unitId} reload={reload} toast={toast} goLive={() => tellEngine(host, "onb-tab", { unitId, stage: "live" })} />
      ) : (
        <GoLiveCheck data={data} unitId={unitId} address={address} reload={reload} toast={toast} setData={setData} />
      )}
      {toastEl}
    </>
  );
}

type Mounted = { el: HTMLDivElement; root: Root };

export function createStagePanels(opts: { onOpenLead: (id: string) => void }) {
  const live = new Map<string, Mounted>();
  let focused: HTMLElement | null = null;
  const visible = (el: HTMLElement) => el.offsetParent !== null || el.getClientRects().length > 0;

  return {
    /** Before the engine redraws: remember focus inside a panel (moving a node drops it). */
    save(scope: Document | ShadowRoot) {
      const a = scope.activeElement as HTMLElement | null;
      focused = a && [...live.values()].some((m) => m.el.contains(a)) ? a : null;
    },
    /** After the engine redraws: put each panel into its placeholder; drop panels whose placeholder is gone. */
    place(scope: ParentNode) {
      const holders = [...scope.querySelectorAll<HTMLElement>("[data-panel]")];
      const seen = new Set<string>();
      /* The engine draws a unit twice (table and phone card); use the copy on screen. */
      const ordered = [...holders.filter(visible), ...holders.filter((h) => !visible(h))];
      for (const h of ordered) {
        const key = h.dataset.panel || "";
        if (!key || seen.has(key)) continue;
        seen.add(key);
        let m = live.get(key);
        if (!m) {
          const [kind, unitId] = key.split("|") as [PanelKind, string];
          const el = document.createElement("div");
          el.className = "urv urv-embed";
          const root = createRoot(el);
          root.render(
            <StagePanel
              kind={kind}
              unitId={unitId}
              cleanerPropertyId={h.dataset.cpid || ""}
              address={h.dataset.place || ""}
              host={el}
              onOpenLead={opts.onOpenLead}
            />,
          );
          m = { el, root };
          live.set(key, m);
        }
        if (m.el.parentNode !== h) h.appendChild(m.el);
      }
      for (const [k, m] of live) {
        if (seen.has(k)) continue;
        live.delete(k);
        queueMicrotask(() => m.root.unmount());
      }
      if (focused && focused.isConnected && visible(focused)) focused.focus({ preventScroll: true });
      focused = null;
    },
    destroy() {
      for (const m of live.values()) queueMicrotask(() => m.root.unmount());
      live.clear();
    },
  };
}
