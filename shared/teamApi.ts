import type { VercelRequest, VercelResponse } from "@vercel/node";
import { boardAction, boardOpen, boardPayload, TasksNotReady } from "./copilot/taskBoardApi.js";
import {
  clearStaffSessionCookie,
  cookieShouldBeSecure,
  createStaffSessionToken,
  verifyStaffInviteToken,
  verifyStaffResetToken,
  getStaffSessionFromRequest,
  staffSessionCookie,
  verifyPassword,
  verifyStaffSessionToken,
} from "./staffAuth.js";
import {
  getStaffType,
  getStaffUserById,
  getStaffUserBySlug,
  isStaffLoginBlocked,
  staffUserForEmployee,
  setStaffPassword,
  touchStaffLogin,
  type StaffUser,
} from "./pm/staffUserStore.js";
import type { StaffType } from "./pm/teamStore.js";
import {
  listPmTasks,
  getPmTask,
  updatePmTask,
  type TaskStatus,
  type PmTask,
} from "./pm/taskStore.js";
import {
  createTimeEntry,
  deleteTimeEntry,
  listTimeEntriesForStaff,
  sumHoursThisWeek,
  weekStartIso,
} from "./pm/timeEntryStore.js";
import { isSupabaseConfigured } from "./supabase.js";
import {
  OutreachDraftError,
  draftFirstOutreach,
  draftOutreachReply,
  draftReadyClose,
} from "./pm/outreachDraft.js";
import {
  autoSaveReplyOutcome,
  findOutcomesByListingUrl,
} from "./pm/outreachOutcomeStore.js";
import { extractAirbnbRoomId } from "./airbnbListingUrl.js";
import {
  answerOnboarderItem,
  askShane,
  completePmTaskTimer,
  coordinatorQueue,
  logCallSummary,
  onboarderChecklist,
  onboarderClockIn,
  onboarderClockOut,
  onboarderSchedule,
  onboarderScorecard,
  pingRyan,
  ryanStatus,
  startPmTaskTimer,
  todaysCalls,
  vaApprovals,
  vaClaims,
  vaScorecard,
  vaTasks,
} from "./pm/staffPortalOps.js";

function readBody(req: VercelRequest): Record<string, unknown> {
  const raw = req.body;
  if (raw == null) return {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return raw as Record<string, unknown>;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function opOf(req: VercelRequest, body: Record<string, unknown>): string {
  if (typeof body.op === "string" && body.op.trim()) return body.op.trim();
  if (typeof req.query.op === "string" && req.query.op.trim()) return req.query.op.trim();
  return "";
}

const STATUSES = new Set<TaskStatus>([
  "open",
  "in_progress",
  "blocked",
  "done",
]);

function publicTask(t: PmTask) {
  return {
    id: t.id,
    title: t.title,
    detail: t.detail,
    status: t.status,
    priority: t.priority,
    due_on: t.due_on,
    task_type: t.task_type,
    property_name: t.property_name || "",
    updated_at: t.updated_at,
  };
}

function nameMatchesAssignee(displayName: string, task: PmTask): boolean {
  const needle = displayName.trim().toLowerCase();
  if (!needle) return false;
  return task.assignees.some((a) => a.trim().toLowerCase() === needle);
}

async function tasksForStaff(user: StaffUser, status: "openish" | "all" | "done") {
  const all = await listPmTasks({
    status: status === "done" ? "done" : status === "all" ? "all" : "openish",
    assignee: user.display_name,
  });
  return all.filter((t) => nameMatchesAssignee(user.display_name, t));
}

async function staffBootstrapPublic(slug: string) {
  const user = await getStaffUserBySlug(slug);
  // Slug still resolves when deactivated so bootstrap can return
  // authenticated:false; login and authed session paths refuse them.
  if (!user) return null;
  return {
    user: {
      slug: user.slug,
      first_name: user.first_name,
    },
    staff_type: await getStaffType(user.display_name),
    blocked: isStaffLoginBlocked(user),
  };
}

async function staffBootstrapAuthed(user: StaffUser) {
  const staff_type: StaffType | "" = await getStaffType(user.display_name);
  return { user: staffUserForEmployee(user), staff_type };
}

async function requireStaff(
  req: VercelRequest,
  res: VercelResponse,
): Promise<StaffUser | null> {
  const token = getStaffSessionFromRequest(req.headers.cookie);
  const session = verifyStaffSessionToken(token);
  if (!session) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  const user = await getStaffUserById(session.userId);
  if (!user || isStaffLoginBlocked(user)) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  return user;
}

export default async function handleTeam(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (!isSupabaseConfigured()) {
    return res.status(503).json({ error: "Supabase is not configured." });
  }

  const body = readBody(req);
  const op = opOf(req, body);
  const secure = cookieShouldBeSecure(req);

  try {
    // Appointment setters: their own ops only. Setter sessions are refused on every other portal op.
    if (op.startsWith("setter_")) {
      const user = await requireStaff(req, res);
      if (!user) return;
      const { handleSetterOp } = await import("./setter/setterApi.js");
      return await handleSetterOp(req, res, op, body, user);
    }
    {
      const { SETTER_ALLOWED_PORTAL_OPS } = await import("./setter/setterApi.js");
      if (!SETTER_ALLOWED_PORTAL_OPS.has(op)) {
        const session = verifyStaffSessionToken(getStaffSessionFromRequest(req.headers.cookie));
        const sessionUser = session ? await getStaffUserById(session.userId) : null;
        if (sessionUser && (await getStaffType(sessionUser.display_name)) === "appointment_setter") {
          return res.status(403).json({ error: "Not available to appointment setters." });
        }
      }
    }

    if (req.method === "GET") {
      if (op === "bootstrap" || !op) {
        const slug = str(req.query.slug);
        if (!slug) return res.status(400).json({ error: "slug required." });
        const pub = await staffBootstrapPublic(slug);
        if (!pub) return res.status(404).json({ error: "Team portal not found." });

        const token = getStaffSessionFromRequest(req.headers.cookie);
        const session = verifyStaffSessionToken(token);
        if (session && !pub.blocked) {
          const user = await getStaffUserById(session.userId);
          if (
            user &&
            !isStaffLoginBlocked(user) &&
            user.slug === pub.user.slug
          ) {
            return res.status(200).json({
              ...(await staffBootstrapAuthed(user)),
              session: {
                authenticated: true,
                must_change_password: user.must_change_password,
              },
            });
          }
        }

        // Deactivated (or no session): never authenticated
        return res.status(200).json({
          user: pub.user,
          staff_type: pub.staff_type,
          session: { authenticated: false, must_change_password: false },
        });
      }

      if (op === "board") {
        // The employee's own tasks on the shared board; opening it syncs and closes resolved tasks.
        const user = await requireStaff(req, res);
        if (!user) return;
        const viewer = { name: user.display_name.trim(), partner: false };
        return res.status(200).json(str(req.query.open) === "1" ? await boardOpen(viewer) : await boardPayload(viewer));
      }

      if (op === "tasks") {
        const user = await requireStaff(req, res);
        if (!user) return;
        const statusRaw = str(req.query.status) || "openish";
        const status =
          statusRaw === "all" || statusRaw === "done" ? statusRaw : "openish";
        const tasks = await tasksForStaff(user, status);
        return res.status(200).json({ tasks: tasks.map(publicTask) });
      }

      if (op === "hours") {
        const user = await requireStaff(req, res);
        if (!user) return;
        const entries = await listTimeEntriesForStaff(user.id);
        const weekStart = weekStartIso();
        return res.status(200).json({
          entries,
          week_start: weekStart,
          week_hours: sumHoursThisWeek(entries, weekStart),
        });
      }

      if (op === "coordinator_queue") {
        const user = await requireStaff(req, res);
        if (!user) return;
        return res.status(200).json(await coordinatorQueue(user.display_name));
      }

      if (op === "todays_calls") {
        const user = await requireStaff(req, res);
        if (!user) return;
        return res.status(200).json(await todaysCalls());
      }

      if (op === "ryan_status") {
        const user = await requireStaff(req, res);
        if (!user) return;
        const actionId = str(req.query.actionId) || str(req.query.action_id);
        return res.status(200).json(await ryanStatus(actionId));
      }

      if (op === "va_tasks") {
        const user = await requireStaff(req, res);
        if (!user) return;
        return res.status(200).json(await vaTasks(user.display_name));
      }

      if (op === "va_approvals") {
        const user = await requireStaff(req, res);
        if (!user) return;
        return res.status(200).json(await vaApprovals());
      }

      if (op === "va_claims") {
        const user = await requireStaff(req, res);
        if (!user) return;
        return res.status(200).json(await vaClaims(user.display_name));
      }

      if (op === "va_scorecard") {
        const user = await requireStaff(req, res);
        if (!user) return;
        return res.status(200).json(await vaScorecard(user.display_name));
      }

      if (op === "onboarder_schedule") {
        const user = await requireStaff(req, res);
        if (!user) return;
        return res.status(200).json(await onboarderSchedule(user.display_name));
      }

      if (op === "onboarder_checklist") {
        const user = await requireStaff(req, res);
        if (!user) return;
        const unitId = str(req.query.unitId) || str(req.query.unit_id);
        if (!unitId) return res.status(400).json({ error: "unitId required." });
        return res.status(200).json(await onboarderChecklist(unitId));
      }

      if (op === "design_projects" || op === "design_project" || op === "design_inputs") {
        const user = await requireStaff(req, res);
        if (!user) return;
        if ((await getStaffType(user.display_name)) !== "designer") return res.status(403).json({ error: "Designers only." });
        const ds = await import("./pm/designStore.js");
        const actor = { role: "designer" as const, name: user.display_name };
        const pid = str(req.query.id);
        try {
          if (op === "design_projects") return res.status(200).json({ projects: await ds.listProjects(actor) });
          if (!pid) return res.status(400).json({ error: "id required." });
          if (op === "design_inputs") return res.status(200).json(await ds.projectInputs(pid, actor));
          return res.status(200).json(await ds.getProject(pid, actor));
        } catch (e) {
          return res.status(404).json({ error: e instanceof Error ? e.message : "Not found." });
        }
      }

      if (op === "onboarder_scorecard") {
        const user = await requireStaff(req, res);
        if (!user) return;
        return res.status(200).json(await onboarderScorecard(user.display_name));
      }

      return res.status(404).json({ error: "Unknown op." });
    }

    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed." });
    }

    if (op === "design_do") {
      const user = await requireStaff(req, res);
      if (!user) return;
      if ((await getStaffType(user.display_name)) !== "designer") return res.status(403).json({ error: "Designers only." });
      const ds = await import("./pm/designStore.js");
      // A designer can never create, approve, flag or archive. Those are partner actions.
      const dop = str(body.action);
      const allowed = ["update_project", "start_review", "start_report", "add_line", "update_line", "delete_line", "set_option", "submit", "set_order"];
      if (!allowed.includes(dop)) return res.status(403).json({ error: "Not allowed." });
      try {
        return res.status(200).json(await ds.runDesignOp(dop, body, { role: "designer", name: user.display_name }));
      } catch (e) {
        return res.status(400).json({ error: e instanceof Error ? e.message : "Could not save." });
      }
    }

    if (op === "login") {
      const slug = str(body.slug);
      const email = str(body.email).toLowerCase();
      const password = typeof body.password === "string" ? body.password.trim() : "";
      if (!slug || !email || !password) {
        return res.status(400).json({ error: "slug, email, and password required." });
      }
      const user = await getStaffUserBySlug(slug);
      // Constant-ish failure message — do not reveal whether slug/email exists
      // Deactivated staff cannot log in (deactivated_at or active=false).
      if (
        !user ||
        isStaffLoginBlocked(user) ||
        user.email.toLowerCase() !== email
      ) {
        return res.status(401).json({ error: "Invalid email or password." });
      }
      if (!verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: "Invalid email or password." });
      }
      await touchStaffLogin(user.id);
      const token = createStaffSessionToken(user.id);
      res.setHeader("Set-Cookie", staffSessionCookie(token, { secure }));
      const payload = await staffBootstrapAuthed(user);
      return res.status(200).json({
        ok: true,
        user: staffUserForEmployee(user),
        staff_type: payload.staff_type,
        must_change_password: user.must_change_password,
        bootstrap: payload,
      });
    }

    if (op === "invite_open" || op === "invite_accept") {
      const slug = str(body.slug);
      const tok = verifyStaffInviteToken(str(body.token));
      const user = tok && slug ? await getStaffUserBySlug(slug) : null;
      if (!tok || !user || user.id !== tok.userId || isStaffLoginBlocked(user)) {
        return res.status(400).json({ error: "invalid", code: "invalid" });
      }
      if (tok.expired) return res.status(400).json({ error: "expired", code: "expired" });
      // The link works until they have chosen a password. After that it is spent.
      if (!user.must_change_password) {
        return res.status(400).json({ error: "used", code: "used" });
      }
      if (op === "invite_open") {
        return res.status(200).json({ ok: true, email: user.email, first_name: user.first_name, staff_type: await getStaffType(user.display_name) });
      }
      const password = typeof body.password === "string" ? body.password : "";
      const confirm = typeof body.confirm === "string" ? body.confirm : password;
      if (password !== confirm) return res.status(400).json({ error: "Passwords do not match." });
      let updated;
      try {
        updated = await setStaffPassword(user.id, password);
      } catch (e) {
        return res.status(400).json({ error: e instanceof Error ? e.message : "Could not save password." });
      }
      await touchStaffLogin(updated.id);
      res.setHeader("Set-Cookie", staffSessionCookie(createStaffSessionToken(updated.id), { secure }));
      const payload = await staffBootstrapAuthed(updated);
      return res.status(200).json({ ok: true, must_change_password: false, bootstrap: payload });
    }

    if (op === "forgot_request") {
      // Always the same answer, so nobody can use this to find out who has an account.
      const slug = str(body.slug);
      const email = str(body.email).toLowerCase();
      const user = slug ? await getStaffUserBySlug(slug) : null;
      if (user && !isStaffLoginBlocked(user) && user.email.toLowerCase() === email) {
        const { sendStaffResetEmail } = await import("./staffEmails.js");
        await sendStaffResetEmail({ to: user.email, firstName: user.first_name || "there", slug: user.slug, userId: user.id, passwordHash: user.password_hash }).catch(() => null);
      }
      return res.status(200).json({ ok: true });
    }

    if (op === "reset_open" || op === "reset_accept") {
      const slug = str(body.slug);
      const user = slug ? await getStaffUserBySlug(slug) : null;
      const tok = user ? verifyStaffResetToken(str(body.token), user.password_hash) : null;
      if (!tok || !user || user.id !== tok.userId || isStaffLoginBlocked(user)) return res.status(400).json({ error: "invalid", code: "invalid" });
      if (tok.expired) return res.status(400).json({ error: "expired", code: "expired" });
      if (tok.used) return res.status(400).json({ error: "used", code: "used" });
      if (op === "reset_open") {
        return res.status(200).json({ ok: true, email: user.email, first_name: user.first_name, staff_type: await getStaffType(user.display_name) });
      }
      const password = typeof body.password === "string" ? body.password : "";
      const confirm = typeof body.confirm === "string" ? body.confirm : password;
      if (password !== confirm) return res.status(400).json({ error: "Passwords do not match." });
      let updated;
      try {
        updated = await setStaffPassword(user.id, password);
      } catch (e) {
        return res.status(400).json({ error: e instanceof Error ? e.message : "Could not save password." });
      }
      await touchStaffLogin(updated.id);
      res.setHeader("Set-Cookie", staffSessionCookie(createStaffSessionToken(updated.id), { secure }));
      return res.status(200).json({ ok: true, must_change_password: false, bootstrap: await staffBootstrapAuthed(updated) });
    }

    if (op === "logout") {
      res.setHeader("Set-Cookie", clearStaffSessionCookie({ secure }));
      return res.status(200).json({ ok: true });
    }

    if (op === "set_password") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const password = typeof body.password === "string" ? body.password : "";
      const confirm = typeof body.confirm === "string" ? body.confirm : password;
      if (password !== confirm) {
        return res.status(400).json({ error: "Passwords do not match." });
      }
      const updated = await setStaffPassword(user.id, password);
      return res.status(200).json({ ok: true, user: staffUserForEmployee(updated) });
    }

    if (op === "board_action") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const viewer = { name: user.display_name.trim(), partner: false };
      try {
        return res.status(200).json(await boardAction(body, viewer));
      } catch (err) {
        if (err instanceof TasksNotReady) return res.status(200).json(await boardPayload(viewer));
        return res.status(400).json({ error: err instanceof Error ? err.message : "That didn't save. Try again." });
      }
    }

    if (op === "ping_ryan") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const result = await pingRyan({
        displayName: user.display_name,
        leadId: str(body.leadId) || str(body.lead_id) || undefined,
        note: str(body.note) || undefined,
      });
      return res.status(200).json(result);
    }

    if (op === "log_call_summary") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const leadId = str(body.leadId) || str(body.lead_id);
      if (!leadId) return res.status(400).json({ error: "leadId required." });
      const result = await logCallSummary({
        leadId,
        outcome: str(body.outcome),
        status: str(body.status),
        notes: str(body.notes),
        booked_at: str(body.booked_at) || undefined,
        loggedBy: user.display_name,
      });
      return res.status(200).json(result);
    }

    if (op === "ask_shane") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const result = await askShane({
        displayName: user.display_name,
        message: str(body.message),
      });
      return res.status(200).json(result);
    }

    if (op === "start_task") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const taskId = str(body.taskId) || str(body.task_id) || str(body.id);
      if (!taskId) return res.status(400).json({ error: "taskId required." });
      const task = await startPmTaskTimer(taskId, user.display_name);
      return res.status(200).json({ task: publicTask(task) });
    }

    if (op === "complete_task") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const taskId = str(body.taskId) || str(body.task_id) || str(body.id);
      if (!taskId) return res.status(400).json({ error: "taskId required." });
      const task = await completePmTaskTimer(taskId, user.display_name);
      return res.status(200).json({ task: publicTask(task) });
    }

    if (op === "onboarder_clock_in") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const unitId = str(body.unitId) || str(body.unit_id);
      if (!unitId) return res.status(400).json({ error: "unitId required." });
      const result = await onboarderClockIn({
        unitId,
        jobType: str(body.jobType) || str(body.job_type) || "Intake",
        lat: Number(body.lat),
        lng: Number(body.lng),
        timestamp: str(body.timestamp) || new Date().toISOString(),
        displayName: user.display_name,
      });
      return res.status(200).json(result);
    }

    if (op === "onboarder_clock_out") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const unitId = str(body.unitId) || str(body.unit_id);
      const result = await onboarderClockOut({
        unitId,
        totalSeconds: Number(body.totalSeconds) || Number(body.total_seconds) || 0,
        timestamp: str(body.timestamp) || new Date().toISOString(),
        displayName: user.display_name,
        sessionId: str(body.sessionId) || str(body.session_id) || undefined,
      });
      return res.status(200).json(result);
    }

    if (op === "answer_item") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const unitId = str(body.unitId) || str(body.unit_id);
      const itemId = str(body.itemId) || str(body.item_id);
      const result = await answerOnboarderItem({
        unitId,
        itemId,
        answer: str(body.answer),
        photoUrl: str(body.photoUrl) || str(body.photo_url) || undefined,
        answeredBy: user.display_name,
      });
      return res.status(200).json(result);
    }

    if (op === "update_task") {
      const user = await requireStaff(req, res);
      if (!user) return;
      if (user.must_change_password) {
        return res.status(400).json({ error: "Set your password first." });
      }
      const id = str(body.id);
      if (!id) return res.status(400).json({ error: "id required." });
      const existing = await getPmTask(id);
      if (!existing || !nameMatchesAssignee(user.display_name, existing)) {
        return res.status(403).json({ error: "Not allowed." });
      }
      const statusRaw = str(body.status) as TaskStatus;
      if (!STATUSES.has(statusRaw)) {
        return res.status(400).json({ error: "Invalid status." });
      }
      const note = str(body.note);
      const patch: { status: TaskStatus; detail?: string } = { status: statusRaw };
      if (note) {
        const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
        const line = `[${stamp} · ${user.display_name}] ${note}`;
        patch.detail = existing.detail
          ? `${existing.detail.trim()}\n\n${line}`
          : line;
      }
      const task = await updatePmTask(id, patch);
      return res.status(200).json({ task: publicTask(task) });
    }

    if (op === "log_hours") {
      const user = await requireStaff(req, res);
      if (!user) return;
      if (user.must_change_password) {
        return res.status(400).json({ error: "Set your password first." });
      }
      let taskId = str(body.task_id) || null;
      if (taskId) {
        const task = await getPmTask(taskId);
        if (!task || !nameMatchesAssignee(user.display_name, task)) {
          return res.status(403).json({ error: "Task not assigned to you." });
        }
      }
      let entry;
      try {
        entry = await createTimeEntry({
          staff_user_id: user.id,
          started_at: str(body.started_at) || str(body.start_at),
          ended_at: str(body.ended_at) || str(body.end_at),
          work_date: str(body.work_date),
          note: str(body.note),
          task_id: taskId,
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : "";
        if (
          /required|after start|48 hours|1 minute|Time range columns missing/i.test(
            msg,
          )
        ) {
          return res.status(400).json({ error: msg });
        }
        throw e;
      }
      const entries = await listTimeEntriesForStaff(user.id);
      const weekStart = weekStartIso();
      return res.status(200).json({
        entry,
        entries,
        week_start: weekStart,
        week_hours: sumHoursThisWeek(entries, weekStart),
      });
    }

    if (op === "delete_hours") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const id = str(body.id);
      if (!id) return res.status(400).json({ error: "id required." });
      await deleteTimeEntry(id, user.id);
      const entries = await listTimeEntriesForStaff(user.id);
      const weekStart = weekStartIso();
      return res.status(200).json({
        ok: true,
        entries,
        week_start: weekStart,
        week_hours: sumHoursThisWeek(entries, weekStart),
      });
    }

    if (op === "check_listing_url") {
      const user = await requireStaff(req, res);
      if (!user) return;
      const listing_url = str(body.listing_url);
      const room_id = extractAirbnbRoomId(listing_url);
      if (!listing_url || !room_id) {
        return res.status(200).json({ room_id: null, matches: [] });
      }
      const matches = await findOutcomesByListingUrl({ listing_url });
      return res.status(200).json({ room_id, matches });
    }

    if (op === "draft_outreach" || op === "draft_outreach_reply") {
      const user = await requireStaff(req, res);
      if (!user) return;
      if (user.must_change_password) {
        return res.status(400).json({ error: "Set your password first." });
      }

      const issues = Array.isArray(body.issues)
        ? (body.issues as unknown[])
            .filter((x): x is string => typeof x === "string")
            .map((x) => x.trim())
            .filter(Boolean)
        : str(body.issues)
          ? str(body.issues)
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

      const listing = {
        host_name: str(body.host_name),
        neighborhood: str(body.neighborhood),
        star_rating: str(body.star_rating),
        listing_url: str(body.listing_url),
        issues,
        notes: str(body.notes),
        bad_reviews: str(body.bad_reviews),
      };

      try {
        if (op === "draft_outreach_reply") {
          const priorRaw = Array.isArray(body.prior_messages)
            ? (body.prior_messages as unknown[])
                .filter((x): x is string => typeof x === "string")
                .map((x) => x.trim())
                .filter(Boolean)
            : [];
          const result = await draftOutreachReply({
            ...listing,
            thread: str(body.thread) || str(body.reply),
            first_message: str(body.first_message),
            prior_messages: priorRaw,
            reply_note: str(body.reply_note),
            staff_user_id: user.id,
          });
          return res.status(200).json({
            message: result.message,
            learned_outcome: result.learned_outcome ?? null,
            learning_saved: Boolean(result.learning_saved),
          });
        }
        const intent = str(body.intent);
        const rejectedRaw = Array.isArray(body.rejected_messages)
          ? (body.rejected_messages as unknown[])
              .filter((x): x is string => typeof x === "string")
              .map((x) => x.trim())
              .filter(Boolean)
          : str(body.rejected_message)
            ? [str(body.rejected_message)]
            : [];
        if (intent === "close") {
          const priorRaw = Array.isArray(body.prior_messages)
            ? (body.prior_messages as unknown[])
                .filter((x): x is string => typeof x === "string")
                .map((x) => x.trim())
                .filter(Boolean)
            : [];
          const message = await draftReadyClose({
            ...listing,
            thread: str(body.thread) || str(body.reply),
            first_message: str(body.first_message),
            prior_messages: priorRaw,
            reply_note: str(body.reply_note),
            staff_user_id: user.id,
          });
          return res.status(200).json({ message, close: true });
        }
        const message = await draftFirstOutreach({
          ...listing,
          rejected_messages: rejectedRaw,
          staff_user_id: user.id,
        });
        if (intent === "rewrite" && rejectedRaw[0]) {
          const saved = await autoSaveReplyOutcome({
            staff_user_id: user.id,
            ...listing,
            first_message: rejectedRaw[rejectedRaw.length - 1],
            follow_up_message: message,
            thread_snippet: "",
            outcome: "airbnb_rejected",
            outcome_note: "Airbnb blocked previous draft",
          });
          return res.status(200).json({
            message,
            learned_outcome: "airbnb_rejected",
            learning_saved: saved.saved,
          });
        }
        return res.status(200).json({ message });
      } catch (aiErr) {
        if (aiErr instanceof OutreachDraftError) {
          return res.status(aiErr.status).json({ error: aiErr.message });
        }
        console.error("[teamApi/draft_outreach]", aiErr);
        return res.status(502).json({ error: "AI service unavailable." });
      }
    }

    return res.status(404).json({ error: "Unknown op." });
  } catch (e) {
    console.error("[teamApi]", e instanceof Error ? e.message : e);
    return res.status(500).json({ error: "Request failed." });
  }
}
