import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";

/**
 * Global "Jump to" (⌘K). Searches clients, properties, team, leads, SOPs and pages
 * from one box; every word typed narrows the results. Opening an item changes the URL
 * and tells the router (popstate), so it works from any OPS screen.
 */

type Item = { id: string; group: string; icon: IconName; title: string; sub: string; path: string; hay: string };

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const PAGES: Array<[string, IconName, string]> = [
  ["Dashboard", "home", "/dashboard"],
  ["Onboarding", "clip", "/onboarding"],
  ["Properties", "building", "/ops/properties"],
  ["Team", "team", "/ops/employees"],
  ["SOPs", "book", "/ops/sops"],
  ["CRM", "users", "/crm"],
  ["Clients", "brief", "/ops/clients"],
  ["Reports", "rep", "/reports"],
  ["Design", "sofa", "/design"],
  ["Revenue", "chart", "/ops/month"],
  ["Month end", "mail", "/ops/month/end"],
  ["Copilot", "spark", "/copilot"],
  ["Settings", "gear", "/ops/settings"],
];

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

function mk(group: string, icon: IconName, id: string, title: string, sub: string, path: string, extra = ""): Item {
  return { id: `${group}:${id}`, group, icon, title: title || "Untitled", sub, path, hay: norm(`${title} ${sub} ${extra}`) };
}

async function getJson(url: string): Promise<Record<string, unknown>> {
  try {
    const r = await fetch(url, { credentials: "include" });
    return r.ok ? ((await r.json()) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
const arr = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

async function loadIndex(): Promise<Item[]> {
  const [c, p, t, l, s] = await Promise.all([
    getJson("/api/admin/pm?resource=clients"),
    getJson("/api/admin/pm?resource=properties"),
    getJson("/api/admin/pm?resource=team_members"),
    getJson("/api/admin/leads"),
    getJson("/api/admin/pm?resource=sops"),
  ]);
  const out: Item[] = PAGES.map(([name, icon, path]) => mk("Pages", icon, path, name, "", path));
  for (const x of arr(c.clients))
    out.push(mk("Clients", "brief", str(x.id), str(x.name), [str(x.email), str(x.phone)].filter(Boolean).join(" · "), `/ops/clients/${encodeURIComponent(str(x.id))}`));
  for (const x of arr(p.properties))
    out.push(
      mk("Properties", "building", str(x.id), str(x.name), [str(x.client_name), str(x.address)].filter(Boolean).join(" · "), `/ops/properties/${encodeURIComponent(str(x.id))}`),
    );
  for (const x of arr(t.members))
    out.push(mk("Team", "team", str(x.id), str(x.name), [str(x.staff_type), str(x.phone)].filter(Boolean).join(" · "), `/ops/employees/${encodeURIComponent(str(x.id))}`));
  for (const x of arr(l.leads))
    out.push(
      mk("Leads", "users", str(x.id), str(x.name), [str(x.address), str(x.phone), str(x.email)].filter(Boolean).join(" · "), `/crm/lead/${encodeURIComponent(str(x.id))}`),
    );
  for (const x of arr(s.sops)) out.push(mk("SOPs", "book", str(x.slug || x.id), str(x.title), str(x.category), "/ops/sops"));
  return out;
}

function search(items: Item[], q: string): Item[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return items.filter((i) => i.group === "Pages");
  const scored: Array<[number, Item]> = [];
  for (const it of items) {
    if (!words.every((w) => it.hay.includes(w))) continue;
    const t = norm(it.title);
    let sc = 0;
    for (const w of words) sc += t.startsWith(w) ? 3 : t.includes(` ${w}`) ? 2 : t.includes(w) ? 1 : 0;
    scored.push([sc, it]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, 40).map((x) => x[1]);
}

function go(path: string): void {
  if (window.location.pathname !== path) window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [q, setQ] = useState("");
  const [act, setAct] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setAct(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
    void loadIndex().then(setItems);
  }, [open]);

  const results = useMemo(() => search(items ?? [], q), [items, q]);

  useEffect(() => {
    setAct(0);
  }, [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(".it.act")?.scrollIntoView({ block: "nearest" });
  }, [act]);

  if (!open) return null;

  const pick = (it: Item | undefined) => {
    if (!it) return;
    onClose();
    go(it.path);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAct((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAct((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(results[act]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  let lastGroup = "";
  return (
    <div className="scrim top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="frost cmdk" role="dialog" aria-modal="true" aria-label="Jump to" onKeyDown={onKey}>
        <div className="q">
          <Icon name="search" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search clients, properties, team, leads, SOPs, pages"
            aria-label="Search admin"
          />
          <kbd>esc</kbd>
        </div>
        <div className="res" ref={listRef}>
          {items == null ? (
            <div className="empty">Loading…</div>
          ) : results.length === 0 ? (
            <div className="empty">
              <b>No matches</b>
              <br />
              Try fewer words.
            </div>
          ) : (
            results.map((it, i) => {
              const head = it.group !== lastGroup ? <div className="grp">{it.group}</div> : null;
              lastGroup = it.group;
              return (
                <div key={it.id}>
                  {head}
                  <button type="button" className={`it${i === act ? " act" : ""}`} onMouseMove={() => setAct(i)} onClick={() => pick(it)}>
                    <span className="ico">
                      <Icon name={it.icon} className="i sm" />
                    </span>
                    <span>{it.title}</span>
                    {it.sub ? <span className="s">{it.sub}</span> : null}
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>↵</kbd> open
          </span>
          <span>
            <kbd>{isMac ? "⌘K" : "Ctrl K"}</kbd> toggle
          </span>
        </div>
      </div>
    </div>
  );
}
