import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { pmGet, pmPost } from "../../clients/api";
import { Icon } from "../clients/icons";
import { MonthPicker, moneyExact } from "../clients/uiBits";
import "./monthEnd.css";

/**
 * Revenue → Month end (design: mrg-month-end.html). One row per client: what goes out, the QuickBooks customer,
 * and whether it's ready. Review opens the drawer. Nothing on this screen sends: sending is added separately and
 * always goes through a confirm step.
 */

type Line = { key: string; description: string; amount_cents: number; taxable: boolean; property_name: string };
type Send = {
  status: "draft" | "approved" | "sending" | "sent" | "failed";
  email_to: string | null;
  email_subject: string | null;
  email_message: string | null;
  approved_by: string | null;
  sent_at: string | null;
  qbo_doc_number: string | null;
  error: string | null;
};
type Status = "not_prepared" | "ready" | "look" | "sending" | "sent" | "failed";
type Row = {
  client_id: string;
  name: string;
  email: string;
  properties: string[];
  plans: string[];
  payment: "invoice" | "auto_deduction" | "mixed";
  kind: "invoice" | "report_only";
  total_cents: number;
  lines: Line[];
  hst_cents: number;
  net_cents: number;
  qbo: { needed: boolean; linked: boolean; customer_id: string | null; customer_name: string | null };
  problems: string[];
  checks: string[];
  status: Status;
  send: Send | null;
  pay: { state: "paid" | "unpaid" | "overdue" | "partial" | "unknown"; balance_cents: number; due_date: string | null; days_overdue: number } | null;
};
type MonthEndData = { year_month: string; month_open: boolean; qbo_connected: boolean; rows: Row[] };
type Customer = { id: string; name: string; email: string; company: string; balance_cents: number; active: boolean };
type Filter = "all" | "look" | "ready" | "sent" | "unpaid" | "rep";

function prevMonth(): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  const y = Number(p.find((x) => x.type === "year")!.value);
  const m = Number(p.find((x) => x.type === "month")!.value);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function monthName(ym: string, withYear = true): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString("en-US", { month: "long", year: withYear ? "numeric" : undefined, timeZone: "UTC" });
}
const money = (c: number) => moneyExact(c, "CAD");

function goesOut(r: Row): string {
  if (r.kind === "report_only") return "Report only · nothing owed";
  return r.payment === "auto_deduction" ? `Balance owed ${money(r.total_cents)} · invoice + report` : `Invoice ${money(r.total_cents)} + report`;
}
function payLabel(p: Row["payment"]): string {
  return p === "invoice" ? "Invoice" : p === "auto_deduction" ? "Auto-deduction" : "Mixed";
}
function defaultSubject(r: Row, ym: string): string {
  return `Your ${monthName(ym)} report${r.kind === "invoice" ? " and invoice" : ""} · Mandel Realty Group`;
}
function defaultMessage(r: Row, ym: string): string {
  const first = r.name.split(/\s+/)[0] || r.name;
  const m = monthName(ym, false);
  return `Hi ${first},\n\nYour ${m} report is attached${
    r.kind === "invoice" ? `, with your invoice for ${money(r.total_cents)}.` : ". Nothing is owed this month."
  }\n\nThank you,\nMandel Realty Group`;
}
function reportUrl(clientId: string, ym: string): string {
  return `/api/admin/pm?${new URLSearchParams({ resource: "monthly_report", client_id: clientId, month: ym })}`;
}

async function qbo<T>(op: string, init?: { method?: "GET" | "POST"; query?: Record<string, string>; body?: unknown }): Promise<T> {
  const q = init?.query ? `?${new URLSearchParams(init.query)}` : "";
  const res = await fetch(`/api/admin/qbo/${op}${q}`, {
    method: init?.method ?? "GET",
    credentials: "include",
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "QuickBooks request failed.");
  return data;
}

function PayChip({ r }: { r: Row }): ReactElement | null {
  const p = r.pay;
  if (!p) return null;
  if (p.state === "paid")
    return (
      <span className="tagr g" style={{ marginTop: 6 }}>
        <Icon name="check" className="i xs" />
        Paid
      </span>
    );
  if (p.state === "overdue") return <span className="tagr r" style={{ marginTop: 6 }}>Overdue {p.days_overdue} day{p.days_overdue === 1 ? "" : "s"} · {money(p.balance_cents)}</span>;
  if (p.state === "partial") return <span className="tagr a" style={{ marginTop: 6 }}>Part paid · {money(p.balance_cents)} left</span>;
  if (p.state === "unpaid")
    return (
      <span className="tagr n" style={{ marginTop: 6 }}>
        Unpaid · {money(p.balance_cents)}
        {p.due_date ? ` · due ${new Date(`${p.due_date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}` : ""}
      </span>
    );
  return <small style={{ marginTop: 6 }}>Payment status unavailable. Check QuickBooks.</small>;
}

function StatusCell({ r, open }: { r: Row; open: boolean }): ReactElement {
  if (open) {
    return (
      <>
        <span className="tagr n">Not prepared</span>
        <small>Month still open</small>
      </>
    );
  }
  if (r.status === "ready")
    return (
      <span className="tagr g">
        <Icon name="check" className="i xs" />
        Ready
      </span>
    );
  if (r.status === "look") {
    const first = r.problems[0] || r.checks[0] || "";
    const more = r.problems.length + r.checks.length - 1;
    return (
      <>
        <span className="tagr a">Needs a look</span>
        <small>
          {first}
          {more > 0 ? ` · +${more} more` : ""}
        </small>
      </>
    );
  }
  if (r.status === "sending") return <span className="tagr n">Sending…</span>;
  if (r.status === "failed")
    return (
      <>
        <span className="tagr r">Didn’t send</span>
        <small className="rd">{r.send?.error || "Something went wrong."}</small>
      </>
    );
  if (r.status === "sent")
    return (
      <>
        <span className="tagr s">
          <Icon name="check" className="i xs" />
          Sent{r.send?.sent_at ? ` ${new Date(r.send.sent_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}
          {r.kind === "report_only" ? " · Report only" : r.send?.qbo_doc_number ? ` · #${r.send.qbo_doc_number}` : ""}
        </span>
        <PayChip r={r} />
      </>
    );
  return <span className="tagr n">Not prepared</span>;
}

function QbCell({ r, connected, onReview }: { r: Row; connected: boolean; onReview: () => void }): ReactElement {
  if (!r.qbo.needed) return <span className="qbm n">Not needed · report only</span>;
  if (!connected)
    return (
      <span className="qbm n">
        <Icon name="link" className="i xs" />
        QuickBooks not connected
      </span>
    );
  if (r.qbo.linked)
    return (
      <span className="qbm g">
        <Icon name="check" className="i xs" />
        Matched · {r.qbo.customer_name}
      </span>
    );
  return (
    <button type="button" className="qbm r" onClick={onReview}>
      <Icon name="alert" className="i xs" />
      Find or create customer
    </button>
  );
}

export function MonthEndView({
  phone,
  onBack,
  onOpenSettings,
  onToast,
}: {
  phone: boolean;
  onBack: () => void;
  onOpenSettings: () => void;
  onToast: (m: string) => void;
}): ReactElement {
  const [month, setMonth] = useState(prevMonth);
  const [data, setData] = useState<MonthEndData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await pmGet<MonthEndData>("month_end", { month }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t load month end.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = data?.rows ?? [];
  const open = data?.month_open ?? false;
  const counts = useMemo(
    () => ({
      all: rows.length,
      look: rows.filter((r) => r.status === "look" || r.status === "failed").length,
      ready: rows.filter((r) => r.status === "ready").length,
      sent: rows.filter((r) => r.status === "sent").length,
      unpaid: rows.filter((r) => r.pay && (r.pay.state === "unpaid" || r.pay.state === "overdue" || r.pay.state === "partial")).length,
      rep: rows.filter((r) => r.kind === "report_only").length,
    }),
    [rows],
  );
  const shown = rows.filter((r) =>
    filter === "all"
      ? true
      : filter === "look"
        ? r.status === "look" || r.status === "failed"
        : filter === "ready"
          ? r.status === "ready"
          : filter === "sent"
            ? r.status === "sent"
            : filter === "unpaid"
              ? Boolean(r.pay && (r.pay.state === "unpaid" || r.pay.state === "overdue" || r.pay.state === "partial"))
              : r.kind === "report_only",
  );
  const drawerRow = rows.find((r) => r.client_id === openId) ?? null;

  const prog = loading
    ? ""
    : open
      ? `${rows.length} clients · ${monthName(month, false)} is still open · Preview`
      : `${rows.length} clients · ${counts.ready} ready · ${counts.look} need a look · ${counts.sent} sent`;

  return (
    <div className="mex">
      <div className="content">
        <div className="crumb2">
          <button type="button" className="lnk mut" onClick={onBack}>
            Revenue
          </button>
          <span>/</span>Month end
        </div>
        <div className="phead">
          <div>
            <h1>Month end</h1>
            <div className="mpick">
              <MonthPicker value={month} onChange={setMonth} disabled={loading} phone={phone} />
            </div>
            <p className="prog">{prog}</p>
          </div>
        </div>

        {!loading && data && !data.qbo_connected ? (
          <div className="ban a">
            <Icon name="link" className="i sm" />
            <div>
              <b>Connect QuickBooks to create invoices</b>
              <span>Reports still go out. Clients who owe money wait here until QuickBooks is connected.</span>
            </div>
            <button type="button" className="btn sm primary" onClick={onOpenSettings}>
              Connect QuickBooks
            </button>
          </div>
        ) : null}
        {!loading && open ? (
          <div className="ban n">
            <Icon name="clock" className="i sm" />
            <div>
              <b>{monthName(month, false)} is still open · Preview</b>
              <span>Amounts update as stays come in. Sending opens once the month is over.</span>
            </div>
          </div>
        ) : null}

        {loading ? (
          <section className="card mlist" aria-busy="true">
            {[1, 2, 3, 4, 5].map((k) => (
              <div className="mrow sk" key={k}>
                <span className="skl w5" />
                <span className="skl w3" />
                <span className="skl w3" />
                <span className="skl w2" />
              </div>
            ))}
            <p className="meta" style={{ padding: "12px 16px" }}>
              Loading {monthName(month, false)} from Hospitable and QuickBooks…
            </p>
          </section>
        ) : error ? (
          <section className="card">
            <div className="empty">
              <b>Couldn’t load {monthName(month, false)}</b>
              <span>{error} Nothing was sent or changed.</span>
              <button type="button" className="btn primary" style={{ marginTop: 10 }} onClick={() => void load()}>
                Retry
              </button>
            </div>
          </section>
        ) : (
          <>
            <div className="fchips" role="group" aria-label="Filter clients">
              {(
                [
                  ["all", "All"],
                  ["look", "Needs a look"],
                  ["ready", "Ready"],
                  ["sent", "Sent"],
                  ["unpaid", "Unpaid"],
                  ["rep", "Report only"],
                ] as const
              ).map(([v, l]) => (
                <button type="button" key={v} aria-pressed={filter === v} onClick={() => setFilter(v)}>
                  {l}
                  <span className="n">{counts[v]}</span>
                </button>
              ))}
            </div>
            <section className="card mlist">
              <div className="mhd">
                <span>Client</span>
                <span>Goes out</span>
                <span>QuickBooks</span>
                <span>Status</span>
                <span />
              </div>
              <div role="list">
                {shown.length === 0 ? (
                  <p className="meta" style={{ padding: "16px" }}>
                    No clients here.
                  </p>
                ) : null}
                {shown.map((r) => (
                  <div className={`mrow ${r.status === "failed" ? "fail" : ""}`} role="listitem" key={r.client_id}>
                    <div className="c1">
                      <b>{r.name}</b>
                      <small>
                        {r.properties.length > 1 ? `${r.properties.length} properties · ` : ""}
                        {r.properties.join(" · ")}
                      </small>
                      <div className="chips">
                        {r.plans.map((p) => (
                          <span className="tagr n" key={p}>
                            {p}
                          </span>
                        ))}
                        <span className="tagr o">{payLabel(r.payment)}</span>
                      </div>
                    </div>
                    <div className="c2">
                      <span className="lab">Goes out</span>
                      <b>{goesOut(r)}</b>
                    </div>
                    <div className="c3">
                      <span className="lab">QuickBooks</span>
                      <QbCell r={r} connected={Boolean(data?.qbo_connected)} onReview={() => setOpenId(r.client_id)} />
                    </div>
                    <div className="c4">
                      <span className="lab">Status</span>
                      <StatusCell r={r} open={open} />
                    </div>
                    <div className="c5">
                      <div className="ac">
                        <button type="button" className="btn sm" onClick={() => setOpenId(r.client_id)}>
                          Review
                        </button>
                      </div>
                      <div className="acl">
                        <a className="lnk" href={reportUrl(r.client_id, month)} target="_blank" rel="noopener">
                          <Icon name="file" className="i xs" />
                          Preview report
                        </a>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>

      {drawerRow ? (
        <Drawer
          key={drawerRow.client_id}
          row={drawerRow}
          month={month}
          monthOpen={open}
          connected={Boolean(data?.qbo_connected)}
          onClose={() => setOpenId(null)}
          onChanged={() => void load()}
          onToast={onToast}
        />
      ) : null}
    </div>
  );
}

function Drawer({
  row: r,
  month,
  monthOpen,
  connected,
  onClose,
  onChanged,
  onToast,
}: {
  row: Row;
  month: string;
  monthOpen: boolean;
  connected: boolean;
  onClose: () => void;
  onChanged: () => void;
  onToast: (m: string) => void;
}): ReactElement {
  const rep = r.kind === "report_only";
  const sent = r.status === "sent" || r.status === "sending";
  const [to, setTo] = useState(r.send?.email_to || r.email);
  const [subject, setSubject] = useState(r.send?.email_subject || defaultSubject(r, month));
  const [message, setMessage] = useState(r.send?.email_message || defaultMessage(r, month));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [picker, setPicker] = useState(r.qbo.needed && connected && !r.qbo.linked);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const save = async (approve: boolean) => {
    setBusy(true);
    setErr("");
    try {
      await pmPost("month_end", { op: "save", client_id: r.client_id, month, approve, email_to: to, email_subject: subject, email_message: message });
      // Approve only marks the checks as looked at. Stay open so the Send… button is right there.
      onToast(approve ? "Approved. Press Send… to email it." : "Draft saved");
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn’t save.");
    } finally {
      setBusy(false);
    }
  };

  // Save the email first so what goes out is exactly what's on the sheet, then open the confirm sheet.
  const openConfirm = async () => {
    setBusy(true);
    setErr("");
    try {
      await pmPost("month_end", { op: "save", client_id: r.client_id, month, approve: r.send?.status === "approved", email_to: to, email_subject: subject, email_message: message });
      setConfirming(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn’t save.");
    } finally {
      setBusy(false);
    }
  };
  const sendNow = async () => {
    setBusy(true);
    setErr("");
    try {
      await pmPost("month_end", { op: "send", client_id: r.client_id, month, confirm: true, expect_total_cents: r.total_cents });
      onToast(r.kind === "invoice" ? "Invoice and report sent" : "Report sent");
      onChanged();
      onClose();
    } catch (e) {
      setConfirming(false);
      setErr(e instanceof Error ? e.message : "The send failed.");
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const taxable = r.lines.filter((l) => l.taxable).reduce((n, l) => n + l.amount_cents, 0);
  const subtotal = r.lines.reduce((n, l) => n + l.amount_cents, 0);
  const canSend = !sent && !monthOpen && r.problems.length === 0 && (r.checks.length === 0 || r.send?.status === "approved" || r.send?.status === "failed");
  const canApprove = !sent && !monthOpen && r.problems.length === 0 && r.checks.length > 0 && r.send?.status !== "approved";

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="me-dh">
        <div className="dhd">
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
          <div>
            <h2 id="me-dh">{r.name}</h2>
            <p>
              {monthName(month)} · {r.properties.join(" · ")} · {r.plans.join(" · ")}
            </p>
          </div>
        </div>
        <div className="dbody">
          {r.problems.length ? (
            <div className="ban r" style={{ margin: "0 0 14px" }}>
              <Icon name="alert" className="i sm" />
              <div>
                <b>Fix before sending</b>
                {r.problems.map((p) => (
                  <span key={p}>{p}</span>
                ))}
              </div>
            </div>
          ) : null}
          {r.checks.length ? (
            <div className="ban a" style={{ margin: "0 0 14px" }}>
              <Icon name="alert" className="i sm" />
              <div>
                <b>{r.send?.status === "approved" ? `Approved by ${r.send.approved_by || "a partner"}` : "Needs a look"}</b>
                {r.checks.map((p) => (
                  <span key={p}>{p}</span>
                ))}
              </div>
            </div>
          ) : null}
          {r.send?.status === "failed" && r.send.error && !err ? (
            <div className="ban r" style={{ margin: "0 0 14px" }} role="alert">
              <Icon name="alert" className="i sm" />
              <div>
                <b>Last send failed</b>
                <span>{r.send.error}{r.send.qbo_doc_number ? ` Invoice ${r.send.qbo_doc_number} already exists in QuickBooks and will be reused on retry.` : ""}</span>
              </div>
            </div>
          ) : null}
          {err ? (
            <div className="ban r" style={{ margin: "0 0 14px" }} role="alert">
              <Icon name="alert" className="i sm" />
              <div>
                <b>{err}</b>
              </div>
            </div>
          ) : null}

          <div className="chips" style={{ marginBottom: 14 }}>
            <span className="tagr o">{payLabel(r.payment)}</span>
            <span className="go">
              <b>{goesOut(r)}</b>
            </span>
          </div>

          {rep ? (
            <div className="ban n" style={{ margin: "0 0 14px" }}>
              <Icon name="mail" className="i sm" />
              <div>
                <b>Report only · nothing to invoice</b>
                <span>
                  {r.payment === "auto_deduction"
                    ? "Airbnb already withheld MRG’s fees. The report goes out by email from MRG, not QuickBooks."
                    : "Nothing was charged this month. The report goes out by email from MRG, not QuickBooks."}
                </span>
              </div>
            </div>
          ) : (
            <section className="dsec2">
              <h3>
                Invoice <span className="meta">· created in QuickBooks only when you confirm Send</span>
              </h3>
              <div className="itbl">
                <div className="ih2">
                  <span>Line</span>
                  <span>HST</span>
                  <span>Amount</span>
                </div>
                {r.lines.map((l, i) => (
                  <div className="ir" key={i}>
                    <span>{l.description}</span>
                    <span className="prod">{l.taxable ? "HST 13%" : "No tax"}</span>
                    <span className="n">{money(l.amount_cents)}</span>
                  </div>
                ))}
                <div className="ir s">
                  <span>Subtotal</span>
                  <span className="prod" />
                  <span className="n">{money(subtotal)}</span>
                </div>
                <div className="ir s">
                  <span>HST · 13% of {money(taxable)}</span>
                  <span className="prod" />
                  <span className="n">{money(r.hst_cents)}</span>
                </div>
                <div className="ir t">
                  <span>{r.payment === "auto_deduction" ? "Balance owed" : "Total"}</span>
                  <span className="prod" />
                  <span className="n">{money(r.total_cents)}</span>
                </div>
              </div>

              <h4 className="h4">QuickBooks customer</h4>
              {!connected ? (
                <p className="meta">Connect QuickBooks in Settings → Connectors first.</p>
              ) : picker && !sent ? (
                <CustomerPicker
                  row={r}
                  onLinked={(name) => {
                    setPicker(false);
                    onToast(`Matched · ${name}`);
                    onChanged();
                  }}
                  onCancel={r.qbo.linked ? () => setPicker(false) : undefined}
                />
              ) : (
                <div className="qbrow">
                  {r.qbo.linked ? (
                    <span className="qbm g">
                      <Icon name="check" className="i xs" />
                      Matched · {r.qbo.customer_name}
                    </span>
                  ) : (
                    <span className="qbm r">
                      <Icon name="alert" className="i xs" />
                      No customer in QuickBooks
                    </span>
                  )}
                  {sent ? null : (
                    <button type="button" className="lnk" onClick={() => setPicker(true)}>
                      {r.qbo.linked ? "Change" : "Find or create"}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          <section className="dsec2">
            <h3>
              Report <span className="meta">· attached {rep ? "to the email" : "to the invoice"}</span>
            </h3>
            <div className="rp">
              <div>
                <b className="fn">
                  Mandel Realty - {r.name} - {monthName(month)}.pdf
                </b>
                <a className="lnk" href={reportUrl(r.client_id, month)} target="_blank" rel="noopener">
                  <Icon name="ext" className="i xs" />
                  Open the report
                </a>
              </div>
            </div>
          </section>

          <section className="dsec2">
            <h3>
              Email <span className="meta">· from {rep ? "Mandel Realty Group" : "QuickBooks, on behalf of Mandel Realty Group"}</span>
            </h3>
            <label className="flabel" htmlFor="me-to">
              To
            </label>
            <input className="input" id="me-to" value={to} disabled={sent} onChange={(e) => setTo(e.target.value)} />
            <label className="flabel" htmlFor="me-su" style={{ marginTop: 10 }}>
              Subject
            </label>
            <input className="input" id="me-su" value={subject} disabled={sent} onChange={(e) => setSubject(e.target.value)} />
            <label className="flabel" htmlFor="me-ms" style={{ marginTop: 10 }}>
              Message
            </label>
            <textarea className="input ta" id="me-ms" value={message} disabled={sent} rows={7} onChange={(e) => setMessage(e.target.value)} />
          </section>
        </div>
        <div className="dft">
          <button type="button" className="btn ghost" disabled={busy || sent} onClick={() => void save(false)}>
            Save draft
          </button>
          <span className="sp" />
          {canApprove ? (
            <button type="button" className="btn primary" disabled={busy} onClick={() => void save(true)}>
              Approve
            </button>
          ) : null}
          {canSend ? (
            <button type="button" className="btn primary" disabled={busy} onClick={() => void openConfirm()}>
              {r.send?.status === "failed" ? "Retry send" : "Send…"}
            </button>
          ) : null}
        </div>
      </aside>
      {confirming ? (
        <>
          <div className="scrim" style={{ zIndex: 60 }} onClick={() => (busy ? undefined : setConfirming(false))} />
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="me-cf">
            <div className="shh">
              <h2 id="me-cf">Confirm send · {r.name}</h2>
              <p>Nothing has gone out yet. Pressing Send now emails the client.</p>
            </div>
            <div className="shb">
              <ul className="sl">
                <li>
                  <span>To</span>
                  <b>{to}</b>
                </li>
                <li>
                  <span>From</span>
                  <b>{rep ? "Mandel Realty Group (host@mandelrealtygroup.com)" : "QuickBooks, for Mandel Realty Group"}</b>
                </li>
                <li>
                  <span>Subject</span>
                  <b>{subject}</b>
                </li>
                <li>
                  <span>Goes out</span>
                  <b>{rep ? "Report PDF only · nothing owed" : `Invoice ${money(r.total_cents)} + report PDF attached`}</b>
                </li>
                {!rep ? (
                  <li>
                    <span>QuickBooks</span>
                    <b>
                      Creates a new invoice for {r.qbo.customer_name || "the linked customer"}
                      <small>{r.lines.length} line{r.lines.length === 1 ? "" : "s"} · HST {money(r.hst_cents)} · total {money(r.total_cents)}</small>
                    </b>
                  </li>
                ) : null}
              </ul>
              {!rep ? (
                <p className="meta" style={{ marginTop: 10 }}>
                  QuickBooks sends its standard invoice email with the report attached, so your message text above is not used for invoices.
                </p>
              ) : null}
            </div>
            <div className="dft">
              <button type="button" className="btn ghost" disabled={busy} onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <span className="sp" />
              <button type="button" className="btn primary" disabled={busy} onClick={() => void sendNow()}>
                {busy ? "Sending… this takes about a minute" : rep ? "Send report" : "Send invoice + report"}
              </button>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}

function CustomerPicker({ row, onLinked, onCancel }: { row: Row; onLinked: (name: string) => void; onCancel?: () => void }): ReactElement {
  const [q, setQ] = useState(row.name);
  const [list, setList] = useState<Customer[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [name, setName] = useState(row.name);
  const [email, setEmail] = useState(row.email);

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(async () => {
      try {
        const d = await qbo<{ customers: Customer[] }>("customers", { query: { q } });
        if (live) setList(d.customers);
      } catch (e) {
        if (live) setErr(e instanceof Error ? e.message : "Couldn’t search QuickBooks.");
      }
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);

  const link = async (customerId: string) => {
    setBusy(true);
    setErr("");
    try {
      const d = await qbo<{ customer: Customer }>("link_customer", { method: "POST", body: { client_id: row.client_id, customer_id: customerId } });
      onLinked(d.customer.name);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn’t link.");
    } finally {
      setBusy(false);
    }
  };
  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const d = await qbo<{ customer: Customer }>("create_customer", { method: "POST", body: { client_id: row.client_id, name, email } });
      onLinked(d.customer.name);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn’t create the customer.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pk">
      <label className="flabel" htmlFor="me-qbs">
        Search QuickBooks customers
      </label>
      <div className="srch">
        <Icon name="search" className="i sm" />
        <input className="input" id="me-qbs" value={q} placeholder="Name or company" onChange={(e) => setQ(e.target.value)} />
      </div>
      {err ? (
        <p className="meta" role="alert" style={{ color: "var(--redink)" }}>
          {err}
        </p>
      ) : null}
      <div className="pkl" role="radiogroup" aria-label="QuickBooks customers">
        {list === null ? <p className="meta">Searching…</p> : null}
        {list?.length === 0 ? <p className="meta">No customers match “{q}”.</p> : null}
        {list?.map((c) => (
          <button type="button" role="radio" aria-checked={row.qbo.customer_id === c.id} key={c.id} disabled={busy || !c.active} onClick={() => void link(c.id)}>
            {c.name}
            <small>
              {[c.email || "No email", c.active ? "" : "Inactive", c.balance_cents ? `Open balance ${money(c.balance_cents)}` : ""].filter(Boolean).join(" · ")}
            </small>
          </button>
        ))}
      </div>
      <div className="newc">
        <b>Create new customer</b>
        <div className="g2">
          <div>
            <label className="flabel" htmlFor="me-nn">
              Name
            </label>
            <input className="input" id="me-nn" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="flabel" htmlFor="me-ne">
              Email
            </label>
            <input className="input" id="me-ne" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button type="button" className="btn sm primary" disabled={busy || !name.trim()} onClick={() => void create()}>
            Create in QuickBooks and match
          </button>
          {onCancel ? (
            <button type="button" className="btn sm" onClick={onCancel}>
              Cancel
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
