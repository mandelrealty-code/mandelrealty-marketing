/**
 * Procurement tab on the unit page (Step 2B, mrg-onboarding-procurement-tab_1.html).
 *
 * Real data only: the lines and report live in the cleaner Supabase and are read and written by the admin server
 * (shared/pm/procurement.ts) with the service key. The same rules (ordering lock, over-budget flags, invoice gate) run
 * here for display and on the server for every write. Nothing here emails or messages anyone.
 */
import { useMemo, useState, type ReactElement } from "react";
import { pmPost } from "../clients/api";
import {
  HST,
  approvedOf,
  depositDefault,
  estimateTotal,
  invoiceBlocked,
  invoiceMath,
  isDelivered,
  isInstalled,
  isOrdered,
  isOver,
  lineFlagOpen,
  orderingBlocked,
  overPct,
  paidTotal,
  round2,
  totalOver,
  type ProcLine,
  type ProcurementPayload,
} from "../../../shared/pm/procurementParts";
import "./procurement.css";

/* ---------- icons (the design's line set) ---------- */
const P: Record<string, string> = {
  check: '<path d="m5 12 5 5 9-10"/>',
  lock2: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
  bag: '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
  ret: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
};
const Ic = ({ n, c = "" }: { n: keyof typeof P; c?: string }) => (
  <svg className={`i ${c}`} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: P[n] }} />
);

const money = (n: number | null | undefined) => (n == null ? "" : "$" + n.toFixed(2));
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const dateOnly = (ymd: string | null) =>
  ymd ? new Date(`${ymd.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
const todayYmd = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
const first = (name: string | null) => (name || "").trim().split(/\s+/)[0] || "";
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const isAmazon = (store: string | null) => /amazon/i.test(store || "");

type Form = {
  id: string;
  store: string;
  no: string;
  paid: string;
  to: "unit" | "office";
  isSub: boolean;
  sub: string;
  file: File | null;
};

const MAX_FILE = 3_000_000;
function readBase64(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = () => reject(new Error("Could not read that file."));
    r.readAsDataURL(f);
  });
}
async function filePayload(f: File | null): Promise<Record<string, string>> {
  if (!f) return {};
  if (f.size > MAX_FILE) throw new Error("That file is too big (3 MB max). Take a smaller photo or a PDF.");
  const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
  return { receipt_base64: await readBase64(f), receipt_ext: ext, receipt_type: f.type || "image/jpeg" };
}

export default function ProcurementTab({
  proc,
  unitId,
  reload,
  toast,
}: {
  proc: ProcurementPayload | undefined;
  unitId: string;
  reload: () => Promise<void>;
  toast: (m: string) => void;
}) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [formErr, setFormErr] = useState("");
  const [depAmt, setDepAmt] = useState<string | null>(null);
  const [recDate, setRecDate] = useState(todayYmd());

  const report = proc?.report ?? null;
  const lines = useMemo(() => proc?.lines ?? [], [proc]);

  async function run(key: string, action: string, body: Record<string, unknown>, ok: string | ((r: Record<string, unknown>) => string)) {
    setBusy(key);
    setErr("");
    try {
      const r = await pmPost<Record<string, unknown>>("onboarding", { op: "procurement", unit_id: unitId, action, ...body });
      await reload();
      toast(typeof ok === "function" ? ok(r) : ok);
      return true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work.");
      return false;
    } finally {
      setBusy("");
    }
  }

  /* ---------- states before the flow starts ---------- */
  if (!proc) return <div className="msg">Loading…</div>;
  if (proc.setupError)
    return (
      <div className="msg err" role="alert">
        {proc.setupError}
      </div>
    );
  if (!proc.linked) return <div className="msg">Link this unit to its Stravo property on the Audit tab first.</div>;
  if (!report) return <div className="msg">No owner report yet. Procurement starts after the client review.</div>;
  if (!report.ccAuthorized) return <div className="msg">The client hasn’t authorized yet. Procurement opens once they do.</div>;
  if (!lines.length) return <div className="msg">No “Buy it for me” lines on this report, so there’s nothing to order.</div>;

  const n = lines.length;
  const approved = approvedOf(report, lines);
  const noPrice = lines.filter((l) => l.estimate == null).length;
  const depState = report.depositReceivedOn ? "g" : report.depositRequestedOn ? "r" : "n";
  const locked = !report.depositReceivedOn;
  const block = orderingBlocked(report, lines);
  const allInstalled = lines.every(isInstalled);
  const over = totalOver(report, lines);
  const amazonCart = lines.find((l) => isAmazon(l.store) && l.orderNumber)?.orderNumber ?? null;

  /* ---------- summary strip ---------- */
  const strip = (
    <section className="card pr-sec">
      <div className="pr-sh">
        <h2>Procurement and install</h2>
        <span>Step 2B · MRG buys, the onboarder installs</span>
      </div>
      <div className="pr-strip">
        <div className="pr-stat">
          <span>Approved total</span>
          <b>{money(approved)} + HST</b>
          <small>{noPrice ? `${plural(noPrice, "line")} with no price yet` : "All lines priced"}</small>
        </div>
        <div className="pr-stat">
          <span>Deposit</span>
          <span className={`pr-dp ${depState}`}>
            {depState === "g" ? <Ic n="check" c="xs" /> : null}
            {depState === "g"
              ? `Received ${dateOnly(report.depositReceivedOn)}`
              : depState === "r"
                ? `Requested ${dateOnly(report.depositRequestedOn)}`
                : "Not requested"}
          </span>
        </div>
        <div className="pr-stat">
          <span>Ordered</span>
          <b>
            {lines.filter(isOrdered).length} / {n}
          </b>
        </div>
        <div className="pr-stat">
          <span>Delivered</span>
          <b>
            {lines.filter(isDelivered).length} / {n}
          </b>
        </div>
        <div className="pr-stat">
          <span>Installed</span>
          <b>
            {lines.filter(isInstalled).length} / {n}
          </b>
        </div>
      </div>
    </section>
  );

  /* ---------- banners ---------- */
  const banners = (
    <>
      {allInstalled ? (
        <div className="pr-ban g">
          <span className="bi">
            <Ic n="check" c="sm" />
          </span>
          <span>
            <b>Every line is installed. 2B is closed.</b> Go-live check is open.
          </span>
        </div>
      ) : null}
      {over ? (
        <div className="pr-ban r">
          <span className="bi">
            <Ic n="flag" c="sm" />
          </span>
          <span>
            <b>
              Paid total {money(paidTotal(lines))} is over the approved {money(approved)}.
            </b>{" "}
            Ryan or Shane must approve before ordering more.
          </span>
          <span className="r2">
            <button
              type="button"
              className="btn sm primary"
              disabled={!!busy}
              onClick={() => void run("total", "approve_total", {}, "New total approved")}
            >
              Approve new total
            </button>
          </span>
        </div>
      ) : null}
      {err ? (
        <div className="msg err" role="alert">
          {err}
        </div>
      ) : null}
    </>
  );

  /* ---------- deposit ---------- */
  const est = estimateTotal(lines);
  const hst = round2(est * HST);
  const depValue = depAmt ?? (report.depositAmount ?? depositDefault(lines)).toFixed(2);
  const deposit = (
    <section className="card pr-sec">
      <div className="pr-sh">
        <h2>Deposit</h2>
        <span>Ordering waits until the deposit is received</span>
      </div>
      <div className="pr-dgrid">
        <div>
          <label className="pr-flabel" htmlFor="pr-dep">
            Deposit amount
          </label>
          <div className="pr-amt">
            <span>$</span>
            <input
              id="pr-dep"
              inputMode="decimal"
              value={depValue}
              readOnly={!!report.depositRequestedOn}
              onChange={(e) => setDepAmt(e.target.value)}
            />
          </div>
          <div className="pr-calc">
            Default: approved estimate <b>{money(est)}</b> + HST <b>{money(hst)}</b> = <b>{money(round2(est + hst))}</b>
            {noPrice ? (
              <>
                <br />
                {noPrice === 1 ? "1 line has" : `${noPrice} lines have`} no price yet and {noPrice === 1 ? "isn’t" : "aren’t"} in the
                default. Raise the amount if you want {noPrice === 1 ? "it" : "them"} covered.
              </>
            ) : null}
          </div>
        </div>
        <div className="pr-dsteps">
          <div className={`pr-dst ${report.depositRequestedOn ? "ok" : ""}`}>
            <span className="n">{report.depositRequestedOn ? <Ic n="check" c="xs" /> : "1"}</span>
            <span>
              <b>{report.depositRequestedOn ? "Deposit requested" : "Request deposit"}</b>
              <small>
                {report.depositRequestedOn
                  ? `${dateOnly(report.depositRequestedOn)} · ${money(report.depositAmount)}`
                  : "Records today’s date. No message is sent from here."}
              </small>
            </span>
            <span className="r">
              {!report.depositRequestedOn ? (
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={!!busy}
                  onClick={() =>
                    void run("dep", "deposit_request", { amount: depValue }, "Deposit request recorded").then((ok) => ok && setDepAmt(null))
                  }
                >
                  Request deposit
                </button>
              ) : null}
            </span>
          </div>
          <div className={`pr-dst ${report.depositReceivedOn ? "ok" : ""}`}>
            <span className="n">{report.depositReceivedOn ? <Ic n="check" c="xs" /> : "2"}</span>
            <span>
              <b>{report.depositReceivedOn ? "Deposit received" : "Mark received"}</b>
              <small>
                {report.depositReceivedOn
                  ? `${dateOnly(report.depositReceivedOn)} · ${money(report.depositAmount)}`
                  : report.depositRequestedOn
                    ? "When the owner’s payment lands"
                    : "After the deposit is requested"}
              </small>
            </span>
            <span className="r">
              {report.depositReceivedOn ? null : report.depositRequestedOn ? (
                <>
                  <label className="sr" htmlFor="pr-rdate">
                    Date received
                  </label>
                  <input type="date" id="pr-rdate" value={recDate} max={todayYmd()} onChange={(e) => setRecDate(e.target.value)} />
                  <button
                    type="button"
                    className="btn sm primary"
                    disabled={!!busy}
                    onClick={() => void run("rec", "deposit_received", { date: recDate }, "Deposit received · ordering unlocked")}
                  >
                    Mark received
                  </button>
                </>
              ) : (
                <button type="button" className="btn sm" disabled>
                  Mark received
                </button>
              )}
            </span>
          </div>
          <div className="pr-ph">
            <Ic n="link" c="xs" />
            Payment link: placeholder until Stripe is connected
          </div>
        </div>
      </div>
    </section>
  );

  /* ---------- order form ---------- */
  function openForm(l: ProcLine) {
    setFormErr("");
    setErr("");
    const store = l.store || "";
    setForm({ id: l.id, store, no: isAmazon(store) && amazonCart ? amazonCart : "", paid: "", to: "unit", isSub: false, sub: "", file: null });
  }
  async function saveForm(l: ProcLine) {
    if (!form) return;
    if (!form.store.trim()) return setFormErr("Add the store");
    if (!form.no.trim()) return setFormErr("Add the order number");
    const paid = Number(form.paid.replace(/[$,\s]/g, ""));
    if (!form.paid.trim() || !Number.isFinite(paid) || paid < 0) return setFormErr("Add the price paid");
    if (form.isSub && !form.sub.trim()) return setFormErr("A substitute needs a reason");
    let file: Record<string, string>;
    try {
      file = await filePayload(form.file);
    } catch (e) {
      return setFormErr(e instanceof Error ? e.message : "Could not read that file.");
    }
    setFormErr("");
    const ok = await run(
      `log-${l.id}`,
      "log_order",
      {
        item_id: l.id,
        store: form.store.trim(),
        order_number: form.no.trim(),
        price_paid: paid,
        delivered_to: form.to,
        is_substitute: form.isSub,
        substitute_reason: form.sub.trim(),
        ...file,
      },
      (r) => (r.flagged ? "Order saved · flagged for approval" : "Order saved"),
    );
    if (ok) setForm(null);
  }
  const knownStores = [...new Set(["Amazon", ...lines.map((l) => l.store).filter((s): s is string => !!s)])];
  const formEl = (l: ProcLine) =>
    form && form.id === l.id ? (
      <div className="pr-form" role="group" aria-label={`Log order for ${l.name}`}>
        <div className="f">
          <label htmlFor="pr-fstore">Store</label>
          <input
            className="input"
            id="pr-fstore"
            list="pr-stores"
            value={form.store}
            placeholder="e.g. Amazon"
            onChange={(e) => {
              const store = e.target.value;
              setForm({ ...form, store, no: !form.no && isAmazon(store) && amazonCart ? amazonCart : form.no });
            }}
          />
          <datalist id="pr-stores">
            {knownStores.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div className="f">
          <label htmlFor="pr-fno">Order number</label>
          <input className="input" id="pr-fno" value={form.no} placeholder="Order number" onChange={(e) => setForm({ ...form, no: e.target.value })} />
        </div>
        <div className="f">
          <label htmlFor="pr-fpaid">
            Price paid <em>(before HST)</em>
          </label>
          <input
            className="input"
            id="pr-fpaid"
            inputMode="decimal"
            autoFocus
            value={form.paid}
            placeholder={l.estimate != null ? `Estimate ${money(l.estimate)}` : "No estimate"}
            onChange={(e) => setForm({ ...form, paid: e.target.value })}
          />
        </div>
        <div className="f">
          <label>Receipt</label>
          <label className="pr-upl">
            <Ic n="upload" c="sm" />
            {form.file ? form.file.name : "Upload receipt"}
            <input type="file" accept="image/*,application/pdf" onChange={(e) => setForm({ ...form, file: e.target.files?.[0] ?? null })} />
          </label>
        </div>
        <div className="f">
          <label id="pr-fto">Deliver to</label>
          <div className="pr-seg2" role="group" aria-labelledby="pr-fto">
            <button type="button" aria-pressed={form.to !== "office"} onClick={() => setForm({ ...form, to: "unit" })}>
              Unit
            </button>
            <button type="button" aria-pressed={form.to === "office"} onClick={() => setForm({ ...form, to: "office" })}>
              Office
            </button>
          </div>
        </div>
        <div className="full">
          <label className="pr-chk">
            <input type="checkbox" checked={form.isSub} onChange={(e) => setForm({ ...form, isSub: e.target.checked })} />
            This is a substitute product
          </label>
          {form.isSub ? (
            <>
              <label className="sr" htmlFor="pr-fsub">
                Reason for substitute
              </label>
              <textarea
                className="input"
                id="pr-fsub"
                value={form.sub}
                placeholder="Why this product instead? (required)"
                onChange={(e) => setForm({ ...form, sub: e.target.value })}
              />
            </>
          ) : null}
        </div>
        <div className="pr-fend">
          {formErr ? <span className="pr-err">{formErr}</span> : null}
          <button type="button" className="btn ghost" onClick={() => setForm(null)}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={!!busy} onClick={() => void saveForm(l)}>
            {busy === `log-${l.id}` ? "Saving…" : "Save order"}
          </button>
        </div>
      </div>
    ) : null;

  async function uploadReceipt(l: ProcLine, f: File | undefined) {
    if (!f) return;
    try {
      const file = await filePayload(f);
      await run(`rc-${l.id}`, "receipt", { item_id: l.id, ...file }, "Receipt added");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not read that file.");
    }
  }

  /* ---------- one line ---------- */
  const lineEl = (l: ProcLine) => {
    const onboarder = first(l.boughtBy) || "The onboarder";
    const estimateEl = (
      <div className="es">
        {l.estimate == null ? (
          <span className="pr-np">No price yet</span>
        ) : (
          <>
            {money(l.estimate)}
            <small>{l.qty > 1 ? `${l.qty} × ${money(round2(l.estimate / l.qty))}` : "Estimate"}</small>
          </>
        )}
      </div>
    );
    let ordered: ReactElement;
    let delivered: ReactElement;
    const extra: ReactElement[] = [];
    if (l.onboarderToBuy) {
      ordered = (
        <div className="pr-cell">
          <span className="pr-ml">Ordered</span>
          <span className="pr-tag b">
            <Ic n="bag" c="xs" />
            Onboarder to buy
          </span>
          {l.pricePaid != null ? (
            <>
              <small style={{ marginTop: 4 }}>
                {onboarder} paid <b>{money(l.pricePaid)}</b> · Receipt {l.hasReceipt ? <Ic n="check" c="xs" /> : "missing"}
              </small>
              <small>Goes on {onboarder === "The onboarder" ? "the onboarder’s" : `${onboarder}’s`} invoice to MRG, billed to the client</small>
            </>
          ) : (
            <>
              <small style={{ marginTop: 4 }}>The onboarder logs the receipt and price on site</small>
              {!l.boughtAt ? (
                <button
                  type="button"
                  className="pr-lnk mut"
                  disabled={!!busy}
                  onClick={() => void run(`otb-${l.id}`, "otb", { item_id: l.id, on: false }, "Back to MRG orders")}
                >
                  Undo
                </button>
              ) : null}
            </>
          )}
        </div>
      );
      delivered = (
        <div className="pr-cell">
          <span className="pr-ml">Delivered</span>
          {l.boughtAt ? (
            <>
              <b>Bought on site</b>
              <small>{day(l.boughtAt)}</small>
              {isInstalled(l) ? (
                <span className="pr-tag g">
                  <Ic n="check" c="xs" />
                  Installed {day(l.installedAt)}
                </span>
              ) : null}
            </>
          ) : (
            <span className="pr-mut">Not bought yet</span>
          )}
        </div>
      );
    } else if (isOrdered(l)) {
      ordered = (
        <div className="pr-cell">
          <span className="pr-ml">Ordered</span>
          <b>{money(l.pricePaid)}</b> <span className="pr-mut">paid</span>
          <small>
            #{l.orderNumber} · {day(l.orderedAt)}
          </small>
          {l.hasReceipt ? (
            l.receiptUrl ? (
              <a className="pr-tag g" href={l.receiptUrl} target="_blank" rel="noreferrer">
                <Ic n="receipt" c="xs" />
                Receipt
              </a>
            ) : (
              <span className="pr-tag g">
                <Ic n="receipt" c="xs" />
                Receipt
              </span>
            )
          ) : (
            <>
              <span className="pr-tag a">Receipt missing</span>{" "}
              <label className="pr-upl sm">
                <Ic n="upload" c="xs" />
                {busy === `rc-${l.id}` ? "Uploading…" : "Upload receipt"}
                <input type="file" accept="image/*,application/pdf" disabled={!!busy} onChange={(e) => void uploadReceipt(l, e.target.files?.[0])} />
              </label>
            </>
          )}
          {l.substituteReason ? (
            <>
              {" "}
              <span className="pr-tag n">
                <Ic n="swap" c="xs" />
                Substitute
              </span>
            </>
          ) : null}
        </div>
      );
      const where = l.deliveredTo === "office" ? "office" : "unit";
      delivered = (
        <div className="pr-cell">
          <span className="pr-ml">Delivered</span>
          {isDelivered(l) ? (
            <>
              <b>{where === "unit" ? "At the unit" : "At the office"}</b>
              <small>{dateOnly(l.deliveredOn)}</small>
              {isInstalled(l) ? (
                <span className="pr-tag g">
                  <Ic n="check" c="xs" />
                  Installed {day(l.installedAt)}
                </span>
              ) : null}
            </>
          ) : (
            <>
              <span className="pr-mut">To {where === "unit" ? "the unit" : "the office"}</span>
              <div className="pr-acts">
                <button
                  type="button"
                  className="btn sm"
                  disabled={!!busy}
                  onClick={() => void run(`del-${l.id}`, "delivered", { item_id: l.id, date: todayYmd() }, "Marked delivered")}
                >
                  Mark delivered
                </button>
              </div>
            </>
          )}
        </div>
      );
    } else {
      ordered = (
        <div className="pr-cell">
          <span className="pr-ml">Ordered</span>
          <span className="pr-mut">Not ordered</span>
          <div className="pr-acts">
            <button type="button" className={`btn sm ${block ? "" : "primary"}`} disabled={!!block || !!busy} title={block ?? undefined} onClick={() => openForm(l)}>
              Log order
            </button>
            <button
              type="button"
              className="pr-lnk"
              disabled={!!block || !!busy}
              onClick={() => void run(`otb-${l.id}`, "otb", { item_id: l.id, on: true }, `${l.name} marked Onboarder to buy`)}
            >
              Onboarder to buy
            </button>
          </div>
        </div>
      );
      delivered = (
        <div className="pr-cell">
          <span className="pr-ml">Delivered</span>
          <span className="pr-mut">Not yet</span>
        </div>
      );
    }
    if (isOver(l) && lineFlagOpen(l))
      extra.push(
        <div className="pr-sub flag" key="flag">
          <span className="fi">
            <Ic n="flag" c="sm" />
          </span>
          <span>
            <b>{overPct(l)}% over estimate.</b> Paid {money(l.pricePaid)} against {money(l.estimate)}. Ryan or Shane must approve.
          </span>
          <span className="r">
            <button
              type="button"
              className="btn sm dangerline"
              disabled={!!busy}
              onClick={() => void run(`fl-${l.id}`, "flag", { item_id: l.id, decision: "reject" }, "Order rejected")}
            >
              Reject
            </button>
            <button
              type="button"
              className="btn sm primary"
              disabled={!!busy}
              onClick={() => void run(`fl-${l.id}`, "flag", { item_id: l.id, decision: "approve" }, "Over-budget line approved")}
            >
              Approve
            </button>
          </span>
        </div>,
      );
    if (isOver(l) && l.overBudget === "approved")
      extra.push(
        <div className="pr-sub ok" key="ok">
          <Ic n="check" c="sm" />
          <span>
            {overPct(l)}% over estimate, approved{l.overBudgetBy ? ` by ${l.overBudgetBy}` : ""}
          </span>
        </div>,
      );
    if (l.onboarderToBuy && isOver(l) && l.overBudget === "rejected")
      extra.push(
        <div className="pr-sub flag" key="rej-otb">
          <span className="fi">
            <Ic n="flag" c="sm" />
          </span>
          <span>
            <b>{overPct(l)}% over estimate, rejected{l.overBudgetBy ? ` by ${l.overBudgetBy}` : ""}.</b> Bought on site, so the purchase stands.
          </span>
        </div>,
      );
    if (l.substituteReason)
      extra.push(
        <div className="pr-sub info" key="sub">
          <Ic n="swap" c="sm" />
          <span>
            <b>Substitute:</b> {l.substituteReason}
          </span>
        </div>,
      );
    if (l.returnStatus)
      extra.push(
        <div className="pr-sub info" key="ret">
          <Ic n="ret" c="sm" />
          <span>
            <b>Return task:</b> {l.returnOpenedBy ? `${first(l.returnOpenedBy)} reported: ` : ""}
            {l.returnReason || "Damaged or wrong item."}
            {l.returnPhotoUrl ? (
              <>
                {" "}
                <a className="pr-lnk" href={l.returnPhotoUrl} target="_blank" rel="noreferrer">
                  Photo
                </a>
              </>
            ) : null}
          </span>
          <span className="r">
            {l.returnStatus === "closed" ? (
              <span className="pr-tag g">
                <Ic n="check" c="xs" />
                Return sent
              </span>
            ) : (
              <button
                type="button"
                className="btn sm"
                disabled={!!busy}
                onClick={() => void run(`rt-${l.id}`, "return_close", { item_id: l.id }, "Return task closed")}
              >
                Mark return sent
              </button>
            )}
          </span>
        </div>,
      );
    if (!l.onboarderToBuy && !isOrdered(l) && l.overBudget === "rejected")
      extra.push(
        <div className="pr-sub flag" key="rej">
          <span className="fi">
            <Ic n="flag" c="sm" />
          </span>
          <span>
            <b>Order rejected.</b> Cancel or return it, then log a new order.
          </span>
        </div>,
      );
    return (
      <div className="pr-ln" key={l.id}>
        <div className="it">
          <b>{l.name}</b>
          <small>
            {l.room} · Qty {l.qty}
          </small>
        </div>
        {estimateEl}
        {ordered}
        {delivered}
        {extra}
        {formEl(l)}
      </div>
    );
  };

  /* ---------- orders, grouped by store (Amazon is one cart) ---------- */
  const groups = new Map<string, ProcLine[]>();
  for (const l of lines) {
    const key = l.store ? (isAmazon(l.store) ? "Amazon" : l.store.trim()) : "";
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const order = [...groups.keys()].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a === "Amazon" ? -1 : b === "Amazon" ? 1 : a.localeCompare(b)));
  const orders = (
    <section className={`card pr-sec ${locked ? "pr-locked" : ""}`}>
      <div className="pr-sh">
        <h2>Orders</h2>
        <span>Grouped by store</span>
      </div>
      {locked ? (
        <div className="pr-lockn">
          <Ic n="lock2" c="sm" />
          <span>
            <b>Ordering is locked</b> until the deposit is marked received.
          </span>
        </div>
      ) : null}
      {order.map((k) => (
        <div className="pr-grp" key={k || "none"}>
          <div className="pr-gh">
            <b>{k || "No store yet"}</b>
            <span>{k === "Amazon" ? "One cart for every Amazon line" : k ? "Order per line" : "Pick the store when you log the order"}</span>
            <span className="r">
              {k === "Amazon" && amazonCart ? <span className="pr-tag n">Cart #{amazonCart}</span> : null}
            </span>
          </div>
          <div className="pr-cols">
            <span>Item</span>
            <span>Estimate</span>
            <span>Ordered</span>
            <span>Delivered</span>
          </div>
          {groups.get(k)!.map(lineEl)}
        </div>
      ))}
    </section>
  );

  /* ---------- final invoice ---------- */
  const drafted = !!report.invoiceCreatedAt;
  const gate = invoiceBlocked(report, lines);
  const m = invoiceMath(report, lines);
  const iv = drafted
    ? {
        receipts: report.invoiceReceiptsTotal ?? m.receipts,
        hst: report.invoiceHst ?? m.hst,
        deposit: report.invoiceDeposit ?? m.deposit,
        balance: report.invoiceBalance ?? m.balance,
      }
    : m;
  const invoice = (
    <section className="card pr-sec">
      <div className="pr-sh">
        <h2>Final invoice</h2>
        <span>Receipts plus HST, minus deposit</span>
      </div>
      <div className="pr-inv">
        <div className="pr-ivt">
          <div className="pr-ivr">
            <span>Receipts total</span>
            <span>{money(iv.receipts)}</span>
          </div>
          <div className="pr-ivr">
            <span>HST (13%)</span>
            <span>{money(iv.hst)}</span>
          </div>
          <div className="pr-ivr">
            <span>Deposit {report.depositReceivedOn ? "received" : "(not received)"}</span>
            <span>− {money(iv.deposit)}</span>
          </div>
          {gate && !drafted ? (
            <div className="pr-ivr big">
              <span>Balance due or refund</span>
              <span className="pr-mut" style={{ fontSize: 14, fontWeight: 600 }}>
                Not final yet
              </span>
            </div>
          ) : iv.balance >= 0 ? (
            <div className="pr-ivr big">
              <span>Balance due from client</span>
              <span>{money(iv.balance)}</span>
            </div>
          ) : (
            <div className="pr-ivr big">
              <span>Refund to client</span>
              <span>{money(-iv.balance)}</span>
            </div>
          )}
        </div>
        <div className="pr-ivn">
          {drafted ? (
            <>
              <div className="pr-dr">
                <span className="di">
                  <Ic n="file" c="sm" />
                </span>
                <span>
                  <b>Invoice draft</b>
                  <small>
                    Created {day(report.invoiceCreatedAt)} · {report.invoiceSentAt ? `Marked sent ${day(report.invoiceSentAt)}` : "Not sent"}
                  </small>
                </span>
              </div>
              {!report.invoiceSentAt ? (
                <div className="pr-acts">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!!busy}
                    onClick={() => void run("sent", "invoice_sent", {}, "Invoice marked as sent")}
                  >
                    Mark as sent
                  </button>
                </div>
              ) : null}
              <p className="pr-mut" style={{ fontSize: 12, margin: "10px 0 0" }}>
                Send the invoice to the owner yourself. Nothing is emailed from here.
              </p>
            </>
          ) : (
            <>
              <p>All receipts plus HST, minus the deposit.</p>
              <button
                type="button"
                className="btn primary"
                disabled={!!gate || !!busy}
                onClick={() => void run("draft", "invoice_draft", {}, "Invoice draft created · not sent")}
              >
                <Ic n="file" c="sm" />
                Create invoice draft
              </button>
              <p className="pr-mut" style={{ fontSize: 12, margin: "8px 0 0" }}>
                {gate ?? "Creates a draft only. Nothing is sent."}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );

  return (
    <div className="pr pr-stack">
      {strip}
      {banners}
      {deposit}
      {orders}
      {invoice}
    </div>
  );
}
