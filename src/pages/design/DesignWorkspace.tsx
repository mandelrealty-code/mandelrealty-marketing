import { useCallback, useEffect, useMemo, useState } from "react";
import type { DesignLine, DesignProject, ProjectSummary } from "../../../shared/pm/designStore";
import "./designWorkspace.css";

export type DesignApi = {
  list: () => Promise<{ projects: ProjectSummary[] }>;
  project: (id: string) => Promise<ProjectData>;
  inputs: (id: string) => Promise<InputsData>;
  run: (op: string, body: Record<string, unknown>) => Promise<Record<string, unknown>>;
  ledger?: () => Promise<{ rows: LedgerRow[] }>;
  units?: () => Promise<{ units: { id: string; address: string; owner: string; plan: string; budget: number; hasProject: boolean }[] }>;
  designers?: () => Promise<{ designers: string[] }>;
};

type ProjectData = { project: DesignProject; lines: DesignLine[]; spent: number; status: string; mine: boolean };
type InputsData = {
  linked: boolean;
  reason?: string;
  unit?: { unit_type?: string; plan?: string } | null;
  checklist?: {
    answered: number;
    total: number;
    sections: { id: string; name: string; items: { label: string; value: string; kind: string; photo: string | null }[] }[];
    flags: { id: string; section: string; name: string; type: string; note: string; photo: string | null }[];
    photos: { section: string; label: string; url: string }[];
  } | null;
};
type LedgerRow = { id: string; address: string; kind: string; spent: number; budget: number; step: number; status: string; installedOn: string | null; impact: Record<string, unknown> };

const STEPS = ["Brief", "Review inputs", "Shopping report", "Approval", "Client confirms", "Ordering", "Delivered"];
const RANKS = [1, 2, 3];
const RANK_LABEL: Record<number, string> = { 1: "1st choice", 2: "2nd choice", 3: "3rd choice" };
const cad0 = (n: number) => "$" + Math.round(n).toLocaleString("en-CA");
const dayDiff = (iso: string) => Math.floor((Date.now() - new Date(iso + "T00:00:00").getTime()) / 86400000);

type Tab = "brief" | "report" | "order" | "impact";

export function DesignWorkspace({ role, api, onBack }: { role: "partner" | "designer"; api: DesignApi; onBack?: () => void }) {
  const partner = role === "partner";
  const [view, setView] = useState<"home" | "project" | "ledger" | "new">("home");
  const [pid, setPid] = useState("");
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [data, setData] = useState<ProjectData | null>(null);
  const [tab, setTab] = useState<Tab>("brief");
  const [filter, setFilter] = useState<"all" | "me">("all");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [loadErr, setLoadErr] = useState("");

  const toast = (m: string) => {
    setMsg(m);
    window.setTimeout(() => setMsg(""), 2200);
  };

  const loadList = useCallback(async () => {
    try {
      setLoadErr("");
      setList((await api.list()).projects);
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : "Could not load projects.");
    }
  }, [api]);

  const loadProject = useCallback(
    async (id: string) => {
      try {
        setData(await api.project(id));
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Could not load the project.");
      }
    },
    [api],
  );

  useEffect(() => {
    if (view === "home") void loadList();
  }, [view, loadList]);

  const open = (s: ProjectSummary) => {
    setPid(s.project.id);
    setData(null);
    setErr("");
    setTab(s.project.step >= 5 ? "order" : s.project.step >= 2 ? "report" : "brief");
    setView("project");
    void loadProject(s.project.id);
  };

  /** Run an action, then refresh. Errors show inline, never silently. */
  const act = async (op: string, body: Record<string, unknown>, ok?: string) => {
    setErr("");
    try {
      await api.run(op, { project_id: pid, ...body });
      if (ok) toast(ok);
      await loadProject(pid);
      return true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
      return false;
    }
  };

  const shown = useMemo(() => (list ?? []).filter((s) => filter === "all" || s.mine), [list, filter]);

  return (
    <div className="dwk">
      <div className="wrap">
        {view === "home" && (
          <>
            <div className="top">
              <div>
                <h1>{partner ? "Design" : "My projects"}</h1>
                <div className="meta">{partner ? "Furniture plans and upgrades, brief to delivered." : "Units assigned to you. Only your own projects show here."}</div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {partner && <button className="btn" onClick={() => setView("ledger")}>Ledger</button>}
                {partner && <button className="btn pri" onClick={() => setView("new")}>New project</button>}
              </div>
            </div>
            <div className="tabs" role="group" aria-label="Filter">
              <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All</button>
              <button aria-pressed={filter === "me"} onClick={() => setFilter("me")}>Needs me now</button>
            </div>
            {loadErr && <div className="err">{loadErr} <button className="lnk" onClick={() => void loadList()}>Try again</button></div>}
            {!list && !loadErr && <div className="card empty">Loading…</div>}
            {list && !shown.length && (
              <div className="card empty">
                <b>{filter === "me" ? "Nothing needs you right now" : "No projects yet"}</b>
                {partner ? "Press New project to start one from an onboarding unit." : "When Shane or Ryan assigns you a unit, it shows up here."}
              </div>
            )}
            {!!shown.length && (
              <div className="card" style={{ padding: 0, overflow: "hidden" }}>
                {shown.map((s) => {
                  const p = s.project;
                  const over = p.budget > 0 && s.spent > p.budget;
                  return (
                    <button key={p.id} className={"prow" + (s.mine ? " me" : "")} onClick={() => open(s)}>
                      <div>
                        <b>{p.address}</b>
                        <div className="meta">{p.kind === "upgrade" ? "Upgrade" : "Full furnish"}{p.clientLabel ? ` · ${p.clientLabel}` : ""}{partner && p.designer ? ` · ${p.designer}` : ""}</div>
                      </div>
                      <div className="st">{s.status}</div>
                      <div className="c3">
                        <div className="meta" style={over ? { color: "var(--red)" } : undefined}>{cad0(s.spent)} of {cad0(p.budget)}</div>
                        <div className={"bar" + (over ? " over" : "")}><i style={{ width: `${Math.min(100, p.budget ? (s.spent / p.budget) * 100 : 0)}%` }} /></div>
                      </div>
                      <div className="c4 meta">{p.dueOn ? `Due ${p.dueOn}` : ""}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {view === "new" && partner && <NewProject api={api} onCancel={() => setView("home")} onDone={(id) => { setView("home"); void api.project(id).then((d) => open({ project: d.project, lineCount: 0, spent: 0, status: d.status, mine: false })); }} />}

        {view === "ledger" && partner && <Ledger api={api} onBack={() => setView("home")} />}

        {view === "project" && (
          <>
            <button className="lnk" onClick={() => { setView("home"); setData(null); }}>← {partner ? "Design" : "My projects"}</button>
            {err && <div className="err" role="alert">{err}</div>}
            {!data && !err && <div className="card empty" style={{ marginTop: 12 }}>Loading…</div>}
            {data && <ProjectPage key={pid} role={role} api={api} d={data} tab={tab} setTab={setTab} act={act} reload={() => loadProject(pid)} toast={toast} />}
          </>
        )}
        {view === "home" && onBack && <div style={{ marginTop: 20 }}><button className="lnk" onClick={onBack}>Back</button></div>}
      </div>
      {msg && <div className="toast" role="status">{msg}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ProjectPage({ role, api, d, tab, setTab, act, reload, toast }: {
  role: "partner" | "designer";
  api: DesignApi;
  d: ProjectData;
  tab: Tab;
  setTab: (t: Tab) => void;
  act: (op: string, body: Record<string, unknown>, ok?: string) => Promise<boolean>;
  reload: () => Promise<void>;
  toast: (m: string) => void;
}) {
  const partner = role === "partner";
  const { project: p, lines } = d;
  const over = p.budget > 0 && d.spent > p.budget;
  const tabs: [Tab, string][] = [["brief", "Brief and inputs"], ["report", "Shopping report"]];
  if (p.step >= 4) tabs.push(["order", "Ordering"]);
  if (partner && (p.step >= 5 || p.installedOn)) tabs.push(["impact", "Impact"]);
  void reload;

  return (
    <div style={{ marginTop: 10 }}>
      <div className="top">
        <div>
          <h1>{p.address}</h1>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6, alignItems: "center" }}>
            <span className="chip">{p.kind === "upgrade" ? "Upgrade" : "Full furnish"}</span>
            {p.clientLabel && <span className="meta">{p.clientLabel}</span>}
            {p.plan && <span className="meta">· {p.plan}</span>}
            {p.dueOn && <span className="meta">· Due {p.dueOn}</span>}
          </div>
          <div style={{ marginTop: 8, fontWeight: 600, color: "var(--ink)" }}>{d.status}</div>
        </div>
        <div style={{ minWidth: 220 }}>
          <div className="meta" style={over ? { color: "var(--red)" } : undefined}>{cad0(d.spent)} of {cad0(p.budget)} budget{over ? ` · ${cad0(d.spent - p.budget)} over` : ""}</div>
          <div className={"bar" + (over ? " over" : "")} style={{ marginTop: 6 }}><i style={{ width: `${Math.min(100, p.budget ? (d.spent / p.budget) * 100 : 0)}%` }} /></div>
        </div>
      </div>

      <ol className="steps" aria-label="Progress">
        {STEPS.map((s, i) => <li key={s} className={i < p.step ? "done" : i === p.step ? "cur" : ""}>{s}</li>)}
      </ol>

      {p.partnerNote && p.step === 2 && <div className="note"><b>Sent back:</b> {p.partnerNote}</div>}

      {partner && p.step === 3 && <ApprovalBar d={d} act={act} />}
      {partner && p.step >= 4 && <ClientLinkBox p={p} act={act} toast={toast} />}

      <div className="tabs" role="group" aria-label="Sections">
        {tabs.map(([k, label]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>)}
      </div>

      {tab === "brief" && <BriefTab role={role} api={api} d={d} act={act} />}
      {tab === "report" && <ReportTab role={role} d={d} act={act} />}
      {tab === "order" && <OrderTab d={d} act={act} />}
      {tab === "impact" && partner && <ImpactTab d={d} act={act} />}
      {!partner && <div style={{ height: 1 }} />}
      {lines.length === 0 && tab !== "report" && null}
    </div>
  );
}

/* ---------- Brief and inputs ---------- */

function BriefTab({ role, api, d, act }: { role: "partner" | "designer"; api: DesignApi; d: ProjectData; act: (op: string, body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const partner = role === "partner";
  const p = d.project;
  const save = (patch: Record<string, unknown>) => act("update_project", { patch }, "Saved");
  const [meas, setMeas] = useState(p.measurements.length ? p.measurements : [{ room: "", size: "" }]);
  const [inputs, setInputs] = useState<InputsData | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [loadingIn, setLoadingIn] = useState(false);

  useEffect(() => {
    let live = true;
    setLoadingIn(true);
    api.inputs(p.id).then((r) => { if (live) setInputs(r); }).catch(() => { if (live) setInputs({ linked: false, reason: "Could not load the checklist." }); }).finally(() => { if (live) setLoadingIn(false); });
    return () => { live = false; };
  }, [api, p.id]);

  const ck = inputs?.checklist;
  return (
    <>
      <section className="card">
        <h2>Brief</h2>
        {partner ? (
          <div className="grid3">
            <div><label>Budget (CAD)</label><input type="number" defaultValue={p.budget || ""} onBlur={(e) => void save({ budget: e.target.value })} /></div>
            <div><label>Due</label><input type="date" defaultValue={p.dueOn ?? ""} onBlur={(e) => void save({ due_on: e.target.value })} /></div>
            <div><label>Designer</label><DesignerPick api={api} value={p.designer} onPick={(v) => void save({ designer: v })} /></div>
            <div><label>Bedrooms</label><input type="number" defaultValue={p.beds ?? ""} onBlur={(e) => void save({ beds: e.target.value })} /></div>
            <div><label>Guests</label><input type="number" defaultValue={p.guests ?? ""} onBlur={(e) => void save({ guests: e.target.value })} /></div>
            <div><label>Plan</label><input defaultValue={p.plan} onBlur={(e) => void save({ plan: e.target.value })} /></div>
            <div style={{ gridColumn: "1/-1" }}><label>{p.kind === "upgrade" ? "Why we are upgrading" : "Notes for the designer"}</label><textarea defaultValue={p.reason} onBlur={(e) => void save({ reason: e.target.value })} /></div>
            {p.kind === "upgrade" && <div style={{ gridColumn: "1/-1" }}><label>Goal</label><input defaultValue={p.goal} onBlur={(e) => void save({ goal: e.target.value })} /></div>}
          </div>
        ) : (
          <dl className="kv">
            <dt>Budget</dt><dd>{cad0(p.budget)}</dd>
            {p.beds != null && (<><dt>Bedrooms</dt><dd>{p.beds}</dd></>)}
            {p.guests != null && (<><dt>Guests</dt><dd>Up to {p.guests}</dd></>)}
            {p.reason && (<><dt>{p.kind === "upgrade" ? "Why" : "Notes"}</dt><dd>{p.reason}</dd></>)}
            {p.goal && (<><dt>Goal</dt><dd>{p.goal}</dd></>)}
            {p.dueOn && (<><dt>Due</dt><dd>{p.dueOn}</dd></>)}
          </dl>
        )}
        {!partner && p.step === 0 && <div style={{ marginTop: 12 }}><button className="btn pri" onClick={() => void act("start_review", {}, "Moved to review")}>Start reviewing inputs</button></div>}
      </section>

      <section className="card">
        <h2>Measurements</h2>
        <div className="meta" style={{ marginBottom: 8 }}>Room sizes from the audit. Edit if you need to correct one.</div>
        {meas.map((m, i) => (
          <div className="grid2" key={i} style={{ marginBottom: 8 }}>
            <input placeholder="Room (Living room)" value={m.room} onChange={(e) => setMeas(meas.map((x, j) => (j === i ? { ...x, room: e.target.value } : x)))} onBlur={() => void save({ measurements: meas })} />
            <input placeholder="Size (4.2 × 3.8 m)" value={m.size} onChange={(e) => setMeas(meas.map((x, j) => (j === i ? { ...x, size: e.target.value } : x)))} onBlur={() => void save({ measurements: meas })} />
          </div>
        ))}
        <button className="btn sm" onClick={() => setMeas([...meas, { room: "", size: "" }])}>Add a room</button>
      </section>

      <section className="card">
        <h2>Floor plan</h2>
        <div className="meta" style={{ marginBottom: 8 }}>Paste the share link from Magicplan or any other app, or a link to the PDF or image.</div>
        <div className="grid3">
          <div><label>App</label>
            <select defaultValue={p.floorPlanApp} onChange={(e) => void save({ floor_plan_app: e.target.value })}>
              <option value="">Choose…</option><option>Magicplan</option><option>Polycam</option><option>Matterport</option><option>PDF or image</option><option>Other</option>
            </select>
          </div>
          <div style={{ gridColumn: "span 2" }}><label>Link</label><input placeholder="https://…" defaultValue={p.floorPlanUrl} onBlur={(e) => void save({ floor_plan_url: e.target.value })} /></div>
        </div>
        <div style={{ marginTop: 8 }}><label>Note</label><input placeholder="Anything about the plan the designer should know" defaultValue={p.floorPlanNote} onBlur={(e) => void save({ floor_plan_note: e.target.value })} /></div>
        {p.floorPlanUrl ? <div style={{ marginTop: 10 }}><a className="btn sm" href={p.floorPlanUrl} target="_blank" rel="noreferrer">Open floor plan</a></div> : <div className="chip a" style={{ marginTop: 10 }}>No floor plan yet</div>}
      </section>

      <section className="card">
        <h2>Onboarding checklist <span className="meta">· read only</span></h2>
        {loadingIn && <div className="meta">Loading the checklist…</div>}
        {inputs && !inputs.linked && <div className="note">{inputs.reason}</div>}
        {inputs?.linked && !ck && <div className="note">{inputs.reason || "The checklist is not available yet."}</div>}
        {ck && (
          <>
            <div className="meta">{ck.answered} of {ck.total || "?"} items answered by the onboarder.</div>
            {ck.flags.length > 0 && (
              <>
                <h4>Flagged by the onboarder</h4>
                {ck.flags.map((f) => <div className="ck-row fl" key={f.id}><span><b>{f.name}</b><br /><span className="meta">{f.section}</span></span><span>{f.type}{f.note ? `: ${f.note}` : ""}</span></div>)}
              </>
            )}
            <h4>Everything in the unit</h4>
            {ck.sections.map((s) => (
              <div className="ck-sec" key={s.id}>
                <button onClick={() => setOpen({ ...open, [s.id]: !open[s.id] })} aria-expanded={!!open[s.id]}><span>{s.name}</span><span className="meta">{s.items.length} {open[s.id] ? "▴" : "▾"}</span></button>
                {open[s.id] && s.items.map((it, i) => (
                  <div className={"ck-row" + (it.kind === "flag" ? " fl" : "")} key={i}><span>{it.label}</span><span>{it.value || "—"}{it.photo && <> · <a href={it.photo} target="_blank" rel="noreferrer">photo</a></>}</span></div>
                ))}
              </div>
            ))}
            {ck.photos.length > 0 && (
              <>
                <h4>Photos</h4>
                <div className="ph">{ck.photos.slice(0, 40).map((ph, i) => <a key={i} href={ph.url} target="_blank" rel="noreferrer" title={`${ph.section}: ${ph.label}`}><img src={ph.url} alt={ph.label} loading="lazy" /></a>)}</div>
              </>
            )}
          </>
        )}
        {!partner && p.step <= 1 && <div style={{ marginTop: 12 }}><button className="btn pri" onClick={() => void act("start_report", {}, "Report started")}>Start the shopping report</button></div>}
      </section>
    </>
  );
}

function DesignerPick({ api, value, onPick }: { api: DesignApi; value: string; onPick: (v: string) => void }) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => { void api.designers?.().then((r) => setNames(r.designers)).catch(() => setNames([])); }, [api]);
  const all = value && !names.includes(value) ? [value, ...names] : names;
  return (
    <select defaultValue={value} onChange={(e) => onPick(e.target.value)}>
      <option value="">Not assigned</option>
      {all.map((n) => <option key={n}>{n}</option>)}
    </select>
  );
}

/* ---------- Shopping report ---------- */

function ReportTab({ role, d, act }: { role: "partner" | "designer"; d: ProjectData; act: (op: string, body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const partner = role === "partner";
  const { project: p, lines } = d;
  const editable = p.step <= 2 && (role === "designer" || partner);
  const review = partner && p.step === 3;
  const rooms = useMemo(() => {
    const m = new Map<string, DesignLine[]>();
    for (const l of lines) m.set(l.room || "Other", [...(m.get(l.room || "Other") ?? []), l]);
    return [...m.entries()];
  }, [lines]);
  const [nr, setNr] = useState({ room: "", name: "", qty: "1" });

  return (
    <>
      {!lines.length && <div className="card empty"><b>No items yet</b>{editable ? "Add the first item below." : "The designer has not added any items."}</div>}
      {rooms.map(([room, ls]) => (
        <section className="card" key={room}>
          <div className="room"><h2 style={{ margin: 0 }}>{room}</h2><span className="meta">{ls.length} item{ls.length > 1 ? "s" : ""} · {cad0(ls.reduce((t, l) => t + l.cost, 0))}</span></div>
          {ls.map((l) => <LineCard key={l.id} l={l} editable={editable} review={review} partner={partner} act={act} />)}
        </section>
      ))}

      {editable && (
        <section className="card">
          <h2>Add an item</h2>
          <div className="grid3">
            <div><label>Room</label><input list="dw-rooms" placeholder="Living room" value={nr.room} onChange={(e) => setNr({ ...nr, room: e.target.value })} /><datalist id="dw-rooms">{rooms.map(([r]) => <option key={r} value={r} />)}</datalist></div>
            <div style={{ gridColumn: "span 2" }}><label>Item</label><input placeholder="Sofa, 3-seat, performance fabric" value={nr.name} onChange={(e) => setNr({ ...nr, name: e.target.value })} /></div>
          </div>
          <div style={{ marginTop: 10 }}><button className="btn pri" disabled={!nr.name.trim()} onClick={async () => { if (await act("add_line", { room: nr.room, name: nr.name, qty: nr.qty }, "Item added")) setNr({ room: nr.room, name: "", qty: "1" }); }}>Add item</button></div>
        </section>
      )}

      {editable && (
        <section className="card sub">
          <div className="tot"><div><h2 style={{ margin: 0 }}>Ready to send to Shane and Ryan?</h2><div className="meta">Every item needs a 1st choice with a store and a price. 2nd and 3rd choices are optional but help.</div></div><b className={p.budget > 0 && d.spent > p.budget ? "over" : ""}>{cad0(d.spent)} / {cad0(p.budget)}</b></div>
          <div style={{ marginTop: 10 }}><button className="btn pri" onClick={() => void act("submit", {}, "Sent to Shane and Ryan")}>Send for approval</button></div>
        </section>
      )}
    </>
  );
}

function LineCard({ l, editable, review, partner, act }: { l: DesignLine; editable: boolean; review: boolean; partner: boolean; act: (op: string, body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const [flag, setFlag] = useState(false);
  const picked = l.pickRank ?? 1;
  return (
    <div className={"line" + (l.partnerFlag ? " flag" : "")}>
      <div className="lh">
        <div style={{ flex: 1, minWidth: 200 }}>
          {editable ? (
            <>
              <input defaultValue={l.name} aria-label="Item" onBlur={(e) => { if (e.target.value.trim() !== l.name) void act("update_line", { line_id: l.id, patch: { name: e.target.value } }); }} />
              <input style={{ marginTop: 6 }} defaultValue={l.why} placeholder="Why this item" aria-label="Why" onBlur={(e) => { if (e.target.value !== l.why) void act("update_line", { line_id: l.id, patch: { why: e.target.value } }); }} />
            </>
          ) : (
            <><b style={{ color: "var(--ink)" }}>{l.name}</b>{l.why && <div className="meta">{l.why}</div>}</>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {editable ? <input type="number" min={1} style={{ width: 70 }} defaultValue={l.qty} aria-label="Quantity" onBlur={(e) => { if (Number(e.target.value) !== l.qty) void act("update_line", { line_id: l.id, patch: { qty: e.target.value } }); }} /> : <span className="chip">× {l.qty}</span>}
          <b style={{ color: "var(--ink)", minWidth: 70, textAlign: "right" }}>{cad0(l.cost)}</b>
          {editable && <button className="btn sm dng" onClick={() => void act("delete_line", { line_id: l.id }, "Removed")}>Remove</button>}
        </div>
      </div>

      {l.partnerFlag && (
        <div className="note" style={{ borderColor: "#e0a39c", background: "#fdeceb" }}>
          <b>Needs a change:</b> {l.partnerFlag}
          {editable && <> <button className="lnk" onClick={() => void act("update_line", { line_id: l.id, patch: { fixed: true } }, "Marked as fixed")}>Mark as fixed</button></>}
        </div>
      )}
      {l.clientDecision === "no" && <div className="note"><b>Client said no</b>{l.clientComment ? `: ${l.clientComment}` : ""}</div>}

      <div className="opts">
        {RANKS.map((r) => {
          const o = l.options.find((x) => x.rank === r);
          const isPick = !!o && picked === r;
          return (
            <div key={r} className={"opt" + (isPick && (review || !editable) ? " picked" : "")}>
              <div className="rk"><span>{RANK_LABEL[r]}</span>{isPick && (review || !editable) && <span style={{ color: "var(--green)" }}>Chosen</span>}</div>
              {editable ? (
                <OptionEditor lineId={l.id} rank={r} o={o} act={act} />
              ) : o ? (
                <>
                  <div style={{ color: "var(--ink)", fontWeight: 600 }}>{o.store || "No store"} · {cad0(o.price)}</div>
                  {o.link && <a href={o.link.startsWith("http") ? o.link : `https://${o.link}`} target="_blank" rel="noreferrer" className="meta">Open link</a>}
                  {o.note && <div className="meta">{o.note}</div>}
                  {review && <button className="btn sm" style={{ marginTop: 6 }} disabled={isPick} onClick={() => void act("pick_option", { line_id: l.id, rank: r }, `${RANK_LABEL[r]} chosen`)}>{isPick ? "Chosen" : "Choose this"}</button>}
                </>
              ) : <div className="meta">Not offered</div>}
            </div>
          );
        })}
      </div>

      {review && partner && (
        <div style={{ marginTop: 8 }}>
          {!flag ? <button className="btn sm" onClick={() => setFlag(true)}>{l.partnerFlag ? "Edit change request" : "Ask for a change"}</button> : (
            <div style={{ display: "flex", gap: 8 }}>
              <input autoFocus placeholder="What should change? e.g. look for under $1,000" defaultValue={l.partnerFlag} onKeyDown={(e) => { if (e.key === "Enter") { void act("flag_line", { line_id: l.id, note: (e.target as HTMLInputElement).value }, "Saved"); setFlag(false); } }} onBlur={(e) => { void act("flag_line", { line_id: l.id, note: e.target.value }, "Saved"); setFlag(false); }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OptionEditor({ lineId, rank, o, act }: { lineId: string; rank: number; o?: { store: string; link: string; price: number; note: string }; act: (op: string, body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const save = (patch: Partial<{ store: string; link: string; price: string; note: string }>, el: HTMLElement) => {
    const wrap = el.closest(".opt") as HTMLElement;
    const g = (k: string) => (wrap.querySelector(`[data-k=${k}]`) as HTMLInputElement).value;
    void patch;
    void act("set_option", { line_id: lineId, rank, store: g("store"), link: g("link"), price: g("price"), note: g("note") });
  };
  return (
    <>
      <input data-k="store" placeholder="Store" defaultValue={o?.store ?? ""} onBlur={(e) => save({}, e.target)} />
      <input data-k="price" type="number" placeholder="Price" defaultValue={o?.price || ""} onBlur={(e) => save({}, e.target)} />
      <input data-k="link" placeholder="Link" defaultValue={o?.link ?? ""} onBlur={(e) => save({}, e.target)} />
      <input data-k="note" placeholder="Note (optional)" defaultValue={o?.note ?? ""} onBlur={(e) => save({}, e.target)} />
    </>
  );
}

/* ---------- Approval and client link ---------- */

function ApprovalBar({ d, act }: { d: ProjectData; act: (op: string, body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const p = d.project;
  const flagged = d.lines.filter((l) => l.partnerFlag).length;
  const over = p.budget > 0 && d.spent > p.budget;
  const [note, setNote] = useState("");
  return (
    <section className="card" style={{ borderColor: "var(--ink)" }}>
      <div className="tot">
        <div><h2 style={{ margin: 0 }}>Your move: review the report</h2><div className="meta">Choose the winner for each item, ask for changes, then approve.</div></div>
        <b className={over ? "over" : ""}>{cad0(d.spent)} / {cad0(p.budget)}{over ? ` · ${cad0(d.spent - p.budget)} over` : ""}</b>
      </div>
      {flagged > 0 && <div className="note">{flagged} item{flagged > 1 ? "s are" : " is"} marked for changes. Send the report back, or clear them to approve.</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
        <button className="btn pri" disabled={flagged > 0} onClick={() => void act("approve", {}, "Approved. Copy the client link below.")}>Approve</button>
        <input style={{ flex: 1, minWidth: 200 }} placeholder="Note for the designer (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn" onClick={() => void act("request_changes", { note }, "Sent back to the designer")}>Send back</button>
      </div>
    </section>
  );
}

function ClientLinkBox({ p, act, toast }: { p: DesignProject; act: (op: string, body: Record<string, unknown>, ok?: string) => Promise<boolean>; toast: (m: string) => void }) {
  if (!p.clientToken) return null;
  const url = `${window.location.origin}/design?token=${p.clientToken}`;
  return (
    <section className="card">
      <h2>Client confirmation link</h2>
      {p.clientConfirmedAt ? (
        <div className="chip g">Client confirmed {p.clientConfirmedAt.slice(0, 10)}</div>
      ) : (
        <>
          <div className="meta" style={{ marginBottom: 8 }}>Nothing is sent automatically. Copy this link and send it to the client yourself, then mark it as sent.</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input readOnly value={url} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 220 }} aria-label="Client link" />
            <button className="btn" onClick={() => { void navigator.clipboard.writeText(url); toast("Link copied"); }}>Copy</button>
            <a className="btn" href={url} target="_blank" rel="noreferrer">Preview</a>
            {!p.sentToClientAt ? <button className="btn pri" onClick={() => void act("mark_sent_to_client", {}, "Marked as sent. The link now works.")}>Mark as sent</button> : <span className="chip b" style={{ alignSelf: "center" }}>Sent {p.sentToClientAt.slice(0, 10)}</span>}
          </div>
          {!p.sentToClientAt && <div className="meta" style={{ marginTop: 6 }}>The link only opens for the client once you mark it as sent.</div>}
        </>
      )}
    </section>
  );
}

/* ---------- Ordering ---------- */

function OrderTab({ d, act }: { d: ProjectData; act: (op: string, body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const p = d.project;
  const locked = p.step < 5;
  const done = d.lines.filter((l) => l.orderStatus === "delivered").length;
  return (
    <>
      {locked && <div className="note">Ordering unlocks once the client confirms the report.</div>}
      <section className="card">
        <div className="tot"><h2 style={{ margin: 0 }}>Ordering and delivery</h2><span className="meta">{done} of {d.lines.length} delivered</span></div>
        <div className="trr h"><span>Item</span><span>Status</span><span>Order number</span><span>Expected</span><span>Received by</span></div>
        {d.lines.map((l) => {
          const chosen = l.options.find((o) => o.rank === (l.pickRank ?? 1)) ?? l.options[0];
          return (
            <div className="trr" key={l.id}>
              <div><b style={{ color: "var(--ink)" }}>{l.name}</b> × {l.qty}<div className="meta">{chosen?.store}{chosen ? ` · ${cad0(chosen.price * l.qty)}` : ""}</div></div>
              <select disabled={locked} defaultValue={l.orderStatus} onChange={(e) => void act("set_order", { line_id: l.id, status: e.target.value }, "Saved")}>
                <option value="todo">To order</option><option value="ordered">Ordered</option><option value="shipped">Shipped</option><option value="delivered">Delivered</option>
              </select>
              <input disabled={locked} defaultValue={l.orderRef} placeholder="Order #" onBlur={(e) => { if (e.target.value !== l.orderRef) void act("set_order", { line_id: l.id, order_ref: e.target.value }); }} />
              <input disabled={locked} type="date" defaultValue={l.expectedOn ?? ""} onBlur={(e) => { if (e.target.value !== (l.expectedOn ?? "")) void act("set_order", { line_id: l.id, expected_on: e.target.value }); }} />
              <input disabled={locked} defaultValue={l.receivedBy} placeholder="Name" onBlur={(e) => { if (e.target.value !== l.receivedBy) void act("set_order", { line_id: l.id, received_by: e.target.value }); }} />
            </div>
          );
        })}
      </section>
    </>
  );
}

/* ---------- Impact ---------- */

const WINDOWS: [string, string][] = [["before", "30 days before install"], ["after30", "First 30 days after"], ["after60", "First 60 days after"]];
type Snap = { adr?: number | null; occupancy?: number | null; revenue?: number | null; rating?: number | null; note?: string };

function ImpactTab({ d, act }: { d: ProjectData; act: (op: string, body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const p = d.project;
  const imp = p.impact as Record<string, Snap | undefined>;
  const days = p.installedOn ? dayDiff(p.installedOn) : null;
  const delta = (k: keyof Snap, w: string) => {
    const b = imp.before?.[k];
    const a = imp[w]?.[k];
    if (typeof a !== "number" || typeof b !== "number" || !b) return "";
    const pct = ((a - b) / b) * 100;
    return `${pct >= 0 ? "+" : ""}${pct.toFixed(0)}%`;
  };
  return (
    <>
      <section className="card">
        <h2>Install date</h2>
        <div className="meta" style={{ marginBottom: 8 }}>Set this the day the install finishes. It starts the 30 and 60 day clock.</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input type="date" style={{ maxWidth: 200 }} defaultValue={p.installedOn ?? ""} onBlur={(e) => { if (e.target.value !== (p.installedOn ?? "")) void act("set_installed", { date: e.target.value }, "Install date saved"); }} />
          {days != null && <span className="chip">{days < 0 ? `Installs in ${-days} days` : `${days} days since install`}</span>}
          {days != null && days < 30 && <span className="meta">30 day numbers ready in {30 - days} days</span>}
          {days != null && days >= 30 && days < 60 && <span className="meta">60 day numbers ready in {60 - days} days</span>}
        </div>
      </section>
      <section className="card">
        <h2>Before and after</h2>
        <div className="meta" style={{ marginBottom: 8 }}>Pull these from Hospitable or the monthly report. Same measures in every window so they compare.</div>
        {WINDOWS.map(([w, label]) => (
          <div key={w} style={{ marginBottom: 12 }}>
            <h4>{label}</h4>
            <ImpactForm snap={imp[w]} onSave={(v) => void act("save_impact", { window: w, ...v }, "Saved")} />
            {w !== "before" && imp.before && imp[w] && <div className="meta" style={{ marginTop: 4 }}>vs before: nightly rate {delta("adr", w) || "—"} · occupancy {delta("occupancy", w) || "—"} · revenue {delta("revenue", w) || "—"} · rating {delta("rating", w) || "—"}</div>}
          </div>
        ))}
      </section>
    </>
  );
}

function ImpactForm({ snap, onSave }: { snap?: Snap; onSave: (v: Record<string, unknown>) => void }) {
  const [v, setV] = useState({ adr: snap?.adr ?? "", occupancy: snap?.occupancy ?? "", revenue: snap?.revenue ?? "", rating: snap?.rating ?? "" });
  const f = (k: keyof typeof v, label: string) => <div><label>{label}</label><input type="number" step="any" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div>;
  return (
    <div>
      <div className="grid3" style={{ gridTemplateColumns: "repeat(4,minmax(0,1fr))" }}>{f("adr", "Avg nightly rate")}{f("occupancy", "Occupancy %")}{f("revenue", "Revenue")}{f("rating", "Rating")}</div>
      <div style={{ marginTop: 8 }}><button className="btn sm" onClick={() => onSave(v)}>Save</button></div>
    </div>
  );
}

/* ---------- Ledger and new project ---------- */

function Ledger({ api, onBack }: { api: DesignApi; onBack: () => void }) {
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { void api.ledger?.().then((r) => setRows(r.rows)).catch((e) => setErr(e instanceof Error ? e.message : "Could not load.")); }, [api]);
  const spent = (rows ?? []).reduce((t, r) => t + r.spent, 0);
  const budget = (rows ?? []).reduce((t, r) => t + r.budget, 0);
  return (
    <>
      <button className="lnk" onClick={onBack}>← Design</button>
      <div className="top" style={{ marginTop: 10 }}><div><h1>Design ledger</h1><div className="meta">Every project, what it cost, and whether it paid off. Partners only.</div></div></div>
      {err && <div className="err">{err}</div>}
      {rows && (
        <>
          <div className="kp"><div><span className="meta">Projects</span><b>{rows.length}</b></div><div><span className="meta">Spent</span><b>{cad0(spent)}</b></div><div><span className="meta">Budgeted</span><b>{cad0(budget)}</b></div></div>
          <section className="card">
            <div className="lgr h meta"><span>Project</span><span>Spent</span><span>Budget</span><span>Status</span><span>Install</span></div>
            {rows.map((r) => (
              <div className="lgr" key={r.id}><span><b style={{ color: "var(--ink)" }}>{r.address}</b><div className="meta">{r.kind === "upgrade" ? "Upgrade" : "Full furnish"}</div></span><span>{cad0(r.spent)}</span><span>{cad0(r.budget)}</span><span>{r.status}</span><span className="meta">{r.installedOn ?? "—"}</span></div>
            ))}
            {!rows.length && <div className="empty">No projects yet.</div>}
          </section>
        </>
      )}
    </>
  );
}

function NewProject({ api, onCancel, onDone }: { api: DesignApi; onCancel: () => void; onDone: (id: string) => void }) {
  const [units, setUnits] = useState<{ id: string; address: string; owner: string; plan: string; budget: number; hasProject: boolean }[]>([]);
  const [f, setF] = useState({ unit_id: "", address: "", client_label: "", kind: "full", designer: "", budget: "", due_on: "", reason: "", goal: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void api.units?.().then((r) => setUnits(r.units)).catch(() => setUnits([])); }, [api]);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const unit = units.find((u) => u.id === f.unit_id);
  return (
    <>
      <button className="lnk" onClick={onCancel}>← Design</button>
      <div className="top" style={{ marginTop: 10 }}><div><h1>New project</h1><div className="meta">Start from an onboarding unit, or enter an existing client's address for an upgrade.</div></div></div>
      <section className="card">
        <div className="grid2">
          <div><label>From an onboarding unit</label>
            <select value={f.unit_id} onChange={(e) => { set("unit_id", e.target.value); const u = units.find((x) => x.id === e.target.value); if (u) setF((x) => ({ ...x, unit_id: u.id, address: u.address, client_label: u.owner, budget: u.budget ? String(u.budget) : x.budget })); }}>
              <option value="">Not from onboarding</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.address}{u.hasProject ? " (has a project)" : ""}</option>)}
            </select>
          </div>
          <div><label>Type</label><select value={f.kind} onChange={(e) => set("kind", e.target.value)}><option value="full">Full furnish</option><option value="upgrade">Upgrade (a few items)</option></select></div>
          <div><label>Address</label><input value={f.address} onChange={(e) => set("address", e.target.value)} placeholder={unit?.address || "Property address"} /></div>
          <div><label>Client name</label><input value={f.client_label} onChange={(e) => set("client_label", e.target.value)} /></div>
          <div><label>Designer</label><DesignerPick api={api} value={f.designer} onPick={(v) => set("designer", v)} /></div>
          <div><label>Budget (CAD)</label><input type="number" value={f.budget} onChange={(e) => set("budget", e.target.value)} /></div>
          <div><label>Due</label><input type="date" value={f.due_on} onChange={(e) => set("due_on", e.target.value)} /></div>
          <div />
          <div style={{ gridColumn: "1/-1" }}><label>{f.kind === "upgrade" ? "Why we are upgrading" : "Notes for the designer"}</label><textarea value={f.reason} onChange={(e) => set("reason", e.target.value)} /></div>
          {f.kind === "upgrade" && <div style={{ gridColumn: "1/-1" }}><label>Goal</label><input value={f.goal} onChange={(e) => set("goal", e.target.value)} placeholder="Better photos and a higher nightly rate" /></div>}
        </div>
        {err && <div className="err">{err}</div>}
        <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
          <button className="btn pri" disabled={busy} onClick={async () => {
            setBusy(true); setErr("");
            try { const r = await api.run("create_project", { ...f, unit_id: f.unit_id || undefined }); onDone(String(r.id)); } catch (e) { setErr(e instanceof Error ? e.message : "Could not create."); } finally { setBusy(false); }
          }}>Create project</button>
          <button className="btn" onClick={onCancel}>Cancel</button>
        </div>
      </section>
    </>
  );
}
