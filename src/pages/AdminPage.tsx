import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, startTransition, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  LEAD_STATUSES,
  OFFER_PATH_LABEL,
  OFFER_PATHS,
  STATUS_JOURNEY,
  STATUS_LABEL,
  type LeadStatus,
  type OfferPath,
} from "../../shared/crmTypes";
import {
  isBookedThisWeek,
  NEEDS_YOU_LABEL,
  type NeedsYouReason,
} from "../../shared/crmInboxTypes";
import {
  writeStoredAdminMode,
  type AdminProductMode,
} from "./clients/mode";
import { emptyAdminRoute, useAdminRoute, type AdminRoute, type CrmTab } from "../lib/adminRoute";
import { ModeSwitcher, MrgMark } from "./clients/ui";
import { DraftCard, type PendingDraft } from "./crm/DraftCard";
import { LeadSaleBlock, type LeadOnboarding } from "./crm/LeadSale";
import { NewLeadForm } from "./crm/NewLeadForm";
import { askOnboardingToOpen } from "./onboarding/OnboardingApp";
import { setCurrentPlaybookStep, type PlaybookStep } from "../../shared/playbookTypes";
/* Eager light hubs — sidebar switches stay mounted and skip Suspense white flashes. */
import ClientsApp from "./clients/ClientsApp";

const EmployeeTasksApp = lazy(() => import("./tasks/EmployeeTasksApp"));

/** The light CRM hub (crm-hub/). The dark CRM below stays in place behind this flag until the hub has fully replaced it. */
const CRM_HUB = true;

type Lead = {
  id: string;
  created_at: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  earnings: string;
  listing_title: string;
  has_listing: "yes" | "no" | "unknown";
  call_start_iso: string | null;
  call_booking: string;
  property_stage: string | null;
  permit_status: string | null;
  str_allowed: string | null;
  launch_timeline: string | null;
  status: LeadStatus;
  notes: string;
  call_notes: string;
  whats_next: string;
  notes_updated_at: string | null;
  ai_paused: boolean;
  ai_force_on: boolean;
  ai_send_mode?: "draft" | "autopilot";
  playbook_steps?: PlaybookStep[];
  offer_path: OfferPath;
  sms_last_read_at?: string | null;
  last_sms?: {
    body: string;
    direction: "inbound" | "outbound";
    created_at: string;
    meta?: Record<string, unknown>;
  } | null;
  unread?: boolean;
  needs_you?: NeedsYouReason[];
  last_activity_at?: string;
  pending_draft?: PendingDraft | null;
  source?: string;
  plan?: string;
  booked_by?: string;
  closed_by?: string;
  contract_status?: "" | "signed" | "sent" | "not_sent";
  referred_by?: string;
  onboarding?: LeadOnboarding;
};

type KnowledgeDoc = {
  id: string;
  title: string;
  filename: string;
  active: boolean;
  status: "processing" | "ready" | "failed";
  error: string | null;
  chunk_count: number;
  created_at: string;
};

type Tab = CrmTab;

const STAGE_LABEL: Record<string, string> = {
  own_ready: "Owns property — ready",
  buying: "Buying / renovating",
  researching: "Just researching",
};

const PERMIT_LABEL: Record<string, string> = {
  have: "Has STR permit",
  applying: "Applying",
  unknown: "Doesn't know if needed",
  not_planning: "Not planning one",
};

const STR_ALLOWED_LABEL: Record<string, string> = {
  yes: "STR allowed",
  no: "STR not allowed",
  unsure: "STR unsure",
};

const easeOut = [0.22, 1, 0.36, 1] as const;

function previewSms(body: string, max = 72): string {
  const t = body.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

function telHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  const e164 =
    digits.length === 10
      ? `+1${digits}`
      : digits.length === 11 && digits.startsWith("1")
        ? `+${digits}`
        : phone.startsWith("+")
          ? `+${digits}`
          : null;
  return e164 ? `tel:${e164}` : null;
}

/** CRM sometimes stores literal "unknown" when Make omitted the number.
 *  Never treat company lines (public business or Twilio sender) as a client phone. */
function leadPhoneUsable(phone: string | null | undefined): boolean {
  const p = (phone || "").trim();
  if (!p || /^unknown$/i.test(p) || /^n\/?a$/i.test(p)) return false;
  const digits = p.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  // Public business line (marketing) — not a client
  if (digits === "6473817325") return false;
  // Twilio SMS/voice inventory number — not a client
  if (digits === "2896724026") return false;
  return Boolean(telHref(p));
}

function isTwilioSenderDigits(phone: string | null | undefined): boolean {
  const digits = (phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return digits === "2896724026";
}

function leadHadPreCallSms(
  messages: { direction: string; body: string; meta?: Record<string, unknown> }[],
): boolean {
  return messages.some(
    (m) =>
      m.direction === "outbound" &&
      (m.meta?.pre_call === true ||
        /calling you in a minute from this number/i.test(m.body)),
  );
}

function leadActivityTime(lead: Lead): string {
  const iso = lead.last_sms?.created_at || lead.last_activity_at || lead.created_at;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return "now";
  if (diff < 3_600_000) return `${Math.max(1, Math.floor(diff / 60_000))}m`;
  if (diff < 86_400_000) return `${Math.max(1, Math.floor(diff / 3_600_000))}h`;
  if (diff < 7 * 86_400_000) return `${Math.max(1, Math.floor(diff / 86_400_000))}d`;
  return d.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const a = parts[0]?.[0] || "";
  const b = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (a + b).toUpperCase() || "?";
}

function cityFromAddress(address: string): string {
  const parts = address
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 2] || parts[parts.length - 1] || "";
  return parts[0] || "";
}

function CrmMark({ size = 24 }: { size?: number }) {
  return <MrgMark size={size} />;
}

const filterSelectClass =
  "h-8 shrink-0 rounded-[9px] border border-white/10 bg-[#141414] px-2.5 text-[12.5px] font-medium text-[#cfcac4] outline-none hover:border-[#c4a35a]/40 focus:border-[#c4a35a]/40";

function MotionToggle({
  on,
  disabled,
  onToggle,
  label,
  size = "md",
}: {
  on: boolean;
  disabled?: boolean;
  onToggle: () => void;
  label: string;
  size?: "sm" | "md";
}) {
  const reduce = useReducedMotion();
  const trackW = size === "sm" ? 44 : 52;
  const trackH = size === "sm" ? 26 : 32;
  const knob = size === "sm" ? 20 : 26;
  const pad = 3;
  const travel = trackW - knob - pad * 2;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`relative shrink-0 rounded-full p-[3px] transition-opacity disabled:opacity-50 ${
        on ? "bg-[#c4a35a]/90" : "bg-white/10"
      }`}
      style={{ width: trackW, height: trackH }}
    >
      <motion.span
        layout
        className={`block rounded-full shadow-sm ${on ? "bg-[#14100a]" : "bg-[#5e5a56]"}`}
        style={{ width: knob, height: knob }}
        animate={{ x: on ? travel : 0 }}
        transition={
          reduce
            ? { duration: 0 }
            : { type: "spring", stiffness: 500, damping: 32 }
        }
      />
    </button>
  );
}

function useIsLg() {
  const [lg, setLg] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setLg(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return lg;
}

function listingShort(hasListing: Lead["has_listing"]): string {
  if (hasListing === "yes") return "Has listing";
  if (hasListing === "no") return "No Airbnb yet";
  return "Listing ?";
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

/**
 * The admin app behaves like an installed app on a phone: tapping a text box never zooms the page
 * (iOS zooms into any field under 16px and stays zoomed), double-tap doesn't zoom, and text keeps its
 * designed size. Pinch-to-zoom still works for accessibility. Restored when the admin app unmounts.
 */
function useAppViewport(): void {
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const before = meta?.getAttribute("content") ?? "";
    meta?.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover");
    const root = document.documentElement;
    root.classList.add("app-shell");
    return () => {
      if (meta && before) meta.setAttribute("content", before);
      root.classList.remove("app-shell");
    };
  }, []);
}

export function AdminPage() {
  useAppViewport();
  const isLg = useIsLg();
  const [route, setRoute] = useAdminRoute();
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [loginTab, setLoginTab] = useState<"partner" | "staff">("partner");
  // Who is signed in: a partner sees the whole app; an employee (OPS account) sees only their Tasks board.
  const [staffName, setStaffName] = useState<string | null | undefined>(undefined);
  const [currentPartner, setCurrentPartner] = useState<{
    id: string;
    name: string;
    email: string;
  } | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [productMode, setProductMode] = useState<AdminProductMode>(() => route.mode);

  const [tab, setTab] = useState<Tab>(() => (route.mode === "crm" ? route.crmTab : "contacts"));
  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadStats, setLeadStats] = useState({ total: 0, booked: 0, closed: 0 });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searchDebounced, setSearchDebounced] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    route.mode === "crm" ? route.leadId : null,
  );
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [filterPath, setFilterPath] = useState<OfferPath | "all">("all");
  const [filterStage, setFilterStage] = useState<LeadStatus | "all">("all");
  const [filterAi, setFilterAi] = useState<"all" | "live" | "paused">("all");
  const [filterBookedWeek, setFilterBookedWeek] = useState(false);
  const [inboxChip, setInboxChip] = useState<"all" | "review">("all");
  const [sortBy, setSortBy] = useState<"inbox" | "newest" | "oldest">("inbox");
  const [actionLeadId, setActionLeadId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [copyFlash, setCopyFlash] = useState<string | null>(null);
  const sheetTouchStartY = useRef<number | null>(null);
  const sheetDragYRef = useRef(0);
  const [sheetDragY, setSheetDragY] = useState(0);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const sheetHandleRef = useRef<HTMLDivElement | null>(null);

  const [notes, setNotes] = useState("");
  const [callNotes, setCallNotes] = useState("");
  const [whatsNext, setWhatsNext] = useState("");
  const [phoneDraft, setPhoneDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const [paste, setPaste] = useState("");
  const [pasteBusy, setPasteBusy] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [pasteResult, setPasteResult] = useState<string | null>(null);
  const [pastePreview, setPastePreview] = useState<{
    parsed: {
      name: string;
      email: string;
      phone: string;
      address: string;
      hasListing: "yes" | "no" | "unknown";
      propertyStage: string | null;
      strAllowed: string | null;
      earnings: string;
      listingTitle?: string;
      offerPath: OfferPath;
      rawAnswers?: Record<string, string>;
      warnings: string[];
    };
    decision: { status: LeadStatus; qualifiesForBookEmail: boolean; reason: string };
    duplicate: { id: string; name: string; status: string } | null;
  } | null>(null);

  const [followups, setFollowups] = useState<
    { id: string; step: number; status: string; body: string }[]
  >([]);
  const [smsMessages, setSmsMessages] = useState<
    {
      id: string;
      created_at: string;
      direction: "inbound" | "outbound";
      body: string;
      meta?: Record<string, unknown>;
    }[]
  >([]);
  const [smsDraft, setSmsDraft] = useState("");
  const [pendingDraft, setPendingDraft] = useState<PendingDraft | null>(null);
  const [smsSending, setSmsSending] = useState(false);
  const smsSendLock = useRef(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const mobileTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const desktopTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    for (const ref of [mobileTextareaRef, desktopTextareaRef]) {
      if (ref.current) {
        ref.current.style.height = "auto";
        ref.current.style.height = `${Math.min(Math.max(ref.current.scrollHeight, 42), 220)}px`;
      }
    }
  }, [smsDraft]);

  const [aiEnabled, setAiEnabled] = useState(true);
  const [aiEffective, setAiEffective] = useState(true);
  const [aiEnvKill, setAiEnvKill] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [notifySmsEnabled, setNotifySmsEnabled] = useState(false);
  const [notifyRecipients, setNotifyRecipients] = useState<
    { id: string; name: string; phone: string; welcome_sent_at: string | null }[]
  >([]);
  const [notifyDraftName, setNotifyDraftName] = useState("");
  const [notifyDraftPhone, setNotifyDraftPhone] = useState("");
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [notifyMsg, setNotifyMsg] = useState<string | null>(null);
  const [operatorCallbackPhone, setOperatorCallbackPhone] = useState("");
  const [operatorPhoneDraft, setOperatorPhoneDraft] = useState("");
  const [operatorBusy, setOperatorBusy] = useState(false);
  const [operatorMsg, setOperatorMsg] = useState<string | null>(null);
  const [unlockCodes, setUnlockCodes] = useState<
    {
      id: string;
      code: string;
      label: string;
      note: string;
      created_at: string;
      redeemed_at: string | null;
      redeemed_by_email: string;
    }[]
  >([]);
  const [unlockCodeDraft, setUnlockCodeDraft] = useState("");
  const [unlockLabelDraft, setUnlockLabelDraft] = useState("");
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockMsg, setUnlockMsg] = useState<string | null>(null);
  const [callBusy, setCallBusy] = useState(false);
  const [callMsg, setCallMsg] = useState<string | null>(null);
  const callLock = useRef(false);
  const [preCallSmsByLead, setPreCallSmsByLead] = useState<Record<string, true>>(
    {},
  );

  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadText, setUploadText] = useState("");
  const [editDocId, setEditDocId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editText, setEditText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearchDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadFollowups = useCallback(async (leadId: string) => {
    try {
      const res = await fetch(`/api/admin/leads?followups=${encodeURIComponent(leadId)}`, {
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as {
        followups?: typeof followups;
        messages?: typeof smsMessages;
        pending_draft?: PendingDraft | null;
        playbook_steps?: PlaybookStep[];
        ai_send_mode?: "draft" | "autopilot";
      };
      if (res.ok) {
        setFollowups(data.followups ?? []);
        setSmsMessages(data.messages ?? []);
        setPendingDraft(data.pending_draft ?? null);
        if (data.playbook_steps || data.ai_send_mode) {
          setLeads((prev) =>
            prev.map((l) =>
              l.id === leadId
                ? {
                    ...l,
                    playbook_steps: data.playbook_steps ?? l.playbook_steps,
                    ai_send_mode: data.ai_send_mode ?? l.ai_send_mode,
                  }
                : l,
            ),
          );
        }
      } else {
        setFollowups([]);
        setSmsMessages([]);
        setPendingDraft(null);
      }
    } catch {
      setFollowups([]);
      setSmsMessages([]);
      setPendingDraft(null);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/settings", { credentials: "include" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ai_responses_enabled?: boolean;
        effective_ai_enabled?: boolean;
        env_kill_switch?: boolean;
        lead_notify_sms_enabled?: boolean;
        lead_notify_recipients?: {
          id: string;
          name: string;
          phone: string;
          welcome_sent_at: string | null;
        }[];
        lead_notify_phone?: string;
        operator_callback_phone?: string;
        unlock_codes?: {
          id: string;
          code: string;
          label: string;
          note: string;
          created_at: string;
          redeemed_at: string | null;
          redeemed_by_email: string;
        }[];
      };
      setAiEnabled(Boolean(data.ai_responses_enabled));
      setAiEffective(Boolean(data.effective_ai_enabled));
      setAiEnvKill(Boolean(data.env_kill_switch));
      setNotifySmsEnabled(Boolean(data.lead_notify_sms_enabled));
      const opPhone = String(data.operator_callback_phone ?? "").trim();
      setOperatorCallbackPhone(opPhone);
      setOperatorPhoneDraft(opPhone);
      if (Array.isArray(data.unlock_codes)) setUnlockCodes(data.unlock_codes);
      if (Array.isArray(data.lead_notify_recipients) && data.lead_notify_recipients.length > 0) {
        setNotifyRecipients(data.lead_notify_recipients);
      } else if (data.lead_notify_phone?.trim()) {
        setNotifyRecipients(
          data.lead_notify_phone
            .split(/[,;\s]+/)
            .map((p) => p.trim())
            .filter(Boolean)
            .map((phone, i) => ({
              id: `legacy_${i}_${phone}`,
              name: "",
              phone,
              welcome_sent_at: null,
            })),
        );
      } else {
        setNotifyRecipients([]);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const loadDocs = useCallback(async () => {
    setDocsError(null);
    try {
      const res = await fetch("/api/admin/knowledge", { credentials: "include" });
      const data = (await res.json().catch(() => ({}))) as {
        docs?: KnowledgeDoc[];
        error?: string;
      };
      if (!res.ok) {
        setDocsError(data.error || "Could not load knowledge base.");
        return;
      }
      setDocs(data.docs ?? []);
    } catch {
      setDocsError("Could not load knowledge base.");
    }
  }, []);

  const loadLeads = useCallback(async (q = "") => {
    setLoadError(null);
    const qs = q ? `?q=${encodeURIComponent(q)}` : "";
    const res = await fetch(`/api/admin/leads${qs}`, { credentials: "include" });
    if (res.status === 401) {
      setAuthed(false);
      return;
    }
    const data = (await res.json().catch(() => ({}))) as { leads?: Lead[]; error?: string };
    if (!res.ok) {
      setLoadError(data.error || "Could not load contacts.");
      setAuthed(true);
      return;
    }
    setLeads(
      (data.leads ?? []).map((l) => ({
        ...l,
        notes: l.notes ?? "",
        call_notes: l.call_notes ?? "",
        whats_next: l.whats_next ?? "",
        ai_paused: Boolean(l.ai_paused),
        ai_force_on: Boolean(l.ai_force_on),
        ai_send_mode: l.ai_send_mode === "draft" ? "draft" : "autopilot",
        playbook_steps: Array.isArray(l.playbook_steps) ? l.playbook_steps : [],
        offer_path: (l.offer_path as OfferPath) || "unknown",
        unread: Boolean(l.unread),
        needs_you: Array.isArray(l.needs_you) ? l.needs_you : [],
        last_sms: l.last_sms ?? null,
        pending_draft: l.pending_draft ?? null,
        last_activity_at: l.last_activity_at,
        sms_last_read_at: l.sms_last_read_at ?? null,
      })),
    );
    setAuthed(true);
  }, []);

  const softRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadLeads(searchDebounced);
      if (selectedId) await loadFollowups(selectedId);
    } finally {
      setRefreshing(false);
    }
  }, [loadLeads, loadFollowups, searchDebounced, selectedId]);

  useEffect(() => {
    /* Mode apps set their own tab titles; only pin a CRM default for the legacy CRM chrome. */
    if (!CRM_HUB && route.mode === "crm") {
      document.title = "CRM | Mandel Realty Group";
    }
    const robots = document.querySelector('meta[name="robots"]');
    if (robots) robots.setAttribute("content", "noindex, nofollow");
    else {
      const meta = document.createElement("meta");
      meta.name = "robots";
      meta.content = "noindex, nofollow";
      document.head.appendChild(meta);
    }
    if (CRM_HUB || route.mode === "copilot" || route.mode === "onboarding" || route.mode === "reports" || route.mode === "design" || route.mode === "dashboard") {
      void fetch("/api/admin/session?op=check", { method: "POST", credentials: "include" })
        .then((res) => setAuthed(res.ok))
        .catch(() => setAuthed(false));
      return;
    }
    Promise.all([loadLeads(), loadSettings()]).catch(() => setAuthed(false));
    // route.mode is the URL on this first check. Later mode changes load their own data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadLeads, loadSettings]);

  useEffect(() => {
    if (!CRM_HUB && authed && productMode === "crm") loadLeads(searchDebounced).catch(() => undefined);
  }, [searchDebounced, authed, loadLeads, productMode]);

  useEffect(() => {
    if (!CRM_HUB && authed && productMode === "crm") loadSettings().catch(() => undefined);
  }, [authed, productMode, loadSettings]);

  useEffect(() => {
    if (searchDebounced) return;
    setLeadStats({
      total: leads.length,
      booked: leads.filter((l) => l.status === "booked").length,
      closed: leads.filter((l) => l.status === "won").length,
    });
  }, [leads, searchDebounced]);

  useEffect(() => {
    if (!CRM_HUB && authed && tab === "knowledge") loadDocs().catch(() => undefined);
  }, [authed, tab, loadDocs]);

  // Live poll contacts + open thread
  useEffect(() => {
    if (CRM_HUB || !authed || productMode !== "crm") return;
    const id = window.setInterval(() => {
      loadLeads(searchDebounced).catch(() => undefined);
      if (selectedId) loadFollowups(selectedId).catch(() => undefined);
    }, 12_000);
    return () => window.clearInterval(id);
  }, [authed, productMode, searchDebounced, selectedId, loadLeads, loadFollowups]);

  const filteredLeads = useMemo(() => {
    const list = leads.filter((l) => {
      if (filterPath !== "all" && l.offer_path !== filterPath) return false;
      if (filterStage !== "all" && l.status !== filterStage) return false;
      const aiLive =
        !l.ai_paused && (aiEffective || Boolean(l.ai_force_on));
      if (filterAi === "live" && !aiLive) return false;
      if (filterAi === "paused" && aiLive) return false;
      if (filterBookedWeek && !isBookedThisWeek(l)) return false;
      if (inboxChip === "review" && !l.pending_draft) return false;
      return true;
    });

    if (sortBy === "oldest") {
      return [...list].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      );
    }
    if (sortBy === "newest") {
      return [...list].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
    }
    // Default inbox: most recent message / activity always on top (like Airbnb / iMessage)
    return [...list].sort((a, b) => {
      const aTime = new Date(a.last_activity_at || a.last_sms?.created_at || a.created_at).getTime();
      const bTime = new Date(b.last_activity_at || b.last_sms?.created_at || b.created_at).getTime();
      return bTime - aTime;
    });
  }, [leads, filterPath, filterStage, filterAi, filterBookedWeek, inboxChip, aiEffective, sortBy]);

  const needsYouLeads = useMemo(
    () => filteredLeads.filter((l) => (l.needs_you?.length ?? 0) > 0),
    [filteredLeads],
  );
  const draftLeads = useMemo(
    () => leads.filter((l) => Boolean(l.pending_draft)),
    [leads],
  );
  const unreadCount = useMemo(
    () => leads.filter((l) => l.unread).length,
    [leads],
  );
  const inboxLeadCount = filteredLeads.length;
  const totalLeadCount = leadStats.total || leads.length;

  const actionLead = useMemo(
    () => leads.find((l) => l.id === actionLeadId) ?? null,
    [leads, actionLeadId],
  );

  const selected = useMemo(
    () => leads.find((l) => l.id === selectedId) ?? null,
    [leads, selectedId],
  );

  const selectedPreCallDone = Boolean(
    selected &&
      (preCallSmsByLead[selected.id] || leadHadPreCallSms(smsMessages)),
  );
  const actionLeadPreCallDone = Boolean(
    actionLead &&
      (preCallSmsByLead[actionLead.id] ||
        (actionLead.id === selectedId && leadHadPreCallSms(smsMessages))),
  );

  useEffect(() => {
    if (CRM_HUB) return;
    if (!selectedId) {
      setFollowups([]);
      setSmsMessages([]);
      return;
    }
    const lead = leads.find((l) => l.id === selectedId);
    if (!lead) return;
    setNotes(lead.notes || "");
    setCallNotes(lead.call_notes || "");
    setWhatsNext(lead.whats_next || "");
    setPhoneDraft(leadPhoneUsable(lead.phone) ? lead.phone : "");
    setSaveMsg(null);
    try {
      setSmsDraft(sessionStorage.getItem(`mrg_sms_${selectedId}`) || "");
    } catch {
      setSmsDraft("");
    }
    loadFollowups(selectedId).catch(() => {
      setFollowups([]);
      setSmsMessages([]);
    });
    fetch("/api/admin/leads", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ id: selectedId, markRead: true }),
    }).catch(() => undefined);
    setLeads((prev) =>
      prev.map((l) =>
        l.id === selectedId
          ? {
              ...l,
              unread: false,
              sms_last_read_at: new Date().toISOString(),
              needs_you: (l.needs_you ?? []).filter(
                (r) => r !== "unanswered_inbound" && r !== "review_ai",
              ),
            }
          : l,
      ),
    );
    // Only when opening a different lead
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: open once per id
  }, [selectedId, loadFollowups]);

  const smsLeadRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedId) return;
    if (smsLeadRef.current !== selectedId) {
      smsLeadRef.current = selectedId;
      return;
    }
    try {
      if (smsDraft) sessionStorage.setItem(`mrg_sms_${selectedId}`, smsDraft);
      else sessionStorage.removeItem(`mrg_sms_${selectedId}`);
    } catch {
      /* ignore */
    }
  }, [selectedId, smsDraft]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [smsMessages.length, selectedId]);

  // Stop mobile browser pull-to-refresh while in a contact / details sheet
  useEffect(() => {
    if (!selectedId) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.overscrollBehaviorY;
    const prevBody = body.style.overscrollBehaviorY;
    html.style.overscrollBehaviorY = "none";
    body.style.overscrollBehaviorY = "none";
    return () => {
      html.style.overscrollBehaviorY = prevHtml;
      body.style.overscrollBehaviorY = prevBody;
    };
  }, [selectedId]);

  useEffect(() => {
    if (!detailsOpen) {
      sheetDragYRef.current = 0;
      setSheetDragY(0);
      sheetTouchStartY.current = null;
      return;
    }
    const prevOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    let handle: HTMLDivElement | null = null;
    let remove: (() => void) | undefined;

    const frame = window.requestAnimationFrame(() => {
      handle = sheetHandleRef.current;
      if (!handle) return;

      const onStart = (e: globalThis.TouchEvent) => {
        sheetTouchStartY.current = e.touches[0]?.clientY ?? null;
      };
      const onMove = (e: globalThis.TouchEvent) => {
        const start = sheetTouchStartY.current;
        if (start == null) return;
        const y = e.touches[0]?.clientY ?? start;
        const dy = Math.max(0, y - start);
        if (dy > 6) {
          sheetDragYRef.current = dy;
          setSheetDragY(dy);
          e.preventDefault();
        }
      };
      const onEnd = () => {
        const dy = sheetDragYRef.current;
        sheetTouchStartY.current = null;
        sheetDragYRef.current = 0;
        setSheetDragY(0);
        if (dy > 90) setDetailsOpen(false);
      };

      handle.addEventListener("touchstart", onStart, { passive: true });
      handle.addEventListener("touchmove", onMove, { passive: false });
      handle.addEventListener("touchend", onEnd, { passive: true });
      handle.addEventListener("touchcancel", onEnd, { passive: true });
      remove = () => {
        handle?.removeEventListener("touchstart", onStart);
        handle?.removeEventListener("touchmove", onMove);
        handle?.removeEventListener("touchend", onEnd);
        handle?.removeEventListener("touchcancel", onEnd);
      };
    });

    return () => {
      document.body.style.overflow = prevOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.cancelAnimationFrame(frame);
      remove?.();
    };
  }, [detailsOpen]);

  useEffect(
    () => () => {
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
      document.body.style.overscrollBehaviorY = "";
      document.documentElement.style.overscrollBehaviorY = "";
    },
    [],
  );

  const closeDetailsSheet = () => {
    setDetailsOpen(false);
    sheetDragYRef.current = 0;
    setSheetDragY(0);
    sheetTouchStartY.current = null;
  };

  useEffect(() => {
    setProductMode(route.mode);
    if (route.mode !== "crm") return;
    setTab(route.crmTab);
    setSelectedId(route.leadId);
  }, [route.mode, route.crmTab, route.leadId]);

  const goCrmTab = (id: Tab) => {
    // Set tab immediately so Inbox↔Settings never paints a stale panel while the route updates
    setTab(id);
    if (id !== "contacts") setSelectedId(null);
    setRoute(
      {
        ...emptyAdminRoute("crm"),
        crmTab: id,
        leadId: id === "contacts" ? selectedId : null,
      },
      { push: true },
    );
  };
  const crmTab = tab;

  /* Mode switches (OPS ↔ CRM ↔ Onboarding ↔ Copilot): update productMode + route together
     inside startTransition so React keeps the previous shell painted until the next app is ready —
     never a blank white frame that needs a refresh. */
  const switchProduct = (mode: AdminProductMode, patch?: Partial<AdminRoute>) => {
    writeStoredAdminMode(mode);
    const next = { ...emptyAdminRoute(mode), ...patch, mode };
    startTransition(() => {
      setProductMode(mode);
      setRoute(next, { push: true });
    });
  };

  /* The CRM and Onboarding link both ways: a lead opens its unit, a sold lead starts onboarding, a unit opens its lead. */
  const openOnboardingUnit = (unitId: string) => {
    askOnboardingToOpen({ unit: unitId });
    switchProduct("onboarding");
  };
  const startOnboardingFromLead = (lead: { id: string; onboarding?: LeadOnboarding }) => {
    if (lead.onboarding) { openOnboardingUnit(lead.onboarding.unitId); return; }
    askOnboardingToOpen({ startLead: lead.id });
    switchProduct("onboarding");
  };
  const openLeadFromOnboarding = (leadId: string) => {
    switchProduct("crm", { crmTab: "contacts", leadId });
  };
  const newLeadFromOnboarding = () => {
    switchProduct("crm");
    setNewLeadOpen(true);
  };
  const onCrmNewLeadHandled = useCallback(() => setNewLeadOpen(false), []);

  const convertLeadToOpsClient = (lead: Pick<Lead, "id" | "name" | "email" | "phone">) => {
    try {
      sessionStorage.setItem(
        "mrg_prefill_client_lead",
        JSON.stringify({
          id: lead.id,
          name: lead.name,
          email: lead.email,
          phone: lead.phone,
        }),
      );
    } catch {
      /* quota */
    }
    writeStoredAdminMode("ops");
    setProductMode("ops");
    setRoute(
      {
        ...emptyAdminRoute("ops"),
        mode: "ops",
        opsTab: "clients",
        createClient: true,
      },
      { push: true },
    );
  };

  const openLead = (id: string) => {
    setDetailsOpen(false);
    setActionLeadId(null);
    setRoute(
      { ...emptyAdminRoute("crm"), crmTab: "contacts", leadId: id },
      { push: true },
    );
  };
  const closeLead = () => {
    setDetailsOpen(false);
    setRoute(
      { ...emptyAdminRoute("crm"), crmTab: "contacts", leadId: null },
      { push: true },
    );
  };

  const saveOperatorCallbackPhone = async () => {
    setOperatorBusy(true);
    setOperatorMsg(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ operator_callback_phone: operatorPhoneDraft.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        operator_callback_phone?: string;
      };
      if (!res.ok) throw new Error(data.error || "Could not save phone");
      const saved = String(data.operator_callback_phone ?? operatorPhoneDraft).trim();
      setOperatorCallbackPhone(saved);
      setOperatorPhoneDraft(saved);
      setOperatorMsg("Saved");
      window.setTimeout(() => setOperatorMsg(null), 1600);
    } catch (err) {
      setOperatorMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setOperatorBusy(false);
    }
  };

  const startCrmCall = async (leadId: string) => {
    if (callLock.current || callBusy) return;
    callLock.current = true;
    setCallBusy(true);
    setCallMsg(null);
    try {
      const res = await fetch("/api/admin/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id: leadId, startCall: true }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        ok?: boolean;
        preCallSmsSent?: boolean;
        preCallSmsSkipped?: boolean;
      };
      if (!res.ok) throw new Error(data.error || "Could not start call");
      if (data.preCallSmsSent || data.preCallSmsSkipped) {
        setPreCallSmsByLead((prev) => ({ ...prev, [leadId]: true }));
      }
      setCallMsg(
        data.preCallSmsSent
          ? "Texted the lead once — now ringing your phone. Answer to connect."
          : "Ringing your phone (no new text) — answer to connect the lead.",
      );
      window.setTimeout(() => setCallMsg(null), 6000);
      if (selectedId === leadId) {
        await loadFollowups(leadId).catch(() => undefined);
      }
      await loadLeads(searchDebounced).catch(() => undefined);
    } catch (err) {
      setCallMsg(err instanceof Error ? err.message : "Call failed");
    } finally {
      callLock.current = false;
      setCallBusy(false);
    }
  };

  const applyNotifySettings = (data: {
    lead_notify_sms_enabled?: boolean;
    lead_notify_recipients?: {
      id: string;
      name: string;
      phone: string;
      welcome_sent_at: string | null;
    }[];
  }) => {
    if (typeof data.lead_notify_sms_enabled === "boolean") {
      setNotifySmsEnabled(data.lead_notify_sms_enabled);
    }
    if (Array.isArray(data.lead_notify_recipients)) {
      setNotifyRecipients(data.lead_notify_recipients);
    }
  };

  const saveNotifySettings = async (patch: { lead_notify_sms_enabled?: boolean }) => {
    setNotifyBusy(true);
    setNotifyMsg(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        lead_notify_sms_enabled?: boolean;
        lead_notify_recipients?: {
          id: string;
          name: string;
          phone: string;
          welcome_sent_at: string | null;
        }[];
      };
      if (!res.ok) throw new Error(data.error || "Could not save notify settings");
      applyNotifySettings(data);
      setNotifyMsg("Saved");
      window.setTimeout(() => setNotifyMsg(null), 1600);
    } catch (err) {
      setNotifyMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setNotifyBusy(false);
    }
  };

  const saveNotifyPerson = async () => {
    setNotifyBusy(true);
    setNotifyMsg(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          action: "add_notify_recipient",
          name: notifyDraftName,
          phone: notifyDraftPhone,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        welcome_sent?: boolean;
        lead_notify_sms_enabled?: boolean;
        lead_notify_recipients?: {
          id: string;
          name: string;
          phone: string;
          welcome_sent_at: string | null;
        }[];
      };
      if (!res.ok) throw new Error(data.error || "Could not save person");
      applyNotifySettings(data);
      setNotifyDraftName("");
      setNotifyDraftPhone("");
      setNotifyMsg(
        data.welcome_sent
          ? "Saved — welcome text sent"
          : "Saved",
      );
      window.setTimeout(() => setNotifyMsg(null), 2800);
    } catch (err) {
      setNotifyMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setNotifyBusy(false);
    }
  };

  const removeNotifyPerson = async (id: string) => {
    setNotifyBusy(true);
    setNotifyMsg(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          action: "remove_notify_recipient",
          id,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        lead_notify_sms_enabled?: boolean;
        lead_notify_recipients?: {
          id: string;
          name: string;
          phone: string;
          welcome_sent_at: string | null;
        }[];
      };
      if (!res.ok) throw new Error(data.error || "Could not remove person");
      applyNotifySettings(data);
      setNotifyMsg("Removed");
      window.setTimeout(() => setNotifyMsg(null), 1600);
    } catch (err) {
      setNotifyMsg(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setNotifyBusy(false);
    }
  };

  const patchLeadById = async (id: string, body: Record<string, unknown>) => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, ...body }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        lead?: Lead;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Save failed");
      if (data.lead) {
        setLeads((prev) =>
          prev.map((l) => (l.id === data.lead!.id ? { ...l, ...data.lead } : l)),
        );
      }
      return data.lead;
    } finally {
      setSaving(false);
    }
  };

  const copyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopyFlash("Phone copied");
      window.setTimeout(() => setCopyFlash(null), 1600);
    } catch {
      setCopyFlash("Could not copy");
      window.setTimeout(() => setCopyFlash(null), 1600);
    }
  };

  const patchLead = async (body: Record<string, unknown>) => {
    if (!selected) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      const res = await fetch("/api/admin/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id: selected.id, ...body }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        lead?: Lead;
        error?: string;
        messages?: typeof smsMessages;
        followups?: typeof followups;
        pending_draft?: PendingDraft | null;
      };
      if (res.ok) {
        const lastMsg =
          data.messages && data.messages.length > 0
            ? data.messages[data.messages.length - 1]
            : null;
        if (lastMsg) {
          setLeads((prev) =>
            prev.map((l) =>
              l.id === selected.id
                ? {
                    ...l,
                    ...(data.lead || {}),
                    last_activity_at: lastMsg.created_at,
                    last_sms: {
                      body: lastMsg.body,
                      direction: lastMsg.direction,
                      created_at: lastMsg.created_at,
                      meta: lastMsg.meta,
                    },
                  }
                : l,
            ),
          );
        } else if (data.lead) {
          setLeads((prev) => prev.map((l) => (l.id === data.lead!.id ? { ...l, ...data.lead } : l)));
          if (typeof data.lead.phone === "string" && leadPhoneUsable(data.lead.phone)) {
            setPhoneDraft(data.lead.phone);
          }
        }
        if (data.messages) setSmsMessages(data.messages);
        if (data.followups) setFollowups(data.followups);
        if ("pending_draft" in data) setPendingDraft(data.pending_draft ?? null);
        setSaveMsg(
          body.aiNudge
            ? data.pending_draft
              ? "Follow-up drafted"
              : "Follow-up sent"
            : body.aiSendFirst
              ? data.pending_draft
                ? "AI first message drafted"
                : "AI first message sent"
              : "Saved",
        );
        setTimeout(() => setSaveMsg(null), 1500);
      } else {
        throw new Error(data.error || "Save failed");
      }
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const canFollowUpLastSms = Boolean(
    smsMessages.length &&
      smsMessages[smsMessages.length - 1]?.direction === "outbound" &&
      !pendingDraft,
  );

  const followUpOnLastSms = (stepId?: string) => {
    if (!selected) return;
    const steps = selected.playbook_steps ?? [];
    const playbookSteps =
      stepId && steps.some((s) => s.id === stepId && s.status !== "current")
        ? setCurrentPlaybookStep(steps, stepId)
        : undefined;
    void patchLead({
      aiNudge: true,
      ...(playbookSteps ? { playbookSteps } : {}),
    });
  };

  const deleteSelectedLead = async () => {
    if (!selected) return;
    if (!window.confirm(`Delete ${selected.name || "this lead"}? This cannot be undone.`)) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/leads", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id: selected.id }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Delete failed");
      setLeads((prev) => prev.filter((l) => l.id !== selected.id));
      setSelectedId(null);
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setSaving(false);
    }
  };

  const sendSmsReply = async () => {
    if (!selected || smsSendLock.current) return;
    const text = smsDraft.trim();
    if (!text) return;
    if (!leadPhoneUsable(selected.phone)) {
      setSaveMsg("Add a valid phone number for this lead first.");
      setDetailsOpen(true);
      return;
    }
    smsSendLock.current = true;
    setSmsSending(true);
    try {
      const res = await fetch("/api/admin/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id: selected.id, smsReply: text }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        lead?: Lead;
        messages?: typeof smsMessages;
        followups?: typeof followups;
      };
      if (!res.ok) throw new Error(data.error || "SMS failed");
      setSmsDraft("");
      const nowIso = new Date().toISOString();
      const lastMsg =
        data.messages && data.messages.length > 0
          ? data.messages[data.messages.length - 1]
          : null;
      setLeads((prev) =>
        prev.map((l) =>
          l.id === selected.id
            ? {
                ...l,
                ...(data.lead || {}),
                ai_paused: true,
                unread: false,
                last_activity_at: lastMsg?.created_at || nowIso,
                last_sms: {
                  body: text,
                  direction: "outbound" as const,
                  created_at: lastMsg?.created_at || nowIso,
                  meta: { human: true },
                },
              }
            : l,
        ),
      );
      if (data.messages) setSmsMessages(data.messages);
      if (data.followups) setFollowups(data.followups);
      setSaveMsg("Sent — AI paused for this lead");
      setTimeout(() => setSaveMsg(null), 2000);
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : "SMS failed");
    } finally {
      setSmsSending(false);
      smsSendLock.current = false;
    }
  };

  useEffect(() => {
    fetch("/api/admin/session?op=whoami", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}" })
      .then((res) => res.json())
      .then((data: {
        admin?: boolean;
        partner?: { id: string; name: string; email: string } | null;
        staff?: { name: string } | null;
      }) => {
        setStaffName(!data.admin && data.staff ? data.staff.name : null);
        setCurrentPartner(
          data.admin && data.partner && typeof data.partner === "object"
            ? {
                id: String(data.partner.id || ""),
                name: String(data.partner.name || ""),
                email: String(data.partner.email || ""),
              }
            : null,
        );
      })
      .catch(() => {
        setStaffName(null);
        setCurrentPartner(null);
      });
  }, []);

  const login = async (e: FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      const payload =
        loginTab === "staff"
          ? { email: email.trim(), password, staff: true }
          : { email: email.trim(), password };
      const res = await fetch("/api/admin/session?op=login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Login failed");
      }
      const signedIn = (await res.json().catch(() => ({}))) as {
        staff?: { name: string };
        partner?: { id: string; name: string; email: string } | null;
      };
      setPassword("");
      if (signedIn.staff) {
        setStaffName(signedIn.staff.name);
        setCurrentPartner(null);
        return;
      }
      setStaffName(null);
      setCurrentPartner(
        signedIn.partner && typeof signedIn.partner === "object"
          ? {
              id: String(signedIn.partner.id || ""),
              name: String(signedIn.partner.name || ""),
              email: String(signedIn.partner.email || ""),
            }
          : null,
      );
      /* Partners land on Dashboard after login. */
      writeStoredAdminMode("dashboard");
      switchProduct("dashboard");
      if (
        CRM_HUB ||
        route.mode === "copilot" ||
        route.mode === "onboarding" ||
        route.mode === "reports" ||
        route.mode === "design" ||
        route.mode === "dashboard"
      ) {
        setAuthed(true);
        return;
      }
      await loadLeads();
      await loadSettings();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed");
      setAuthed(false);
    } finally {
      setLoggingIn(false);
    }
  };

  const logout = async () => {
    await fetch("/api/admin/session?op=logout", { method: "POST", credentials: "include" });
    setAuthed(false);
    setCurrentPartner(null);
    setLeads([]);
    setSelectedId(null);
  };

  const previewPaste = async () => {
    setPasteBusy(true);
    setPasteError(null);
    setPasteResult(null);
    try {
      const res = await fetch("/api/admin/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ paste, parseOnly: true }),
      });
      const data = (await res.json().catch(() => ({}))) as typeof pastePreview & { error?: string };
      if (!res.ok) throw new Error(data?.error || "Preview failed");
      setPastePreview(data as NonNullable<typeof pastePreview>);
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : "Preview failed");
    } finally {
      setPasteBusy(false);
    }
  };

  const importPaste = async () => {
    setPasteBusy(true);
    setPasteError(null);
    setPasteResult(null);
    try {
      const res = await fetch("/api/admin/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ paste }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        leadId?: string;
        decision?: { qualifiesForBookEmail: boolean; status: LeadStatus };
        parsed?: { name: string };
        smsSentNow?: number;
        aiSkipped?: string;
      };
      if (!res.ok) throw new Error(data.error || "Import failed");
      const smsNote =
        (data.smsSentNow ?? 0) > 0
          ? data.aiSkipped
            ? ` Safe intro SMS sent (AI issue logged on lead: ${data.aiSkipped}).`
            : " AI first SMS sent."
          : data.decision?.qualifiesForBookEmail
            ? ` No customer SMS (${data.aiSkipped || "AI off or Twilio missing"}).`
            : " No SMS.";
      setPasteResult(`Saved ${data.parsed?.name || "lead"} as ${data.decision?.status}.${smsNote}`);
      setPaste("");
      setPastePreview(null);
      await loadLeads(searchDebounced);
      if (data.leadId) openLead(data.leadId);
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setPasteBusy(false);
    }
  };

  const toggleGlobalAi = async () => {
    setAiBusy(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ai_responses_enabled: !aiEnabled }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ai_responses_enabled?: boolean;
        effective_ai_enabled?: boolean;
        env_kill_switch?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Could not update AI setting");
      setAiEnabled(Boolean(data.ai_responses_enabled));
      setAiEffective(Boolean(data.effective_ai_enabled));
      setAiEnvKill(Boolean(data.env_kill_switch));
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : "AI toggle failed");
    } finally {
      setAiBusy(false);
    }
  };

  const createUnlockCode = async () => {
    setUnlockBusy(true);
    setUnlockMsg(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          action: "create_unlock_code",
          code: unlockCodeDraft.trim(),
          label: unlockLabelDraft.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        unlock_codes?: typeof unlockCodes;
        code?: { code: string };
      };
      if (!res.ok) throw new Error(data.error || "Could not create code");
      if (Array.isArray(data.unlock_codes)) setUnlockCodes(data.unlock_codes);
      setUnlockMsg(`Created ${data.code?.code || unlockCodeDraft.trim().toUpperCase()} — one-time use.`);
      setUnlockCodeDraft("");
      setUnlockLabelDraft("");
    } catch (err) {
      setUnlockMsg(err instanceof Error ? err.message : "Could not create code");
    } finally {
      setUnlockBusy(false);
    }
  };

  const uploadKnowledge = async (file: File | null) => {
    if (!file) return;
    setUploadBusy(true);
    setDocsError(null);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await fetch("/api/admin/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          filename: file.name,
          title: uploadTitle.trim() || file.name,
          mime: file.type || "application/octet-stream",
          contentBase64,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; doc?: KnowledgeDoc };
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setUploadTitle("");
      setUploadText("");
      await loadDocs();
    } catch (err) {
      setDocsError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadBusy(false);
    }
  };

  const uploadKnowledgePaste = async () => {
    const text = uploadText.trim();
    if (!text) return;
    setUploadBusy(true);
    setDocsError(null);
    try {
      const res = await fetch("/api/admin/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: uploadTitle.trim(),
          text,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; doc?: KnowledgeDoc };
      if (!res.ok) throw new Error(data.error || "Could not save text");
      setUploadTitle("");
      setUploadText("");
      await loadDocs();
    } catch (err) {
      setDocsError(err instanceof Error ? err.message : "Could not save text");
    } finally {
      setUploadBusy(false);
    }
  };

  const openKnowledgeEditor = async (id: string) => {
    setEditDocId(id);
    setEditTitle("");
    setEditText("");
    setEditError(null);
    setEditBusy(true);
    try {
      const res = await fetch(`/api/admin/knowledge?id=${encodeURIComponent(id)}`, {
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        doc?: KnowledgeDoc;
        text?: string;
      };
      if (!res.ok) throw new Error(data.error || "Could not open document");
      setEditTitle(data.doc?.title ?? "");
      setEditText(data.text ?? "");
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not open document");
    } finally {
      setEditBusy(false);
    }
  };

  const closeKnowledgeEditor = () => {
    if (editBusy) return;
    setEditDocId(null);
    setEditTitle("");
    setEditText("");
    setEditError(null);
  };

  const saveKnowledgeEditor = async () => {
    if (!editDocId || !editText.trim()) return;
    setEditBusy(true);
    setEditError(null);
    try {
      const res = await fetch("/api/admin/knowledge", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: editDocId,
          action: "save_content",
          title: editTitle,
          text: editText,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not save document");
      setEditDocId(null);
      setEditTitle("");
      setEditText("");
      await loadDocs();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not save document");
    } finally {
      setEditBusy(false);
    }
  };

  if (staffName === undefined) {
    return <div className="flex min-h-dvh items-center justify-center bg-[#0a0a0a] text-[#9a9590]">Loading…</div>;
  }

  if (staffName) {
    return (
      <Suspense fallback={<div className="flex min-h-dvh items-center justify-center bg-[#0a0a0a] text-[#9a9590]">Loading tasks…</div>}>
        <EmployeeTasksApp
          name={staffName}
          onSignOut={() => {
            void fetch("/api/admin/session?op=logout", { method: "POST", credentials: "include" }).finally(() => {
              setStaffName(null);
              setAuthed(false);
            });
          }}
        />
      </Suspense>
    );
  }

  if (authed === null) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-mrg-bg text-mrg-muted">
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4 }}
        >
          Loading…
        </motion.p>
      </div>
    );
  }

  if (!authed) {
    const tabBtn = (id: "partner" | "staff", label: string) => (
      <button
        type="button"
        onClick={() => {
          setLoginTab(id);
          setLoginError(null);
        }}
        className={`flex-1 rounded-[10px] px-3 py-2 text-[13px] font-semibold transition ${
          loginTab === id
            ? "bg-[#c4a35a] text-[#14100a]"
            : "bg-transparent text-[#9a9590] hover:text-[#f5f5f5]"
        }`}
      >
        {label}
      </button>
    );
    return (
      <div className="crm-shell flex min-h-dvh items-center justify-center bg-[#0a0a0a] px-6">
        <motion.form
          onSubmit={login}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: easeOut }}
          className="flex w-full max-w-[380px] flex-col items-center gap-6"
        >
          <div className="flex flex-col items-center gap-3">
            <CrmMark size={56} />
            <div className="flex flex-col gap-2 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#c4a35a]">
                Mandel Realty Group
              </p>
              <h1 className="text-[27px] font-semibold leading-tight text-[#f5f5f5]">Admin</h1>
            </div>
          </div>
          <div className="flex w-full rounded-[12px] border border-white/10 bg-[#141414] p-1">
            {tabBtn("partner", "Partner login")}
            {tabBtn("staff", "Team member")}
          </div>
          <div className="flex w-full flex-col gap-3">
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={loginTab === "partner" ? "Partner email" : "Team email"}
              className="h-[50px] w-full rounded-[14px] border border-white/10 bg-[#1a1a1a] px-4 text-base text-[#f5f5f5] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
            />
            <input
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="h-[50px] w-full rounded-[14px] border border-white/10 bg-[#1a1a1a] px-4 text-base tracking-[0.14em] text-[#f5f5f5] outline-none placeholder:tracking-normal placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
            />
            {loginError && <p className="text-sm text-[#cf7f7b]">{loginError}</p>}
            <button
              type="submit"
              disabled={loggingIn || !password || !email.trim()}
              className="h-[50px] w-full rounded-[14px] bg-[#c4a35a] text-[15px] font-bold text-[#14100a] hover:bg-[#dcc084] disabled:opacity-60"
            >
              {loggingIn ? "Signing in…" : "Sign in"}
            </button>
          </div>
          <p className="text-[12.5px] text-[#5e5a56]">
            {loginTab === "partner"
              ? "Shane & Ryan · full admin access"
              : "Team members · tasks board only"}
          </p>
        </motion.form>
      </div>
    );
  }

  /* One persistent shell for OPS / CRM / Onboarding / Copilot — sidebar never remounts. */
  if (
    CRM_HUB ||
    productMode === "ops" ||
    productMode === "crm" ||
    productMode === "onboarding" ||
    productMode === "reports" ||
    productMode === "design" ||
    productMode === "copilot" ||
    productMode === "dashboard"
  ) {
    return (
      <ClientsApp
        route={route}
        setRoute={setRoute}
        onModeChange={switchProduct}
        onLogout={logout}
        dashboardHub={{
          currentPartner,
          onOpenOnboardingUnit: openOnboardingUnit,
          onStartOnboarding: (leadId) => {
            const lead = leads.find((l) => l.id === leadId);
            startOnboardingFromLead(lead ?? { id: leadId });
          },
          onOpenCrmLead: openLeadFromOnboarding,
          onUnauthorized: () => setAuthed(false),
        }}
        crmHub={{
          openNewLead: newLeadOpen,
          onNewLeadHandled: onCrmNewLeadHandled,
          onOpenOnboardingUnit: openOnboardingUnit,
          onStartOnboarding: (leadId) => {
            const lead = leads.find((l) => l.id === leadId);
            startOnboardingFromLead(lead ?? { id: leadId });
          },
          onConvertLeadToOpsClient: convertLeadToOpsClient,
          onUnauthorized: () => setAuthed(false),
          onLoggedOut: () => {
            setAuthed(false);
            setLeads([]);
            setSelectedId(null);
          },
        }}
        onboardingHub={{
          onOpenLead: openLeadFromOnboarding,
          onNewLead: newLeadFromOnboarding,
        }}
      />
    );
  }

  /* -------- Contact detail (Claude Design inbox) — mobile full-screen -------- */
  if (selected && !isLg) {
    const firstName =
      (selected.name || "there").trim().split(/\s+/)[0] || "there";
    const aiLiveHere =
      !selected.ai_paused && (aiEffective || Boolean(selected.ai_force_on));
    const aiPausedHere =
      selected.ai_paused && (aiEffective || Boolean(selected.ai_force_on));
    const headerMeta = [
      OFFER_PATH_LABEL[selected.offer_path],
      STATUS_LABEL[selected.status],
      selected.address || null,
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <motion.div
        key="contact-detail"
        initial={{ opacity: 0, x: 28 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 28 }}
        transition={{ duration: 0.28, ease: easeOut }}
        className="crm-shell relative flex h-dvh flex-col overflow-hidden overscroll-none bg-[#0c0c0c] text-[#f5f5f5]"
        style={{ overscrollBehaviorY: "none", touchAction: "pan-y" }}
      >
        {/* Compact header */}
        <header className="shrink-0 border-b border-white/8 bg-[#0c0c0c] px-4 pt-[max(0.65rem,env(safe-area-inset-top))]">
          <div className="mx-auto flex h-[52px] max-w-3xl items-center gap-2.5 sm:h-[60px]">
            <button
              type="button"
              onClick={closeLead}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[17px] text-[#9a9590] hover:bg-white/[0.06] hover:text-[#f5f5f5]"
              aria-label="Back"
            >
              ‹
            </button>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[rgba(196,163,90,0.4)] text-[11px] font-bold text-[#c4a35a]">
              {initials(selected.name || "Contact")}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[14.5px] font-semibold leading-tight sm:text-[15px]">
                {selected.name || "Contact"}
              </h1>
              <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    aiLiveHere
                      ? "bg-[#4ea882]"
                      : aiPausedHere
                        ? "bg-[#c99a4b]"
                        : "bg-[#6f6a65]"
                  }`}
                />
                <p className="crm-mono truncate text-[10px] text-[#9a9590]">
                  {aiLiveHere
                    ? selected.ai_send_mode === "draft"
                      ? "AI live · draft mode"
                      : "AI live"
                    : aiPausedHere
                      ? "AI paused"
                      : aiEnvKill
                        ? "CRM AI off"
                        : "AI off"}
                  {pendingDraft ? " · 1 draft" : ""}
                </p>
              </div>
            </div>
            <p className="crm-mono hidden shrink-0 text-[11px] text-[#6f6a65] sm:block">
              {leadPhoneUsable(selected.phone) ? selected.phone : headerMeta}
            </p>
            <button
              type="button"
              onClick={() => setDetailsOpen(true)}
              className="crm-mono shrink-0 text-[11px] text-[#c4a35a] hover:text-[#dcc084]"
            >
              Details
            </button>
          </div>
        </header>

        {/* Thread — only this scrolls */}
        <div className="crm-scroll-pane mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-2.5 overflow-y-auto bg-[#0e0e0e] px-4 pb-2 pt-4">
          {smsMessages.length === 0 && (
            <p className="py-10 text-center text-sm text-[#5e5a56]">No messages yet.</p>
          )}
          <AnimatePresence initial={false}>
            {smsMessages.map((m) => {
              const outbound = m.direction === "outbound";
              const by =
                outbound && m.meta?.ai_generated
                  ? "AI"
                  : outbound && m.meta?.nurture
                    ? "Nurture"
                    : outbound && m.meta?.human
                      ? "You"
                      : outbound
                        ? "You"
                        : null;
              const time = new Date(m.created_at).toLocaleTimeString("en-CA", {
                hour: "numeric",
                minute: "2-digit",
              });
              return (
                <motion.div
                  key={m.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, ease: easeOut }}
                  className={`flex max-w-[76%] flex-col gap-1.5 sm:max-w-[66%] ${
                    outbound ? "ml-auto items-end" : "mr-auto items-start"
                  }`}
                >
                  <div
                    className={`px-[14px] py-[11px] text-[14px] leading-[1.5] sm:px-[15px] sm:py-3 ${
                      outbound
                        ? "rounded-[14px_14px_4px_14px] bg-[#242424] text-[#f5f5f5]"
                        : "rounded-[14px_14px_14px_4px] bg-[#1c1c1c] text-[#e6e2dd]"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.body}</p>
                  </div>
                  <p className="crm-mono flex items-center gap-1.5 px-1 text-[9.5px] text-[#6f6a65]">
                    {outbound && m.meta?.ai_generated ? (
                      <span className="h-[5px] w-[5px] rounded-full bg-[#4ea882]" />
                    ) : null}
                    <span>
                      {outbound && m.meta?.ai_generated
                        ? `Sent by AI · ${time} · delivered`
                        : outbound
                          ? `${by || "You"} · ${time}`
                          : `${firstName} · ${time}`}
                    </span>
                  </p>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {pendingDraft ? (
            <DraftCard
              draft={pendingDraft}
              busy={saving}
              stepIndex={
                (selected.playbook_steps ?? []).findIndex((s) => s.status === "current") + 1 ||
                undefined
              }
              onApprove={(body) =>
                void patchLead({
                  draftAction: "approve",
                  draftId: pendingDraft.id,
                  draftBody: body,
                })
              }
              onDiscard={() =>
                void patchLead({
                  draftAction: "discard",
                  draftId: pendingDraft.id,
                })
              }
              onSave={(body) =>
                void patchLead({
                  draftAction: "save",
                  draftId: pendingDraft.id,
                  draftBody: body,
                })
              }
            />
          ) : null}
          <div ref={threadEndRef} className="h-1" />
        </div>

        {/* Composer */}
        <div className="shrink-0 border-t border-white/8 bg-[#0c0c0c] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          <div className="mx-auto max-w-3xl">
            {canFollowUpLastSms ? (
              <div className="mb-2.5 flex items-center justify-between gap-3">
                <p className="text-[12px] leading-snug text-[#9a9590]">
                  They haven’t replied to the last message.
                </p>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => followUpOnLastSms()}
                  className="h-8 shrink-0 rounded-[9px] bg-[#c4a35a] px-3 text-[12.5px] font-semibold text-[#0a0a0a] disabled:opacity-40 hover:bg-[#dcc084]"
                >
                  Follow up
                </button>
              </div>
            ) : null}
            <div className="flex items-end gap-3">
            <textarea
              ref={mobileTextareaRef}
              rows={1}
              value={smsDraft}
              onChange={(e) => setSmsDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendSmsReply().catch(() => undefined);
                }
              }}
              placeholder={`Write to ${firstName} yourself…`}
              className="min-h-[42px] max-h-[220px] min-w-0 flex-1 resize-none overflow-y-auto rounded-[20px] border border-white/10 bg-[#141414] px-4 py-2.5 text-[13.5px] leading-relaxed text-[#f5f5f5] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
            />
            <button
              type="button"
              disabled={smsSending || !smsDraft.trim()}
              onClick={() => sendSmsReply().catch(() => undefined)}
              className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full bg-[#c4a35a] text-[15px] font-bold text-[#0a0a0a] hover:bg-[#dcc084] disabled:opacity-40"
              aria-label="Send"
            >
              ↑
            </button>
            </div>
          </div>
        </div>

        {/* Details bottom sheet */}
        <AnimatePresence>
          {detailsOpen && (
            <>
              <motion.button
                type="button"
                aria-label="Close details"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="absolute inset-0 z-40 bg-black/60"
                onClick={closeDetailsSheet}
              />
              <motion.div
                ref={sheetRef}
                initial={{ y: "100%" }}
                animate={{ y: sheetDragY }}
                exit={{ y: "100%" }}
                transition={
                  sheetDragY > 0
                    ? { duration: 0 }
                    : { duration: 0.35, ease: easeOut }
                }
                className="absolute inset-x-0 bottom-0 z-50 flex max-h-[86%] flex-col overflow-hidden rounded-t-[26px] border-t border-white/10 bg-[#151515] overscroll-none"
                style={{ overscrollBehaviorY: "none", touchAction: "pan-y" }}
              >
                <div
                  ref={sheetHandleRef}
                  className="shrink-0 cursor-grab active:cursor-grabbing touch-none px-[18px] pb-1 pt-2.5"
                  style={{ touchAction: "none" }}
                >
                  <div className="mx-auto mb-3 h-1 w-[38px] rounded-full bg-white/18" />
                  <div className="mb-2 flex items-baseline justify-between">
                    <h2 className="text-[17px] font-semibold">{selected.name || "Details"}</h2>
                    <button
                      type="button"
                      onClick={closeDetailsSheet}
                      className="text-[13px] font-medium text-[#9a9590]"
                    >
                      Done
                    </button>
                  </div>
                  <p className="crm-mono text-[11px] text-[#6f6a65]">
                    {[cityFromAddress(selected.address), OFFER_PATH_LABEL[selected.offer_path]]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <span className="rounded-md border border-[rgba(196,163,90,0.45)] px-2.5 py-1 text-[11px] font-bold text-[#c4a35a]">
                      {STATUS_LABEL[selected.status]}
                    </span>
                    {aiLiveHere ? (
                      <span className="rounded-md border border-[rgba(78,168,130,0.45)] px-2.5 py-1 text-[11px] font-bold text-[#4ea882]">
                        AI live
                      </span>
                    ) : null}
                    {pendingDraft ? (
                      <span className="rounded-md border border-[rgba(201,154,75,0.45)] px-2.5 py-1 text-[11px] font-bold text-[#c99a4b]">
                        1 draft waiting
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="crm-scroll-pane min-h-0 flex-1 overflow-y-auto overscroll-contain px-[18px] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                <div className="mb-3.5 flex items-center justify-between gap-3 rounded-[14px] border border-white/8 bg-[#1a1a1a] px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#7d7873]">
                      AI responses
                    </p>
                    <p className="mt-1 truncate text-sm font-semibold text-[#f0eeea]">
                      {aiLiveHere
                        ? aiEffective
                          ? "Live on this chat"
                          : "Live on this lead only"
                        : aiPausedHere
                          ? "Paused on this chat"
                          : "Off"}
                    </p>
                  </div>
                  <MotionToggle
                    on={aiLiveHere}
                    disabled={saving || aiBusy || aiEnvKill}
                    size="sm"
                    label={
                      aiLiveHere
                        ? "Pause AI on this chat"
                        : aiPausedHere
                          ? "Resume AI on this chat"
                          : "Enable AI for this lead only"
                    }
                    onToggle={() => {
                      if (aiLiveHere) {
                        patchLead({ aiPaused: true }).catch(() => undefined);
                        return;
                      }
                      if (aiPausedHere) {
                        patchLead({ aiPaused: false }).catch(() => undefined);
                        return;
                      }
                      patchLead({ aiForceOn: true }).catch(() => undefined);
                    }}
                  />
                </div>

                <div className="mb-3.5 grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-white/8 bg-white/8">
                  {(
                    [
                      ["Airbnb", listingShort(selected.has_listing)],
                      [
                        "Process",
                        selected.property_stage
                          ? STAGE_LABEL[selected.property_stage] ||
                            selected.property_stage
                          : "—",
                      ],
                      [
                        "STR",
                        selected.str_allowed
                          ? STR_ALLOWED_LABEL[selected.str_allowed] ||
                            selected.str_allowed
                          : "—",
                      ],
                      [
                        "Permit",
                        selected.permit_status
                          ? PERMIT_LABEL[selected.permit_status] ||
                            selected.permit_status
                          : "—",
                      ],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label} className="bg-[#1a1a1a] px-3.5 py-3">
                      <p className="mb-1.5 text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#7d7873]">
                        {label}
                      </p>
                      <p className="text-sm font-semibold leading-snug text-[#f0eeea]">
                        {value}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mb-5 flex flex-col gap-2 rounded-[14px] border border-white/8 bg-[#1a1a1a] px-3.5 py-3.5">
                  <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#7d7873]">
                    Phone
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="tel"
                      value={phoneDraft}
                      onChange={(e) => setPhoneDraft(e.target.value)}
                      placeholder="+1…"
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#121212] px-3 py-2 text-sm text-[#e6e2dc] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/40"
                    />
                    <button
                      type="button"
                      disabled={
                        saving ||
                        phoneDraft.trim() ===
                          (leadPhoneUsable(selected.phone) ? selected.phone : "")
                      }
                      onClick={() => void patchLead({ phone: phoneDraft.trim() })}
                      className="h-9 shrink-0 rounded-lg border border-white/12 bg-white/5 px-3 text-[13px] font-semibold text-[#e6e2dc] hover:bg-white/10 disabled:opacity-40"
                    >
                      Save
                    </button>
                  </div>
                  {!leadPhoneUsable(selected.phone) && (
                    <p className="text-[12px] text-[#d9ac63]">
                      Missing number — paste from Meta, then Save to text this lead.
                    </p>
                  )}
                  {leadPhoneUsable(selected.phone) &&
                  !pendingDraft &&
                  !smsMessages.some((m) => m.direction === "outbound") &&
                  !selected.ai_paused &&
                  (aiEffective || selected.ai_force_on) ? (
                    <button
                      type="button"
                      disabled={saving || aiBusy || aiEnvKill}
                      onClick={() => void patchLead({ aiSendFirst: true })}
                      className="mt-3 h-10 rounded-lg bg-[#c4a35a] px-3.5 text-[13px] font-semibold text-[#0a0a0a] disabled:opacity-40 hover:bg-[#dcc084]"
                    >
                      {selected.ai_send_mode === "draft"
                        ? "Draft AI first text"
                        : "Send AI first text"}
                    </button>
                  ) : null}
                </div>

                <div className="mb-5 flex flex-col gap-px overflow-hidden rounded-[14px] border border-white/8 bg-white/8">
                  {leadPhoneUsable(selected.phone) && (
                    <>
                      <button
                        type="button"
                        disabled={callBusy || !operatorCallbackPhone}
                        onClick={() => startCrmCall(selected.id).catch(() => undefined)}
                        className="flex flex-col gap-1 bg-[#1a1a1a] px-3.5 py-3.5 text-left hover:bg-[#212121] disabled:opacity-50"
                      >
                        <span className="flex w-full items-center justify-between gap-3">
                          <span className="text-sm font-medium text-[#f0eeea]">
                            {callBusy
                              ? "Starting…"
                              : selectedPreCallDone
                                ? "CRM call again"
                                : "CRM call (recorded)"}
                          </span>
                          <span className="text-sm font-semibold text-[#dcc084]">
                            You {selected.phone}
                          </span>
                        </span>
                        <span className="text-[12.5px] leading-snug text-[#7d7873]">
                          {selectedPreCallDone
                            ? `Rings you (${operatorCallbackPhone || "Settings"}), then connects the lead ${selected.phone}. No new text.`
                            : `Texts the lead once, rings you (${operatorCallbackPhone || "set in Settings"}), then connects them. Recorded.`}
                        </span>
                      </button>
                      <a
                        href={telHref(selected.phone) || undefined}
                        className="flex flex-col gap-1 bg-[#1a1a1a] px-3.5 py-3.5 text-left hover:bg-[#212121]"
                      >
                        <span className="flex w-full items-center justify-between gap-3">
                          <span className="text-sm font-medium text-[#f0eeea]">
                            Dial from this phone
                          </span>
                          <span className="text-sm font-medium text-[#9a9590]">
                            {selected.phone}
                          </span>
                        </span>
                        <span className="text-[12.5px] leading-snug text-[#7d7873]">
                          Opens your phone app — normal cell call, no recording or CRM notes
                        </span>
                      </a>
                    </>
                  )}
                  {callMsg && leadPhoneUsable(selected.phone) && (
                    <p className="bg-[#1a1a1a] px-3.5 py-2.5 text-[12.5px] text-[#9a9590]">
                      {callMsg}
                    </p>
                  )}
                  {leadPhoneUsable(selected.phone) && !operatorCallbackPhone && (
                    <p className="bg-[#1a1a1a] px-3.5 py-2.5 text-[12.5px] text-[#d9ac63]">
                      Set your callback phone in Settings → CRM calls first.
                    </p>
                  )}
                  {isTwilioSenderDigits(operatorCallbackPhone) && (
                    <p className="bg-[#1a1a1a] px-3.5 py-2.5 text-[12.5px] text-[#cf7f7b]">
                      Callback is set to the Twilio SMS number. Use the MRG business line
                      (647-381-7325) or a cell instead.
                    </p>
                  )}
                  {selected.email && (
                    <button
                      type="button"
                      onClick={() =>
                        copyPhone(selected.email).catch(() => undefined)
                      }
                      className="flex items-center justify-between gap-3 bg-[#1a1a1a] px-3.5 py-3.5 text-left hover:bg-[#212121]"
                    >
                      <span className="text-sm text-[#9a9590]">Email</span>
                      <span className="truncate text-sm font-medium text-[#f0eeea]">
                        {selected.email}
                      </span>
                    </button>
                  )}
                </div>

                <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7d7873]">
                  Stage
                </p>
                <div className="mb-5 flex flex-col gap-px overflow-hidden rounded-[14px] border border-white/8 bg-white/8">
                  {LEAD_STATUSES.map((s) => {
                    const active = selected.status === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        disabled={saving || active}
                        onClick={() =>
                          patchLead({ status: s }).catch(() => undefined)
                        }
                        className={`flex items-center justify-between px-3.5 py-3.5 text-left disabled:opacity-100 ${
                          active
                            ? "bg-[#211d15]"
                            : "bg-[#1a1a1a] hover:bg-[#212121]"
                        }`}
                      >
                        <span
                          className={`text-sm ${
                            active
                              ? "font-semibold text-[#dcc084]"
                              : "font-normal text-[#cfcac4]"
                          }`}
                        >
                          {STATUS_LABEL[s]}
                        </span>
                        {active && (
                          <span className="text-[13px] font-semibold text-[#c4a35a]">✓</span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <p className="crm-mono mb-2.5 text-[10px] uppercase tracking-[0.12em] text-[#6f6a65]">
                  How AI sends
                </p>
                <div className="mb-2.5 flex gap-0.5 rounded-[9px] border border-white/9 bg-[#141414] p-[3px]">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void patchLead({ aiSendMode: "autopilot" })}
                    className={`flex-1 rounded-[7px] py-2.5 text-[12.5px] font-semibold ${
                      (selected.ai_send_mode || "autopilot") === "autopilot"
                        ? "border border-[rgba(78,168,130,0.5)] bg-[rgba(78,168,130,0.16)] font-bold text-[#4ea882]"
                        : "text-[#9a9590]"
                    }`}
                  >
                    Autopilot
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void patchLead({ aiSendMode: "draft" })}
                    className={`flex-1 rounded-[7px] py-2.5 text-[12.5px] font-semibold ${
                      selected.ai_send_mode === "draft"
                        ? "border border-[rgba(201,154,75,0.55)] bg-[rgba(201,154,75,0.16)] font-bold text-[#c99a4b]"
                        : "text-[#9a9590]"
                    }`}
                  >
                    Draft for review
                  </button>
                </div>
                <p className="mb-5 text-[12px] leading-relaxed text-[#9a9590]">
                  {selected.ai_send_mode === "draft"
                    ? "Draft waits for your OK before anything sends."
                    : "Autopilot sends AI replies immediately, no review."}
                </p>
                <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7d7873]">
                  Tell the AI
                </p>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  onBlur={() => {
                    if (notes !== (selected.notes || "")) patchLead({ notes });
                  }}
                  rows={4}
                  placeholder="Old lead we spoke about Muskoka only — not full management. Remind them we already talked and pick up from there…"
                  className="mb-2 w-full rounded-[14px] border border-white/8 bg-[#1a1a1a] px-3.5 py-3.5 text-sm leading-relaxed text-[#e6e2dc] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/40"
                />
                <div className="mb-2 flex items-center gap-3">
                  <button
                    type="button"
                    disabled={saving || notes === (selected.notes || "")}
                    onClick={() => void patchLead({ notes })}
                    className="h-9 rounded-lg border border-white/12 bg-white/5 px-3.5 text-[13px] font-semibold text-[#e6e2dc] hover:bg-white/10 disabled:cursor-default disabled:opacity-40"
                  >
                    {saving ? "Saving…" : "Save"}
                  </button>
                  {saveMsg && notes === (selected.notes || "") && (
                    <span className="text-[12px] text-[#9a9590]">{saveMsg}</span>
                  )}
                </div>
                <p className="mb-5 text-[12px] leading-relaxed text-[#9a9590]">
                  Paste what you remember, then Save (or click outside). AI uses this on the next SMS — not a to-do list.
                </p>
                <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7d7873]">
                  Team next
                </p>
                <textarea
                  value={whatsNext}
                  onChange={(e) => setWhatsNext(e.target.value)}
                  onBlur={() => {
                    if (whatsNext !== (selected.whats_next || "")) {
                      patchLead({ whatsNext });
                    }
                  }}
                  rows={2}
                  placeholder="What the team should do next to move them toward a client…"
                  className="mb-3 w-full rounded-[14px] border border-white/8 bg-[#1a1a1a] px-3.5 py-3.5 text-sm leading-relaxed text-[#e6e2dc] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/40"
                />
                <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7d7873]">
                  Call notes
                </p>
                <textarea
                  value={callNotes}
                  onChange={(e) => setCallNotes(e.target.value)}
                  onBlur={() => {
                    if (callNotes !== (selected.call_notes || "")) {
                      patchLead({ callNotes });
                    }
                  }}
                  rows={4}
                  placeholder="Claude fills this after a CRM call — conversation summary…"
                  className="mb-5 w-full rounded-[14px] border border-white/8 bg-[#1a1a1a] px-3.5 py-3.5 text-sm leading-relaxed text-[#e6e2dc] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/40"
                />
                {saveMsg && (
                  <p className="mb-3 text-xs text-[#9a9590]">{saveMsg}</p>
                )}

                <LeadSaleBlock
                  compact
                  lead={selected}
                  saving={saving}
                  onPatch={(body) => patchLead(body)}
                  onStart={(l) => startOnboardingFromLead(l)}
                  onOpenUnit={openOnboardingUnit}
                />
                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => convertLeadToOpsClient(selected)}
                    className="h-[46px] rounded-xl bg-[#c4a35a] text-sm font-bold text-[#0a0a0a] hover:bg-[#dcc084]"
                  >
                    Create client & send contract
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      patchLead({ markBooked: true })
                        .then(() => closeDetailsSheet())
                        .catch(() => undefined)
                    }
                    className="h-[46px] rounded-xl border border-[rgba(122,167,201,0.35)] bg-[rgba(122,167,201,0.12)] text-sm font-semibold text-[#a9cfe8] hover:bg-[rgba(122,167,201,0.2)]"
                  >
                    Mark booked
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => deleteSelectedLead().catch(() => undefined)}
                    className="h-[46px] rounded-xl border border-[rgba(200,90,86,0.28)] bg-transparent text-sm font-semibold text-[#cf7f7b] hover:bg-[rgba(200,90,86,0.12)]"
                  >
                    Delete contact
                  </button>
                </div>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </motion.div>
    );
  }

  /* -------- Main shell with tabs (Claude Design Admin Shell) -------- */
  const hasActiveFilters =
    filterPath !== "all" ||
    filterStage !== "all" ||
    filterAi !== "all" ||
    filterBookedWeek ||
    Boolean(search.trim());

  const clearFilters = () => {
    setFilterPath("all");
    setFilterStage("all");
    setFilterAi("all");
    setFilterBookedWeek(false);
    setInboxChip("all");
    setSearch("");
    setSortBy("inbox");
  };

  const contactsList = (
    <>
      <div className="mb-2.5 flex flex-col gap-2 px-4 lg:mb-0 lg:border-b lg:border-white/8 lg:px-4 lg:py-3">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[13px] font-semibold tabular-nums text-[#f5f5f5]">
            {hasActiveFilters || inboxChip === "review" ? (
              <>
                {inboxLeadCount}
                <span className="font-medium text-[#9a9590]">
                  {" "}
                  of {totalLeadCount} leads
                </span>
              </>
            ) : (
              <>
                {totalLeadCount}
                <span className="font-medium text-[#9a9590]">
                  {" "}
                  {totalLeadCount === 1 ? "lead" : "leads"}
                </span>
              </>
            )}
          </p>
          {unreadCount > 0 ? (
            <p className="text-[12px] font-bold tabular-nums text-[#c4a35a]">
              {unreadCount} unread
            </p>
          ) : (
            <p className="text-[12px] font-medium text-[#6f6a65]">All caught up</p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setInboxChip("all")}
            className={`rounded-[7px] border px-3 py-1.5 text-[11.5px] ${
              inboxChip === "all"
                ? "border-[rgba(201,154,75,0.55)] bg-[rgba(201,154,75,0.16)] font-bold text-[#c99a4b]"
                : "border-white/12 text-[#9a9590]"
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setInboxChip("review")}
            className={`rounded-[7px] border px-3 py-1.5 text-[11.5px] ${
              inboxChip === "review"
                ? "border-[rgba(201,154,75,0.55)] bg-[rgba(201,154,75,0.16)] font-bold text-[#c99a4b]"
                : "border-white/12 text-[#9a9590]"
            }`}
          >
            Needs review{draftLeads.length ? ` ${draftLeads.length}` : ""}
          </button>
        </div>
      </div>
      <div className="overflow-hidden rounded-2xl border border-white/8 bg-[#111] lg:rounded-none lg:border-0 lg:bg-transparent">
        {filteredLeads.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3.5 px-6 py-16 text-center">
            <p className="max-w-[250px] text-[15px] font-medium leading-relaxed text-[#9a9590]">
              {leads.length === 0
                ? "No contacts yet. Paste a Meta lead in Settings."
                : "No leads match this filter."}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="h-[42px] rounded-xl border border-white/10 px-[18px] text-[13.5px] font-semibold text-[#e8e4de] hover:border-[#c4a35a]/50 hover:text-[#dcc084]"
              >
                Clear filters
              </button>
            )}
            {leads.length === 0 && (
              <button
                type="button"
                onClick={() => goCrmTab("settings")}
                className="h-[42px] rounded-xl bg-[#c4a35a] px-[18px] text-[13.5px] font-bold text-[#14100a] hover:bg-[#dcc084]"
              >
                Paste a lead
              </button>
            )}
          </div>
        ) : (
          filteredLeads.map((lead, i) => {
            const draft = lead.pending_draft;
            const lastSms = lead.last_sms;
            const subtitle = draft
              ? `Draft: ${previewSms(draft.body, 65)}`
              : lastSms
                ? lastSms.direction === "outbound"
                  ? `You: ${previewSms(lastSms.body, 65)}`
                  : previewSms(lastSms.body, 65)
                : STATUS_JOURNEY[lead.status] || "No messages yet";
            return (
              <motion.div
                key={lead.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: Math.min(i * 0.03, 0.24), ease: easeOut }}
                className={`flex items-start gap-2.5 border-b border-white/[0.07] px-4 py-3.5 last:border-b-0 hover:bg-[#161616] ${
                  selectedId === lead.id
                    ? "border-l-2 border-l-[#c99a4b] bg-[rgba(201,154,75,0.07)]"
                    : draft
                      ? "border-l-2 border-l-[#c99a4b] bg-[rgba(201,154,75,0.05)]"
                      : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => openLead(lead.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setActionLeadId(lead.id);
                  }}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left"
                >
                  <div className="relative mt-0.5 shrink-0">
                    <span
                      className={`flex h-[36px] w-[36px] items-center justify-center rounded-full border text-[11.5px] font-bold ${
                        draft
                          ? "border-[rgba(196,163,90,0.4)] text-[#c4a35a]"
                          : lead.unread
                            ? "border-[#c4a35a]/60 text-white bg-[rgba(196,163,90,0.14)]"
                            : "border-white/14 text-[#9a9590]"
                      }`}
                    >
                      {initials(lead.name || "?")}
                    </span>
                    {lead.unread && !draft ? (
                      <span
                        className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-[#0c0c0c] bg-[#c4a35a] shadow-[0_0_8px_rgba(196,163,90,0.9)]"
                        title="Unread"
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {lead.unread && !draft ? (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#c4a35a] shadow-[0_0_6px_rgba(196,163,90,0.85)]" />
                      ) : null}
                      <p
                        className={`truncate text-[14px] leading-snug ${
                          lead.unread ? "font-bold text-white" : "font-semibold text-[#f5f5f5]"
                        }`}
                      >
                        {lead.name || "Unnamed"}
                      </p>
                      {draft ? (
                        <span className="crm-mono shrink-0 rounded border border-[rgba(201,154,75,0.5)] px-1.5 py-0.5 text-[8.5px] uppercase tracking-[0.1em] text-[#c99a4b]">
                          Draft
                        </span>
                      ) : null}
                    </div>
                    <p
                      className={`mt-1 truncate text-[12.5px] leading-snug ${
                        lead.unread ? "font-medium text-[#dfdad3]" : "text-[#9a9590]"
                      }`}
                    >
                      {subtitle}
                    </p>
                  </div>
                  <span
                    className={`crm-mono mt-0.5 shrink-0 text-[9.5px] ${
                      lead.unread ? "font-bold text-[#c4a35a]" : "text-[#6f6a65]"
                    }`}
                  >
                    {leadActivityTime(draft ? { ...lead, last_activity_at: draft.created_at } : lead)}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Quick actions"
                  onClick={() => setActionLeadId(lead.id)}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[15px] font-bold tracking-wider text-[#5e5a56] hover:bg-white/[0.06] hover:text-[#f5f5f5]"
                >
                  ···
                </button>
              </motion.div>
            );
          })
        )}
      </div>
      {refreshing && (
        <p className="mt-2 text-center text-xs text-[#6f6a65]">Refreshing…</p>
      )}
    </>
  );

  const needsYouBlock = needsYouLeads.length > 0 && (
    <div className="overflow-hidden rounded-2xl border border-[rgba(201,154,75,0.26)] bg-[rgba(201,154,75,0.07)]">
      <div className="flex items-center justify-between px-3.5 pb-2 pt-2.5">
        <p className="text-[12.5px] font-semibold text-[#d9ac63]">
          Needs you · {needsYouLeads.length}
        </p>
        <span className="text-xs text-[#7d7873]">See all</span>
      </div>
      {needsYouLeads.slice(0, 6).map((lead) => (
        <button
          key={`need-${lead.id}`}
          type="button"
          onClick={() => openLead(lead.id)}
          className="flex w-full flex-col items-start gap-1.5 border-t border-[rgba(201,154,75,0.16)] px-3.5 py-2.5 text-left hover:bg-[rgba(201,154,75,0.07)]"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14.5px] font-semibold text-[#f5f5f5]">
              {lead.name || "Unnamed"}
            </span>
            {(lead.needs_you ?? []).slice(0, 2).map((r) => (
              <span
                key={r}
                className="rounded-[5px] border border-[rgba(201,154,75,0.3)] px-1.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#d9ac63]"
              >
                {NEEDS_YOU_LABEL[r]}
              </span>
            ))}
          </div>
          <span className="text-[13px] leading-snug text-[#9a9590]">
            {lead.last_sms
              ? lead.last_sms.direction === "outbound"
                ? `You: ${previewSms(lead.last_sms.body, 65)}`
                : previewSms(lead.last_sms.body, 65)
              : STATUS_JOURNEY[lead.status] || "No messages yet"}
          </span>
        </button>
      ))}
    </div>
  );

  const selFirst =
    (selected?.name || "there").trim().split(/\s+/)[0] || "there";
  const selLive = Boolean(
    selected && !selected.ai_paused && (aiEffective || Boolean(selected.ai_force_on)),
  );
  const selPaused = Boolean(
    selected && selected.ai_paused && (aiEffective || Boolean(selected.ai_force_on)),
  );

  const desktopThread = selected ? (
    <div className="flex min-h-0 flex-1 flex-col bg-[#0a0a0a]">
      <div className="flex h-[60px] shrink-0 items-center gap-3 border-b border-white/8 px-[22px]">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[rgba(196,163,90,0.4)] text-[11.5px] font-bold text-[#c4a35a]">
          {initials(selected.name || "Contact")}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">{selected.name || "Contact"}</p>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${selLive ? "bg-[#4ea882]" : selPaused ? "bg-[#c99a4b]" : "bg-[#6f6a65]"}`} />
            <p className="crm-mono text-[10px] text-[#9a9590]">
              {selLive
                ? selected.ai_send_mode === "draft"
                  ? "AI live · draft mode"
                  : "AI live"
                : selPaused
                  ? "AI paused"
                  : "AI off"}
            </p>
          </div>
        </div>
        <p className="crm-mono hidden shrink-0 text-[11px] text-[#6f6a65] xl:block">
          {leadPhoneUsable(selected.phone) ? selected.phone : ""}
        </p>
        {selLive ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void patchLead({ aiPaused: true })}
            className="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 text-[12.5px] font-semibold text-[#e4dcd0] hover:border-[#c4a35a]/55 hover:text-[#dcc084]"
          >
            Take over
          </button>
        ) : selPaused ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void patchLead({ aiPaused: false })}
            className="shrink-0 rounded-lg border border-[#c4a35a]/35 bg-[#c4a35a]/10 px-3 py-1.5 text-[12.5px] font-semibold text-[#dcc084]"
          >
            Resume AI
          </button>
        ) : !aiEnvKill ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void patchLead({ aiForceOn: true })}
            className="shrink-0 rounded-lg border border-[#c4a35a]/35 bg-[#c4a35a]/10 px-3 py-1.5 text-[12.5px] font-semibold text-[#dcc084]"
          >
            Enable AI
          </button>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-[15px] overflow-y-auto overscroll-contain px-[22px] py-5 crm-scroll-pane">
        {smsMessages.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#5e5a56]">No messages yet.</p>
        ) : null}
        {smsMessages.map((m) => {
          const outbound = m.direction === "outbound";
          const time = new Date(m.created_at).toLocaleTimeString("en-CA", {
            hour: "numeric",
            minute: "2-digit",
          });
          return (
            <div
              key={m.id}
              className={`flex max-w-[66%] flex-col gap-1.5 ${
                outbound ? "ml-auto items-end" : "mr-auto items-start"
              }`}
            >
              <div
                className={`px-[15px] py-3 text-[14px] leading-[1.5] ${
                  outbound
                    ? "rounded-[14px_14px_4px_14px] bg-[#242424]"
                    : "rounded-[14px_14px_14px_4px] bg-[#1c1c1c] text-[#e6e2dd]"
                }`}
              >
                <p className="whitespace-pre-wrap">{m.body}</p>
              </div>
              <p className="crm-mono flex items-center gap-1.5 text-[9.5px] text-[#6f6a65]">
                {outbound && m.meta?.ai_generated ? (
                  <span className="h-[5px] w-[5px] rounded-full bg-[#4ea882]" />
                ) : null}
                {outbound && m.meta?.ai_generated
                  ? `Sent by AI · ${time} · delivered`
                  : outbound
                    ? `You · ${time}`
                    : `${selFirst} · ${time}`}
              </p>
            </div>
          );
        })}
        {pendingDraft ? (
          <DraftCard
            draft={pendingDraft}
            busy={saving}
            stepIndex={
              (selected.playbook_steps ?? []).findIndex((s) => s.status === "current") + 1 ||
              undefined
            }
            onApprove={(body) =>
              void patchLead({
                draftAction: "approve",
                draftId: pendingDraft.id,
                draftBody: body,
              })
            }
            onDiscard={() =>
              void patchLead({
                draftAction: "discard",
                draftId: pendingDraft.id,
              })
            }
            onSave={(body) =>
              void patchLead({
                draftAction: "save",
                draftId: pendingDraft.id,
                draftBody: body,
              })
            }
          />
        ) : null}
        <div ref={threadEndRef} className="h-1" />
      </div>
      <div className="shrink-0 border-t border-white/8 px-[22px] py-4">
        {canFollowUpLastSms ? (
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <p className="text-[12px] leading-snug text-[#9a9590]">
              They haven’t replied to the last message.
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() => followUpOnLastSms()}
              className="h-8 shrink-0 rounded-[9px] bg-[#c4a35a] px-3 text-[12.5px] font-semibold text-[#0a0a0a] disabled:opacity-40 hover:bg-[#dcc084]"
            >
              Follow up
            </button>
          </div>
        ) : null}
        <div className="flex items-end gap-3">
        <textarea
          ref={desktopTextareaRef}
          rows={1}
          value={smsDraft}
          onChange={(e) => setSmsDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              sendSmsReply().catch(() => undefined);
            }
          }}
          placeholder={`Write to ${selFirst} yourself…`}
          className="min-h-[42px] max-h-[220px] min-w-0 flex-1 resize-none overflow-y-auto rounded-[20px] border border-white/10 bg-[#141414] px-4 py-2.5 text-[13.5px] leading-relaxed text-[#f5f5f5] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
        />
        <button
          type="button"
          disabled={smsSending || !smsDraft.trim()}
          onClick={() => sendSmsReply().catch(() => undefined)}
          className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full bg-[#c4a35a] text-[15px] font-bold text-[#0a0a0a] disabled:opacity-40"
          aria-label="Send"
        >
          ↑
        </button>
        </div>
      </div>
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <p className="rounded-[18px] border border-dashed border-white/10 px-8 py-8 text-[13px] text-[#5e5a56]">
        Select a contact to open the chat
      </p>
    </div>
  );

  const desktopDetails = selected ? (
    <aside className="hidden w-[360px] shrink-0 flex-col overflow-y-auto border-l border-white/8 bg-[#0c0c0c] lg:flex">
      <div className="flex flex-col gap-2.5 border-b border-white/8 px-5 pb-4 pt-5">
        <p className="text-[18px] font-bold tracking-[-0.02em]">{selected.name || "Contact"}</p>
        <p className="crm-mono text-[11px] text-[#6f6a65]">
          {[cityFromAddress(selected.address), OFFER_PATH_LABEL[selected.offer_path]]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="flex flex-wrap gap-2">
          <span className="rounded-md border border-[rgba(196,163,90,0.45)] px-2.5 py-1 text-[11px] font-bold text-[#c4a35a]">
            {STATUS_LABEL[selected.status]}
          </span>
          {selLive ? (
            <span className="rounded-md border border-[rgba(78,168,130,0.45)] px-2.5 py-1 text-[11px] font-bold text-[#4ea882]">
              AI live
            </span>
          ) : selPaused ? (
            <span className="rounded-md border border-[rgba(201,154,75,0.45)] px-2.5 py-1 text-[11px] font-bold text-[#c99a4b]">
              AI paused
            </span>
          ) : null}
        </div>
      </div>

      <LeadSaleBlock
        lead={selected}
        saving={saving}
        onPatch={(body) => patchLead(body)}
        onStart={(l) => startOnboardingFromLead(l)}
        onOpenUnit={openOnboardingUnit}
      />

      <div className="flex items-center justify-between gap-3 border-b border-white/8 px-5 py-3.5">
        <div className="min-w-0">
          <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#7d7873]">
            AI this chat
          </p>
          <p className="mt-1 truncate text-sm font-semibold text-[#f0eeea]">
            {selLive
              ? aiEffective
                ? "Live — replies for you"
                : "Live on this lead only"
              : selPaused
                ? "Paused — you own this chat"
                : "Off"}
          </p>
        </div>
        <MotionToggle
          on={selLive}
          disabled={saving || aiBusy || aiEnvKill}
          size="sm"
          label={selLive ? "Pause AI" : selPaused ? "Resume AI" : "Enable AI"}
          onToggle={() => {
            if (selLive) {
              void patchLead({ aiPaused: true });
              return;
            }
            if (selPaused) {
              void patchLead({ aiPaused: false });
              return;
            }
            void patchLead({ aiForceOn: true });
          }}
        />
      </div>

      <div className="flex flex-col gap-2.5 border-b border-white/8 px-5 py-4">
        <p className="crm-mono text-[10px] uppercase tracking-[0.12em] text-[#6f6a65]">How AI sends</p>
        <div className="flex gap-0.5 rounded-[9px] border border-white/9 bg-[#141414] p-[3px]">
          <button
            type="button"
            disabled={saving}
            onClick={() => void patchLead({ aiSendMode: "autopilot" })}
            className={`flex-1 rounded-[7px] py-2 text-[12.5px] ${
              (selected.ai_send_mode || "autopilot") === "autopilot"
                ? "border border-[rgba(78,168,130,0.5)] bg-[rgba(78,168,130,0.16)] font-bold text-[#4ea882]"
                : "font-semibold text-[#9a9590]"
            }`}
          >
            Autopilot
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void patchLead({ aiSendMode: "draft" })}
            className={`flex-1 rounded-[7px] py-2 text-[12.5px] ${
              selected.ai_send_mode === "draft"
                ? "border border-[rgba(201,154,75,0.55)] bg-[rgba(201,154,75,0.16)] font-bold text-[#c99a4b]"
                : "font-semibold text-[#9a9590]"
            }`}
          >
            Draft for review
          </button>
        </div>
        <p className="text-[12px] leading-relaxed text-[#9a9590]">
          {selected.ai_send_mode === "draft"
            ? "Draft waits for your OK before anything sends."
            : "Autopilot sends AI replies immediately, no review."}
        </p>
      </div>

      <div className="border-b border-white/8 px-5 py-4">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7d7873]">
          Phone
        </p>
        <div className="mb-2 flex items-center gap-2">
          <input
            type="tel"
            value={phoneDraft}
            onChange={(e) => setPhoneDraft(e.target.value)}
            placeholder="+1…"
            className="min-w-0 flex-1 rounded-[12px] border border-white/8 bg-[#1a1a1a] px-3 py-2.5 text-sm text-[#e6e2dc] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/40"
          />
          <button
            type="button"
            disabled={
              saving ||
              phoneDraft.trim() ===
                (leadPhoneUsable(selected.phone) ? selected.phone : "")
            }
            onClick={() => void patchLead({ phone: phoneDraft.trim() })}
            className="h-10 shrink-0 rounded-lg border border-white/12 bg-white/5 px-3.5 text-[13px] font-semibold text-[#e6e2dc] hover:bg-white/10 disabled:opacity-40"
          >
            Save
          </button>
        </div>
        {!leadPhoneUsable(selected.phone) ? (
          <p className="text-[12px] text-[#d9ac63]">
            Missing number — paste from Meta, then Save to text this lead.
          </p>
        ) : saveMsg ? (
          <p className="text-[12px] text-[#9a9590]">{saveMsg}</p>
        ) : null}
        {leadPhoneUsable(selected.phone) &&
        !pendingDraft &&
        !smsMessages.some((m) => m.direction === "outbound") &&
        !selected.ai_paused &&
        (aiEffective || selected.ai_force_on) ? (
          <button
            type="button"
            disabled={saving || aiBusy || aiEnvKill}
            onClick={() => void patchLead({ aiSendFirst: true })}
            className="mt-2 h-10 w-full rounded-lg bg-[#c4a35a] px-3.5 text-[13px] font-semibold text-[#0a0a0a] disabled:opacity-40 hover:bg-[#dcc084]"
          >
            {selected.ai_send_mode === "draft" ? "Draft AI first text" : "Send AI first text"}
          </button>
        ) : null}
      </div>

      <div className="border-b border-white/8 px-5 py-4">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7d7873]">
          Tell the AI
        </p>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes !== (selected.notes || "")) patchLead({ notes });
          }}
          rows={4}
          placeholder="Old lead — we spoke about Muskoka only. Remind them and pick up from there…"
          className="mb-2 w-full rounded-[12px] border border-white/8 bg-[#1a1a1a] px-3 py-2.5 text-sm leading-relaxed text-[#e6e2dc] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/40"
        />
        <div className="mb-2 flex items-center gap-3">
          <button
            type="button"
            disabled={saving || notes === (selected.notes || "")}
            onClick={() => void patchLead({ notes })}
            className="h-9 rounded-lg border border-white/12 bg-white/5 px-3.5 text-[13px] font-semibold text-[#e6e2dc] hover:bg-white/10 disabled:cursor-default disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save"}
          </button>
          {saveMsg && notes === (selected.notes || "") && (
            <span className="text-[12px] text-[#9a9590]">{saveMsg}</span>
          )}
        </div>
        <p className="mb-4 text-[12px] leading-relaxed text-[#9a9590]">
          Paste what you remember, then Save (or click outside). AI uses this on the next SMS.
        </p>
      </div>

      {leadPhoneUsable(selected.phone) ? (
        <div className="flex flex-col gap-px border-b border-white/8">
          <button
            type="button"
            disabled={callBusy || !operatorCallbackPhone}
            onClick={() => startCrmCall(selected.id).catch(() => undefined)}
            className="px-5 py-3.5 text-left hover:bg-[#141414] disabled:opacity-50"
          >
            <span className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">
                {callBusy ? "Starting…" : selectedPreCallDone ? "CRM call again" : "CRM call"}
              </span>
              <span className="text-[12.5px] font-semibold text-[#dcc084]">
                You {selected.phone}
              </span>
            </span>
            <span className="mt-1 block text-[12px] leading-snug text-[#7d7873]">
              {selectedPreCallDone
                ? `Rings you, then connects lead ${selected.phone}. No new text.`
                : `Texts lead once, rings you, then connects ${selected.phone}. Recorded.`}
            </span>
          </button>
          <a
            href={telHref(selected.phone) || undefined}
            className="px-5 py-3.5 text-left hover:bg-[#141414]"
          >
            <span className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Dial from this phone</span>
              <span className="text-[12.5px] text-[#9a9590]">{selected.phone}</span>
            </span>
          </a>
          {callMsg ? (
            <p className="px-5 py-2.5 text-[12.5px] text-[#9a9590]">{callMsg}</p>
          ) : null}
          {!operatorCallbackPhone ? (
            <p className="px-5 py-2.5 text-[12.5px] text-[#d9ac63]">
              Set your callback phone in Settings first.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="px-5 py-4">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7d7873]">
          Team next
        </p>
        <textarea
          value={whatsNext}
          onChange={(e) => setWhatsNext(e.target.value)}
          onBlur={() => {
            if (whatsNext !== (selected.whats_next || "")) patchLead({ whatsNext });
          }}
          rows={2}
          placeholder="What the team should do next…"
          className="mb-4 w-full rounded-[12px] border border-white/8 bg-[#1a1a1a] px-3 py-2.5 text-sm leading-relaxed text-[#e6e2dc] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/40"
        />
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7d7873]">
          Call notes
        </p>
        <textarea
          value={callNotes}
          onChange={(e) => setCallNotes(e.target.value)}
          onBlur={() => {
            if (callNotes !== (selected.call_notes || "")) patchLead({ callNotes });
          }}
          rows={4}
          placeholder="Conversation summary…"
          className="mb-4 w-full rounded-[12px] border border-white/8 bg-[#1a1a1a] px-3 py-2.5 text-sm leading-relaxed text-[#e6e2dc] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/40"
        />
        {saveMsg ? <p className="mb-3 text-xs text-[#9a9590]">{saveMsg}</p> : null}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => convertLeadToOpsClient(selected)}
            className="h-11 rounded-xl bg-[#c4a35a] text-sm font-bold text-[#0a0a0a] hover:bg-[#dcc084]"
          >
            Create client & send contract
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void patchLead({ markBooked: true })}
            className="h-11 rounded-xl border border-[rgba(122,167,201,0.35)] bg-[rgba(122,167,201,0.12)] text-sm font-semibold text-[#a9cfe8]"
          >
            Mark booked
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => deleteSelectedLead().catch(() => undefined)}
            className="h-11 rounded-xl border border-[rgba(200,90,86,0.28)] text-sm font-semibold text-[#cf7f7b]"
          >
            Delete contact
          </button>
        </div>
      </div>
    </aside>
  ) : null;

  const statsStrip = (
    <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[14px] border border-white/8 bg-white/8">
      {(
        [
          { label: "Leads", value: totalLeadCount },
          { label: "Unread", value: unreadCount },
          { label: "Booked", value: leadStats.booked },
        ] as const
      ).map((stat) => (
        <div key={stat.label} className="bg-[#111] px-2 py-3 text-center">
          <p className="text-xl font-bold tabular-nums text-[#c4a35a]">{stat.value}</p>
          <p className="mt-1.5 text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#7d7873]">
            {stat.label}
          </p>
        </div>
      ))}
    </div>
  );

  const inboxTabBadge =
    unreadCount > 0 ? (
      <span
        className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#c4a35a] px-1.5 text-[11px] font-bold tabular-nums text-[#0a0a0a]"
        aria-label={`${unreadCount} unread`}
      >
        {unreadCount > 99 ? "99+" : unreadCount}
      </span>
    ) : null;

  return (
    <motion.div
      key="crm-shell"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      className="crm-shell flex h-dvh flex-col overflow-hidden bg-[#0a0a0a] text-[#f5f5f5]"
    >
      <NewLeadForm
        open={newLeadOpen}
        onClose={() => setNewLeadOpen(false)}
        onCreated={(lead) => {
          const created = lead as unknown as Lead;
          setNewLeadOpen(false);
          setLeads((prev) => [created, ...prev.filter((l) => l.id !== created.id)]);
          openLead(created.id);
        }}
      />
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/8 px-4 pt-[env(safe-area-inset-top)] lg:h-14 lg:px-5">
        <div className="flex min-w-0 items-center justify-between gap-3 w-full">
          <div className="flex min-w-0 items-center gap-2.5">
            <CrmMark size={28} />
            <span className="hidden truncate text-[14px] font-semibold tracking-[-0.01em] text-[#f5f5f5] sm:inline">
              Mandel Realty Group
            </span>
            <ModeSwitcher
              mode="crm"
              onChange={switchProduct}
            />
          </div>
          <div className="flex items-center gap-2">
            {crmTab === "contacts" && draftLeads.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setInboxChip("review");
                  goCrmTab("contacts");
                }}
                className="hidden rounded-[7px] border border-[rgba(201,154,75,0.5)] px-3 py-1.5 text-[12px] font-bold text-[#c99a4b] sm:inline"
              >
                {draftLeads.length} drafts to review
              </button>
            ) : null}
            {crmTab === "contacts" && (
              <div
                className={`flex h-[26px] items-center gap-1.5 rounded-lg border px-2.5 ${
                  aiEffective
                    ? "border-[rgba(78,168,130,0.28)] bg-[rgba(78,168,130,0.10)]"
                    : "border-[rgba(201,154,75,0.28)] bg-[rgba(201,154,75,0.10)]"
                }`}
              >
                <span
                  className={`h-[5px] w-[5px] rounded-full ${
                    aiEffective ? "crm-live-dot bg-[#4ea882]" : "bg-[#c99a4b]"
                  }`}
                />
                <span
                  className={`text-[11.5px] font-semibold ${
                    aiEffective ? "text-[#8fcbb0]" : "text-[#d9ac63]"
                  }`}
                >
                  {aiEffective ? "AI live" : "AI paused"}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => softRefresh().catch(() => undefined)}
              className="grid h-7 w-7 place-items-center rounded-lg text-[15px] text-[#9a9590] hover:bg-white/[0.06] hover:text-[#f5f5f5]"
              aria-label="Refresh"
            >
              {refreshing ? "…" : "↻"}
            </button>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[210px] shrink-0 flex-col gap-0.5 border-r border-white/8 bg-[#0c0c0c] px-3 py-4 lg:flex">
          {(
            [
              ["contacts", "Inbox"],
              ["knowledge", "Knowledge"],
              ["settings", "Settings"],
            ] as const
          ).map(([id, label]) => {
            const active = crmTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => goCrmTab(id)}
                className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-left text-[13.5px] ${
                  active
                    ? "bg-[#1c1c1c] font-bold text-[#c4a35a]"
                    : "font-medium text-[#9a9590] hover:bg-white/[0.04] hover:text-[#f5f5f5]"
                }`}
              >
                {label}
                {id === "contacts" ? (
                  <span className="flex items-center gap-1.5">
                    <span className="crm-mono text-[10px] font-medium tabular-nums text-[#6f6a65]">
                      {totalLeadCount}
                    </span>
                    {inboxTabBadge}
                    {!inboxTabBadge && draftLeads.length > 0 ? (
                      <span className="crm-mono text-[10px] text-[#c99a4b]">
                        {draftLeads.length}
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </button>
            );
          })}
        </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:pb-0">
        {loadError && <p className="px-4 pt-3 text-sm text-[#cf7f7b]">{loadError}</p>}

        <AnimatePresence mode="wait">
          {crmTab === "contacts" && (
            <motion.div
              key="contacts"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex min-h-0 flex-1 flex-col lg:min-h-0 lg:flex-row"
            >
              <div className="crm-scroll-pane flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto lg:w-[296px] lg:shrink-0 lg:overflow-hidden lg:border-r lg:border-white/8">
                <div className="space-y-3 px-4 pt-3">
                  {statsStrip}
                  <div className="lg:hidden">{needsYouBlock}</div>
                </div>
                <div className="flex gap-2.5 px-4 pt-3 lg:px-4 lg:pt-3.5">
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search leads"
                    className="h-[42px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#1a1a1a] px-3.5 text-base text-[#f5f5f5] outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55 lg:h-9 lg:text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={() => setNewLeadOpen(true)}
                    className="h-[42px] shrink-0 rounded-xl bg-[#c4a35a] px-4 text-sm font-bold text-[#14100a] hover:bg-[#dcc084] lg:h-9 lg:px-3 lg:text-[12.5px]"
                  >
                    + Lead
                  </button>
                </div>
                <div className="flex gap-2 overflow-x-auto px-4 pb-0 pt-2.5 lg:hidden">
                  <select
                    value={filterPath}
                    onChange={(e) => setFilterPath(e.target.value as OfferPath | "all")}
                    className={filterSelectClass}
                    aria-label="Filter by path"
                  >
                    <option value="all">Path</option>
                    {OFFER_PATHS.map((p) => (
                      <option key={p} value={p}>
                        {OFFER_PATH_LABEL[p]}
                      </option>
                    ))}
                  </select>
                  <select
                    value={filterStage}
                    onChange={(e) => setFilterStage(e.target.value as LeadStatus | "all")}
                    className={filterSelectClass}
                    aria-label="Filter by stage"
                  >
                    <option value="all">Stage</option>
                    {LEAD_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                  <select
                    value={filterAi}
                    onChange={(e) => setFilterAi(e.target.value as "all" | "live" | "paused")}
                    className={filterSelectClass}
                    aria-label="Filter by AI"
                  >
                    <option value="all">AI</option>
                    <option value="live">AI live</option>
                    <option value="paused">AI paused</option>
                  </select>
                </div>
                <div className="min-h-0 flex-1 px-0 pt-2 lg:overflow-y-auto lg:pt-0">
                  <div className="lg:px-0">{contactsList}</div>
                </div>
              </div>
              <div className="hidden min-h-0 min-w-0 flex-1 flex-col lg:flex">{desktopThread}</div>
              {desktopDetails}
            </motion.div>
          )}

          {crmTab === "knowledge" && (
            <motion.div
              key="knowledge"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25, ease: easeOut }}
              className="crm-scroll-pane mx-auto flex min-h-0 w-full max-w-[820px] flex-1 flex-col space-y-4 overflow-y-auto px-4 py-4 lg:px-8"
            >
              <p className="text-sm leading-relaxed text-[#9a9590]">
                Paste talk tracks / markdown for Claude. Docs save and index without OpenAI —
                Anthropic has no embeddings API. One doc at a time; turn one off and it stops
                citing it.
              </p>
              <div className="flex flex-col gap-2.5">
                <input
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="Title (optional — e.g. Makeover pitch)"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#1a1a1a] px-3.5 text-base outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
                />
                <textarea
                  value={uploadText}
                  onChange={(e) => setUploadText(e.target.value)}
                  rows={10}
                  placeholder="Paste text or markdown here…"
                  className="min-h-[180px] w-full resize-y rounded-[14px] border border-white/10 bg-[#1a1a1a] px-3.5 py-3 font-mono text-base leading-relaxed outline-none placeholder:font-sans placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
                />
                <button
                  type="button"
                  disabled={uploadBusy || !uploadText.trim()}
                  onClick={() => uploadKnowledgePaste().catch(() => undefined)}
                  className="flex h-[46px] items-center justify-center rounded-xl bg-[#c4a35a] text-[14.5px] font-bold text-[#14100a] hover:bg-[#dcc084] disabled:cursor-not-allowed disabled:bg-[#c4a35a]/25 disabled:text-[#8a7c5f]"
                >
                  {uploadBusy ? "Saving & indexing…" : "Save text to knowledge"}
                </button>
                <label className="flex h-[46px] cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-transparent text-[14.5px] font-semibold text-[#e8e4de] hover:border-[#c4a35a]/50 hover:text-[#dcc084]">
                  {uploadBusy ? "Uploading…" : "Or add PDF / DOCX / TXT / MD"}
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.md,.markdown,application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="hidden"
                    disabled={uploadBusy}
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.target.value = "";
                      uploadKnowledge(file).catch(() => undefined);
                    }}
                  />
                </label>
                {docsError && <p className="text-sm text-[#cf7f7b]">{docsError}</p>}
              </div>

              <div>
                <div className="mb-2.5 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                  Active docs · {docs.length}
                </div>
                <div className="overflow-hidden rounded-2xl border border-white/8 bg-[#111]">
                  {docs.length === 0 && !docsError && (
                    <p className="px-4 py-10 text-center text-sm text-[#9a9590]">No documents yet.</p>
                  )}
                  {docs.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center gap-3 border-b border-white/[0.06] px-3.5 py-3.5 last:border-b-0"
                    >
                      <button
                        type="button"
                        onClick={() => openKnowledgeEditor(doc.id).catch(() => undefined)}
                        className="min-w-0 flex-1 text-left hover:opacity-90"
                      >
                        <p className="truncate text-[14.5px] font-semibold text-[#f0eeea]">
                          {doc.title}
                        </p>
                        <p className="truncate text-xs text-[#6f6a65]">{doc.filename}</p>
                        {doc.status === "ready" && (
                          <p className="mt-1 text-[11.5px] font-semibold text-[#8fcbb0]">
                            Ready · tap to edit
                          </p>
                        )}
                        {doc.status === "processing" && (
                          <p className="mt-1 text-[11.5px] font-semibold text-[#d9ac63]">
                            Processing…
                          </p>
                        )}
                        {doc.status === "failed" && (
                          <p className="mt-1 text-[11.5px] font-medium leading-snug text-[#cf7f7b]">
                            Failed{doc.error ? ` — ${doc.error}` : ""}
                          </p>
                        )}
                      </button>
                      {doc.status === "failed" && (
                        <button
                          type="button"
                          disabled={uploadBusy}
                          onClick={async () => {
                            setUploadBusy(true);
                            setDocsError(null);
                            try {
                              const res = await fetch("/api/admin/knowledge", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                credentials: "include",
                                body: JSON.stringify({ id: doc.id, action: "reindex" }),
                              });
                              const data = (await res.json().catch(() => ({}))) as {
                                error?: string;
                              };
                              if (!res.ok) throw new Error(data.error || "Reindex failed");
                              await loadDocs();
                            } catch (err) {
                              setDocsError(
                                err instanceof Error ? err.message : "Reindex failed",
                              );
                            } finally {
                              setUploadBusy(false);
                            }
                          }}
                          className="shrink-0 text-[12.5px] font-semibold text-[#dcc084]"
                        >
                          Retry
                        </button>
                      )}
                      <MotionToggle
                        on={doc.active}
                        label={doc.active ? "Deactivate document" : "Activate document"}
                        size="sm"
                        onToggle={async () => {
                          await fetch("/api/admin/knowledge", {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            credentials: "include",
                            body: JSON.stringify({ id: doc.id, active: !doc.active }),
                          });
                          await loadDocs();
                        }}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Delete ${doc.title}?`)) return;
                          await fetch("/api/admin/knowledge", {
                            method: "DELETE",
                            headers: { "Content-Type": "application/json" },
                            credentials: "include",
                            body: JSON.stringify({ id: doc.id }),
                          });
                          await loadDocs();
                        }}
                        className="text-[12.5px] font-semibold text-[#cf7f7b]"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}

          {crmTab === "settings" && (
            <motion.div
              key="settings"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25, ease: easeOut }}
              className="crm-scroll-pane mx-auto flex min-h-0 w-full max-w-[820px] flex-1 flex-col space-y-[22px] overflow-y-auto px-4 py-4 lg:space-y-[30px] lg:px-8"
            >
              <section className="space-y-2.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                  AI responses
                </h2>
                <div className="flex items-center gap-3.5 rounded-2xl border border-white/8 bg-[#1a1a1a] p-3.5 lg:gap-5 lg:rounded-[18px] lg:px-5 lg:py-[18px]">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14.5px] font-semibold text-[#f0eeea] lg:text-[15px]">
                      Auto-reply to new SMS
                    </p>
                    <p className="mt-1 text-[12.5px] leading-snug text-[#9a9590] lg:text-[13px]">
                      Off means leads wait for you — unless you enable AI on a
                      specific contact to test.
                      {aiEnvKill ? " Env kill-switch overrides this." : ""}
                    </p>
                  </div>
                  <MotionToggle
                    on={aiEnabled && !aiEnvKill}
                    disabled={aiBusy || aiEnvKill}
                    label="Toggle AI responses"
                    onToggle={() => toggleGlobalAi().catch(() => undefined)}
                  />
                </div>
              </section>

              <section className="space-y-2.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                  Revenue audit unlock codes
                </h2>
                <div className="rounded-2xl border border-white/8 bg-[#1a1a1a] p-3.5 lg:rounded-[18px] lg:p-5">
                  <p className="text-[14.5px] font-semibold text-[#f0eeea]">
                    One-time client codes
                  </p>
                  <p className="mt-1 text-[12.5px] leading-snug text-[#9a9590]">
                    Create a unique code (e.g. DANIEL2026). It unlocks the full
                    audit once — after that it cannot be reused.
                  </p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-[1.2fr_1fr_auto]">
                    <input
                      type="text"
                      value={unlockCodeDraft}
                      onChange={(e) => setUnlockCodeDraft(e.target.value)}
                      placeholder="DANIEL2026"
                      className="h-11 w-full rounded-xl border border-white/10 bg-[#0c0c0c] px-3.5 text-base uppercase outline-none placeholder:normal-case placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
                    />
                    <input
                      type="text"
                      value={unlockLabelDraft}
                      onChange={(e) => setUnlockLabelDraft(e.target.value)}
                      placeholder="Client name (optional)"
                      className="h-11 w-full rounded-xl border border-white/10 bg-[#0c0c0c] px-3.5 text-base outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
                    />
                    <button
                      type="button"
                      disabled={unlockBusy || unlockCodeDraft.trim().length < 4}
                      onClick={() => createUnlockCode().catch(() => undefined)}
                      className="h-11 rounded-xl bg-[#c4a35a] px-4 text-sm font-bold text-[#14100a] hover:bg-[#dcc084] disabled:cursor-not-allowed disabled:bg-[#c4a35a]/25 disabled:text-[#8a7c5f]"
                    >
                      {unlockBusy ? "Saving…" : "Create"}
                    </button>
                  </div>
                  {unlockMsg && (
                    <p className="mt-2 text-sm text-[#9a9590]">{unlockMsg}</p>
                  )}
                  <div className="mt-4 space-y-2">
                    {unlockCodes.length === 0 ? (
                      <p className="text-[12.5px] text-[#7d7873]">No codes yet.</p>
                    ) : (
                      unlockCodes.map((row) => (
                        <div
                          key={row.id}
                          className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-white/6 bg-[#0c0c0c] px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="font-mono text-[13.5px] font-semibold tracking-wide text-[#f0eeea]">
                              {row.code}
                              {row.label ? (
                                <span className="ml-2 font-sans text-[12px] font-medium text-[#9a9590]">
                                  · {row.label}
                                </span>
                              ) : null}
                            </p>
                            <p className="mt-0.5 text-[11.5px] text-[#7d7873]">
                              {row.redeemed_at
                                ? `Used ${new Date(row.redeemed_at).toLocaleString()}${
                                    row.redeemed_by_email
                                      ? ` · ${row.redeemed_by_email}`
                                      : ""
                                  }`
                                : `Available · created ${new Date(row.created_at).toLocaleDateString()}`}
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ${
                              row.redeemed_at
                                ? "bg-white/6 text-[#9a9590]"
                                : "bg-[#c4a35a]/18 text-[#dcc084]"
                            }`}
                          >
                            {row.redeemed_at ? "Used" : "Open"}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>

              <section className="space-y-2.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                  CRM calls
                </h2>
                <div className="rounded-2xl border border-white/8 bg-[#1a1a1a] p-3.5 lg:rounded-[18px] lg:p-5">
                  <p className="text-[14.5px] font-semibold text-[#f0eeea]">
                    Whose phone rings first (operator)
                  </p>
                  <p className="mt-1 text-[12.5px] leading-snug text-[#9a9590]">
                    CRM call rings this number first — typically the MRG business line
                    (647-381-7325) or your cell. Do not use the Twilio SMS number
                    (+1 289-672-4026). Whoever answers is connected to the lead.
                    &quot;Dial from this phone&quot; opens the normal phone app to the
                    client&apos;s number with no recording.
                  </p>
                  <label className="mt-3 block">
                    <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.1em] text-[#7d7873]">
                      Callback phone
                    </span>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={operatorPhoneDraft}
                      onChange={(e) => setOperatorPhoneDraft(e.target.value)}
                      placeholder="e.g. 4165550199"
                      className="h-11 w-full rounded-xl border border-white/10 bg-[#0c0c0c] px-3.5 text-base outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={
                      operatorBusy ||
                      operatorPhoneDraft.trim() === operatorCallbackPhone.trim()
                    }
                    onClick={() => saveOperatorCallbackPhone().catch(() => undefined)}
                    className="mt-3 h-11 w-full rounded-xl bg-[#c4a35a] text-sm font-bold text-[#14100a] hover:bg-[#dcc084] disabled:cursor-not-allowed disabled:bg-[#c4a35a]/25 disabled:text-[#8a7c5f]"
                  >
                    {operatorBusy ? "Saving…" : "Save callback phone"}
                  </button>
                  {operatorMsg && (
                    <p className="mt-2 text-sm text-[#9a9590]">{operatorMsg}</p>
                  )}
                </div>
              </section>

              <section className="space-y-2.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                  New lead text alerts
                </h2>
                <div className="rounded-2xl border border-white/8 bg-[#1a1a1a] p-3.5 lg:rounded-[18px] lg:p-5">
                  <div className="flex items-center gap-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[14.5px] font-semibold text-[#f0eeea]">
                        SMS when a lead comes in
                      </p>
                      <p className="mt-1 text-[12.5px] leading-snug text-[#9a9590]">
                        “New MRG Lead” + details + link to that contact.
                      </p>
                    </div>
                    <MotionToggle
                      on={notifySmsEnabled}
                      disabled={notifyBusy}
                      label="Toggle new lead SMS alerts"
                      onToggle={() =>
                        saveNotifySettings({
                          lead_notify_sms_enabled: !notifySmsEnabled,
                        }).catch(() => undefined)
                      }
                    />
                  </div>

                  {notifyRecipients.length > 0 && (
                    <div className="mt-3.5 overflow-hidden rounded-[14px] border border-white/8 bg-[#111]">
                      {notifyRecipients.map((person) => (
                        <div
                          key={person.id}
                          className="flex items-center gap-3 border-b border-white/[0.06] px-3.5 py-3 last:border-b-0"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14.5px] font-semibold text-[#f0eeea]">
                              {person.name || "Unnamed"}
                            </p>
                            <p className="truncate text-[12.5px] text-[#9a9590]">{person.phone}</p>
                            {person.welcome_sent_at ? (
                              <p className="mt-0.5 text-[11px] font-semibold text-[#8fcbb0]">
                                Verified
                              </p>
                            ) : (
                              <p className="mt-0.5 text-[11px] text-[#d9ac63]">
                                Re-save with a name to verify
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={notifyBusy}
                            onClick={() => removeNotifyPerson(person.id).catch(() => undefined)}
                            className="shrink-0 text-[12.5px] font-semibold text-[#cf7f7b] disabled:opacity-40"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-3.5 space-y-2.5">
                    <label className="block">
                      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                        Name
                      </span>
                      <input
                        value={notifyDraftName}
                        onChange={(e) => setNotifyDraftName(e.target.value)}
                        placeholder="First name"
                        autoComplete="name"
                        className="h-11 w-full rounded-xl border border-white/10 bg-[#0c0c0c] px-3.5 text-sm outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                        Number
                      </span>
                      <input
                        value={notifyDraftPhone}
                        onChange={(e) => setNotifyDraftPhone(e.target.value)}
                        placeholder="+1…"
                        inputMode="tel"
                        autoComplete="tel"
                        className="h-11 w-full rounded-xl border border-white/10 bg-[#0c0c0c] px-3.5 text-sm outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={
                        notifyBusy || !notifyDraftName.trim() || !notifyDraftPhone.trim()
                      }
                      onClick={() => saveNotifyPerson().catch(() => undefined)}
                      className="h-11 w-full rounded-xl bg-[#c4a35a] text-sm font-bold text-[#14100a] hover:bg-[#dcc084] disabled:cursor-not-allowed disabled:bg-[#c4a35a]/25 disabled:text-[#8a7c5f]"
                    >
                      {notifyBusy ? "Saving…" : "Save"}
                    </button>
                  </div>

                  <p className="mt-2.5 text-[12.5px] leading-relaxed text-[#6f6a65]">
                    Saving verifies the number with a one-time welcome text. Add each person
                    separately.
                  </p>
                  {notifyMsg && <p className="mt-2 text-sm text-[#9a9590]">{notifyMsg}</p>}
                </div>
              </section>

              <section className="space-y-2.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                  Paste Meta lead
                </h2>
                <div className="lg:grid lg:grid-cols-[1fr_320px] lg:items-start lg:gap-5">
                  <div className="space-y-3">
                    <textarea
                      value={paste}
                      onChange={(e) => {
                        setPaste(e.target.value);
                        setPastePreview(null);
                        setPasteResult(null);
                      }}
                      rows={7}
                      placeholder="Paste the CSV header + one row"
                      className="h-[150px] w-full resize-none rounded-[14px] border border-white/10 bg-[#1a1a1a] px-3.5 py-3 font-mono text-[12.5px] leading-relaxed outline-none placeholder:text-[#6f6a65] focus:border-[#c4a35a]/55 lg:min-h-[180px] lg:rounded-2xl"
                    />
                    <div className="flex gap-2.5 lg:gap-3">
                      <button
                        type="button"
                        disabled={pasteBusy || !paste.trim()}
                        onClick={() => previewPaste().catch(() => undefined)}
                        className="h-11 flex-1 rounded-xl border border-white/10 bg-transparent text-sm font-semibold text-[#e8e4de] hover:border-[#c4a35a]/50 hover:text-[#dcc084] disabled:opacity-50 lg:flex-none lg:px-[22px]"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        disabled={pasteBusy || !paste.trim() || Boolean(pastePreview?.duplicate)}
                        onClick={() => importPaste().catch(() => undefined)}
                        className={`h-11 flex-1 rounded-xl text-sm font-bold disabled:cursor-not-allowed lg:flex-none lg:px-[22px] ${
                          paste.trim() && !pastePreview?.duplicate
                            ? "bg-[#c4a35a] text-[#14100a] hover:bg-[#dcc084]"
                            : "bg-[#c4a35a]/25 text-[#8a7c5f]"
                        }`}
                      >
                        Import lead
                      </button>
                    </div>
                    <p className="text-[12.5px] leading-relaxed text-[#6f6a65]">
                      New Meta leads auto-import via Make.com. Paste is for one-offs. CSV = header +
                      one row.
                    </p>
                    {pasteError && <p className="text-sm text-[#cf7f7b]">{pasteError}</p>}
                    {pasteResult && <p className="text-sm text-[#8fcbb0]">{pasteResult}</p>}
                  </div>

                  {pastePreview && (
                    <div className="mt-3 space-y-3 lg:mt-0">
                      <div className="overflow-hidden rounded-2xl border border-white/8 bg-[#111] lg:rounded-[18px]">
                        <div className="border-b border-white/[0.06] px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                          Preview
                        </div>
                        {(
                          [
                            ["Name", pastePreview.parsed.name || "—"],
                            ["Phone", pastePreview.parsed.phone || "—"],
                            ["Email", pastePreview.parsed.email || "—"],
                            ["City", pastePreview.parsed.address || "—"],
                            ["Airbnb", listingShort(pastePreview.parsed.hasListing)],
                            [
                              "Listing URL",
                              pastePreview.parsed.listingTitle
                                ? pastePreview.parsed.listingTitle.length > 42
                                  ? `${pastePreview.parsed.listingTitle.slice(0, 42)}…`
                                  : pastePreview.parsed.listingTitle
                                : "—",
                            ],
                            [
                              "Form / ad",
                              [
                                pastePreview.parsed.rawAnswers?.campaign_name,
                                pastePreview.parsed.rawAnswers?.ad_name,
                                pastePreview.parsed.rawAnswers?.form_name,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "—",
                            ],
                            [
                              "Offer path",
                              OFFER_PATH_LABEL[pastePreview.parsed.offerPath] ||
                                pastePreview.parsed.offerPath,
                            ],
                            [
                              "Process",
                              pastePreview.parsed.propertyStage
                                ? STAGE_LABEL[pastePreview.parsed.propertyStage] ||
                                  pastePreview.parsed.propertyStage
                                : "—",
                            ],
                            ["Pipeline", STATUS_LABEL[pastePreview.decision.status]],
                            ["Decision", pastePreview.decision.reason],
                          ] as const
                        ).map(([k, v]) => (
                          <div
                            key={k}
                            className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-3.5 py-2.5 last:border-b-0"
                          >
                            <span className="text-[13.5px] text-[#9a9590]">{k}</span>
                            <span className="text-right text-[13.5px] font-semibold text-[#f0eeea]">
                              {v}
                            </span>
                          </div>
                        ))}
                      </div>
                      {pastePreview.parsed.warnings?.length > 0 && (
                        <div className="flex gap-2.5 rounded-[14px] border border-[rgba(201,154,75,0.26)] bg-[rgba(201,154,75,0.07)] px-3.5 py-3">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#c99a4b]" />
                          <ul className="space-y-1 text-[13px] leading-relaxed text-[#d9ac63]">
                            {pastePreview.parsed.warnings.map((w) => (
                              <li key={w}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {pastePreview.duplicate && (
                        <p className="text-sm text-[#d9ac63]">
                          Duplicate of {pastePreview.duplicate.name} (
                          {pastePreview.duplicate.status}).
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <button
                type="button"
                onClick={logout}
                className="h-11 w-full rounded-xl border border-white/10 text-sm font-semibold text-[#9a9590] hover:text-[#f5f5f5]"
              >
                Log out
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
      </div>

      {editDocId && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/62 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-10 sm:items-center"
          onClick={closeKnowledgeEditor}
        >
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: easeOut }}
            className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[26px] border border-white/10 bg-[#151515]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mt-2.5 h-1 w-[38px] shrink-0 rounded-full bg-white/18 sm:hidden" />
            <div className="flex items-center justify-between gap-3 border-b border-white/8 px-4 py-3.5">
              <h2 className="text-[17px] font-semibold text-[#f5f5f5]">Edit knowledge</h2>
              <button
                type="button"
                onClick={closeKnowledgeEditor}
                disabled={editBusy}
                className="text-[13px] font-medium text-[#9a9590] hover:text-[#f5f5f5] disabled:opacity-40"
              >
                Close
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
              {editBusy && !editText && !editError ? (
                <p className="py-10 text-center text-sm text-[#9a9590]">Loading…</p>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                      Title
                    </span>
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      disabled={editBusy}
                      className="h-11 w-full rounded-xl border border-white/10 bg-[#1a1a1a] px-3.5 text-base outline-none focus:border-[#c4a35a]/55 disabled:opacity-50"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5e5a56]">
                      Content
                    </span>
                    <textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      disabled={editBusy}
                      rows={16}
                      className="min-h-[240px] w-full resize-y rounded-[14px] border border-white/10 bg-[#1a1a1a] px-3.5 py-3 font-mono text-base leading-relaxed outline-none focus:border-[#c4a35a]/55 disabled:opacity-50"
                    />
                  </label>
                  {editError && <p className="text-sm text-[#cf7f7b]">{editError}</p>}
                </>
              )}
            </div>
            <div className="flex shrink-0 gap-2.5 border-t border-white/8 px-4 py-3.5">
              <button
                type="button"
                onClick={closeKnowledgeEditor}
                disabled={editBusy}
                className="h-11 flex-1 rounded-xl border border-white/10 text-sm font-semibold text-[#9a9590] hover:text-[#f5f5f5] disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={editBusy || !editText.trim()}
                onClick={() => saveKnowledgeEditor().catch(() => undefined)}
                className="h-11 flex-1 rounded-xl bg-[#c4a35a] text-sm font-bold text-[#14100a] hover:bg-[#dcc084] disabled:cursor-not-allowed disabled:bg-[#c4a35a]/25 disabled:text-[#8a7c5f]"
              >
                {editBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {copyFlash && (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-4">
          <p className="rounded-xl border border-white/10 bg-[#151515] px-4 py-2 text-sm text-[#f5f5f5]">
            {copyFlash}
          </p>
        </div>
      )}

      <AnimatePresence>
        {actionLead && (
          <motion.div
            key="actions"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-black/62"
            onClick={() => setActionLeadId(null)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "40%" }}
              transition={{ duration: 0.38, ease: [0.22, 0.9, 0.28, 1] }}
              className="absolute inset-x-0 bottom-0 rounded-t-[26px] border-t border-white/10 bg-[#151515] px-[18px] pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-2.5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mx-auto mb-3.5 h-1 w-[38px] rounded-full bg-white/18" />
              <div className="mb-4">
                <p className="text-base font-semibold leading-snug text-[#f5f5f5]">
                  {actionLead.name || "Contact"}
                </p>
                <p className="mt-0.5 truncate text-[13px] text-[#9a9590]">
                  {OFFER_PATH_LABEL[actionLead.offer_path]} · {STATUS_LABEL[actionLead.status]}
                </p>
              </div>
              <div className="mb-3 overflow-hidden rounded-[14px] border border-white/8 bg-white/8">
                <button
                  type="button"
                  disabled={saving || aiEnvKill}
                  onClick={() => {
                    const live =
                      !actionLead.ai_paused &&
                      (aiEffective || Boolean(actionLead.ai_force_on));
                    const canResume =
                      actionLead.ai_paused &&
                      (aiEffective || Boolean(actionLead.ai_force_on));
                    const body = live
                      ? { aiPaused: true }
                      : canResume
                        ? { aiPaused: false }
                        : { aiForceOn: true };
                    patchLeadById(actionLead.id, body)
                      .then(() => setActionLeadId(null))
                      .catch(() => undefined);
                  }}
                  className="flex w-full items-center justify-between bg-[#1a1a1a] px-3.5 py-3.5 text-left text-[14.5px] font-medium text-[#e8e4de] hover:bg-[#212121] disabled:opacity-40"
                >
                  <span>
                    {!actionLead.ai_paused &&
                    (aiEffective || actionLead.ai_force_on)
                      ? "Take over"
                      : actionLead.ai_paused &&
                          (aiEffective || actionLead.ai_force_on)
                        ? "Resume AI"
                        : "Enable AI for this lead"}
                  </span>
                  <span className="text-[13px] font-normal text-[#6f6a65]">
                    {!actionLead.ai_paused &&
                    (aiEffective || actionLead.ai_force_on)
                      ? "Pause AI"
                      : actionLead.ai_paused &&
                          (aiEffective || actionLead.ai_force_on)
                        ? "AI on"
                        : "Test only"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    convertLeadToOpsClient(actionLead);
                    setActionLeadId(null);
                  }}
                  className="flex w-full items-center justify-between border-t border-white/8 bg-[#1a1a1a] px-3.5 py-3.5 text-left text-[14.5px] font-semibold text-[#c4a35a] hover:bg-[#212121]"
                >
                  <span>Create client & send contract</span>
                  <span className="text-[13px] font-normal text-[#9a9590]">OPS →</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    patchLeadById(actionLead.id, { markBooked: true })
                      .then(() => setActionLeadId(null))
                      .catch(() => undefined);
                  }}
                  className="flex w-full items-center justify-between border-t border-white/8 bg-[#1a1a1a] px-3.5 py-3.5 text-left text-[14.5px] font-medium text-[#e8e4de] hover:bg-[#212121]"
                >
                  <span>Mark booked</span>
                  <span className="text-[13px] font-normal text-[#6f6a65]" />
                </button>
                {leadPhoneUsable(actionLead.phone) && (
                  <button
                    type="button"
                    disabled={callBusy || !operatorCallbackPhone}
                    onClick={() => {
                      startCrmCall(actionLead.id)
                        .then(() => setActionLeadId(null))
                        .catch(() => undefined);
                    }}
                    className="flex w-full flex-col gap-1 border-t border-white/8 bg-[#1a1a1a] px-3.5 py-3.5 text-left hover:bg-[#212121] disabled:opacity-40"
                  >
                    <span className="flex w-full items-center justify-between gap-3">
                      <span className="text-[14.5px] font-medium text-[#e8e4de]">
                        {callBusy
                          ? "Starting…"
                          : actionLeadPreCallDone
                            ? "CRM call again"
                            : "CRM call (recorded)"}
                      </span>
                      <span className="text-[13px] font-normal text-[#6f6a65]">
                        {leadPhoneUsable(actionLead.phone)
                          ? `You ${actionLead.phone}`
                          : "Add lead phone"}
                      </span>
                    </span>
                    <span className="text-[12.5px] leading-snug text-[#7d7873]">
                      {actionLeadPreCallDone
                        ? `Rings you first, then connects ${actionLead.phone}. No new text. Recorded.`
                        : `Texts lead once, rings you first, then connects them. Recorded for notes.`}
                    </span>
                  </button>
                )}
                {telHref(actionLead.phone) && leadPhoneUsable(actionLead.phone) && (
                  <a
                    href={telHref(actionLead.phone)!}
                    className="flex w-full flex-col gap-1 border-t border-white/8 bg-[#1a1a1a] px-3.5 py-3.5 text-left hover:bg-[#212121]"
                    onClick={() => setActionLeadId(null)}
                  >
                    <span className="flex w-full items-center justify-between gap-3">
                      <span className="text-[14.5px] font-medium text-[#e8e4de]">
                        Dial from this phone
                      </span>
                      <span className="text-[13px] font-normal text-[#6f6a65]">
                        {actionLead.phone}
                      </span>
                    </span>
                    <span className="text-[12.5px] leading-snug text-[#7d7873]">
                      Opens your phone app — no recording or CRM notes
                    </span>
                  </a>
                )}
                {actionLead.phone && (
                  <button
                    type="button"
                    onClick={() => {
                      copyPhone(actionLead.phone).catch(() => undefined);
                      setActionLeadId(null);
                    }}
                    className="flex w-full items-center justify-between border-t border-white/8 bg-[#1a1a1a] px-3.5 py-3.5 text-left text-[14.5px] font-medium text-[#e8e4de] hover:bg-[#212121]"
                  >
                    <span>Copy phone</span>
                    <span className="text-[13px] font-normal text-[#6f6a65]" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openLead(actionLead.id)}
                  className="flex w-full items-center justify-between border-t border-white/8 bg-[#1a1a1a] px-3.5 py-3.5 text-left text-[14.5px] font-medium text-[#e8e4de] hover:bg-[#212121]"
                >
                  <span>Open chat</span>
                  <span className="text-[13px] font-normal text-[#6f6a65]" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setActionLeadId(null)}
                className="h-[46px] w-full rounded-xl border border-white/10 bg-transparent text-sm font-semibold text-[#9a9590] hover:text-[#f5f5f5]"
              >
                Cancel
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-white/8 bg-[rgba(12,12,12,0.94)] pb-[max(1.1rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-[12px] lg:hidden">
        <div className="mx-auto grid max-w-[1000px] grid-cols-3 lg:flex lg:justify-center">
          {(
            [
              ["contacts", "Inbox"],
              ["knowledge", "Knowledge"],
              ["settings", "Settings"],
            ] as const
          ).map(([id, label]) => {
            const active = crmTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => goCrmTab(id)}
                className="relative flex flex-col items-center gap-1.5 px-0 py-1.5 lg:w-[120px]"
              >
                <span className="relative inline-flex items-center justify-center">
                  <span
                    className={`text-xs lg:text-[13px] ${
                      active
                        ? "font-semibold text-[#c4a35a]"
                        : "font-medium text-[#6f6a65]"
                    }`}
                  >
                    {label}
                  </span>
                  {id === "contacts" && unreadCount > 0 ? (
                    <span
                      className="absolute -right-4 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#c4a35a] px-1 text-[9px] font-bold tabular-nums text-[#0a0a0a]"
                      aria-label={`${unreadCount} unread`}
                    >
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  ) : null}
                </span>
                <span
                  className={`h-[5px] w-[5px] rounded-full ${
                    active ? "bg-[#c4a35a]" : "bg-transparent"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </nav>
    </motion.div>
  );
}
