import { useEffect, useState } from "react";
import type { ClientLine } from "../../../shared/pm/designStore";
import "./designWorkspace.css";

type View = {
  ok: boolean;
  error?: string;
  done?: boolean;
  project?: { address: string; kind: string; clientLabel: string; budget: number };
  lines?: ClientLine[];
  total?: number;
};

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-CA");

/** Public page. The token in the link is the only credential. Shows the chosen items only. */
export function ClientDesignPage() {
  const token = new URLSearchParams(window.location.search).get("token")?.trim() || "";
  const [v, setV] = useState<View | null>(null);
  const [dec, setDec] = useState<Record<string, "yes" | "no">>({});
  const [com, setCom] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const r = await fetch(`/api/design?token=${encodeURIComponent(token)}`);
      const j = (await r.json()) as View;
      setV(j);
      const d: Record<string, "yes" | "no"> = {};
      for (const l of j.lines ?? []) if (l.decision) d[l.id] = l.decision;
      setDec(d);
    } catch {
      setV({ ok: false, error: "network" });
    }
  };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    setBusy(true);
    setMsg("");
    try {
      const decisions = (v?.lines ?? []).filter((l) => dec[l.id]).map((l) => ({ id: l.id, decision: dec[l.id], comment: com[l.id] ?? "" }));
      const r = await fetch("/api/design", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, decisions }) });
      const j = (await r.json()) as { ok: boolean; done?: boolean; again?: boolean };
      if (!j.ok) setMsg("Sorry, that did not save. Please try again.");
      else if (j.again) setMsg("Thanks. For the items you declined we have a new suggestion. Please take another look.");
      await load();
    } catch {
      setMsg("Sorry, that did not save. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const head = (
    <header style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
      <b style={{ color: "var(--ink)", fontSize: 16 }}>Mandel Realty Group</b>
    </header>
  );

  if (!v) return <div className="dwk cp"><div className="wrap">{head}<div className="meta">Loading…</div></div></div>;
  if (!v.ok) {
    return (
      <div className="dwk cp"><div className="wrap">{head}
        <div className="card empty"><b>{v.error === "not_ready" ? "This is not ready yet" : "This link does not work"}</b>
          {v.error === "not_ready" ? "Your design plan has not been sent to you yet. We will be in touch." : "Please check the link, or contact us and we will send a new one."}</div>
      </div></div>
    );
  }
  if (v.done) {
    return (
      <div className="dwk cp"><div className="wrap">{head}
        <div className="card empty"><b>Thank you, you are all set</b>We have your answers for {v.project?.address}. We will order everything and keep you posted on delivery.</div>
      </div></div>
    );
  }
  const lines = v.lines ?? [];
  const rooms = [...new Set(lines.map((l) => l.room || "Other"))];
  const answered = lines.filter((l) => dec[l.id]).length;
  return (
    <div className="dwk cp">
      <div className="wrap">
        {head}
        <h1>Your furniture plan</h1>
        <p className="meta" style={{ marginTop: 6 }}>{v.project?.address}. Please say yes or no to each item. If you say no, tell us what you would prefer.</p>
        <div className="card" style={{ marginTop: 12 }}>
          <div className="tot"><span>Total</span><b>{money(v.total ?? 0)}</b></div>
          {!!v.project?.budget && <div className="meta">Your budget is {money(v.project.budget)}.</div>}
        </div>
        {rooms.map((room) => (
          <section key={room}>
            <h2 style={{ margin: "18px 0 4px" }}>{room}</h2>
            {lines.filter((l) => (l.room || "Other") === room).map((l) => (
              <article key={l.id} className={"ci" + (dec[l.id] ? " dec" : "")}>
                <div>
                  <b style={{ color: "var(--ink)" }}>{l.name}{l.qty > 1 ? ` × ${l.qty}` : ""}</b>
                  {l.secondLook && <span className="chip a" style={{ marginLeft: 8 }}>New suggestion</span>}
                  {l.why && <div className="meta">{l.why}</div>}
                  <div className="meta">{l.store} · {money(l.price * l.qty)}{l.link && <> · <a href={l.link.startsWith("http") ? l.link : `https://${l.link}`} target="_blank" rel="noreferrer">See it</a></>}</div>
                </div>
                <div className="yn" role="group" aria-label={`Answer for ${l.name}`}>
                  <button className="y" aria-pressed={dec[l.id] === "yes"} onClick={() => setDec({ ...dec, [l.id]: "yes" })}>Yes</button>
                  <button className="n" aria-pressed={dec[l.id] === "no"} onClick={() => setDec({ ...dec, [l.id]: "no" })}>No</button>
                </div>
                {dec[l.id] === "no" && <div style={{ gridColumn: "1/-1" }}><input placeholder="What would you prefer? (optional)" value={com[l.id] ?? l.comment} onChange={(e) => setCom({ ...com, [l.id]: e.target.value })} /></div>}
              </article>
            ))}
          </section>
        ))}
        {msg && <div className="note">{msg}</div>}
        <div style={{ position: "sticky", bottom: 0, background: "#fff", padding: "12px 0", borderTop: "1px solid var(--line)", marginTop: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <span className="meta">{answered} of {lines.length} answered</span>
          <button className="btn pri" disabled={busy || answered < lines.length} onClick={() => void submit()}>Confirm my answers</button>
        </div>
      </div>
    </div>
  );
}
