import { useCallback, useEffect, useState, type ReactElement } from "react";
import { Icon } from "../clients/icons";
import { ConfirmModal } from "../clients/uiBits";
import "./quickbooks.css";

/** Settings → Connectors: connect QuickBooks Online and set invoice defaults (design: mrg-month-end.html). */

const CONNECT = "/api/admin/qbo/connect";
const LINES = [
  ["management", "Management fee"],
  ["base", "Base fee"],
  ["growth", "Growth fee"],
  ["essentials", "Essentials flat fee"],
  ["cleaning", "Cleaning"],
  ["launch", "Launch Package"],
  ["expenses", "Owner expenses"],
  ["withheld", "Paid through Airbnb"],
] as const;
type LineKey = (typeof LINES)[number][0];

type Defaults = { items?: Partial<Record<LineKey, string>>; tax_code?: string; tax_code_exempt?: string; term?: string };
type Status =
  | { state: "no_keys" }
  | { state: "not_connected"; env: string }
  | {
      state: "connected" | "needs_reauth";
      env: "sandbox" | "production";
      company: string;
      connected_by: string;
      connected_at: string;
      expires_in_days: number | null;
      defaults: Defaults;
      last_error: string | null;
    };
type Opt = { id: string; name: string };
type Options = { items: Opt[]; tax_codes: Opt[]; terms: Opt[] };

const QB_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden>
    <circle cx="12" cy="12" r="9" />
    <path d="M9 8v7a2 2 0 0 0 2 2M15 16V9a2 2 0 0 0-2-2" />
  </svg>
);

const RETURN_NOTES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "QuickBooks connected" },
  disconnected: { ok: true, text: "QuickBooks was disconnected from inside QuickBooks" },
  cancelled: { ok: false, text: "QuickBooks sign-in was cancelled. Nothing changed." },
  failed: { ok: false, text: "QuickBooks didn't finish connecting. Try Connect QuickBooks again." },
  nokeys: { ok: false, text: "QuickBooks keys aren't set on the server yet (QBO_CLIENT_ID and QBO_CLIENT_SECRET in Vercel)." },
  unreachable: { ok: false, text: "Couldn't reach Intuit. Try again in a minute." },
};

async function call<T>(op: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/qbo/${op}`, {
    method: body === undefined ? "GET" : "POST",
    credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "QuickBooks request failed.");
  return data;
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function QuickBooksCard({
  phone,
  onToast,
  onError,
}: {
  phone: boolean;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [options, setOptions] = useState<Options | null>(null);
  const [optErr, setOptErr] = useState("");
  const [draft, setDraft] = useState<Defaults>({});
  const [saving, setSaving] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoadErr("");
    call<Status>("status")
      .then((s) => {
        setStatus(s);
        if (s.state === "connected" || s.state === "needs_reauth") setDraft(s.defaults ?? {});
      })
      .catch((e: unknown) => setLoadErr(e instanceof Error ? e.message : "Couldn't load QuickBooks."));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Coming back from Intuit's sign-in: show what happened, then tidy the address bar.
  useEffect(() => {
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get("qbo");
    if (!outcome) return;
    const note = RETURN_NOTES[outcome];
    if (note) (note.ok ? onToast : onError)(note.text);
    url.searchParams.delete("qbo");
    url.searchParams.delete("tab");
    window.history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
  }, [onToast, onError]);

  const connected = status?.state === "connected";
  useEffect(() => {
    if (!connected) return;
    setOptErr("");
    call<Options>("options")
      .then(setOptions)
      .catch((e: unknown) => setOptErr(e instanceof Error ? e.message : "Couldn't load products from QuickBooks."));
  }, [connected]);

  const saveDefaults = async () => {
    setSaving(true);
    try {
      const { defaults } = await call<{ defaults: Defaults }>("save_defaults", draft);
      setDraft(defaults);
      onToast("Defaults saved");
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't save the defaults.");
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      await call("disconnect_now", {});
      setConfirmOff(false);
      setOptions(null);
      setDraft({});
      load();
      onToast("QuickBooks disconnected");
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't disconnect QuickBooks.");
    } finally {
      setBusy(false);
    }
  };

  const on = status?.state === "connected" || status?.state === "needs_reauth";
  const live = status?.state === "connected";
  const expSoon = live && status.expires_in_days !== null && status.expires_in_days <= 14;
  const pick = (list: Opt[] | undefined, value: string | undefined) =>
    value && list && !list.some((o) => o.id === value) ? [...list, { id: value, name: `Saved product #${value}` }] : list ?? [];

  const head = (
    <div className="qh">
      <span className="qlogo">{QB_ICON}</span>
      <div>
        <h2>QuickBooks Online</h2>
        <p>Creates draft invoices in QuickBooks and attaches each owner’s monthly report. Nothing sends until you press Send.</p>
      </div>
    </div>
  );

  let body: ReactElement;
  if (!status && !loadErr) {
    body = (
      <div className="qrow" aria-busy="true" style={{ display: "block" }}>
        <span className="skl" style={{ width: "40%" }} />
        <span className="skl" style={{ width: "25%" }} />
      </div>
    );
  } else if (loadErr) {
    body = (
      <div className="ban r">
        <Icon name="alert" className="i sm" />
        <div>
          <b>Couldn’t load QuickBooks</b>
          <span>{loadErr}</span>
        </div>
        <button type="button" className="btn sm" onClick={load}>
          Retry
        </button>
      </div>
    );
  } else if (status!.state === "no_keys") {
    body = (
      <div className="qrow">
        <span className="qmeta">QuickBooks keys aren’t set on the server yet.</span>
      </div>
    );
  } else if (!on) {
    body = (
      <>
        <div className="qrow">
          <span className="qmeta">Not connected</span>
          <span className="sp" />
          <a className="btn primary" href={CONNECT}>
            <Icon name="link" className="i sm" />
            Connect QuickBooks
          </a>
        </div>
        <p className="qsub">You’ll sign in to QuickBooks and pick the company. Reports keep going out by email without it.</p>
      </>
    );
  } else {
    const s = status as Extract<Status, { state: "connected" | "needs_reauth" }>;
    body = (
      <>
        <div className="qrow">
          <div>
            <b>{s.company}</b>
            <span className="qmeta">
              Connected by {s.connected_by} · {shortDate(s.connected_at)}
            </span>
          </div>
          <span className="sp" />
          {s.env === "sandbox" ? <span className="tagr n">Test company</span> : null}
          {live ? (
            <span className="tagr g">
              <Icon name="check" className="i xs" />
              Connected
            </span>
          ) : (
            <span className="tagr a">Needs sign-in</span>
          )}
          <button type="button" className="btn sm" onClick={() => setConfirmOff(true)}>
            Disconnect
          </button>
        </div>
        {s.state === "needs_reauth" ? (
          <div className="ban r">
            <Icon name="alert" className="i sm" />
            <div>
              <b>QuickBooks needs you to sign in again</b>
              <span>Invoices can’t be created until you reconnect. Reports still go out.</span>
            </div>
            <a className="btn sm primary" href={CONNECT}>
              Reconnect
            </a>
          </div>
        ) : expSoon ? (
          <div className="ban a">
            <Icon name="clock" className="i sm" />
            <div>
              <b>
                Connection expires in {s.expires_in_days} {s.expires_in_days === 1 ? "day" : "days"}
              </b>
              <span>QuickBooks asks you to sign in again from time to time. Until then everything keeps working.</span>
            </div>
            <a className="btn sm primary" href={CONNECT}>
              Reconnect
            </a>
          </div>
        ) : null}
      </>
    );
  }

  const ready = live && options !== null;
  const disabled = !ready;
  const defaultsCard = status && status.state !== "no_keys" ? (
    <section className={`card qbc ${live ? "" : "off"}`} aria-disabled={!live}>
      <h2 className="h2s">Invoice defaults</h2>
      <p className="qmeta" style={{ margin: "2px 0 14px" }}>
        {live
          ? optErr || (options ? "Set once. Used for every invoice created from Month end." : "Loading products from QuickBooks…")
          : "Available once QuickBooks is connected."}
      </p>
      <div className="dfl">
        {LINES.map(([key, label]) => (
          <div className="dfr" key={key}>
            <label htmlFor={`qbp-${key}`}>{label}</label>
            <select
              className="input"
              id={`qbp-${key}`}
              disabled={disabled}
              value={draft.items?.[key] ?? ""}
              onChange={(e) => setDraft((d) => ({ ...d, items: { ...d.items, [key]: e.target.value || undefined } }))}
            >
              <option value="">Choose a product</option>
              {pick(options?.items, draft.items?.[key]).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
        ))}
        <div className="dfr">
          <label htmlFor="qbp-tax">HST tax code</label>
          <select
            className="input"
            id="qbp-tax"
            disabled={disabled}
            value={draft.tax_code ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, tax_code: e.target.value || undefined }))}
          >
            <option value="">Choose a tax code</option>
            {pick(options?.tax_codes, draft.tax_code).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        <div className="dfr">
          <label htmlFor="qbp-taxx">No-tax code (expenses)</label>
          <select
            className="input"
            id="qbp-taxx"
            disabled={disabled}
            value={draft.tax_code_exempt ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, tax_code_exempt: e.target.value || undefined }))}
          >
            <option value="">Choose a tax code</option>
            {pick(options?.tax_codes, draft.tax_code_exempt).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        <div className="dfr">
          <label htmlFor="qbp-term">Payment terms</label>
          <select
            className="input"
            id="qbp-term"
            disabled={disabled}
            value={draft.term ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, term: e.target.value || undefined }))}
          >
            <option value="">Choose terms</option>
            {pick(options?.terms, draft.term).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="dact">
        <button type="button" className="btn primary" disabled={disabled || saving} onClick={() => void saveDefaults()}>
          {saving ? "Saving…" : "Save defaults"}
        </button>
      </div>
    </section>
  ) : null;

  return (
    <div className="qbx">
      <section className="card qbc">
        {head}
        {body}
      </section>
      {defaultsCard}
      {confirmOff ? (
        <ConfirmModal
          phone={phone}
          busy={busy}
          title="Disconnect QuickBooks?"
          body="Month end stops creating invoices until you connect again, and you’ll pick the invoice defaults again after reconnecting. Nothing in QuickBooks is deleted."
          confirmLabel="Disconnect"
          onCancel={() => setConfirmOff(false)}
          onConfirm={() => void disconnect()}
        />
      ) : null}
    </div>
  );
}
