import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import "./setterPortal.css";

/* Appointment setter portal: Contacts, My time, Settings. Matches mrg-setter-portal_1.html.
   Every time shown while a call is live is display only; the billable and talk seconds that count
   are worked out on the server from Twilio callbacks. */

type PortalUser = { id: string; display_name: string; first_name: string };

type CallPub = {
  id: string;
  mine: boolean;
  by: string;
  dial_started_at: string;
  answered_at: string | null;
  ended_at: string | null;
  setter_left_at: string | null;
  billable_seconds: number | null;
  talk_seconds: number | null;
  outcome: string | null;
  outcome_note: string;
  booked_slot_iso: string | null;
  status?: string;
};

type Lead = {
  id: string;
  name: string;
  email: string;
  phone: string;
  property: string;
  source: string;
  status: string;
  created_at: string;
  call_booking: string;
  is_new: boolean;
  claim: { name: string; since: string | null; mine: boolean } | null;
  last_sms: { body: string; direction: string; created_at: string; ai: boolean } | null;
  last_call: CallPub | null;
};

type Msg = { id: string; created_at: string; direction: string; body: string; kind: string };
/** Live call fields only the call poll returns (Ryan ask + transfer progress). */
type CallLive = CallPub & {
  transfer_status?: string | null;
  error?: string | null;
  ryan_ask_at?: string | null;
  ryan_ask_body?: string;
  ryan_reply?: "yes" | "no" | null;
};
type RyanState = {
  ok: boolean;
  error?: string;
  state?: "free" | "busy" | "call";
  until_iso?: string | null;
  strip?: ("free" | "busy" | "call")[];
  strip_start_iso?: string;
  now_pct?: number;
};
type Picker = { pick: Slot | null; more: boolean; note: string };
type Slot = { start: string; end: string; label: string };
type Settings = {
  alert_push: boolean;
  alert_sms: boolean;
  alert_phone: string;
  push_devices: number;
  push_public_key: string;
  name: string;
  email: string;
};

type View = "contacts" | "time" | "settings";
type Period = "week" | "last" | "month";

type LiveCall = {
  id: string;
  leadId: string;
  xfer: boolean;
  xferAt: number;
  muted: boolean;
  server: CallLive | null;
  /** Book a time inside the call bar. */
  book: boolean;
  bk: Picker;
  booked: string;
  ending: boolean;
  out: string;
  slot: Slot | null;
  note: string;
  saved: boolean;
  savedLabel: string;
};

const OUT: [string, string][] = [
  ["booked", "Booked next call"],
  ["call_back", "Call back later"],
  ["voicemail", "Left voicemail"],
  ["no_answer", "No answer"],
  ["not_interested", "Not interested"],
  ["wrong_number", "Wrong number"],
];
const OUT_LABEL: Record<string, string> = Object.fromEntries([...OUT, ["transferred", "Transferred to Ryan"]]);

/* ---------------- api ---------------- */

async function teamGet<T>(op: string, extra?: Record<string, string>): Promise<T> {
  const params = new URLSearchParams({ op, ...extra });
  const res = await fetch(`/api/team?${params}`, { credentials: "include" });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, data });
  return data;
}

async function teamPost<T>(op: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`/api/team?op=${encodeURIComponent(op)}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...body }),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, data });
  return data;
}

const errText = (e: unknown, fb: string) => (e instanceof Error && e.message ? e.message : fb);

/* ---------------- format ---------------- */

const TZ = "America/Toronto";
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const dur = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`);
const hm = (s: number) => `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
const clock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", second: "2-digit" }) : "";
const hmTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" });
function listTime(iso: string): string {
  return dayKey(iso) === dayKey(new Date().toISOString()) ? hmTime(iso) : shortDay(iso);
}
function arrived(iso: string): string {
  return `${dayKey(iso) === dayKey(new Date().toISOString()) ? "Today" : shortDay(iso)}, ${hmTime(iso)}`;
}
const secsBetween = (a: string | null, b: number) => (a ? Math.max(0, Math.round((b - new Date(a).getTime()) / 1000)) : 0);

function initials(name: string): string {
  const p = name.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase() || "?";
}
const AVC = ["255", "300", "155", "355", "65", "185", "275", "25", "210"];
function avHue(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVC[h % AVC.length];
}

const STAGE: Record<string, [string, number, number]> = {
  new: ["New", 255, 0.14],
  engaging: ["Engaging", 185, 0.11],
  nurturing: ["Nurturing", 300, 0.12],
  interested: ["Interested", 65, 0.14],
  booked: ["Booked", 275, 0.15],
  call_done: ["Call done", 88, 0.11],
  won: ["Won", 155, 0.13],
  low_fit: ["Low fit", 270, 0.02],
  skip: ["Skip", 270, 0.02],
};
function StageChip({ status }: { status: string }) {
  const [t, h, c] = STAGE[status] || [status, 270, 0.02];
  return (
    <span className="chip" style={{ background: `oklch(0.6 ${c} ${h} / 0.15)`, color: `oklch(0.45 ${c * 0.9} ${h})` }}>
      {t}
    </span>
  );
}

function sourceLabel(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (/^meta/i.test(s)) return "Meta ad";
  if (/book-a-call/i.test(s)) return "Book a call";
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/* ---------------- icons (design line set) ---------------- */

const I: Record<string, string> = {
  inbox: '<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5 5h14l2 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z"/>',
  clock2: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  mute: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/>',
  xfer: '<path d="M4 12h12M12 6l6 6-6 6"/><path d="M20 4v16"/>',
  send: '<path d="M4 12 20 4l-6 16-3-7z"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16h0"/>',
  sms: '<path d="M4 5h16v11H9l-5 4z"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
};
function Ic({ n, c = "" }: { n: string; c?: string }) {
  return <svg className={`i ${c}`} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: I[n] || "" }} />;
}

/* ---------------- push ---------------- */

function urlB64ToBuffer(base64: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

async function pushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  return navigator.serviceWorker.register("/setter-sw.js", { scope: "/team/" });
}

async function currentSubscription(): Promise<PushSubscription | null> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration("/team/");
    return (await reg?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

/* ---------------- component ---------------- */

export function SetterPortal({ user }: { user: PortalUser }) {
  const [view, setView] = useState<View>("contacts");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [offset, setOffset] = useState(0); // server - client ms
  const [now, setNow] = useState(Date.now());
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(() => new URLSearchParams(window.location.search).get("lead"));
  const [thread, setThread] = useState<{ messages: Msg[]; calls: CallPub[] } | null>(null);
  // The chat scrolls inside its own panel; keep it pinned to the newest message.
  const msgsRef = useRef<HTMLDivElement>(null);
  const threadSize = thread ? thread.messages.length + thread.calls.length : 0;
  useEffect(() => {
    const el = msgsRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [sel, threadSize]);
  const [call, setCall] = useState<LiveCall | null>(null);
  const [dialing, setDialing] = useState(false);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slotErr, setSlotErr] = useState("");
  const [moreSlots, setMoreSlots] = useState(false);
  const [ryan, setRyan] = useState<RyanState | null>(null);
  const [hb, setHb] = useState<(Picker & { booked: string }) | null>(null);
  const [rtoast, setRtoast] = useState<"yes" | "no" | null>(null);
  const [week, setWeek] = useState<number | null>(null);
  const [per, setPer] = useState<Period>("week");
  const [perSecs, setPerSecs] = useState<{ secs: number; from: string; to: string } | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [pushOn, setPushOn] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState("");
  const toastT = useRef<number | undefined>(undefined);
  const composerRef = useRef<HTMLInputElement>(null);

  const say = useCallback((m: string) => {
    setToast(m);
    window.clearTimeout(toastT.current);
    toastT.current = window.setTimeout(() => setToast(""), 2400);
  }, []);

  const serverNow = now + offset;

  /* ----- loading ----- */

  const loadContacts = useCallback(async () => {
    try {
      const d = await teamGet<{ now: string; leads: Lead[] }>("setter_contacts");
      setOffset(new Date(d.now).getTime() - Date.now());
      setLeads(d.leads);
      setLoadErr("");
    } catch (e) {
      setLoadErr(errText(e, "Could not load contacts."));
    } finally {
      setLoaded(true);
    }
  }, []);

  const loadThread = useCallback(async (leadId: string) => {
    try {
      setThread(await teamGet<{ messages: Msg[]; calls: CallPub[] }>("setter_thread", { lead_id: leadId }));
    } catch {
      /* keep last */
    }
  }, []);

  const loadWeek = useCallback(async () => {
    try {
      const d = await teamGet<{ week_billable_seconds: number }>("setter_time", { period: "week" });
      setWeek(d.week_billable_seconds);
    } catch {
      /* pill stays hidden */
    }
  }, []);

  useEffect(() => {
    document.title = "Contacts | Mandel Realty";
    void loadContacts();
    void loadWeek();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadContacts();
    }, 5000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const onMsg = (e: MessageEvent) => {
      const url = (e.data && (e.data as { url?: string }).url) || "";
      const id = new URL(url, window.location.origin).searchParams.get("lead");
      if (id) {
        setView("contacts");
        setSel(id);
      }
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => {
      window.clearInterval(t);
      window.clearInterval(tick);
      navigator.serviceWorker?.removeEventListener("message", onMsg);
    };
  }, [loadContacts, loadWeek]);

  useEffect(() => {
    if (!sel) {
      setThread(null);
      return;
    }
    void loadThread(sel);
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadThread(sel);
    }, 6000);
    return () => window.clearInterval(t);
  }, [sel, loadThread]);

  // Live call: follow the server's record (Twilio callbacks) until the setter's leg has ended.
  const callId = call?.id;
  const callDone = Boolean(call?.server?.setter_left_at);
  useEffect(() => {
    if (!callId || callDone) return;
    const poll = async () => {
      try {
        const d = await teamGet<{ call: CallLive & { server_now: string } }>("setter_call", { call_id: callId });
        setOffset(new Date(d.call.server_now).getTime() - Date.now());
        setCall((c) => {
          if (!c || c.id !== callId) return c;
          if (d.call.ryan_reply && !c.server?.ryan_reply) setRtoast(d.call.ryan_reply);
          // Nobody answered: No answer is pre-picked, as in the design.
          const auto = d.call.setter_left_at && !d.call.answered_at ? "no_answer" : "";
          const saved = c.saved || Boolean(d.call.outcome);
          return { ...c, server: d.call, saved, out: c.out || d.call.outcome || auto };
        });
        if (d.call.setter_left_at) {
          void loadWeek();
          void loadContacts();
        }
      } catch {
        /* retry next tick */
      }
    };
    void poll();
    const t = window.setInterval(poll, 1500);
    return () => window.clearInterval(t);
  }, [callId, callDone, loadWeek, loadContacts]);

  // Ryan right now: from his connected Google Calendar. Faster while a call is live.
  const callLive = Boolean(call && !call.server?.setter_left_at);
  useEffect(() => {
    if (!sel || view !== "contacts") return;
    const load = () =>
      teamGet<RyanState>("setter_ryan")
        .then(setRyan)
        .catch((e) => setRyan({ ok: false, error: errText(e, "Could not read Ryan's calendar.") }));
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, callLive ? 15000 : 30000);
    return () => window.clearInterval(t);
  }, [sel, view, callLive]);

  useEffect(() => {
    if (view === "time") {
      setPerSecs(null);
      teamGet<{ billable_seconds: number; from: string; to: string }>("setter_time", { period: per })
        .then((d) => setPerSecs({ secs: d.billable_seconds, from: d.from, to: d.to }))
        .catch((e) => say(errText(e, "Could not load your time.")));
    }
    if (view === "settings") {
      teamGet<Settings>("setter_settings")
        .then((s) => {
          setSettings(s);
          setPhoneDraft(s.alert_phone);
        })
        .catch((e) => say(errText(e, "Could not load settings.")));
      void currentSubscription().then((s) => setPushOn(Boolean(s) && Notification.permission === "granted"));
    }
  }, [view, per, say]);

  /* ----- derived ----- */

  const lead = useMemo(() => leads.find((l) => l.id === sel) || null, [leads, sel]);
  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return leads;
    return leads.filter((l) => [l.name, l.phone, l.email, l.property].some((v) => v.toLowerCase().includes(t)));
  }, [leads, q]);
  const otherClaim = (l: Lead) => (l.claim && !l.claim.mine ? l.claim : null);
  const liveOn = (l: Lead) => Boolean(call && call.leadId === l.id && !call.server?.setter_left_at);

  const phase = (c: LiveCall): "dial" | "live" | "ring" | "joined" | "noans" | "done" => {
    if (c.server?.setter_left_at) return "done";
    if (c.xfer) {
      const st = c.server?.status || "";
      if (st === "transfer_connected" || c.server?.transfer_status === "connected") return "joined";
      if (st === "transferring" || c.server?.transfer_status === "connecting") return "ring";
      // Until the first poll after pressing Transfer comes back, show ringing.
      if (Date.now() - c.xferAt < 5000) return "ring";
      return "noans";
    }
    if (c.server?.answered_at) return "live";
    return "dial";
  };

  /* ----- actions ----- */

  const openLead = (id: string) => {
    if (id !== sel) setHb(null);
    setSel(id);
    setView("contacts");
    if (call && call.leadId !== id && phase(call) === "done") setCall(null);
    window.scrollTo(0, 0);
  };

  const dial = async (l: Lead) => {
    if (dialing || (call && phase(call) !== "done")) return;
    setDialing(true);
    setSel(l.id);
    setView("contacts");
    setSlots(null);
    setHb(null);
    setRtoast(null);
    try {
      const r = await teamPost<{ call_id: string; dial_started_at: string }>("setter_call_start", { lead_id: l.id });
      setCall({
        id: r.call_id,
        leadId: l.id,
        xfer: false,
        xferAt: 0,
        muted: false,
        ending: false,
        book: false,
        bk: { pick: null, more: false, note: "" },
        booked: "",
        server: {
          id: r.call_id,
          mine: true,
          by: user.display_name,
          dial_started_at: r.dial_started_at,
          answered_at: null,
          ended_at: null,
          setter_left_at: null,
          billable_seconds: null,
          talk_seconds: null,
          outcome: null,
          outcome_note: "",
          booked_slot_iso: null,
        },
        out: "",
        slot: null,
        note: "",
        saved: false,
        savedLabel: "",
      });
    } catch (e) {
      const data = (e as { data?: { claimed_by?: string } }).data;
      if (data?.claimed_by) say(`${data.claimed_by} is calling`);
      else say(errText(e, "Could not start the call."));
      void loadContacts();
    } finally {
      setDialing(false);
    }
  };

  const action = async (a: "end" | "transfer" | "leave" | "mute" | "cancel_transfer", value?: boolean) => {
    if (!call) return;
    setBusy(a);
    try {
      await teamPost("setter_call_action", { call_id: call.id, action: a, value });
      if (a === "end") setCall((c) => (c ? { ...c, ending: true } : c));
      if (a === "transfer") {
        setRtoast(null);
        setCall((c) => (c ? { ...c, xfer: true, xferAt: Date.now(), book: false } : c));
      }
      if (a === "cancel_transfer") setCall((c) => (c ? { ...c, xfer: false } : c));
      if (a === "mute") setCall((c) => (c ? { ...c, muted: Boolean(value) } : c));
      if (a === "leave") {
        setCall((c) => (c ? { ...c, ending: true, saved: true, out: "transferred", savedLabel: "" } : c));
        say("You left the call · Ryan has it");
      }
    } catch (e) {
      say(errText(e, "Could not do that."));
    } finally {
      setBusy("");
    }
  };

  const loadSlots = (force = false) => {
    if (slots !== null && !force) return;
    setSlots(null);
    setSlotErr("");
    teamGet<{ slots: Slot[]; error?: string }>("setter_slots")
      .then((d) => {
        setSlots(d.slots);
        if (d.error) setSlotErr(d.error);
      })
      .catch((e) => {
        setSlots([]);
        setSlotErr(errText(e, "Could not load Ryan's times."));
      });
  };

  const pickOutcome = (v: string) => {
    setCall((c) => (c ? { ...c, out: v, slot: v === "booked" ? c.slot : null } : c));
    if (v === "booked") loadSlots();
  };

  const askRyan = async () => {
    if (!call) return;
    setBusy("ask");
    try {
      const r = await teamPost<{ asked_at: string }>("setter_ask_ryan", { call_id: call.id });
      setCall((c) => (c && c.server ? { ...c, server: { ...c.server, ryan_ask_at: r.asked_at, ryan_reply: null } } : c));
      say("Text sent to Ryan");
    } catch (e) {
      say(errText(e, "Could not text Ryan."));
    } finally {
      setBusy("");
    }
  };

  const openCallBook = () => {
    setRtoast(null);
    setCall((c) => (c ? { ...c, book: true, xfer: false } : c));
    loadSlots(true);
  };

  const bookNow = async (ctx: "call" | "head") => {
    if (!lead) return;
    const o = ctx === "call" ? call?.bk : hb;
    if (!o?.pick) return;
    setBusy("book");
    try {
      const r = await teamPost<{ label: string; sms_sent?: boolean; sms_error?: string }>("setter_book", {
        lead_id: lead.id,
        slot: { start: o.pick.start, end: o.pick.end },
        note: o.note,
        call_id: ctx === "call" && call ? call.id : undefined,
      });
      if (ctx === "call") {
        setCall((c) => (c ? { ...c, book: false, booked: r.label, out: "booked", savedLabel: r.label } : c));
      } else {
        setHb((h) => (h ? { ...h, booked: r.label } : h));
      }
      say(r.sms_sent ? "Confirmation text sent" : `Booked. The text didn’t send: ${r.sms_error || "try from the thread"}`);
      setSlots(null);
      void loadContacts();
      void loadThread(lead.id);
    } catch (e) {
      say(errText(e, "Could not book that time."));
      loadSlots(true);
    } finally {
      setBusy("");
    }
  };

  const saveOutcome = async () => {
    if (!call || !call.out) return;
    setBusy("save");
    try {
      const r = await teamPost<{ label?: string }>("setter_outcome", {
        call_id: call.id,
        outcome: call.out,
        note: call.note,
        slot: call.out === "booked" && call.slot ? { start: call.slot.start, end: call.slot.end } : null,
      });
      setCall((c) => (c ? { ...c, saved: true, savedLabel: r.label || c.slot?.label || "" } : c));
      say("Call logged");
      void loadContacts();
      if (sel) void loadThread(sel);
    } catch (e) {
      say(errText(e, "Could not save."));
      if (call.out === "booked") {
        setSlots(null);
        pickOutcome("booked");
      }
    } finally {
      setBusy("");
    }
  };

  const sendText = async () => {
    if (!lead || !msg.trim()) return;
    setBusy("sms");
    try {
      await teamPost("setter_sms", { lead_id: lead.id, body: msg.trim() });
      setMsg("");
      void loadThread(lead.id);
    } catch (e) {
      say(errText(e, "Text failed."));
    } finally {
      setBusy("");
    }
  };

  const saveSettings = async (patch: Partial<Settings>) => {
    try {
      const s = await teamPost<Settings>("setter_settings_save", patch);
      setSettings(s);
      return s;
    } catch (e) {
      say(errText(e, "Could not save."));
      return null;
    }
  };

  const toggleBrowser = async () => {
    if (!settings) return;
    if (pushOn) {
      const sub = await currentSubscription();
      if (sub) {
        await teamPost("setter_push_unsubscribe", { endpoint: sub.endpoint }).catch(() => undefined);
        await sub.unsubscribe().catch(() => undefined);
      }
      setPushOn(false);
      await saveSettings({ alert_push: false });
      return;
    }
    if (!settings.push_public_key) {
      say("Browser alerts aren't set up yet. Ask Shane.");
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        say("Alerts are blocked in this browser. Allow notifications for this site.");
        return;
      }
      const reg = await pushRegistration();
      if (!reg) {
        say("This browser can't show alerts.");
        return;
      }
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlB64ToBuffer(settings.push_public_key),
        }));
      await teamPost("setter_push_subscribe", { subscription: sub.toJSON() });
      setPushOn(true);
      await saveSettings({ alert_push: true });
    } catch (e) {
      say(errText(e, "Could not turn on browser alerts."));
    }
  };

  /* ----- pieces ----- */

  const navItems: [string, string, View][] = [
    ["inbox", "Contacts", "contacts"],
    ["clock2", "My time", "time"],
    ["gear", "Settings", "settings"],
  ];
  const title = { contacts: "Contacts", time: "My time", settings: "Settings" }[view];
  const headDate = new Date().toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", year: "numeric" });

  const row = (l: Lead) => {
    const oc = otherClaim(l);
    const mine = l.last_call && l.last_call.mine ? l.last_call : null;
    const sub = liveOn(l)
      ? "On a call with you"
      : l.status === "booked" && l.call_booking
        ? `Call with Ryan ${l.call_booking}`
        : mine && mine.outcome
          ? `You called · ${OUT_LABEL[mine.outcome] || mine.outcome}`
          : l.last_call && !l.last_call.mine && l.last_call.by && l.last_call.outcome
            ? `${l.last_call.by.split(" ")[0]} called · ${OUT_LABEL[l.last_call.outcome] || l.last_call.outcome}`
            : l.last_sms?.body || l.property || l.email || "No messages yet";
    const lastIso = [l.last_sms?.created_at, l.last_call?.dial_started_at, l.created_at].filter(Boolean).sort().pop() as string;
    return (
      <button key={l.id} type="button" className={`crow ${sel === l.id ? "sel" : ""}`} onClick={() => openLead(l.id)}>
        {l.is_new && !oc ? <span className="unread" /> : null}
        <span className="av sm" style={{ background: `oklch(0.5 0.11 ${avHue(l.id)})` }}>
          {initials(l.name)}
        </span>
        <span className="t">
          <span className="l1">
            <b>{l.name}</b>
            <span className="time">{listTime(lastIso)}</span>
          </span>
          <span className="sub">{sub}</span>
          <span className="l3">
            {oc ? (
              <span className="claimtag">
                <Ic n="phone" c="xs" />
                {oc.name.split(" ")[0]} is calling · <span className="clt">{mmss(secsBetween(oc.since, serverNow))}</span>
              </span>
            ) : l.is_new && !liveOn(l) ? (
              <span className="newtag">
                <Ic n="clock2" c="xs" />
                New · <span className="wt">{mmss(secsBetween(l.created_at, serverNow))}</span>
              </span>
            ) : (
              <StageChip status={l.status} />
            )}
            <span className="time">{sourceLabel(l.source)}</span>
          </span>
        </span>
      </button>
    );
  };

  const banner = () => {
    const claimed = lead ? otherClaim(lead) : null;
    if (lead && claimed) {
      return (
        <div className="cl" role="status">
          <span className="bi">
            <Ic n="phone" c="sm" />
          </span>
          <span>
            <b>
              {claimed.name} is calling {lead.name}
            </b>
            <span className="s">
              {[sourceLabel(lead.source), lead.property].filter(Boolean).join(" · ")} · on the call{" "}
              <span className="clt">{mmss(secsBetween(claimed.since, serverNow))}</span>. You can call once their call ends.
            </span>
          </span>
        </div>
      );
    }
    const n = [...leads]
      .filter((l) => l.is_new && !otherClaim(l) && !liveOn(l))
      .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))[0];
    if (n) {
      return (
        <div className="nl" role="alert">
          <span className="bi">
            <Ic n="bell" c="sm" />
          </span>
          <span>
            <b>New lead: {n.name}</b>
            <span className="s">
              {[sourceLabel(n.source), n.property].filter(Boolean).join(" · ")} · waiting{" "}
              <span className="wait wt">{mmss(secsBetween(n.created_at, serverNow))}</span>
            </span>
          </span>
          <span className="r">
            <button type="button" className="btn" onClick={() => openLead(n.id)}>
              Open
            </button>
            <button type="button" className="btn call" disabled={dialing || Boolean(call && phase(call) !== "done")} onClick={() => void dial(n)}>
              <Ic n="phone" c="sm" />
              Call now
            </button>
          </span>
        </div>
      );
    }
    return (
      <div className="quiet">
        <Ic n="check" c="sm" />
        <span>
          <b>No new leads.</b> You’ll get a browser alert{settings?.alert_sms ? " and a text" : ""} when one arrives. Keep this page open to see them live.
        </span>
      </div>
    );
  };

  const callTimes = (s: CallPub) => {
    const billable = s.billable_seconds ?? (s.setter_left_at ? secsBetween(s.dial_started_at, new Date(s.setter_left_at).getTime()) : null);
    const talk = s.talk_seconds ?? 0;
    return (
      <div className="sum">
        <span>
          Dialed<b>{clock(s.dial_started_at)}</b>
        </span>
        <span>
          Answered<b>{s.answered_at ? clock(s.answered_at) : "Not answered"}</b>
        </span>
        <span>
          Billable<b>{billable == null ? "…" : dur(billable)}</b>
        </span>
        <span>
          Talk<b>{s.answered_at ? (s.talk_seconds == null ? "…" : dur(talk)) : "0s"}</b>
        </span>
      </div>
    );
  };

  const ryanInfo = (): { c: string; t: string; s: string } | null => {
    if (!ryan) return null;
    if (!ryan.ok) return { c: "amber", t: "Calendar not available", s: ryan.error || "Could not read Ryan’s calendar" };
    const until = ryan.until_iso ? hmTime(ryan.until_iso) : "";
    if (ryan.state === "call") return { c: "red", t: `On a call${until ? ` until ${until}` : ""}`, s: "In a Google Meet call right now" };
    if (ryan.state === "busy") return { c: "amber", t: `Blocked off${until ? ` until ${until}` : ""}`, s: "Time blocked on his calendar" };
    return { c: "green", t: until ? `Free until ${until}` : "Free right now", s: "Nothing on his calendar right now" };
  };

  const ryanCard = () => {
    const R = ryanInfo();
    if (!R) return null;
    const start = ryan?.strip_start_iso ? new Date(ryan.strip_start_iso).getTime() : 0;
    const lab = (i: number) =>
      new Date(start + i * 1800_000).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M$/, "");
    const word = (b: string) => (b === "free" ? "Free" : b === "call" ? "On a call" : "Busy");
    return (
      <div className="dsec ryc">
        <h5>Ryan right now</h5>
        <div className="ryr">
          <span className={`rdot ${R.c}`} />
          <b>{R.t}</b>
        </div>
        <p className="rys">
          {R.s}
          {ryan?.ok ? " · from Ryan’s Google Calendar" : ""}
        </p>
        {ryan?.ok && ryan.strip ? (
          <div className="rstrip" role="img" aria-label="Ryan’s next 3 hours">
            <div className="rcells">
              {ryan.strip.map((b, i) => (
                <span key={i} className={`rc ${b}`} title={`${lab(i)} ${word(b)}`} />
              ))}
              <span className="nowm" style={{ left: `${ryan.now_pct ?? 0}%` }}>
                <i>Now</i>
              </span>
            </div>
            <div className="rlab">
              {ryan.strip.map((_, i) => (
                <span key={i}>{lab(i)}</span>
              ))}
            </div>
            <div className="rleg">
              <span>
                <i className="rc free" />
                Free
              </span>
              <span>
                <i className="rc busy" />
                Busy
              </span>
              <span>
                <i className="rc call" />
                On a call
              </span>
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  const picker = (ctx: "call" | "head") => {
    const o: Picker | null = ctx === "call" ? call?.bk ?? null : hb;
    if (!o) return null;
    const upd = (patch: Partial<Picker>) =>
      ctx === "call"
        ? setCall((c) => (c ? { ...c, bk: { ...c.bk, ...patch } } : c))
        : setHb((h) => (h ? { ...h, ...patch } : h));
    const list = slots ? (o.more ? slots : slots.slice(0, 4)) : [];
    return (
      <div className="bk">
        <div className="bkh">
          <b>
            <Ic n="cal" c="sm" />
            Pick a time with Ryan
          </b>
          <span className="mut">{ctx === "call" ? "Stay on the line while you pick." : "The lead gets a confirmation text right away."}</span>
        </div>
        {slots === null ? <p className="mut">Loading Ryan’s times…</p> : null}
        {slots && !slots.length ? <p className="mut">{slotErr || "No open times."}</p> : null}
        {slots && slots.length ? (
          <div className="chips" role="group" aria-label="Ryan’s open times">
            {list.map((x) => {
              const [day, time] = x.label.split(" · ");
              return (
                <button key={x.start} type="button" aria-pressed={o.pick?.start === x.start} onClick={() => upd({ pick: x })}>
                  <small>{day}</small>
                  {time || x.label}
                </button>
              );
            })}
            {!o.more && slots.length > 4 ? (
              <button type="button" className="more" onClick={() => upd({ more: true })}>
                More times
              </button>
            ) : null}
          </div>
        ) : null}
        <label className="flabel" htmlFor={`bn-${ctx}`}>
          Note for Ryan
        </label>
        <input
          className="input"
          id={`bn-${ctx}`}
          placeholder="What should Ryan know before the call?"
          value={o.note}
          onChange={(e) => upd({ note: e.target.value })}
        />
        <div className="bkf">
          <button type="button" className="btn primary big2" disabled={!o.pick || busy === "book"} onClick={() => void bookNow(ctx)}>
            <Ic n="sms" c="sm" />
            {busy === "book" ? "Booking…" : "Book and text confirmation"}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => (ctx === "call" ? setCall((c) => (c ? { ...c, book: false } : c)) : setHb(null))}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  };

  const bookedBox = (label: string, onClose?: () => void) => (
    <div className="saved">
      <span className="bi">
        <Ic n="check" c="sm" />
      </span>
      <span>
        <b>Booked with Ryan, {label}.</b> Confirmation text sent to the lead.
        <br />
        <span className="mut">It’s in the conversation below and on Ryan’s calendar.</span>
      </span>
      {onClose ? (
        <button type="button" className="iconbtn" aria-label="Close" style={{ marginLeft: "auto" }} onClick={onClose}>
          <Ic n="x" c="sm" />
        </button>
      ) : null}
    </div>
  );

  const callUI = (l: Lead) => {
    if (!call || call.leadId !== l.id || !call.server) return null;
    const s = call.server;
    const p = phase(call);
    if (p === "dial") {
      return (
        <div className="cbar" role="status">
          <div className="r1">
            <span className="cdot amber" />
            <span className="lab">
              <b>Calling {l.name}</b> · {l.phone}
            </span>
            <span className="tm">{mmss(secsBetween(s.dial_started_at, serverNow))}</span>
          </div>
          <div className="r2">
            <button type="button" className="btn endcall" disabled={busy === "end" || call.ending} onClick={() => void action("end")}>
              End call
            </button>
          </div>
          <div className="bnote">
            <Ic n="clock2" c="xs" />
            Billable time started when you pressed Call. Your phone rings first.
          </div>
        </div>
      );
    }
    if (p === "live" || p === "ring" || p === "joined" || p === "noans") {
      const first = l.name.split(" ")[0] || "the lead";
      const R = ryanInfo();
      const busyR = Boolean(ryan?.ok && ryan.state !== "free");
      const askAt = s.ryan_ask_at || null;
      const ask = !askAt ? null : s.ryan_reply ? s.ryan_reply : secsBetween(askAt, serverNow) >= 120 ? "timeout" : "wait";
      const band = (kind: string, icon: string, t: ReactElement | string, sub?: string) => (
        <div className={`band ${kind}`} role="status">
          <span className="bi">
            <Ic n={icon} c="sm" />
          </span>
          <span>
            <b>{t}</b>
            {sub ? <span className="s">{sub}</span> : null}
          </span>
        </div>
      );
      const sayLine = (t: string) => (
        <div className="say">
          <span>You can say</span>“{t}”
        </div>
      );
      const muteB = (
        <button key="mute" type="button" className="btn" disabled={busy === "mute"} onClick={() => void action("mute", !call.muted)}>
          <Ic n="mute" c="sm" />
          {call.muted ? "Unmute" : "Mute"}
        </button>
      );
      const endB = (
        <button key="end" type="button" className="btn endcall" disabled={busy === "end" || call.ending} onClick={() => void action("end")}>
          End call
        </button>
      );
      const bookB = (
        <button key="book" type="button" className="btn primary" onClick={openCallBook}>
          <Ic n="cal" c="sm" />
          Book a time
        </button>
      );
      const xferB = (primary: boolean, dis: boolean) => (
        <button key="xfer" type="button" className={`btn ${primary ? "primary" : ""}`} disabled={dis || busy === "transfer"} onClick={() => void action("transfer")}>
          <Ic n="xfer" c="sm" />
          Transfer to Ryan
        </button>
      );
      const textB = (primary: boolean, dis: boolean, label = "Text Ryan") => (
        <button key="ask" type="button" className={`btn ${primary ? "primary" : ""}`} disabled={dis || busy === "ask"} onClick={() => void askRyan()}>
          <Ic n="sms" c="sm" />
          {label}
        </button>
      );
      let mid: ReactElement | null = null;
      let btns: ReactElement[] = [];
      if (p === "ring") {
        mid = band("amber", "phone", "Ringing Ryan’s phone…", `${first} is still on the line with you. Keep chatting until Ryan joins.`);
        btns = [
          <button key="back" type="button" className="btn" disabled={busy === "cancel_transfer"} onClick={() => void action("cancel_transfer")}>
            Cancel, back to {first}
          </button>,
        ];
      } else if (p === "joined") {
        mid = band("green", "check", "Ryan joined", `Ryan and ${first} can hear each other. You can drop off now.`);
        btns = [
          muteB,
          <button key="leave" type="button" className="btn primary" disabled={busy === "leave" || call.ending} onClick={() => void action("leave")}>
            Ryan joined, leave call
          </button>,
        ];
      } else if (p === "noans") {
        mid = (
          <>
            {band("red", "phone", "Ryan didn’t answer", `${first} is still on the line. Go back to them, or book a time.`)}
            {sayLine("Sorry, Ryan just stepped away. Let’s get you booked in with him.")}
          </>
        );
        btns = [
          <button key="back" type="button" className="btn" onClick={() => setCall((c) => (c ? { ...c, xfer: false } : c))}>
            Back to the call
          </button>,
          bookB,
        ];
      } else if (call.booked) {
        mid = bookedBox(call.booked);
        btns = [muteB, endB];
      } else if (call.book) {
        mid = picker("call");
        btns = [muteB, endB];
      } else if (ask === "yes") {
        mid = band("green", "check", "Ryan said YES", "Transfer the call now. Ryan is waiting for it.");
        btns = [muteB, xferB(true, false), endB];
      } else if (ask === "no" || ask === "timeout") {
        mid = (
          <>
            {band("red", "sms", ask === "no" ? "Ryan said NO" : "No reply from Ryan after 2 minutes", "Ryan can’t take it. Book a time instead.")}
            {sayLine("Ryan can’t jump on right now. Let’s get you booked in with him.")}
          </>
        );
        btns = [muteB, xferB(false, true), bookB, endB];
      } else if (ask === "wait") {
        mid = band(
          "amber",
          "sms",
          <>Asked Ryan · waiting {mmss(secsBetween(askAt, serverNow))}</>,
          `We texted Ryan: “${s.ryan_ask_body || "Are you available?"}” His reply shows here. ${first} never sees it.`,
        );
        btns = [muteB, textB(false, true, "Asked"), xferB(false, false), endB];
      } else if (busyR) {
        const onCall = ryan?.state === "call";
        const until = ryan?.until_iso ? hmTime(ryan.until_iso) : "";
        mid = (
          <>
            {band(
              onCall ? "red" : "amber",
              "cal",
              `${onCall ? `Ryan’s on another call${until ? ` until ${until}` : ""}` : `Ryan’s busy${until ? ` until ${until}` : ""}`}. Book a time instead.`,
              "You can’t text or transfer to him right now.",
            )}
            {sayLine(onCall ? "Ryan’s just finishing another call. Let’s get you booked in." : "Ryan’s tied up right now. Let’s get you booked in with him.")}
          </>
        );
        btns = [muteB, textB(false, true), xferB(false, true), bookB, endB];
      } else {
        mid = band("green", "check", ryan?.ok ? "Ryan is free right now" : "Ryan’s calendar couldn’t be read", ryan?.ok ? "Text him first. Transfer once he says yes." : "Text him first to check he’s free.");
        btns = [muteB, textB(true, false), xferB(false, false), endB];
      }
      return (
        <div className="cbar" role="status">
          <div className="r1">
            <span className={`cdot ${p === "ring" ? "amber" : ""}`} />
            <span className="lab">
              <b>{p === "ring" ? "Ringing Ryan…" : p === "joined" ? "Ryan joined the call" : `On call with ${l.name}`}</b> ·{" "}
              {p === "ring" ? `${first} is on the line` : l.phone}
            </span>
            <span className="tm">{mmss(secsBetween(s.answered_at || s.dial_started_at, serverNow))}</span>
          </div>
          <div className="ctimes">
            <span>
              Dialed<b>{clock(s.dial_started_at)}</b>
            </span>
            <span>
              Answered<b>{s.answered_at ? clock(s.answered_at) : "Not yet"}</b>
            </span>
            <span>
              Billable so far<b>{dur(secsBetween(s.dial_started_at, serverNow))}</b>
            </span>
          </div>
          {R && p === "live" && !call.book && !call.booked ? (
            <div className="rline">
              <span className={`rdot ${R.c}`} />
              <span>
                Ryan: <b>{R.t}</b>
              </span>
            </div>
          ) : null}
          <div className="ryblk">{mid}</div>
          <div className="r2">{btns}</div>
        </div>
      );
    }
    // done
    if (call.saved) {
      const bk = call.out === "booked";
      const label = bk ? `Booked · ${call.savedLabel || call.slot?.label || ""} with Ryan` : OUT_LABEL[call.out] || "Logged";
      return (
        <div className="oc">
          <div className={`saved ${bk ? "" : "n"}`}>
            <span className="bi">
              <Ic n={bk ? "check" : "phone"} c="sm" />
            </span>
            <span>
              <b>{label}</b>
              <br />
              <span className="mut">
                {bk
                  ? "Confirmation text sent to the lead. It’s on Ryan’s calendar."
                  : call.out === "no_answer"
                    ? "Logged. Try again later or send a text."
                    : "Logged to the lead."}
              </span>
            </span>
          </div>
          {callTimes(s)}
          {call.out === "no_answer" ? (
            <div className="ocf">
              <button type="button" className="btn call" disabled={dialing || Boolean(otherClaim(l))} onClick={() => void dial(l)}>
                <Ic n="phone" c="sm" />
                Call again
              </button>
              <button type="button" className="btn" onClick={() => composerRef.current?.focus()}>
                Send a text
              </button>
            </div>
          ) : null}
        </div>
      );
    }
    const answered = Boolean(s.answered_at);
    const endAt = clock(s.setter_left_at);
    const canSave = Boolean(call.out) && (call.out !== "booked" || Boolean(call.slot)) && busy !== "save";
    const shownSlots = slots ? (moreSlots ? slots : slots.slice(0, 3)) : [];
    return (
      <div className="oc">
        <h4>How did the call go?</h4>
        <p className="lede">{answered ? `Call ended at ${endAt}.` : `No one picked up. Call ended at ${endAt}.`}</p>
        <div className="ocs" role="group" aria-label="Call outcome">
          {OUT.map(([v, label]) => {
            const dis = !answered && v !== "no_answer" && v !== "voicemail";
            return (
              <button key={v} type="button" aria-pressed={call.out === v} disabled={dis} onClick={() => pickOutcome(v)}>
                {label}
              </button>
            );
          })}
        </div>
        {call.out === "booked" ? (
          <div className="slots" role="group" aria-label="Ryan’s open times">
            {slots === null ? <span className="mut">Loading Ryan’s times…</span> : null}
            {slots && !slots.length ? <span className="mut">{slotErr || "No open times."}</span> : null}
            {shownSlots.map((sl) => (
              <button
                key={sl.start}
                type="button"
                aria-pressed={call.slot?.start === sl.start}
                onClick={() => setCall((c) => (c ? { ...c, slot: sl } : c))}
              >
                {sl.label}
              </button>
            ))}
            {slots && slots.length > 3 && !moreSlots ? (
              <button type="button" className="lnk" onClick={() => setMoreSlots(true)}>
                More times
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="ocf">
          <label className="sr" htmlFor="cnote">
            Note for Ryan
          </label>
          <input
            className="input"
            id="cnote"
            placeholder="Note for Ryan (optional)"
            value={call.note}
            onChange={(e) => setCall((c) => (c ? { ...c, note: e.target.value } : c))}
          />
          <button type="button" className="btn primary" disabled={!canSave} onClick={() => void saveOutcome()}>
            Save
          </button>
        </div>
        {callTimes(s)}
      </div>
    );
  };

  const threadView = (l: Lead) => {
    type Item = { at: string; el: ReactElement };
    const items: Item[] = [];
    items.push({
      at: l.created_at,
      el: (
        <span className="sysm" key="arr">
          <Ic n="inbox" c="xs" />
          Lead arrived{l.source ? ` · ${sourceLabel(l.source)}` : ""} · {hmTime(l.created_at)}
        </span>
      ),
    });
    for (const m of thread?.messages || []) {
      if (m.kind === "booking") {
        items.push({
          at: m.created_at,
          el: (
            <span className="sysm" key={m.id}>
              <Ic n="check" c="xs" />
              Booked with Ryan · {m.body}
            </span>
          ),
        });
        continue;
      }
      const out = m.direction === "outbound";
      const who = !out
        ? "Text"
        : m.kind === "ai"
          ? "AI"
          : m.kind === "pre_call"
            ? "Pre-call text"
            : m.kind === "confirm"
              ? "Booking confirmation · sent automatically"
              : "Text";
      items.push({
        at: m.created_at,
        el: (
          <span key={m.id} style={{ display: "contents" }}>
            <div className={`bub ${out ? "out" : "in"}`}>{m.body}</div>
            <div className={`bmeta ${out ? "r" : "l"}`}>
              {who} · {hmTime(m.created_at)}
            </div>
          </span>
        ),
      });
    }
    for (const c of thread?.calls || []) {
      if (!c.by && !c.mine) continue;
      if (call && c.id === call.id && !c.outcome && !call.saved) continue;
      const who = c.mine ? "You" : c.by.split(" ")[0];
      const what = c.outcome
        ? c.outcome === "booked"
          ? "Booked with Ryan"
          : OUT_LABEL[c.outcome] || c.outcome
        : c.setter_left_at
          ? c.answered_at
            ? "Ended"
            : "No answer"
          : "Calling";
      const len = c.answered_at && c.talk_seconds ? `${dur(c.talk_seconds)} · ` : "";
      items.push({
        at: c.dial_started_at,
        el: (
          <span className="sysm" key={c.id}>
            <Ic n="phone" c="xs" />
            {who} called · {len}
            {what} · {hmTime(c.dial_started_at)}
          </span>
        ),
      });
    }
    items.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const out: ReactElement[] = [];
    let lastDay = "";
    for (const it of items) {
      const d = dayKey(it.at);
      if (d !== lastDay) {
        lastDay = d;
        out.push(
          <span className="daysep" key={`d-${d}`}>
            {d === dayKey(new Date().toISOString()) ? "Today" : shortDay(it.at)}
          </span>,
        );
      }
      out.push(it.el);
    }
    const oc = otherClaim(l);
    if (oc) {
      out.push(
        <span className="sysm claimm" key="claim">
          <Ic n="phone" c="xs" />
          {oc.name} is calling · <span className="clt">{mmss(secsBetween(oc.since, serverNow))}</span>
        </span>,
      );
    }
    return (
      <div className="thr">
        <div className="msgs" ref={msgsRef}>
          {out}
        </div>
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            void sendText();
          }}
        >
          <label className="sr" htmlFor="cmp">
            Message
          </label>
          <input
            ref={composerRef}
            className="input"
            id="cmp"
            placeholder={`Text ${l.name.split(" ")[0]}…`}
            value={msg}
            disabled={busy === "sms"}
            onChange={(e) => setMsg(e.target.value)}
          />
          <button
            type="submit"
            className="sendbtn"
            aria-label="Send"
            disabled={busy === "sms" || !msg.trim()}
            style={msg.trim() ? { background: "var(--primary)" } : undefined}
          >
            <Ic n="send" c="sm" />
          </button>
        </form>
      </div>
    );
  };

  const panel = () => {
    if (!lead) {
      return (
        <section className="card lp">
          <div className="nolead">
            <span className="eic">
              <Ic n="phone" />
            </span>
            <b>Pick a lead to call</b>
            <span>Calls only count toward your time when you use the Call button here.</span>
          </div>
        </section>
      );
    }
    const oc = otherClaim(lead);
    const busyCall = Boolean(call && phase(call) !== "done");
    return (
      <section className="card lp">
        <div className="lph">
          <button type="button" className="iconbtn backb" aria-label="Back to contacts" onClick={() => setSel(null)}>
            <Ic n="back" />
          </button>
          <span className="av" style={{ background: `oklch(0.5 0.11 ${avHue(lead.id)})` }}>
            {initials(lead.name)}
          </span>
          <div className="t">
            <b>
              {lead.name} <StageChip status={lead.status} />
            </b>
            <span>{[lead.phone, lead.property].filter(Boolean).join(" · ")}</span>
          </div>
          {busyCall ? null : oc ? (
            <button type="button" className="btn call" disabled title={`${oc.name} is on a call with this lead`}>
              <Ic n="phone" c="sm" />
              {oc.name.split(" ")[0]} is calling
            </button>
          ) : (
            <span className="hacts">
              <button
                type="button"
                className="btn bookb"
                onClick={() => {
                  setHb({ pick: null, more: false, note: "", booked: "" });
                  loadSlots(true);
                }}
              >
                <Ic n="cal" c="sm" />
                Book a time
              </button>
              <button type="button" className="btn call" disabled={dialing || !lead.phone} onClick={() => void dial(lead)}>
                <Ic n="phone" c="sm" />
                {dialing ? "Calling…" : "Call"}
              </button>
            </span>
          )}
        </div>
        {!busyCall && hb ? <div className="hbk">{hb.booked ? bookedBox(hb.booked, () => setHb(null)) : picker("head")}</div> : null}
        {callUI(lead)}
        <div className="lpb">
          {threadView(lead)}
          <div className="det">
            <div className="dsec">
              <h5>Lead</h5>
              <dl className="kv">
                <dt>Phone</dt>
                <dd>{lead.phone || "Not given"}</dd>
                <dt>Email</dt>
                <dd>{lead.email || "Not given"}</dd>
                <dt>Property</dt>
                <dd>{lead.property || "Not given"}</dd>
                <dt>Source</dt>
                <dd>{sourceLabel(lead.source) || "Not set"}</dd>
                <dt>Arrived</dt>
                <dd>{arrived(lead.created_at)}</dd>
              </dl>
            </div>
            {ryanCard()}
            <div className="dsec">
              <h5>Calling tips</h5>
              <p style={{ margin: 0, fontSize: 13 }}>
                Use the Call button so the call is logged and counted. Calls from your own phone aren’t counted.
              </p>
            </div>
          </div>
        </div>
      </section>
    );
  };

  const contacts = () => (
    <>
      {banner()}
      <div className={`split ${sel ? "open" : ""}`}>
        <section className="card lcard">
          <div className="lh">
            <div className="search">
              <Ic n="search" c="sm" />
              <label className="sr" htmlFor="q">
                Search contacts
              </label>
              <input className="input" id="q" placeholder="Search contacts" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          {!loaded ? (
            <div className="nolead" style={{ minHeight: 200 }}>
              <span className="mut">Loading contacts…</span>
            </div>
          ) : loadErr && !leads.length ? (
            <div className="nolead" style={{ minHeight: 200 }}>
              <b>Couldn’t load contacts</b>
              <span>{loadErr}</span>
            </div>
          ) : visible.length ? (
            visible.map(row)
          ) : (
            <div className="nolead" style={{ minHeight: 200 }}>
              <span className="mut">{q.trim() ? "No contacts match." : "No contacts yet."}</span>
            </div>
          )}
        </section>
        {panel()}
      </div>
    </>
  );

  const perLabel = () => {
    if (!perSecs) return "";
    const from = new Date(perSecs.from);
    const last = new Date(new Date(perSecs.to).getTime() - 3600_000);
    if (per === "month") return from.toLocaleDateString("en-US", { timeZone: TZ, month: "long", year: "numeric" });
    const f = from.toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" });
    const sameMonth =
      from.toLocaleDateString("en-US", { timeZone: TZ, month: "short" }) === last.toLocaleDateString("en-US", { timeZone: TZ, month: "short" });
    const t = sameMonth
      ? last.toLocaleDateString("en-US", { timeZone: TZ, day: "numeric" })
      : last.toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" });
    return `${per === "week" ? "This week" : "Last week"} · ${f} to ${t}`;
  };

  const mytime = () => (
    <div className="mt">
      <section className="card">
        <div className="per" role="group" aria-label="Period">
          {(
            [
              ["week", "This week"],
              ["last", "Last week"],
              ["month", "This month"],
            ] as [Period, string][]
          ).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={per === k} onClick={() => setPer(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="big" aria-live="polite">
          {perSecs ? hm(perSecs.secs) : "…"}
        </div>
        <div className="bigl">Billable time{perSecs ? ` · ${perLabel()}` : ""}</div>
        <div className="mtn">
          <b>How it’s counted:</b> from when you press Call until you hang up, including calls nobody answers. When you transfer to Ryan, your
          time stops when you leave the call. Calls made outside the CRM aren’t counted.
        </div>
        <div className="acts">
          <button
            type="button"
            className="btn primary"
            disabled={!perSecs}
            onClick={() => {
              if (!perSecs) return;
              const v = hm(perSecs.secs);
              void navigator.clipboard?.writeText(`${v} billable`).catch(() => undefined);
              say(`Copied ${v}`);
            }}
          >
            Copy for my invoice
          </button>
        </div>
      </section>
    </div>
  );

  const settingsView = () => {
    const s = settings;
    const blocked = typeof Notification !== "undefined" && Notification.permission === "denied";
    return (
      <div className="sets">
        <section className="card">
          <h3>New lead alerts</h3>
          <p className="lede">Get told the moment a lead comes in, even when this tab is in the background.</p>
          <div className="srow">
            <span className="t">
              <b>Browser alerts</b>
              {pushOn ? (
                <span className="okt">
                  <Ic n="check" c="xs" />
                  Allowed in this browser
                </span>
              ) : blocked ? (
                "Blocked in this browser"
              ) : (
                "Off"
              )}
            </span>
            <button type="button" className="sw" role="switch" aria-checked={pushOn} aria-label="Browser alerts" disabled={!s} onClick={() => void toggleBrowser()} />
          </div>
          <div className="srow">
            <span className="t">
              <b>
                Text alerts{" "}
                <span className="mut" style={{ fontWeight: 500 }}>
                  (optional)
                </span>
              </b>
              A text to your phone for each new lead.
            </span>
            <button
              type="button"
              className="sw"
              role="switch"
              aria-checked={Boolean(s?.alert_sms)}
              aria-label="Text alerts"
              disabled={!s}
              onClick={() => s && void saveSettings({ alert_sms: !s.alert_sms })}
            />
          </div>
          {s?.alert_sms ? (
            <div>
              <label className="flabel" htmlFor="ph">
                Mobile number
              </label>
              <div className="phf">
                <input className="input" id="ph" inputMode="tel" placeholder="(416) 555-0000" value={phoneDraft} onChange={(e) => setPhoneDraft(e.target.value)} />
                <button
                  type="button"
                  className="btn primary"
                  onClick={async () => {
                    if (!phoneDraft.trim()) {
                      say("Add a mobile number first");
                      return;
                    }
                    const r = await saveSettings({ alert_phone: phoneDraft.trim() });
                    if (r) {
                      setPhoneDraft(r.alert_phone);
                      say("Text alerts on");
                    }
                  }}
                >
                  Save
                </button>
                {s.alert_phone ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy === "test"}
                    onClick={async () => {
                      setBusy("test");
                      try {
                        await teamPost("setter_test_text", {});
                        say(`Test text sent to ${s.alert_phone}`);
                      } catch (e) {
                        say(errText(e, "Text failed."));
                      } finally {
                        setBusy("");
                      }
                    }}
                  >
                    Send test text
                  </button>
                ) : null}
              </div>
              {s.alert_phone ? (
                <p className="hint good">
                  <Ic n="check" c="xs" />
                  Alerts go to {s.alert_phone}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
        <section className="card">
          <h3>Account</h3>
          <p className="lede">Ask Ryan or Shane to change your role.</p>
          <dl className="kv">
            <dt>Name</dt>
            <dd>{s?.name || user.display_name}</dd>
            <dt>Email</dt>
            <dd>{s?.email || ""}</dd>
            <dt>Role</dt>
            <dd>Appointment setter</dd>
          </dl>
        </section>
      </div>
    );
  };

  return (
    <div className="stp">
      <div className="app">
        <aside className="side">
          <div className="brand">
            <img src="/mrg-logo.png" alt="" />
            <b>Mandel Realty</b>
          </div>
          <div className="ng">
            {navItems.map(([i, l, v]) => (
              <button
                key={v}
                type="button"
                className={`nb ${view === v ? "on" : ""}`}
                style={{ width: "100%", background: view === v ? undefined : "none", textAlign: "left" }}
                onClick={() => {
                  setView(v);
                  window.scrollTo(0, 0);
                }}
              >
                <Ic n={i} />
                {l}
              </button>
            ))}
          </div>
          <div className="spc" />
          <div className="me">
            <span className="av sm" style={{ background: `oklch(0.5 0.11 ${avHue(user.id || user.display_name)})` }}>
              {initials(user.display_name)}
            </span>
            <div>
              {user.display_name}
              <small>Appointment setter</small>
            </div>
          </div>
        </aside>
        <main className="main">
          <div className="mtop">
            <img src="/mrg-logo.png" alt="" />
            <b>Mandel Realty</b>
          </div>
          <div className="head">
            <div>
              <div className="date">{headDate}</div>
              <h1>{title}</h1>
            </div>
            <div className="headacts">
              {view !== "time" && week != null ? (
                <button type="button" className="tpill" onClick={() => setView("time")}>
                  <Ic n="clock2" c="sm" />
                  This week <b>{hm(week)}</b>
                </button>
              ) : null}
            </div>
          </div>
          <div className="content">{view === "contacts" ? contacts() : view === "time" ? mytime() : settingsView()}</div>
          <nav className="bnav2">
            {navItems.map(([i, l, v]) => (
              <button key={v} type="button" className={view === v ? "on" : ""} onClick={() => setView(v)}>
                <Ic n={i} />
                {l}
              </button>
            ))}
          </nav>
        </main>
      </div>
      {rtoast ? (
        <div className={`rtoast ${rtoast === "yes" ? "y" : "n"}`} role="status" aria-live="assertive">
          <span className="ti">
            <Ic n={rtoast === "yes" ? "check" : "x"} c="sm" />
          </span>
          <span>
            <b>Ryan replied: {rtoast === "yes" ? "YES" : "NO"}</b>
            <small>By text, just now</small>
          </span>
          <button type="button" className="x" aria-label="Dismiss" onClick={() => setRtoast(null)}>
            <Ic n="x" c="sm" />
          </button>
        </div>
      ) : null}
      <div className={`toast ${toast ? "show" : ""}`} role="status" aria-live="polite">
        <Ic n="check" c="sm" />
        {toast}
      </div>
    </div>
  );
}
