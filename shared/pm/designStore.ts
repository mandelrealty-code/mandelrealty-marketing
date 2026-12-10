/**
 * Designer workspace: furniture plans and upgrades, from brief to delivered.
 * One store, three audiences: the designer (own projects only, no owner contact or billing), partners
 * (Shane and Ryan, everything) and the client (a token link, the chosen items only).
 * Nothing here ever emails or texts a client. Partners copy the link and send it themselves.
 */

import { getSupabaseAdmin } from "../supabase.js";
import { getIntakeProgress } from "./intakeProgress.js";

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

export type DesignActor = { role: "partner" | "designer"; name: string };

export const DESIGN_STEPS = ["Brief", "Review inputs", "Shopping report", "Approval", "Client confirms", "Ordering", "Delivered"] as const;

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const dateOrNull = (v: unknown): string | null => {
  const s = str(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

export type DesignOption = { id: string; rank: number; store: string; link: string; price: number; note: string };
export type DesignLine = {
  id: string;
  room: string;
  name: string;
  why: string;
  qty: number;
  pickRank: number | null;
  partnerFlag: string;
  clientDecision: "yes" | "no" | null;
  clientComment: string;
  orderStatus: "todo" | "ordered" | "shipped" | "delivered";
  orderRef: string;
  expectedOn: string | null;
  receivedBy: string;
  receivedOn: string | null;
  options: DesignOption[];
  /** Cost of the chosen option (or the 1st choice until one is chosen) times the quantity. */
  cost: number;
};

function mapOption(r: Row): DesignOption {
  return { id: str(r.id), rank: num(r.rank), store: str(r.store), link: str(r.link), price: num(r.price), note: str(r.note) };
}

function mapLine(r: Row, options: DesignOption[]): DesignLine {
  const opts = options.filter((o) => o.rank >= 1).sort((a, b) => a.rank - b.rank);
  const pickRank = r.pick_rank == null ? null : num(r.pick_rank);
  const chosen = (pickRank != null ? opts.find((o) => o.rank === pickRank) : null) || opts[0] || null;
  const qty = Math.max(1, Math.round(num(r.qty)) || 1);
  return {
    id: str(r.id),
    room: str(r.room),
    name: str(r.name),
    why: str(r.why),
    qty,
    pickRank,
    partnerFlag: str(r.partner_flag),
    clientDecision: r.client_decision === "yes" || r.client_decision === "no" ? r.client_decision : null,
    clientComment: str(r.client_comment),
    orderStatus: (["todo", "ordered", "shipped", "delivered"].includes(str(r.order_status)) ? str(r.order_status) : "todo") as DesignLine["orderStatus"],
    orderRef: str(r.order_ref),
    expectedOn: dateOrNull(r.expected_on),
    receivedBy: str(r.received_by),
    receivedOn: dateOrNull(r.received_on),
    options: opts,
    cost: chosen ? chosen.price * qty : 0,
  };
}

export type DesignProject = {
  id: string;
  unitId: string | null;
  clientId: string | null;
  address: string;
  clientLabel: string;
  kind: "full" | "upgrade";
  designer: string;
  budget: number;
  beds: number | null;
  guests: number | null;
  plan: string;
  reason: string;
  goal: string;
  floorPlanUrl: string;
  floorPlanApp: string;
  floorPlanNote: string;
  measurements: { room: string; size: string }[];
  dueOn: string | null;
  step: number;
  submittedAt: string | null;
  approvedAt: string | null;
  approvedBy: string;
  sentToClientAt: string | null;
  clientConfirmedAt: string | null;
  partnerNote: string;
  installedOn: string | null;
  impact: Record<string, unknown>;
  createdAt: string;
  /** Partners only. */
  clientToken?: string;
};

function mapProject(r: Row, partner: boolean): DesignProject {
  const m = Array.isArray(r.measurements) ? (r.measurements as Row[]) : [];
  const p: DesignProject = {
    id: str(r.id),
    unitId: r.unit_id ? str(r.unit_id) : null,
    clientId: r.client_id ? str(r.client_id) : null,
    address: str(r.address),
    clientLabel: str(r.client_label),
    kind: r.kind === "upgrade" ? "upgrade" : "full",
    designer: str(r.designer),
    budget: num(r.budget),
    beds: r.beds == null ? null : num(r.beds),
    guests: r.guests == null ? null : num(r.guests),
    plan: str(r.plan),
    reason: str(r.reason),
    goal: str(r.goal),
    floorPlanUrl: str(r.floor_plan_url),
    floorPlanApp: str(r.floor_plan_app),
    floorPlanNote: str(r.floor_plan_note),
    measurements: m.map((x) => ({ room: str(x.room), size: str(x.size) })).filter((x) => x.room || x.size),
    dueOn: dateOrNull(r.due_on),
    step: Math.min(6, Math.max(0, Math.round(num(r.step)))),
    submittedAt: r.submitted_at ? str(r.submitted_at) : null,
    approvedAt: r.approved_at ? str(r.approved_at) : null,
    approvedBy: str(r.approved_by),
    sentToClientAt: r.sent_to_client_at ? str(r.sent_to_client_at) : null,
    clientConfirmedAt: r.client_confirmed_at ? str(r.client_confirmed_at) : null,
    partnerNote: str(r.partner_note),
    installedOn: dateOrNull(r.installed_on),
    impact: r.impact && typeof r.impact === "object" ? (r.impact as Record<string, unknown>) : {},
    createdAt: str(r.created_at),
  };
  if (partner) p.clientToken = str(r.client_token);
  return p;
}

async function linesFor(projectIds: string[]): Promise<Map<string, DesignLine[]>> {
  const out = new Map<string, DesignLine[]>();
  if (!projectIds.length) return out;
  const { data: lr, error } = await db().from("design_lines").select("*").in("project_id", projectIds).order("sort", { ascending: true }).order("created_at", { ascending: true });
  if (error) throw error;
  const lines = (lr ?? []) as Row[];
  const lineIds = lines.map((l) => str(l.id));
  const opts = new Map<string, DesignOption[]>();
  if (lineIds.length) {
    const { data: or, error: oe } = await db().from("design_options").select("*").in("line_id", lineIds);
    if (oe) throw oe;
    for (const o of (or ?? []) as Row[]) {
      const k = str(o.line_id);
      opts.set(k, [...(opts.get(k) ?? []), mapOption(o)]);
    }
  }
  for (const l of lines) {
    const pid = str(l.project_id);
    out.set(pid, [...(out.get(pid) ?? []), mapLine(l, opts.get(str(l.id)) ?? [])]);
  }
  return out;
}

export function totalCost(lines: DesignLine[]): number {
  return lines.reduce((t, l) => t + l.cost, 0);
}

/** One plain-words status per project, in the viewer's own terms. */
export function statusText(p: DesignProject, lines: DesignLine[], role: "partner" | "designer"): { text: string; mine: boolean } {
  const d = role === "designer";
  const flagged = lines.some((l) => l.partnerFlag);
  const declined = lines.some((l) => l.clientDecision === "no");
  const delivered = lines.length > 0 && lines.every((l) => l.orderStatus === "delivered");
  switch (p.step) {
    case 0:
      return { text: d ? "Your move: read the brief" : "Waiting for the designer to start", mine: d };
    case 1:
      return { text: d ? "Your move: review the inputs" : "Designer is reviewing inputs", mine: d };
    case 2:
      if (flagged || declined) return { text: d ? "Your move: fix the flagged items" : "Back with the designer", mine: d };
      return { text: d ? "Your move: finish the shopping report" : "Designer is building the report", mine: d };
    case 3:
      return { text: d ? "Waiting for Shane and Ryan" : "Your move: review and approve", mine: !d };
    case 4:
      if (!p.sentToClientAt) return { text: d ? "Approved. Waiting to go to the client" : "Your move: send the link to the client", mine: !d };
      return { text: "Waiting for the client", mine: false };
    case 5:
      return { text: delivered ? "Everything arrived" : "Ordering and delivery", mine: d };
    default:
      return { text: "Delivered", mine: false };
  }
}

export type ProjectSummary = {
  project: DesignProject;
  lineCount: number;
  spent: number;
  status: string;
  mine: boolean;
};

export async function listProjects(actor: DesignActor): Promise<ProjectSummary[]> {
  let q = db().from("design_projects").select("*").eq("archived", false).order("created_at", { ascending: false });
  if (actor.role === "designer") q = q.eq("designer", actor.name);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  const lines = await linesFor(rows.map((r) => str(r.id)));
  return rows.map((r) => {
    const p = mapProject(r, actor.role === "partner");
    const ls = lines.get(p.id) ?? [];
    const s = statusText(p, ls, actor.role);
    return { project: p, lineCount: ls.length, spent: totalCost(ls), status: s.text, mine: s.mine };
  });
}

async function loadRow(id: string, actor: DesignActor): Promise<Row> {
  const { data, error } = await db().from("design_projects").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Project not found.");
  const row = data as Row;
  if (actor.role === "designer" && str(row.designer) !== actor.name) throw new Error("Project not found.");
  return row;
}

export async function getProject(id: string, actor: DesignActor): Promise<{ project: DesignProject; lines: DesignLine[]; spent: number; status: string; mine: boolean }> {
  const row = await loadRow(id, actor);
  const p = mapProject(row, actor.role === "partner");
  const lines = (await linesFor([p.id])).get(p.id) ?? [];
  const s = statusText(p, lines, actor.role);
  return { project: p, lines, spent: totalCost(lines), status: s.text, mine: s.mine };
}

/**
 * Everything the designer needs to know about the unit: the whole onboarding checklist the onboarder walked,
 * read-only. No owner contact, no billing. Empty when the unit is not linked to a Stravo property yet.
 */
export async function projectInputs(id: string, actor: DesignActor) {
  const row = await loadRow(id, actor);
  const unitId = row.unit_id ? str(row.unit_id) : "";
  if (!unitId) return { linked: false as const, reason: "This project is not linked to an onboarding unit, so there is no checklist to show." };
  const { data: unit } = await db().from("onboarding_units").select("address, unit_type, plan, furniture_budget").eq("id", unitId).maybeSingle();
  let intake;
  try {
    intake = await getIntakeProgress(unitId);
  } catch (e) {
    return { linked: true as const, unit: unit ?? null, checklist: null, reason: e instanceof Error ? e.message : "Checklist not available yet." };
  }
  const bySection = new Map<string, { id: string; name: string; items: { label: string; value: string; kind: string; photo: string | null }[] }>();
  for (const a of intake.recentActivity) {
    const sec = bySection.get(a.sectionId) ?? { id: a.sectionId, name: intake.sectionProgress[a.sectionId]?.name || a.sectionId, items: [] };
    sec.items.push({ label: a.label, value: a.kind === "flag" ? `${a.flagType || "Flag"}: ${a.flagNote || ""}`.trim() : a.kind === "skip" ? "Skipped" : str(a.answerValue), kind: a.kind, photo: a.photoUrl });
    bySection.set(a.sectionId, sec);
  }
  return {
    linked: true as const,
    unit: unit ?? null,
    checklist: {
      answered: intake.answeredItems,
      total: intake.totalItems,
      sections: [...bySection.values()],
      flags: intake.flags.map((f) => ({ id: f.id, section: f.sectionLabel, name: f.name, type: f.type, note: f.note, photo: f.photoUrl })),
      photos: intake.photos.map((p) => ({ section: p.sectionLabel, label: p.label, url: p.url })),
    },
  };
}

const PROJECT_FIELDS: Record<string, "s" | "n" | "d" | "j"> = {
  address: "s", client_label: "s", kind: "s", designer: "s", budget: "n", beds: "n", guests: "n", plan: "s", reason: "s", goal: "s",
  floor_plan_url: "s", floor_plan_app: "s", floor_plan_note: "s", measurements: "j", due_on: "d", partner_note: "s", installed_on: "d",
};
const DESIGNER_FIELDS = new Set(["floor_plan_url", "floor_plan_app", "floor_plan_note", "measurements"]);

function pickFields(patch: Record<string, unknown>, allowed: (k: string) => boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, kind] of Object.entries(PROJECT_FIELDS)) {
    if (!(k in patch) || !allowed(k)) continue;
    const v = patch[k];
    if (kind === "s") out[k] = str(v);
    else if (kind === "n") out[k] = v === "" || v == null ? (k === "budget" ? 0 : null) : num(v);
    else if (kind === "d") out[k] = dateOrNull(v);
    else out[k] = Array.isArray(v) ? v.map((x) => ({ room: str((x as Row).room), size: str((x as Row).size) })).filter((x) => x.room || x.size) : [];
  }
  if ("kind" in out && out.kind !== "full" && out.kind !== "upgrade") out.kind = "full";
  return out;
}

function needPartner(actor: DesignActor) {
  if (actor.role !== "partner") throw new Error("Only Shane and Ryan can do that.");
}

async function touch(id: string, patch: Record<string, unknown>) {
  const { error } = await db().from("design_projects").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

/** A designer may edit lines only while the report is theirs: before it is submitted, or when it came back. */
function designerCanEdit(p: DesignProject): boolean {
  return p.step <= 2;
}

async function lineProject(lineId: string, actor: DesignActor): Promise<{ project: DesignProject; line: Row }> {
  const { data, error } = await db().from("design_lines").select("*").eq("id", lineId).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Line not found.");
  const line = data as Row;
  const row = await loadRow(str(line.project_id), actor);
  return { project: mapProject(row, true), line };
}

export async function runDesignOp(op: string, body0: Record<string, unknown>, actor: DesignActor): Promise<Record<string, unknown>> {
  let body = body0;
  const partner = actor.role === "partner";

  if (op === "create_project") {
    needPartner(actor);
    let address = str(body.address);
    let clientLabel = str(body.client_label);
    let plan = str(body.plan);
    let clientId = str(body.client_id) || null;
    const unitId = str(body.unit_id) || null;
    if (unitId) {
      const { data: u } = await db().from("onboarding_units").select("address, owner_name, plan, client_id, furniture_budget").eq("id", unitId).maybeSingle();
      if (u) {
        const ur = u as Row;
        address = address || str(ur.address);
        clientLabel = clientLabel || str(ur.owner_name);
        plan = plan || str(ur.plan);
        clientId = clientId || (ur.client_id ? str(ur.client_id) : null);
        if (!num(body.budget) && num(ur.furniture_budget)) body = { ...body, budget: num(ur.furniture_budget) };
      }
    }
    if (!address) throw new Error("Address is required.");
    const insert = { ...pickFields(body, (k) => k !== "address" && k !== "client_label" && k !== "plan"), address, client_label: clientLabel, plan, unit_id: unitId, client_id: clientId };
    const { data, error } = await db().from("design_projects").insert(insert).select("id").single();
    if (error) throw error;
    return { id: str((data as Row).id) };
  }

  const id = str(body.project_id);

  if (op === "update_project") {
    const row = await loadRow(id, actor);
    const patch = pickFields(body.patch && typeof body.patch === "object" ? (body.patch as Record<string, unknown>) : {}, (k) => partner || DESIGNER_FIELDS.has(k));
    if (!Object.keys(patch).length) return { ok: true };
    void row;
    await touch(id, patch);
    return { ok: true };
  }

  if (op === "archive_project") {
    needPartner(actor);
    await touch(id, { archived: true });
    return { ok: true };
  }

  if (op === "start_review") {
    // Designer opens the inputs: Brief to Review inputs.
    const p = mapProject(await loadRow(id, actor), true);
    if (p.step === 0) await touch(id, { step: 1 });
    return { ok: true };
  }

  if (op === "start_report") {
    const p = mapProject(await loadRow(id, actor), true);
    if (p.step <= 1) await touch(id, { step: 2 });
    return { ok: true };
  }

  if (op === "add_line") {
    const p = mapProject(await loadRow(id, actor), true);
    if (!partner && !designerCanEdit(p)) throw new Error("The report is with Shane and Ryan. You can edit it again if they send it back.");
    const name = str(body.name);
    if (!name) throw new Error("Item name is required.");
    const { data: last } = await db().from("design_lines").select("sort").eq("project_id", id).order("sort", { ascending: false }).limit(1);
    const sort = last && last[0] ? num((last[0] as Row).sort) + 1 : 0;
    const { data, error } = await db()
      .from("design_lines")
      .insert({ project_id: id, room: str(body.room) || "Other", name, why: str(body.why), qty: Math.max(1, Math.round(num(body.qty)) || 1), sort })
      .select("id")
      .single();
    if (error) throw error;
    if (p.step < 2) await touch(id, { step: 2 });
    return { id: str((data as Row).id) };
  }

  if (op === "update_line") {
    const { project, line } = await lineProject(str(body.line_id), actor);
    if (!partner && !designerCanEdit(project)) throw new Error("The report is with Shane and Ryan.");
    const patch = body.patch && typeof body.patch === "object" ? (body.patch as Record<string, unknown>) : {};
    const upd: Record<string, unknown> = {};
    if ("room" in patch) upd.room = str(patch.room) || "Other";
    if ("name" in patch && str(patch.name)) upd.name = str(patch.name);
    if ("why" in patch) upd.why = str(patch.why);
    if ("qty" in patch) upd.qty = Math.max(1, Math.round(num(patch.qty)) || 1);
    // Fixing a flagged line clears the flag and any "no" from the client so it can be looked at again.
    if (patch.fixed === true) {
      upd.partner_flag = "";
      if (str(line.client_decision) === "no") {
        upd.client_decision = null;
        upd.client_comment = "";
      }
    }
    if (Object.keys(upd).length) {
      const { error } = await db().from("design_lines").update(upd).eq("id", str(line.id));
      if (error) throw error;
    }
    return { ok: true };
  }

  if (op === "delete_line") {
    const { project, line } = await lineProject(str(body.line_id), actor);
    if (!partner && !designerCanEdit(project)) throw new Error("The report is with Shane and Ryan.");
    const { error } = await db().from("design_lines").delete().eq("id", str(line.id));
    if (error) throw error;
    return { ok: true };
  }

  if (op === "set_option") {
    const { project, line } = await lineProject(str(body.line_id), actor);
    if (!partner && !designerCanEdit(project)) throw new Error("The report is with Shane and Ryan.");
    const rank = Math.round(num(body.rank));
    if (rank < 1 || rank > 3) throw new Error("Choice must be 1st, 2nd or 3rd.");
    const store = str(body.store);
    const price = num(body.price);
    if (!store && !price && !str(body.link)) {
      await db().from("design_options").delete().eq("line_id", str(line.id)).eq("rank", rank);
      return { ok: true };
    }
    const { error } = await db()
      .from("design_options")
      .upsert({ line_id: str(line.id), rank, store, link: str(body.link), price, note: str(body.note) }, { onConflict: "line_id,rank" });
    if (error) throw error;
    return { ok: true };
  }

  if (op === "submit") {
    const p = mapProject(await loadRow(id, actor), true);
    if (!partner && !designerCanEdit(p)) throw new Error("This report is already with Shane and Ryan.");
    const lines = (await linesFor([id])).get(id) ?? [];
    if (!lines.length) throw new Error("Add at least one item first.");
    const bad = lines.filter((l) => !l.options.some((o) => o.rank === 1 && o.price > 0 && o.store));
    if (bad.length) throw new Error(`${bad.length} item${bad.length > 1 ? "s need" : " needs"} a 1st choice with a store and price: ${bad.slice(0, 3).map((l) => l.name).join(", ")}${bad.length > 3 ? "…" : ""}`);
    await touch(id, { step: 3, submitted_at: new Date().toISOString() });
    return { ok: true };
  }

  // ---- Partner review ----
  if (op === "pick_option") {
    needPartner(actor);
    const rank = Math.round(num(body.rank));
    const { error } = await db().from("design_lines").update({ pick_rank: rank >= 1 && rank <= 3 ? rank : null }).eq("id", str(body.line_id));
    if (error) throw error;
    return { ok: true };
  }

  if (op === "flag_line") {
    needPartner(actor);
    const { error } = await db().from("design_lines").update({ partner_flag: str(body.note) }).eq("id", str(body.line_id));
    if (error) throw error;
    return { ok: true };
  }

  if (op === "request_changes") {
    needPartner(actor);
    await touch(id, { step: 2, partner_note: str(body.note) });
    return { ok: true };
  }

  if (op === "approve") {
    needPartner(actor);
    const lines = (await linesFor([id])).get(id) ?? [];
    if (lines.some((l) => l.partnerFlag)) throw new Error("Some items are still flagged. Clear the flags or send the report back.");
    await touch(id, { step: 4, approved_at: new Date().toISOString(), approved_by: actor.name, partner_note: "" });
    return { ok: true };
  }

  if (op === "mark_sent_to_client") {
    needPartner(actor);
    await touch(id, { sent_to_client_at: new Date().toISOString() });
    return { ok: true };
  }

  // ---- Ordering and delivery (partner or the designer) ----
  if (op === "set_order") {
    const { project, line } = await lineProject(str(body.line_id), actor);
    if (project.step < 5) throw new Error("Ordering starts once the client has confirmed.");
    const status = str(body.status);
    const upd: Record<string, unknown> = {};
    if (["todo", "ordered", "shipped", "delivered"].includes(status)) upd.order_status = status;
    if ("order_ref" in body) upd.order_ref = str(body.order_ref);
    if ("expected_on" in body) upd.expected_on = dateOrNull(body.expected_on);
    if ("received_by" in body) upd.received_by = str(body.received_by);
    if (status === "delivered") upd.received_on = dateOrNull(body.received_on) || new Date().toISOString().slice(0, 10);
    const { error } = await db().from("design_lines").update(upd).eq("id", str(line.id));
    if (error) throw error;
    const lines = (await linesFor([project.id])).get(project.id) ?? [];
    const all = lines.length > 0 && lines.every((l) => (l.id === str(line.id) ? status === "delivered" || l.orderStatus === "delivered" : l.orderStatus === "delivered"));
    await touch(project.id, { step: all ? 6 : 5 });
    return { ok: true };
  }

  // ---- Impact ----
  if (op === "set_installed") {
    needPartner(actor);
    await touch(id, { installed_on: dateOrNull(body.date) });
    return { ok: true };
  }

  if (op === "save_impact") {
    needPartner(actor);
    const win = str(body.window);
    if (!["before", "after30", "after60"].includes(win)) throw new Error("Unknown window.");
    const row = await loadRow(id, actor);
    const cur = row.impact && typeof row.impact === "object" ? (row.impact as Record<string, unknown>) : {};
    const f = (k: string) => (body[k] === "" || body[k] == null ? null : num(body[k]));
    await touch(id, { impact: { ...cur, [win]: { adr: f("adr"), occupancy: f("occupancy"), revenue: f("revenue"), rating: f("rating"), note: str(body.note) } } });
    return { ok: true };
  }

  throw new Error("Unknown design action.");
}

// ---------------- Client link (token is the only credential) ----------------

export type ClientLine = {
  id: string;
  room: string;
  name: string;
  why: string;
  qty: number;
  store: string;
  price: number;
  link: string;
  decision: "yes" | "no" | null;
  comment: string;
  /** True when this is a new suggestion after the client said no to an earlier one. */
  secondLook: boolean;
};

async function projectByToken(token: string): Promise<Row | null> {
  if (!token || token.length < 16) return null;
  const { data } = await db().from("design_projects").select("*").eq("client_token", token).eq("archived", false).maybeSingle();
  return (data as Row) ?? null;
}

export async function clientView(token: string) {
  const row = await projectByToken(token);
  if (!row) return { ok: false as const, error: "invalid_token" };
  const p = mapProject(row, false);
  if (!p.sentToClientAt || p.step < 4) return { ok: false as const, error: "not_ready" };
  const lines = (await linesFor([p.id])).get(p.id) ?? [];
  const done = !!p.clientConfirmedAt;
  const out: ClientLine[] = lines.map((l) => {
    const chosen = (l.pickRank != null ? l.options.find((o) => o.rank === l.pickRank) : null) || l.options[0];
    return {
      id: l.id, room: l.room, name: l.name, why: l.why, qty: l.qty, store: chosen?.store ?? "", price: chosen?.price ?? 0,
      link: chosen?.link ?? "", decision: l.clientDecision, comment: l.clientComment,
      secondLook: !!l.pickRank && l.pickRank > 1 && l.clientDecision == null,
    };
  });
  return { ok: true as const, done, project: { address: p.address, kind: p.kind, clientLabel: p.clientLabel, budget: p.budget }, lines: out, total: out.reduce((t, l) => t + l.price * l.qty, 0) };
}

export async function clientDecide(token: string, decisions: { id: string; decision: "yes" | "no"; comment?: string }[]) {
  const row = await projectByToken(token);
  if (!row) return { ok: false as const, error: "invalid_token" };
  const p = mapProject(row, false);
  if (!p.sentToClientAt || p.step !== 4 || p.clientConfirmedAt) return { ok: false as const, error: "not_open" };
  const lines = (await linesFor([p.id])).get(p.id) ?? [];
  const byId = new Map(lines.map((l) => [l.id, l]));
  for (const d of decisions) {
    const l = byId.get(d.id);
    if (!l || (d.decision !== "yes" && d.decision !== "no")) continue;
    await db().from("design_lines").update({ client_decision: d.decision, client_comment: str(d.comment).slice(0, 500) }).eq("id", l.id);
  }
  const fresh = (await linesFor([p.id])).get(p.id) ?? [];
  if (fresh.some((l) => !l.clientDecision)) return { ok: true as const, saved: true, done: false };

  // Every line has an answer. A "no" moves to the next-ranked choice when there is one, and the client looks again.
  let again = false;
  let toDesigner = false;
  for (const l of fresh) {
    if (l.clientDecision !== "no") continue;
    const cur = l.pickRank ?? 1;
    const next = l.options.find((o) => o.rank > cur);
    if (next) {
      again = true;
      await db().from("design_lines").update({ pick_rank: next.rank, client_decision: null }).eq("id", l.id);
    } else {
      toDesigner = true;
      await db().from("design_lines").update({ partner_flag: `Client said no${l.clientComment ? `: ${l.clientComment}` : ""}. No other choice left, please add one.` }).eq("id", l.id);
    }
  }
  if (again) return { ok: true as const, saved: true, done: false, again: true };
  if (toDesigner) {
    await touch(p.id, { step: 2 });
    return { ok: true as const, saved: true, done: true, backToDesigner: true };
  }
  await touch(p.id, { step: 5, client_confirmed_at: new Date().toISOString() });
  return { ok: true as const, saved: true, done: true };
}

// ---------------- Ledger and impact ----------------

export async function ledger() {
  const all = await listProjects({ role: "partner", name: "" });
  return all.map((s) => ({
    id: s.project.id,
    address: s.project.address,
    kind: s.project.kind,
    spent: s.spent,
    budget: s.project.budget,
    step: s.project.step,
    status: s.status,
    installedOn: s.project.installedOn,
    impact: s.project.impact,
  }));
}

export async function designerNames(): Promise<string[]> {
  const { data } = await db().from("pm_team_members").select("name").eq("staff_type", "designer");
  return ((data ?? []) as Row[]).map((r) => str(r.name)).filter(Boolean);
}

/** Units a partner can start a design project from. */
export async function unitsForDesign() {
  const { data } = await db().from("onboarding_units").select("id, address, owner_name, plan, furniture_budget").eq("archived", false).order("created_at", { ascending: false });
  const { data: used } = await db().from("design_projects").select("unit_id").eq("archived", false).not("unit_id", "is", null);
  const taken = new Set(((used ?? []) as Row[]).map((r) => str(r.unit_id)));
  return ((data ?? []) as Row[]).map((r) => ({ id: str(r.id), address: str(r.address), owner: str(r.owner_name), plan: str(r.plan), budget: num(r.furniture_budget), hasProject: taken.has(str(r.id)) }));
}
