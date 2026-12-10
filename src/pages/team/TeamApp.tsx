import { useCallback, useEffect, useMemo, useState } from "react";
import { TasksBoard, type BoardApi, type BoardPayload } from "../tasks/TasksBoard";
import {
  extractAirbnbRoomId,
  sameAirbnbListing,
} from "../../../shared/airbnbListingUrl";
import { filterRecentBadReviews } from "../../../shared/reviewRecency";
import type { StaffType } from "../../../shared/pm/teamStore";
import { MrgMark } from "../owner/OwnerChrome";
import { CoordinatorPortal } from "./CoordinatorPortal";
import { DesignerPortal } from "./DesignerPortal";
import { OnboarderPortal } from "./OnboarderPortal";
import { SetterPortal } from "./SetterPortal";
import { VAPortal } from "./VAPortal";

type StaffPublic = {
  id?: string;
  email?: string;
  slug: string;
  display_name?: string;
  first_name: string;
  must_change_password?: boolean;
};

type Bootstrap = {
  user: StaffPublic;
  staff_type?: StaffType | "";
  session: { authenticated: boolean; must_change_password: boolean };
};

type TimeEntry = {
  id: string;
  work_date: string;
  hours: number;
  note: string;
  task_id: string | null;
  started_at?: string | null;
  ended_at?: string | null;
};

type Screen = "login" | "password" | "app";
type Tab = "tasks" | "hours" | "outreach";

const OUTREACH_ISSUES = [
  { id: "bad_photos", label: "Bad / low-quality photos" },
  { id: "old_furniture", label: "Outdated or cheap-looking furniture" },
  { id: "no_review_replies", label: "No replies to guest reviews" },
  { id: "static_pricing", label: "Static flat pricing (same price every night)" },
  { id: "low_rating", label: "Low rating / recurring complaints in reviews" },
  { id: "thin_description", label: "Sparse or missing listing description" },
] as const;

type IssueId = (typeof OUTREACH_ISSUES)[number]["id"];

type OutreachSession = {
  id: string;
  host_name: string;
  neighborhood: string;
  star_rating: string;
  listing_url: string;
  notes: string;
  bad_reviews: string;
  issues: IssueId[];
  first_message: string;
  /** Follow-ups we already drafted/sent after the first message. */
  our_follow_ups: string[];
  updated_at: string;
};

function outreachStorageKey(slug: string): string {
  return `mrg_outreach_sessions_${slug}`;
}

function loadOutreachSessions(slug: string): OutreachSession[] {
  try {
    const raw = localStorage.getItem(outreachStorageKey(slug));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OutreachSession[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && typeof s.id === "string")
      .map((s) => ({
        ...s,
        bad_reviews: typeof s.bad_reviews === "string" ? s.bad_reviews : "",
        our_follow_ups: Array.isArray(s.our_follow_ups)
          ? s.our_follow_ups.filter((m): m is string => typeof m === "string" && m.trim().length > 0)
          : [],
      }))
      .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  } catch {
    return [];
  }
}

function saveOutreachSessions(slug: string, sessions: OutreachSession[]): void {
  try {
    localStorage.setItem(outreachStorageKey(slug), JSON.stringify(sessions.slice(0, 30)));
  } catch {
    // ignore quota
  }
}

function sessionSummary(s: OutreachSession): string {
  const name = s.host_name.trim() || "Host";
  const place = s.neighborhood.trim() || "—";
  return `${name} · ${place}`;
}

function sessionDetail(s: OutreachSession): string {
  const issueCount = s.issues?.length ?? 0;
  const followUps = s.our_follow_ups?.length ?? 0;
  const parts = [
    s.star_rating.trim() ? `${s.star_rating}★` : null,
    issueCount ? `${issueCount} issues noted` : null,
    s.first_message ? "First message saved" : null,
    followUps ? `${followUps} follow-up${followUps === 1 ? "" : "s"} saved` : null,
  ].filter(Boolean);
  return parts.join(" · ") || "Listing saved";
}

function findLocalListingDupes(
  listingUrl: string,
  sessions: OutreachSession[],
  excludeSessionId: string | null,
): OutreachSession[] {
  if (!extractAirbnbRoomId(listingUrl) && listingUrl.trim().length < 12) return [];
  return sessions.filter(
    (s) =>
      s.id !== excludeSessionId &&
      s.listing_url.trim() &&
      sameAirbnbListing(listingUrl, s.listing_url),
  );
}

function newSessionId(): string {
  return `os_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local wall time for `<input type="datetime-local">`. */
function toDatetimeLocalValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function defaultStartLocal(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(Math.floor(d.getMinutes() / 15) * 15);
  return toDatetimeLocalValue(d);
}

function defaultEndLocal(startLocal: string): string {
  const d = new Date(startLocal);
  if (!Number.isFinite(d.getTime())) return defaultStartLocal();
  d.setHours(d.getHours() + 2);
  return toDatetimeLocalValue(d);
}

function hoursFromLocalRange(startLocal: string, endLocal: string): number {
  const start = new Date(startLocal);
  const end = new Date(endLocal);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return 0;
  const minutes = Math.round((end.getTime() - start.getTime()) / 60000);
  if (minutes <= 0) return 0;
  return Math.round((minutes / 60) * 100) / 100;
}

/** Convert datetime-local value (browser local wall time) to UTC ISO for the API. */
function localDatetimeToIso(local: string): string {
  const d = new Date(local);
  if (!Number.isFinite(d.getTime())) throw new Error("Invalid date or time.");
  return d.toISOString();
}

/** Work date (YYYY-MM-DD) from datetime-local — employee's local calendar day. */
function workDateFromLocalDatetime(local: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(local.trim());
  if (m) return m[1];
  return toDatetimeLocalValue(new Date(local)).slice(0, 10);
}

/** Monday of the current week in the employee's local timezone. */
function weekStartLocalIso(): string {
  const d = new Date();
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + diff);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function sumHoursThisWeekLocal(entries: TimeEntry[]): number {
  const weekStart = weekStartLocalIso();
  return entries
    .filter((e) => e.work_date >= weekStart)
    .reduce((sum, e) => sum + e.hours, 0);
}

function localTimezoneLabel(): string {
  try {
    const parts = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(
      new Date(),
    );
    return parts.find((p) => p.type === "timeZoneName")?.value || "local time";
  } catch {
    return "local time";
  }
}

function fmtEntryRange(e: TimeEntry): string {
  if (e.started_at && e.ended_at) {
    const start = new Date(e.started_at);
    const end = new Date(e.ended_at);
    if (Number.isFinite(start.getTime()) && Number.isFinite(end.getTime())) {
      const opts: Intl.DateTimeFormatOptions = {
        month: "2-digit",
        day: "2-digit",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      };
      const sParts = new Intl.DateTimeFormat(undefined, opts).formatToParts(start);
      const eParts = new Intl.DateTimeFormat(undefined, opts).formatToParts(end);
      const get = (parts: Intl.DateTimeFormatPart[], type: string) =>
        parts.find((p) => p.type === type)?.value || "";
      const date = `${get(sParts, "year")}-${get(sParts, "month")}-${get(sParts, "day")}`;
      const sTime = `${get(sParts, "hour")}:${get(sParts, "minute")}${get(sParts, "dayPeriod").toUpperCase()}`;
      const eTime = `${get(eParts, "hour")}:${get(eParts, "minute")}${get(eParts, "dayPeriod").toUpperCase()}`;
      const hrs = e.hours % 1 === 0 ? String(e.hours) : e.hours.toFixed(1);
      return `${date} · ${sTime}–${eTime} · ${hrs} hrs`;
    }
  }
  const hrs = e.hours % 1 === 0 ? String(e.hours) : e.hours.toFixed(1);
  return `${e.work_date} · ${hrs} hrs`;
}

const employeeBoardApi: BoardApi = {
  load: (open) => teamApi<BoardPayload>("board", { body: open ? { open: "1" } : {} }),
  act: (body) => teamApi<BoardPayload>("board_action", { method: "POST", body }),
};

async function teamApi<T>(
  op: string,
  opts?: { method?: "GET" | "POST"; body?: Record<string, unknown>; slug?: string },
): Promise<T> {
  const method = opts?.method ?? "GET";
  const params = new URLSearchParams({ op });
  if (opts?.slug) params.set("slug", opts.slug);
  if (method === "GET" && opts?.body) {
    for (const [k, v] of Object.entries(opts.body)) {
      if (v != null && v !== "") params.set(k, String(v));
    }
  }
  const res = await fetch(`/api/team?${params.toString()}`, {
    method,
    credentials: "include",
    headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
    body: method === "POST" ? JSON.stringify({ op, ...opts?.body }) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function parseTeamPath(pathname: string): { slug: string; rest: string } | null {
  const parts = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts[0] !== "team" || !parts[1]) return null;
  return { slug: parts[1].toLowerCase(), rest: parts.slice(2).join("/") };
}

function GoldButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { className = "", disabled, ...rest } = props;
  return (
    <button
      type="button"
      disabled={disabled}
      className={`w-full px-4 py-[17px] text-[15px] font-bold tracking-wide transition ${
        disabled
          ? "cursor-not-allowed bg-[#c4a35a]/25 text-[#6f6a65]"
          : "bg-[#c4a35a] text-[#0a0a0a] hover:bg-[#dcc084]"
      } ${className}`}
      {...rest}
    />
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#6f6a65]">
        {label}
      </span>
      {children}
    </label>
  );
}

function UnderlineInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`border-0 border-b border-white/16 bg-transparent px-0.5 py-2.5 text-base text-[#f5f5f5] outline-none focus:border-[#c4a35a] ${props.className ?? ""}`}
    />
  );
}

/** Dark + gold native date/time pickers (browser calendar chrome). */
function BrandedDateTimeInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      type="datetime-local"
      className={`w-full border-0 border-b border-white/16 bg-transparent px-0.5 py-2.5 text-base text-[#f5f5f5] outline-none [color-scheme:dark] accent-[#c4a35a] focus:border-[#c4a35a] ${props.className ?? ""}`}
    />
  );
}

function WorkAtmosphere() {
  return (
    <div className="relative h-full min-h-full w-full overflow-hidden bg-[#14110c]" aria-hidden>
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_20%,rgba(196,163,90,0.18),transparent_55%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_80%_90%,rgba(196,163,90,0.08),transparent_45%)]" />
      <div
        className="absolute inset-0 opacity-[0.05]"
        style={{
          backgroundImage:
            "linear-gradient(#c4a35a 1px, transparent 1px), linear-gradient(90deg, #c4a35a 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      />
      <div className="absolute bottom-10 left-8 hidden max-w-[280px] lg:block">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#c4a35a]/80">
          Team portal
        </p>
        <p className="mt-3 text-[22px] font-semibold leading-snug tracking-tight text-[#f5f5f5]/90">
          Tasks assigned.
          <br />
          Hours logged.
        </p>
      </div>
    </div>
  );
}

export function TeamApp() {
  const pathInfo = useMemo(() => parseTeamPath(window.location.pathname), []);
  const slug = pathInfo?.slug ?? "";
  const initialTab: Tab =
    pathInfo?.rest === "hours"
      ? "hours"
      : pathInfo?.rest === "outreach"
        ? "outreach"
        : "tasks";

  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [screen, setScreen] = useState<Screen>("login");
  const [tab, setTab] = useState<Tab>(initialTab);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get("code")?.trim() || "";
    } catch {
      return "";
    }
  });
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  // One-click invite link (?invite=...): Welcome, then Choose password, then signed in. No code to type.
  const [inviteToken] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get("invite")?.trim() || "";
    } catch {
      return "";
    }
  });
  const [invite, setInvite] = useState<{ email: string; first_name: string } | null>(null);
  const [inviteState, setInviteState] = useState<"idle" | "loading" | "ready" | "used" | "bad">(inviteToken ? "loading" : "idle");
  const [inviteStep, setInviteStep] = useState<"welcome" | "password">("welcome");


  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [weekHours, setWeekHours] = useState(0);

  // Outreach message generator
  const [outreachHostName, setOutreachHostName] = useState("");
  const [outreachNeighborhood, setOutreachNeighborhood] = useState("");
  const [outreachStarRating, setOutreachStarRating] = useState("");
  const [outreachListingUrl, setOutreachListingUrl] = useState("");
  const [outreachNotes, setOutreachNotes] = useState("");
  const [outreachBadReviews, setOutreachBadReviews] = useState("");
  const [outreachIssues, setOutreachIssues] = useState<Set<IssueId>>(new Set());
  const [outreachMessage, setOutreachMessage] = useState("");
  const [outreachBusy, setOutreachBusy] = useState(false);
  const [outreachError, setOutreachError] = useState("");
  const [outreachCopied, setOutreachCopied] = useState(false);
  const [outreachMode, setOutreachMode] = useState<"new" | "reply">("new");
  const [outreachThread, setOutreachThread] = useState("");
  const [outreachReplyNote, setOutreachReplyNote] = useState("");
  const [outreachEditContext, setOutreachEditContext] = useState(false);
  const [outreachSessions, setOutreachSessions] = useState<OutreachSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [outreachFirstMessage, setOutreachFirstMessage] = useState("");
  const [outreachOurFollowUps, setOutreachOurFollowUps] = useState<string[]>([]);
  const [outreachLearningNote, setOutreachLearningNote] = useState("");
  const [outreachRejectedHistory, setOutreachRejectedHistory] = useState<string[]>([]);
  const [listingUrlWarning, setListingUrlWarning] = useState<string | null>(null);
  const [listingUrlDupSessionId, setListingUrlDupSessionId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(() => defaultStartLocal());
  const [endedAt, setEndedAt] = useState(() => defaultEndLocal(defaultStartLocal()));
  const [hourNote, setHourNote] = useState("");

  const previewHours = hoursFromLocalRange(startedAt, endedAt);

  const goTab = useCallback(
    (next: Tab) => {
      setTab(next);
      const path =
        next === "hours"
          ? `/team/${slug}/hours`
          : next === "outreach"
            ? `/team/${slug}/outreach`
            : `/team/${slug}`;
      window.history.replaceState({}, "", path);
    },
    [slug],
  );

  const refresh = useCallback(async () => {
    const data = await teamApi<Bootstrap>("bootstrap", { slug });
    setBoot(data);
    if (!email && data.user.email) setEmail(data.user.email);
    if (!data.session.authenticated) {
      setScreen("login");
      return data;
    }
    if (data.session.must_change_password || data.user.must_change_password) {
      setScreen("password");
      return data;
    }
    setScreen("app");
    return data;
  }, [slug, email]);


  const loadHours = useCallback(async () => {
    const data = await teamApi<{
      entries: TimeEntry[];
    }>("hours");
    const list = data.entries ?? [];
    setEntries(list);
    setWeekHours(sumHoursThisWeekLocal(list));
  }, []);

  useEffect(() => {
    if (!slug) return;
    setOutreachSessions(loadOutreachSessions(slug));
  }, [slug]);

  const applyOutreachSession = useCallback((session: OutreachSession) => {
    setActiveSessionId(session.id);
    setOutreachHostName(session.host_name);
    setOutreachNeighborhood(session.neighborhood);
    setOutreachStarRating(session.star_rating);
    setOutreachListingUrl(session.listing_url);
    setOutreachNotes(session.notes);
    setOutreachBadReviews(session.bad_reviews || "");
    setOutreachIssues(new Set(session.issues || []));
    setOutreachFirstMessage(session.first_message || "");
    setOutreachOurFollowUps(session.our_follow_ups || []);
  }, []);

  const persistOutreachSession = useCallback(
    (patch: Partial<OutreachSession> & { id?: string }) => {
      if (!slug) return null;
      const now = new Date().toISOString();
      const existing = patch.id
        ? outreachSessions.find((s) => s.id === patch.id)
        : undefined;
      const id = patch.id || existing?.id || newSessionId();
      const session: OutreachSession = {
        id,
        host_name: patch.host_name ?? existing?.host_name ?? outreachHostName,
        neighborhood: patch.neighborhood ?? existing?.neighborhood ?? outreachNeighborhood,
        star_rating: patch.star_rating ?? existing?.star_rating ?? outreachStarRating,
        listing_url: patch.listing_url ?? existing?.listing_url ?? outreachListingUrl,
        notes: patch.notes ?? existing?.notes ?? outreachNotes,
        bad_reviews: patch.bad_reviews ?? existing?.bad_reviews ?? outreachBadReviews,
        issues: patch.issues ?? existing?.issues ?? Array.from(outreachIssues),
        first_message: patch.first_message ?? existing?.first_message ?? outreachFirstMessage,
        our_follow_ups:
          patch.our_follow_ups ?? existing?.our_follow_ups ?? outreachOurFollowUps,
        updated_at: now,
      };
      const next = [session, ...outreachSessions.filter((s) => s.id !== id)].slice(
        0,
        30,
      );
      setOutreachSessions(next);
      saveOutreachSessions(slug, next);
      setActiveSessionId(id);
      return session;
    },
    [
      slug,
      outreachSessions,
      outreachHostName,
      outreachNeighborhood,
      outreachStarRating,
      outreachListingUrl,
      outreachNotes,
      outreachBadReviews,
      outreachIssues,
      outreachFirstMessage,
      outreachOurFollowUps,
    ],
  );

  const startNewOutreachHost = useCallback(() => {
    setActiveSessionId(null);
    setOutreachHostName("");
    setOutreachNeighborhood("");
    setOutreachStarRating("");
    setOutreachListingUrl("");
    setOutreachNotes("");
    setOutreachBadReviews("");
    setOutreachIssues(new Set());
    setOutreachFirstMessage("");
    setOutreachOurFollowUps([]);
    setOutreachThread("");
    setOutreachReplyNote("");
    setOutreachMessage("");
    setOutreachError("");
    setOutreachCopied(false);
    setOutreachEditContext(false);
    setOutreachLearningNote("");
    setOutreachRejectedHistory([]);
    setListingUrlWarning(null);
    setListingUrlDupSessionId(null);
    setOutreachMode("new");
  }, []);

  useEffect(() => {
    const url = outreachListingUrl.trim();
    const roomId = extractAirbnbRoomId(url);
    if (!url || !roomId) {
      setListingUrlWarning(null);
      setListingUrlDupSessionId(null);
      return;
    }

    const localDupes = findLocalListingDupes(url, outreachSessions, activeSessionId);
    if (localDupes.length > 0) {
      const first = localDupes[0];
      const label = first.host_name.trim() || "another saved host";
      const place = first.neighborhood.trim();
      setListingUrlWarning(
        `This Airbnb URL has already been added${place ? ` (${label} · ${place})` : ` (${label})`}. Open that host instead of starting a new one.`,
      );
      setListingUrlDupSessionId(first.id);
      return;
    }

    setListingUrlDupSessionId(null);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const data = await teamApi<{
            room_id: string | null;
            matches: Array<{ host_name: string; neighborhood: string; listing_url: string }>;
          }>("check_listing_url", {
            method: "POST",
            body: { listing_url: url },
          });
          if (cancelled) return;
          const match = data.matches?.[0];
          if (match) {
            const label = match.host_name.trim() || "a previous host";
            const place = match.neighborhood.trim();
            setListingUrlWarning(
              `This Airbnb URL has already been added${place ? ` (${label} · ${place})` : ` (${label})`}. Same room link was used before — don't create a duplicate New host.`,
            );
          } else {
            setListingUrlWarning(null);
          }
        } catch {
          if (!cancelled) setListingUrlWarning(null);
        }
      })();
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [outreachListingUrl, outreachSessions, activeSessionId]);

  const activeSession = useMemo(
    () => outreachSessions.find((s) => s.id === activeSessionId) ?? null,
    [outreachSessions, activeSessionId],
  );

  const hasListingContext =
    Boolean(outreachHostName.trim()) ||
    Boolean(outreachNeighborhood.trim()) ||
    outreachIssues.size > 0 ||
    Boolean(outreachNotes.trim()) ||
    Boolean(outreachBadReviews.trim());

  useEffect(() => {
    if (!slug) return;
    refresh().catch((e) =>
      setError(e instanceof Error ? e.message : "Could not load portal."),
    );
  }, [slug, refresh]);

  useEffect(() => {
    if (!inviteToken || !slug) return;
    teamApi<{ email: string; first_name: string }>("invite_open", { method: "POST", body: { slug, token: inviteToken } })
      .then((r) => {
        setInvite({ email: r.email, first_name: r.first_name });
        setInviteState("ready");
      })
      .catch((e) => setInviteState(e instanceof Error && e.message === "used" ? "used" : "bad"));
  }, [inviteToken, slug]);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("code")?.trim();
    if (!code) return;
    setPassword(code);
    const url = new URL(window.location.href);
    url.searchParams.delete("code");
    window.history.replaceState({}, "", url.pathname + url.search);
  }, []);

  useEffect(() => {
    if (screen !== "app") return;
    if (tab === "hours") {
      loadHours().catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load hours."),
      );
    }
  }, [screen, tab, loadHours]);

  if (!slug) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a0a0a] text-[#9a9590]">
        Invalid team link.
      </div>
    );
  }

  if (!boot && !error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a0a0a] text-[#9a9590]">
        Loading…
      </div>
    );
  }

  if (error && !boot) {
    /* Staff never see setup or database details here. A removed staff member (or a mistyped link) gets a plain
       "not active" message; anything else is a temporary problem they can retry. */
    const gone = /not found|not active|deactivated|removed/i.test(error);
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#0a0a0a] px-6 text-center">
        <MrgMark />
        <p className="text-[#e6e2dc]">
          {gone ? "This team link isn’t active anymore." : "We couldn’t open your team portal right now."}
        </p>
        <p className="max-w-sm text-sm text-[#6f6a65]">
          {gone ? "Ask your MRG manager for a new invite." : "Check your connection and try again."}
        </p>
        {!gone ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-2 h-10 rounded-full border border-white/15 px-5 text-sm font-semibold text-[#e6e2dc]"
          >
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  const firstName = boot?.user.first_name || "there";

  const login = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await teamApi<{
        must_change_password: boolean;
        bootstrap: Bootstrap;
      }>("login", {
        method: "POST",
        body: { slug, email, password },
      });
      setBoot({
        ...data.bootstrap,
        session: {
          authenticated: true,
          must_change_password: data.must_change_password,
        },
      });
      if (data.must_change_password) setScreen("password");
      else setScreen("app");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login failed.");
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async () => {
    setBusy(true);
    setError("");
    try {
      await teamApi("set_password", {
        method: "POST",
        body: { password: newPassword, confirm: confirmPassword },
      });
      await refresh();
      setScreen("app");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save password.");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await teamApi("logout", { method: "POST", body: {} }).catch(() => null);
    setScreen("login");
    setPassword("");
    setEntries([]);
  };

  const logHours = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await teamApi<{
        entries: TimeEntry[];
      }>("log_hours", {
        method: "POST",
        body: {
          started_at: localDatetimeToIso(startedAt),
          ended_at: localDatetimeToIso(endedAt),
          work_date: workDateFromLocalDatetime(startedAt),
          note: hourNote,
        },
      });
      const list = data.entries ?? [];
      setEntries(list);
      setWeekHours(sumHoursThisWeekLocal(list));
      setHourNote("");
      const nextStart = endedAt;
      setStartedAt(nextStart);
      setEndedAt(defaultEndLocal(nextStart));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not log hours.");
    } finally {
      setBusy(false);
    }
  };

  const toggleIssue = (id: IssueId) => {
    setOutreachIssues((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const draftOutreach = async (intent?: "rewrite" | "close") => {
    setOutreachBusy(true);
    setOutreachError("");
    setOutreachCopied(false);
    setOutreachLearningNote("");
    try {
      const rejected =
        intent === "rewrite" && outreachMessage.trim()
          ? [...outreachRejectedHistory, outreachMessage.trim()]
          : outreachRejectedHistory;
      const op =
        intent === "rewrite" || intent === "close"
          ? "draft_outreach"
          : outreachMode === "reply"
            ? "draft_outreach_reply"
            : "draft_outreach";
      const data = await teamApi<{
        message: string;
        learned_outcome?: string | null;
        learning_saved?: boolean;
        close?: boolean;
      }>(op, {
        method: "POST",
        body: {
          intent: intent || undefined,
          host_name: outreachHostName,
          neighborhood: outreachNeighborhood,
          star_rating: outreachStarRating,
          listing_url: outreachListingUrl,
          issues: Array.from(outreachIssues),
          notes:
            intent === "rewrite" && outreachThread.trim()
              ? [outreachNotes.trim(), `Host thread:\n${outreachThread.trim()}`]
                  .filter(Boolean)
                  .join("\n\n")
              : outreachNotes,
          bad_reviews: outreachBadReviews,
          thread:
            outreachMode === "reply" || intent === "close"
              ? outreachThread
              : undefined,
          first_message:
            outreachMode === "reply" || intent === "close"
              ? outreachFirstMessage || activeSession?.first_message
              : undefined,
          prior_messages:
            outreachMode === "reply" || intent === "close"
              ? outreachOurFollowUps.length
                ? outreachOurFollowUps
                : activeSession?.our_follow_ups
              : undefined,
          reply_note:
            outreachMode === "reply" || intent === "close"
              ? outreachReplyNote
              : undefined,
          rejected_messages: intent === "rewrite" ? rejected : undefined,
        },
      });
      const message = data.message || "";
      setOutreachMessage(message);
      if (intent === "rewrite") {
        setOutreachRejectedHistory(rejected);
        setOutreachLearningNote(
          data.learning_saved
            ? "Saved the blocked wording. This rewrite stays on-platform and uses different language."
            : `Rewrite ready (attempt ${rejected.length + 1}). Copy this and try again. Keep tapping Airbnb rejected this until it sends.`,
        );
      }
      if (intent === "close") {
        setOutreachLearningNote(
          "Always: Great to hear you're ready to move forward, {Name}. Then one short middle line. Then: We're listed as Mandel Realty Group in Toronto, we're easy to find online. Looking forward to working with you!",
        );
      }
      if (outreachMode === "new" && intent !== "close") {
        setOutreachFirstMessage(message);
        setOutreachOurFollowUps([]);
        persistOutreachSession({
          id: activeSessionId || undefined,
          host_name: outreachHostName,
          neighborhood: outreachNeighborhood,
          star_rating: outreachStarRating,
          listing_url: outreachListingUrl,
          notes: outreachNotes,
          bad_reviews: outreachBadReviews,
          issues: Array.from(outreachIssues),
          first_message: message,
          our_follow_ups: [],
        });
      } else if (intent !== "rewrite" && intent !== "close") {
        persistOutreachSession({ id: activeSessionId || undefined });
        if (data.learning_saved && data.learned_outcome) {
          const labels: Record<string, string> = {
            interested: "Saved: host seemed interested — future drafts will lean this way.",
            soft: "Saved: soft reply — we’ll keep the tone lighter next time.",
            not_interested:
              "Saved: host wasn’t interested — we’ll avoid this pattern.",
            airbnb_rejected: "Saved: Airbnb blocked that wording.",
          };
          setOutreachLearningNote(
            labels[data.learned_outcome] || "Host reply saved for learning.",
          );
        } else if (data.learned_outcome) {
          setOutreachLearningNote(
            "Already learned from this thread (or recently saved).",
          );
        }
      }
    } catch (e) {
      setOutreachError(e instanceof Error ? e.message : "Could not generate message.");
    } finally {
      setOutreachBusy(false);
    }
  };

  const copyOutreach = async () => {
    try {
      await navigator.clipboard.writeText(outreachMessage);
      setOutreachCopied(true);
      setTimeout(() => setOutreachCopied(false), 2000);
      const trimmed = outreachMessage.trim();
      if (trimmed && outreachFirstMessage && trimmed !== outreachFirstMessage) {
        const last = outreachOurFollowUps[outreachOurFollowUps.length - 1];
        if (last !== trimmed) {
          const nextFollowUps = [...outreachOurFollowUps, trimmed].slice(-8);
          setOutreachOurFollowUps(nextFollowUps);
          persistOutreachSession({
            id: activeSessionId || undefined,
            our_follow_ups: nextFollowUps,
          });
        }
      }
      if (outreachMode === "reply") {
        setOutreachThread("");
        setOutreachReplyNote("");
      }
    } catch {
      // fallback — select text
    }
  };

  const removeEntry = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      const data = await teamApi<{
        entries: TimeEntry[];
      }>("delete_hours", {
        method: "POST",
        body: { id },
      });
      const list = data.entries ?? [];
      setEntries(list);
      setWeekHours(sumHoursThisWeekLocal(list));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete entry.");
    } finally {
      setBusy(false);
    }
  };

  if (screen === "login" && inviteToken && inviteState !== "idle" && inviteState !== "used") {
    const accept = async () => {
      setBusy(true);
      setError("");
      try {
        const data = await teamApi<{ bootstrap: Bootstrap }>("invite_accept", {
          method: "POST",
          body: { slug, token: inviteToken, password: newPassword, confirm: confirmPassword },
        });
        setBoot({ ...data.bootstrap, session: { authenticated: true, must_change_password: false } });
        const url = new URL(window.location.href);
        url.searchParams.delete("invite");
        window.history.replaceState({}, "", url.pathname + url.search);
        setScreen("app");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save password.");
      } finally {
        setBusy(false);
      }
    };
    const rules = [
      { ok: newPassword.length >= 8, label: "At least 8 characters" },
      { ok: newPassword.length > 0 && newPassword === confirmPassword, label: "Both passwords match" },
    ];
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-[#f5f5f5] lg:grid lg:min-h-screen lg:grid-cols-[1.15fr_1fr]">
        <div className="relative h-[220px] overflow-hidden lg:h-auto lg:min-h-screen">
          <WorkAtmosphere />
          <div className="absolute left-6 top-6 lg:hidden">
            <MrgMark />
          </div>
        </div>
        <div className="flex flex-col bg-[#0c0c0c] px-7 pb-8 pt-3 lg:px-[68px] lg:py-16">
          <div className="mb-8 hidden lg:block">
            <MrgMark />
          </div>
          <div className="flex flex-1 flex-col justify-center gap-8">
            {inviteState === "loading" ? <p className="text-[#9a9590]">Opening your invite…</p> : null}
            {inviteState === "bad" ? (
              <div className="flex flex-col gap-3">
                <h1 className="text-[30px] font-semibold leading-[1.08] tracking-tight">This invite link isn&apos;t working</h1>
                <p className="max-w-[40ch] text-[14px] text-[#9a9590]">It may have expired or been copied wrongly. Ask Shane or Ryan to send you a new invite.</p>
              </div>
            ) : null}
            {inviteState === "ready" && inviteStep === "welcome" ? (
              <>
                <div className="flex flex-col gap-3">
                  <h1 className="text-[30px] font-semibold leading-[1.08] tracking-tight lg:text-[40px]">Welcome, {invite?.first_name || firstName}</h1>
                  <p className="max-w-[36ch] text-[14px] text-[#9a9590] lg:text-base">Your Mandel Realty team portal</p>
                </div>
                <div className="flex flex-col gap-5">
                  <Field label="Email">
                    <UnderlineInput type="email" value={invite?.email || ""} readOnly />
                  </Field>
                  <GoldButton onClick={() => setInviteStep("password")}>Continue</GoldButton>
                </div>
              </>
            ) : null}
            {inviteState === "ready" && inviteStep === "password" ? (
              <>
                <div className="flex flex-col gap-3">
                  <h1 className="text-[30px] font-semibold leading-[1.08] tracking-tight lg:text-[40px]">Choose your password</h1>
                  <p className="max-w-[36ch] text-[14px] text-[#9a9590] lg:text-base">You&apos;ll be signed in right after.</p>
                </div>
                <div className="flex flex-col gap-5">
                  <Field label="New password">
                    <UnderlineInput type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
                  </Field>
                  <Field label="Confirm password">
                    <UnderlineInput type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
                  </Field>
                  <ul className="flex flex-col gap-1 text-[12px]">
                    {rules.map((r) => (
                      <li key={r.label} className={r.ok ? "text-[#7fbf9a]" : "text-[#6f6a65]"}>{r.ok ? "✓" : "○"} {r.label}</li>
                    ))}
                  </ul>
                  {error ? <p className="text-sm text-[#cf7f7b]">{error}</p> : null}
                  <GoldButton disabled={busy || !rules.every((r) => r.ok)} onClick={accept}>
                    {busy ? "Saving…" : "Create password and sign in"}
                  </GoldButton>
                </div>
              </>
            ) : null}
          </div>
          <p className="mt-8 text-[11px] uppercase tracking-[0.14em] text-[#4a4744]">Mandel Realty Group · Team portal</p>
        </div>
      </div>
    );
  }

  if (screen === "login") {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-[#f5f5f5] lg:grid lg:min-h-screen lg:grid-cols-[1.15fr_1fr]">
        <div className="relative h-[280px] overflow-hidden lg:h-auto lg:min-h-screen">
          <WorkAtmosphere />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[100px] bg-gradient-to-b from-transparent to-[#0c0c0c] lg:hidden" />
          <div className="absolute left-6 top-6 lg:hidden">
            <MrgMark />
          </div>
        </div>
        <div className="flex flex-col bg-[#0c0c0c] px-7 pb-8 pt-3 lg:px-[68px] lg:py-16">
          <div className="mb-8 hidden lg:block">
            <MrgMark />
          </div>
          <div className="flex flex-1 flex-col justify-center gap-8">
            <div className="flex flex-col gap-3">
              <h1 className="text-[30px] font-semibold leading-[1.08] tracking-tight lg:text-[40px]">
                Welcome, {firstName}
              </h1>
              <p className="max-w-[36ch] text-[14px] text-[#9a9590] lg:text-base">
                Your Mandel Realty team portal
              </p>
            </div>
            <div className="flex flex-col gap-5">
              <Field label="Email">
                <UnderlineInput
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                />
              </Field>
              <Field label="Sign-in code">
                <UnderlineInput
                  type="text"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  spellCheck={false}
                  className="tracking-[0.18em]"
                />
              </Field>
              <p className="text-[12px] leading-relaxed text-[#6f6a65]">
                Use the short code from your invite email (like ab12-9f3c), not a
                password you invented yet. After that you&apos;ll choose your own
                password.
              </p>
              {error ? <p className="text-sm text-[#cf7f7b]">{error}</p> : null}
              <GoldButton disabled={busy || !email || !password} onClick={login}>
                {busy ? "Signing in…" : "Continue"}
              </GoldButton>
              <a
                href="mailto:host@mandelrealtygroup.com"
                className="text-center text-[13px] text-[#9a9590] hover:text-[#c4a35a]"
              >
                Need help?
              </a>
            </div>
          </div>
          <p className="mt-8 text-[11px] uppercase tracking-[0.14em] text-[#4a4744]">
            Mandel Realty Group · Team portal
          </p>
        </div>
      </div>
    );
  }

  if (screen === "password") {
    return (
      <div className="flex min-h-screen flex-col bg-[#0c0c0c] px-7 py-8 text-[#f5f5f5]">
        <MrgMark />
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-10">
          <div className="flex flex-col gap-3">
            <h1 className="text-[29px] font-semibold leading-tight tracking-tight">
              Choose a password
              <br />
              for your portal
            </h1>
          </div>
          <div className="flex flex-col gap-6">
            <Field label="New password">
              <UnderlineInput
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </Field>
            <Field label="Confirm password">
              <UnderlineInput
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </Field>
            {error ? <p className="text-sm text-[#cf7f7b]">{error}</p> : null}
            <GoldButton
              disabled={busy || newPassword.length < 8 || newPassword !== confirmPassword}
              onClick={savePassword}
            >
              {busy ? "Saving…" : "Save password"}
            </GoldButton>
          </div>
        </div>
      </div>
    );
  }

  /* ——— Role portals (va / onboarder / booker|operations) ——— */
  const staffType: StaffType | "" = boot?.staff_type ?? "";
  const portalUser = {
    id: boot?.user.id || "",
    display_name: boot?.user.display_name || boot?.user.first_name || "",
    first_name: boot?.user.first_name || "",
  };
  if (staffType === "appointment_setter") {
    return <SetterPortal user={portalUser} />;
  }
  if (staffType === "va") {
    return <VAPortal user={portalUser} staffType={staffType} />;
  }
  if (staffType === "designer") {
    return <DesignerPortal user={portalUser} />;
  }
  if (staffType === "onboarder") {
    return <OnboarderPortal user={portalUser} staffType={staffType} />;
  }
  if (staffType === "booker" || staffType === "operations") {
    return <CoordinatorPortal user={portalUser} staffType={staffType} />;
  }

  /* ——— Authenticated app (fallback TasksBoard — unchanged) ——— */
  return (
    <div className="min-h-screen bg-[#0a0a0a] text-[#f5f5f5]">
      <header className="sticky top-0 z-20 border-b border-white/8 bg-[#0a0a0a]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 lg:px-0">
          <div className="flex items-center gap-3">
            <MrgMark />
            <span className="hidden text-[13px] text-[#9a9590] sm:inline">
              {boot?.user.first_name}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="text-[13px] font-semibold text-[#9a9590] hover:text-[#c4a35a]"
          >
            Sign out
          </button>
        </div>
        <div className="mx-auto flex max-w-3xl gap-1 px-4 pb-3 lg:px-0">
          {(["tasks", "hours", "outreach"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => goTab(t)}
              className={`rounded-full px-4 py-2 text-[13px] font-semibold transition ${
                tab === t
                  ? "bg-[#c4a35a] text-[#0a0a0a]"
                  : "text-[#9a9590] hover:text-[#f5f5f5]"
              }`}
            >
              {t === "tasks" ? "Tasks" : t === "hours" ? "Hours" : "Craft message"}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-24 pt-6 lg:px-0">
        {error ? <p className="mb-4 text-sm text-[#cf7f7b]">{error}</p> : null}

        {tab === "tasks" ? (
          // The shared Tasks board, employee view: only your own tasks; assignee and priority read-only.
          <div className="relative -mx-4 min-h-[70vh] overflow-hidden rounded-2xl lg:mx-0">
            <TasksBoard api={employeeBoardApi} theme="dark" />
          </div>        ) : tab === "hours" ? (
          <div>
            <div className="mb-6 flex items-end justify-between gap-4">
              <div>
                <h1 className="text-xl font-semibold tracking-tight">Log hours</h1>
                <p className="mt-1 max-w-md text-[13px] text-[#9a9590]">
                  These are not assigned hours — enter when you actually worked.
                </p>
              </div>
              <p className="shrink-0 text-[13px] text-[#9a9590]">
                This week ·{" "}
                <span className="font-semibold text-[#f5f5f5]">
                  {weekHours % 1 === 0 ? weekHours : weekHours.toFixed(1)} hrs
                </span>
              </p>
            </div>

            <div className="mb-8 flex flex-col gap-4 border border-white/8 bg-[#141414] p-4">
              <p className="text-[12px] leading-relaxed text-[#6f6a65]">
                Start and end default to the current time — change them to match when you
                actually worked. Times are in your timezone ({localTimezoneLabel()}).
              </p>
              <Field label="When did you start?">
                <BrandedDateTimeInput
                  value={startedAt}
                  onChange={(e) => {
                    const next = e.target.value;
                    const prevDate = startedAt.slice(0, 10);
                    const nextDate = next.slice(0, 10);
                    setStartedAt(next);
                    const span = hoursFromLocalRange(next, endedAt);
                    if (
                      !endedAt ||
                      endedAt <= next ||
                      span > 48 ||
                      prevDate !== nextDate
                    ) {
                      setEndedAt(defaultEndLocal(next));
                    }
                  }}
                />
              </Field>
              <Field label="When did you finish?">
                <BrandedDateTimeInput
                  value={endedAt}
                  onChange={(e) => setEndedAt(e.target.value)}
                />
              </Field>
              <p className="text-[13px] text-[#9a9590]">
                Duration ·{" "}
                <span className="font-semibold text-[#f5f5f5]">
                  {previewHours > 0
                    ? `${previewHours % 1 === 0 ? previewHours : previewHours.toFixed(1)} hrs`
                    : "—"}
                </span>
              </p>
              {previewHours > 48 ? (
                <p className="text-sm text-[#cf7f7b]">
                  Each entry can be at most 48 hours. If you worked longer, log
                  it as separate days.
                </p>
              ) : null}
              <Field label="Note">
                <UnderlineInput
                  type="text"
                  value={hourNote}
                  onChange={(e) => setHourNote(e.target.value)}
                  placeholder="What you worked on"
                />
              </Field>
              <GoldButton
                disabled={busy || previewHours <= 0 || previewHours > 48}
                onClick={() => void logHours()}
              >
                {busy ? "Saving…" : "Log hours"}
              </GoldButton>
            </div>

            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6f6a65]">
              Recent
            </h2>
            {entries.length === 0 ? (
              <p className="py-6 text-[14px] text-[#6f6a65]">No hours logged yet.</p>
            ) : (
              <ul className="divide-y divide-white/8 border-t border-white/8">
                {entries.map((e) => (
                  <li
                    key={e.id}
                    className="flex items-start justify-between gap-3 py-3.5"
                  >
                    <div>
                      <p className="text-[14px] font-semibold">{fmtEntryRange(e)}</p>
                      {e.note ? (
                        <p className="mt-0.5 text-[13px] text-[#9a9590]">{e.note}</p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void removeEntry(e.id)}
                      className="shrink-0 text-[12px] font-semibold text-[#6f6a65] hover:text-[#cf7f7b]"
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : tab === "outreach" ? (
          <div>
            <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold tracking-tight">Craft outreach message</h1>
                <p className="mt-1 max-w-lg text-[13px] text-[#9a9590]">
                  {outreachMode === "reply"
                    ? "Paste each new host reply. We keep what we already sent so the AI knows the full conversation."
                    : "Fill in what you saw once. We save it for follow-ups."}
                </p>
              </div>
              <button
                type="button"
                onClick={startNewOutreachHost}
                className="shrink-0 text-[13px] font-semibold text-[#c4a35a] hover:text-[#dcc084]"
              >
                New host
              </button>
            </div>

            <div className="mb-5 border border-white/8 bg-[#141414] px-4 py-3 text-[13px] leading-relaxed text-[#9a9590]">
              <p>
                Do not paste a phone, email, link, Instagram, or @handle. Airbnb
                blocks all of that, even when they say contact me.
              </p>
              <p className="mt-2">
                If a draft is blocked, tap{" "}
                <span className="text-[#f5f5f5]">Airbnb rejected this</span> and keep
                going until it sends.
              </p>
              <p className="mt-2">
                When the host replies, open{" "}
                <span className="text-[#f5f5f5]">Host replied</span>, pick the saved
                host, and paste their latest message (or the whole Airbnb thread).
                Copy your draft to save it into the conversation for the next turn.
              </p>
              <p className="mt-2">
                When they are in, tap{" "}
                <span className="text-[#f5f5f5]">Host is ready</span>. It always
                sends: Great to hear you&apos;re ready to move forward, {"{Name}"}.
                Then one short middle line. Then: We&apos;re listed as Mandel Realty
                Group in Toronto, we&apos;re easy to find online. Looking forward to
                working with you! No phone, email, or Instagram.
              </p>
            </div>

            <div className="mb-4 flex gap-1">
              {(
                [
                  ["new", "New message"],
                  ["reply", "Host replied"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setOutreachMode(mode);
                    setOutreachMessage("");
                    setOutreachError("");
                    setOutreachCopied(false);
                    if (mode === "reply" && activeSession) {
                      applyOutreachSession(activeSession);
                    }
                  }}
                  className={`rounded-full px-4 py-2 text-[13px] font-semibold transition ${
                    outreachMode === mode
                      ? "bg-[#c4a35a] text-[#0a0a0a]"
                      : "text-[#9a9590] hover:text-[#f5f5f5]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {outreachSessions.length > 0 ? (
              <div className="mb-4 flex flex-col gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#6f6a65]">
                  Saved hosts
                </span>
                <select
                  value={activeSessionId || ""}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (!id) {
                      setActiveSessionId(null);
                      return;
                    }
                    const session = outreachSessions.find((s) => s.id === id);
                    if (session) applyOutreachSession(session);
                  }}
                  className="w-full border border-white/12 bg-[#141414] px-3 py-2.5 text-[14px] text-[#f5f5f5] outline-none focus:border-[#c4a35a]"
                >
                  <option value="">Pick a saved host…</option>
                  {outreachSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {sessionSummary(s)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {outreachMode === "reply" && hasListingContext ? (
              <div className="mb-4 border border-white/8 bg-[#141414] px-4 py-3">
                <p className="text-[14px] font-semibold text-[#f5f5f5]">
                  {outreachHostName.trim() || "Host"}
                  {outreachNeighborhood.trim()
                    ? ` · ${outreachNeighborhood.trim()}`
                    : ""}
                  {outreachStarRating.trim() ? ` · ${outreachStarRating.trim()}★` : ""}
                </p>
                <p className="mt-1 text-[12px] text-[#9a9590]">
                  {activeSession
                    ? sessionDetail(activeSession)
                    : "Listing details saved from this browser"}
                </p>
                <button
                  type="button"
                  onClick={() => setOutreachEditContext((v) => !v)}
                  className="mt-2 text-[12px] font-semibold text-[#c4a35a] hover:text-[#dcc084]"
                >
                  {outreachEditContext ? "Hide listing details" : "Edit listing details"}
                </button>
              </div>
            ) : null}

            {outreachMode === "reply" && !hasListingContext ? (
              <p className="mb-4 border border-[#c4a35a]/20 bg-[#141414] px-4 py-3 text-[13px] text-[#9a9590]">
                Pick a saved host above, or switch to New message and generate a first
                message first.
              </p>
            ) : null}

            <div className="flex flex-col gap-5 border border-white/8 bg-[#141414] p-4">
              {outreachMode === "reply" ? (
                <>
                  {(outreachFirstMessage || outreachOurFollowUps.length > 0) && (
                    <div className="border border-white/8 bg-[#0f0f0f] px-3 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#6f6a65]">
                        Conversation so far (we send this to the AI)
                      </p>
                      {outreachFirstMessage ? (
                        <div className="mt-3">
                          <p className="text-[11px] font-semibold text-[#c4a35a]">
                            Our first message
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-[#9a9590]">
                            {outreachFirstMessage}
                          </p>
                        </div>
                      ) : null}
                      {outreachOurFollowUps.map((msg, i) => (
                        <div key={`${i}-${msg.slice(0, 24)}`} className="mt-3">
                          <p className="text-[11px] font-semibold text-[#c4a35a]">
                            Our follow-up {i + 1}
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-[#9a9590]">
                            {msg}
                          </p>
                        </div>
                      ))}
                      <p className="mt-3 text-[12px] leading-relaxed text-[#6f6a65]">
                        After you copy a draft, it is saved here for the next host
                        reply.
                      </p>
                    </div>
                  )}
                  <Field label="Paste their latest reply">
                    <textarea
                      value={outreachThread}
                      onChange={(e) => setOutreachThread(e.target.value)}
                      rows={5}
                      placeholder="Paste what the host just wrote — or the whole Airbnb thread if easier"
                      className="resize-none border-0 border-b border-white/16 bg-transparent px-0.5 py-2.5 text-base leading-relaxed text-[#f5f5f5] outline-none focus:border-[#c4a35a]"
                    />
                  </Field>
                  <Field label="What did they ask or mention? (optional)">
                    <UnderlineInput
                      type="text"
                      value={outreachReplyNote}
                      onChange={(e) => setOutreachReplyNote(e.target.value)}
                      placeholder="e.g. asked about fees, said they self-manage, wants more info on photos"
                    />
                  </Field>
                </>
              ) : null}

              {(outreachMode === "new" || outreachEditContext) && (
                <>
                  <Field label="Host first name">
                    <UnderlineInput
                      type="text"
                      value={outreachHostName}
                      onChange={(e) => setOutreachHostName(e.target.value)}
                      placeholder="e.g. Sarah"
                    />
                  </Field>

                  <Field label="Location / neighborhood">
                    <UnderlineInput
                      type="text"
                      value={outreachNeighborhood}
                      onChange={(e) => setOutreachNeighborhood(e.target.value)}
                      placeholder="e.g. Miami Beach, South Beach"
                    />
                  </Field>

                  <Field label="Star rating (if shown)">
                    <UnderlineInput
                      type="text"
                      value={outreachStarRating}
                      onChange={(e) => setOutreachStarRating(e.target.value)}
                      placeholder="e.g. 3.8"
                    />
                  </Field>

                  <div className="flex flex-col gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#6f6a65]">
                      Issues you noticed
                    </span>
                    <p className="text-[12px] text-[#6f6a65]">
                      Check all that apply. Skip listings where the host has many listings or an
                      active cohost (likely a manager).
                    </p>
                    <div className="mt-1 flex flex-col gap-3">
                      {OUTREACH_ISSUES.map((issue) => (
                        <label key={issue.id} className="flex cursor-pointer items-center gap-3">
                          <input
                            type="checkbox"
                            checked={outreachIssues.has(issue.id)}
                            onChange={() => toggleIssue(issue.id)}
                            className="h-4 w-4 accent-[#c4a35a]"
                          />
                          <span className="text-[14px] text-[#f5f5f5]">{issue.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <Field label="Listing URL (optional — your reference)">
                    <UnderlineInput
                      type="url"
                      value={outreachListingUrl}
                      onChange={(e) => setOutreachListingUrl(e.target.value)}
                      placeholder="https://www.airbnb.com/rooms/..."
                    />
                    {listingUrlWarning ? (
                      <div className="mt-2 space-y-2">
                        <p className="text-[13px] leading-relaxed text-[#c99a4b]">
                          {listingUrlWarning}
                        </p>
                        {listingUrlDupSessionId ? (
                          <button
                            type="button"
                            className="text-[13px] font-semibold text-[#c4a35a] hover:text-[#dcc084]"
                            onClick={() => {
                              const session = outreachSessions.find(
                                (s) => s.id === listingUrlDupSessionId,
                              );
                              if (session) applyOutreachSession(session);
                              setListingUrlWarning(null);
                              setListingUrlDupSessionId(null);
                            }}
                          >
                            Open saved host →
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </Field>

                  <Field label="Bad reviews to reference (optional)">
                    <textarea
                      value={outreachBadReviews}
                      onChange={(e) => setOutreachBadReviews(e.target.value)}
                      rows={4}
                      placeholder="Paste a few 4★ or under reviews (or key lines). Include dates when possible."
                      className="resize-y border-0 border-b border-white/16 bg-transparent px-0.5 py-2.5 text-base text-[#f5f5f5] outline-none focus:border-[#c4a35a]"
                    />
                    <p className="mt-2 text-[12px] leading-relaxed text-[#6f6a65]">
                      Paste 4★-or-under wording (cleaning, broken items, noise, etc.). Include the
                      review date when you can — anything older than 3 months is ignored automatically.
                    </p>
                    {(() => {
                      const filtered = filterRecentBadReviews(outreachBadReviews);
                      if (!filtered.droppedCount) return null;
                      return (
                        <p className="mt-2 text-[13px] leading-relaxed text-[#c99a4b]">
                          {filtered.droppedCount === 1
                            ? "1 pasted review looks over 3 months old and will be ignored."
                            : `${filtered.droppedCount} pasted reviews look over 3 months old and will be ignored.`}
                          {!filtered.kept
                            ? " None left are recent — the draft will use issues/notes only."
                            : null}
                        </p>
                      );
                    })()}
                  </Field>

                  <Field label="Anything else you noticed (optional)">
                    <textarea
                      value={outreachNotes}
                      onChange={(e) => setOutreachNotes(e.target.value)}
                      rows={2}
                      placeholder="e.g. skyline views, by Rogers Centre, furniture looks dated, same price every night"
                      className="resize-none border-0 border-b border-white/16 bg-transparent px-0.5 py-2.5 text-base text-[#f5f5f5] outline-none focus:border-[#c4a35a]"
                    />
                  </Field>
                </>
              )}

              {outreachError ? (
                <p className="text-sm text-[#cf7f7b]">{outreachError}</p>
              ) : null}

              <GoldButton
                disabled={
                  outreachBusy ||
                  (outreachMode === "reply"
                    ? !outreachThread.trim() || !hasListingContext
                    : outreachIssues.size === 0 &&
                      !outreachNotes.trim() &&
                      !outreachBadReviews.trim())
                }
                onClick={() => void draftOutreach()}
              >
                {outreachBusy
                  ? "Generating…"
                  : outreachMode === "reply"
                    ? "Generate follow-up"
                    : "Generate message"}
              </GoldButton>
              <button
                type="button"
                disabled={outreachBusy || !hasListingContext}
                onClick={() => void draftOutreach("close")}
                className="text-left text-[13px] font-semibold text-[#c4a35a] hover:text-[#dcc084] disabled:opacity-40"
              >
                Host is ready — draft the close
              </button>
            </div>

            {outreachMessage ? (
              <div className="mt-6 flex flex-col gap-3 border border-[#c4a35a]/20 bg-[#141414] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#c4a35a]">
                  {outreachMode === "reply" ? "Your follow-up" : "Your outreach message"}
                </p>
                <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[#f5f5f5]">
                  {outreachMessage}
                </p>
                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => void copyOutreach()}
                    className="text-[13px] font-semibold text-[#c4a35a] hover:text-[#dcc084]"
                  >
                    {outreachCopied ? "Copied!" : "Copy to clipboard"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void draftOutreach("rewrite")}
                    disabled={outreachBusy}
                    className="text-[13px] font-semibold text-[#e8a48a] hover:text-[#f5f5f5] disabled:opacity-40"
                  >
                    Airbnb rejected this — try another
                  </button>
                  <button
                    type="button"
                    onClick={() => void draftOutreach()}
                    disabled={outreachBusy}
                    className="text-[13px] font-semibold text-[#9a9590] hover:text-[#f5f5f5] disabled:opacity-40"
                  >
                    Regenerate
                  </button>
                  <button
                    type="button"
                    onClick={() => void draftOutreach("close")}
                    disabled={outreachBusy}
                    className="text-[13px] font-semibold text-[#c4a35a] hover:text-[#dcc084] disabled:opacity-40"
                  >
                    Host is ready
                  </button>
                  {outreachMode === "new" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOutreachMode("reply");
                        setOutreachMessage("");
                        setOutreachCopied(false);
                        setOutreachLearningNote("");
                      }}
                      className="text-[13px] font-semibold text-[#9a9590] hover:text-[#f5f5f5]"
                    >
                      Host replied →
                    </button>
                  ) : null}
                </div>
                {outreachLearningNote ? (
                  <p className="mt-2 text-[12px] text-[#4ea882]">{outreachLearningNote}</p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </main>

    </div>
  );
}
