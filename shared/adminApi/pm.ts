import { getSupabaseAdmin } from "../supabase.js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { listBenchmarks, savePropertyBilling, seedBenchmarks, type SaveBillingInput } from "../pm/billingPlan.js";
import { applyContractPrefill } from "../pm/contractPrefill.js";
import { pullHospitableCover } from "../pm/hospitableCover.js";
import { handlePlacesOp } from "../googlePlaces.js";
import { getCrmSettings } from "../crmSettings.js";
import {
  addCustomTask as addOnboardingCustomTask,
  addDoc as addOnboardingDoc,
  addLineItem as addOnboardingLineItem,
  addScheduleItem as addOnboardingScheduleItem,
  AlreadyOnboarding,
  addUnit as addOnboardingUnit,
  advanceUnit as advanceOnboardingUnit,
  archiveUnit as archiveOnboardingUnit,
  flagUnit as flagOnboardingUnit,
  markTaskNa as markOnboardingTaskNa,
  onboardingSnapshot,
  removeDoc as removeOnboardingDoc,
  removeLineItem as removeOnboardingLineItem,
  requestChangesOnUnit,
  skipStage as skipOnboardingStage,
  unskipStage as unskipOnboardingStage,
  submitStage as submitOnboardingStage,
  toggleTask as toggleOnboardingTask,
  logHistory as logOnboardingHistory,
  updateLineItem as updateOnboardingLineItem,
  updateScheduleItem,
  updateUnitFields as updateOnboardingUnitFields,
  unitsForClient,
  upsertHandoff as upsertOnboardingHandoff,
  setWelcomeSent as setOnboardingWelcomeSent,
  setUnitField as setOnboardingUnitField,
  type HandoffRow,
} from "../pm/onboardingStore.js";
import {
  acknowledgeIntakeFlag,
  getIntakeProgress,
  getIntakeProgressStream,
  getUnitIntakeLink,
  linkStravoProperty,
  markPortalLinkSent,
  resetIntakeChecklist,
  searchStravoProperties,
} from "../pm/intakeProgress.js";
import { getClientReview, getGoLive, markReviewSent, setGoLiveTick, signOffGoLive, waiveReviewItem } from "../pm/ownerReview.js";
import { getProcurement, procurementAction } from "../pm/procurement.js";
import { appSetupCounts, launchInfo } from "../pm/unitStravo.js";
import {
  STEPS as REPORT_STEPS,
  createReport,
  markReportExported,
  setReportCover,
  setReportStopped,
  setReportRange,
  rebuildReport,
  deleteReport,
  getReport,
  listReports,
  markReportSent,
  removeReportFile,
  reportsUsage,
  runStep as runReportStep,
  saveReportText,
  uploadReportFile,
  type ReportInputs,
  type Step as ReportStep,
} from "../reports/report1Server.js";
import { torontoToday } from "../copilot/time.js";
import { boardAction, boardOpen, boardPayload, TasksNotReady } from "../copilot/taskBoardApi.js";
import {
  getSessionFromRequest,
  isAdminConfigured,
  loadPartnerFromSessionToken,
  verifyAdminSessionToken,
} from "../adminAuth.js";
import { loadClientChecklist } from "../pm/clientChecklist.js";
import {
  createContract,
  deleteContract,
  getContract,
  getContractDownloadUrl,
  getContractEditPdfUrl,
  downloadContractSourceBuffer,
  listContracts,
  cancelAwaitingContracts,
} from "../pm/contractStore.js";
import {
  archiveContractTemplate,
  deleteContractTemplate,
  createContractTemplate,
  downloadTemplateBuffer,
  getTemplateDownloadUrl,
  listContractTemplates,
} from "../pm/contractTemplateStore.js";
import {
  hasHostSignature,
  mrgFields,
  normalizeSignFields,
  todayIsoDate,
} from "../pm/signFields.js";
import { stampSignedPdf } from "../pm/stampSignedPdf.js";
import {
  createOrRefreshPortalInvite,
  ensurePortalUserForClient,
  getPortalUserByClientId,
  publicPortalUser,
} from "../pm/portalUserStore.js";
import { createOwnerPreviewToken } from "../portalAuth.js";
import { ownerPortalUrl, sendOwnerInviteEmail } from "../ownerEmails.js";
import { deliverAwaitingContract } from "../pm/sendContract.js";
import { syncUnitsFromOps } from "../copilot/memoryFiles.js";
import {
  createPmClient,
  deletePmClient,
  getHospitablePat,
  getPmClient,
  getPmSettings,
  isHospitableConfigured,
  isHospitableMcpConfigured,
  listPmClients,
  updatePmClient,
  updatePmSettings,
} from "../pm/clientStore.js";
import { cleanMcpToken, verifyHospitableMcpToken } from "../copilot/hospitableMcp.js";
import {
  listAllHospitableProperties,
  verifyHospitablePat,
} from "../pm/hospitableClient.js";
import {
  AUTO_SYNC_LOOKBACK_MONTHS,
  previousYearMonth,
  propertyNeedsAutoSync,
  syncHospitableReservations,
} from "../pm/reservationStore.js";
import { syncHospitableReviews } from "../pm/reviewStore.js";
import {
  approveAndPostReviewReply,
  getReviewReplyJob,
  listReviewReplyJobs,
  processUnansweredReviews,
  updateReviewReplyJob,
} from "../pm/reviewReply/store.js";
import { markMatFiling } from "../pm/matCompliance.js";
import { buildOwnerStatement } from "../pm/ownerStatement.js";
import {
  buildCompanyMonthPnl,
  createCompanyExpense,
  deleteCompanyExpense,
  deleteCompanySubscription,
  emptyCompanyMonthPnl,
  listCompanySubscriptions,
  upsertCompanySubscription,
} from "../pm/companyCostStore.js";
import {
  buildMonthPortfolio,
  buildMonthStatement,
  createManualExpense,
  deleteManualExpense,
  getExpenseReceiptUrl,
} from "../pm/statementMath.js";
import {
  changePmCommission,
  createPmProperty,
  getPmPropertyDetail,
  propertyDeleteImpact,
  deletePmProperty,
  getPropertyCoverUrl,
  importHospitableProperty,
  listLinkedHospitableIds,
  listPmProperties,
  listPmPropertyLinkHealth,
  removePropertyCover,
  updatePmProperty,
  uploadPropertyCover,
} from "../pm/propertyStore.js";
import { resolveByHospitablePropertyId } from "../pm/propertyIdentity.js";
import {
  createPmTask,
  deletePmTask,
  getPmTask,
  listPmTasks,
  updatePmTask,
  type TaskPriority,
  type TaskRepeat,
  type TaskStatus,
  type TaskType,
} from "../pm/taskStore.js";
import { pushPropertyToCleanerHub, createCleanerPropertyForUnit } from "../pm/cleanerHubSync.js";
import {
  ensureNegativeReviewTasks,
  ensureSupplyReorderTask,
  ensureTurnoverQaTask,
} from "../pm/opsWorkflows.js";
import {
  createPmTeamMember,
  setPmTeamMemberType,
  setPmTeamMemberPhone,
  deletePmTeamMember,
  listPmTeamMembers,
  listTeamCallers,
} from "../pm/teamStore.js";
import {
  createOrRefreshStaffInvite,
  deleteStaffUser,
  deactivateStaffUser,
  listStaffUsers,
  publicStaffUser,
} from "../pm/staffUserStore.js";
import { listTimeEntriesAdmin, weekStartIso } from "../pm/timeEntryStore.js";
import { teamPortalUrl, sendStaffInviteEmail } from "../staffEmails.js";
import {
  deleteSop,
  getSopBySlug,
  listSops,
  uploadSopVideo,
  uploadStepImageDataUrl,
  upsertSop,
} from "../pm/sopStore.js";
import { percentToRateBps } from "../pm/types.js";
import { isSupabaseConfigured } from "../supabase.js";

const TASK_STATUSES = new Set<TaskStatus>([
  "open",
  "in_progress",
  "blocked",
  "done",
]);
const TASK_PRIORITIES = new Set<TaskPriority>(["normal", "high"]);
const TASK_TYPES = new Set<TaskType>([
  "cleaning",
  "maintenance",
  "owner",
  "compliance",
  "statement",
  "supplies",
  "marketing",
  "software",
  "other",
]);
const TASK_REPEATS = new Set<TaskRepeat>(["off", "weekly", "monthly"]);

function asTaskStatus(v: unknown): TaskStatus | undefined {
  const s = str(v) as TaskStatus;
  return TASK_STATUSES.has(s) ? s : undefined;
}
function asTaskPriority(v: unknown): TaskPriority | undefined {
  const s = str(v) as TaskPriority;
  return TASK_PRIORITIES.has(s) ? s : undefined;
}
function asTaskType(v: unknown): TaskType | undefined {
  const s = str(v) as TaskType;
  return TASK_TYPES.has(s) ? s : undefined;
}
function asTaskRepeat(v: unknown): TaskRepeat | undefined {
  const s = str(v) as TaskRepeat;
  return TASK_REPEATS.has(s) ? s : undefined;
}

function asAssignees(v: unknown): string[] | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) {
    return [
      ...new Set(
        v
          .map((x) => str(x))
          .filter(Boolean),
      ),
    ];
  }
  if (typeof v === "string") {
    return v
      .split(/\s*·\s*|\s*,\s*/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return undefined;
}

function unauthorized(res: VercelResponse) {
  return res.status(401).json({ error: "Unauthorized" });
}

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

function resourceOf(req: VercelRequest): string {
  const q = req.query.resource;
  return typeof q === "string" ? q.trim() : "";
}

function str(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

function moneyToCents(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) {
    return Math.round(v * 100);
  }
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.replace(/[^0-9.-]/g, ""));
    if (Number.isFinite(n)) return Math.round(n * 100);
  }
  return NaN;
}

async function settingsPayload(extra: Record<string, unknown> = {}) {
  const settings = await getPmSettings();
  return {
    settings,
    hospitable_connected: await isHospitableConfigured(),
    hospitable_mcp: await isHospitableMcpConfigured(),
    ...extra,
  };
}

function apiErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    const m = err.message;
    if (/pm_reservations|pm_manual_expenses|pm_contracts|pm_tasks|pm_company_|cleaning_fee_keeper|hst_bps|default_hst_bps|commission_base_mode|hst_mode/i.test(m) && /does not exist|schema cache|column/i.test(m)) {
      return "Database columns missing. Run the latest supabase/*.sql migrations in Supabase, then retry.";
    }
    return m;
  }
  if (err && typeof err === "object") {
    const o = err as { message?: unknown; error?: unknown; details?: unknown; hint?: unknown };
    const parts = [o.message, o.error, o.details, o.hint]
      .map((v) => (typeof v === "string" ? v.trim() : ""))
      .filter(Boolean);
    if (parts.length) {
      const m = parts.join(" — ");
      if (/pm_reservations|pm_manual_expenses|pm_contracts/i.test(m) && /does not exist|schema cache/i.test(m)) {
        return "Earnings tables missing. Run supabase/pm_earnings_contracts_v1.sql in Supabase, then retry.";
      }
      return m;
    }
  }
  return "Request failed.";
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!isAdminConfigured()) {
    return res.status(503).json({ error: "Admin is not configured." });
  }
  const token = getSessionFromRequest(req.headers.cookie);
  if (!verifyAdminSessionToken(token)) return unauthorized(res);
  if (!isSupabaseConfigured()) {
    return res.status(503).json({ error: "Supabase is not configured." });
  }

  const resource = resourceOf(req);

  try {
    if (req.method === "GET") {
      // Setter numbers: partner/admin session only (checked above; staff cookies never reach here).
      if (resource === "setter_stats" || resource === "setter_profile" || resource === "setter_not_called") {
        const setter = await import("../setter/setterStore.js");
        const period = setter.asPeriod(req.query.period);
        if (resource === "setter_stats") return res.status(200).json(await setter.setterStats(period));
        if (resource === "setter_not_called") return res.status(200).json(await setter.notCalledYet());
        const staffUserId = typeof req.query.staff_user_id === "string" ? req.query.staff_user_id.trim() : "";
        if (!staffUserId) return res.status(400).json({ error: "staff_user_id required." });
        return res.status(200).json(await setter.setterProfile(staffUserId, period));
      }
      if (resource === "clients") {
        const clients = await listPmClients();
        return res.status(200).json({ clients });
      }
      if (resource === "properties") {
        const clientId =
          typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
        const propertyId =
          typeof req.query.id === "string" ? req.query.id.trim() : "";
        if (propertyId && req.query.billing === "1") {
          return res.status(200).json({ benchmarks: await listBenchmarks(propertyId) });
        }
        if (propertyId && req.query.impact === "1") {
          return res.status(200).json({ impact: await propertyDeleteImpact(propertyId) });
        }
        if (propertyId) {
          const property = await getPmPropertyDetail(propertyId);
          if (!property) return res.status(404).json({ error: "Property not found." });
          return res.status(200).json({ property });
        }
        const properties = await listPmProperties(clientId || undefined);
        return res.status(200).json({ properties });
      }
      if (resource === "settings") {
        return res.status(200).json(await settingsPayload());
      }
      if (resource === "hospitable") {
        const pat = await getHospitablePat();
        if (!pat) {
          return res.status(400).json({
            error: "Hospitable is not connected. Paste your PAT in Settings first.",
          });
        }
        const [all, linked] = await Promise.all([
          listAllHospitableProperties(pat),
          listLinkedHospitableIds(),
        ]);
        const includeAll =
          req.query.include === "all" ||
          req.query.all === "1" ||
          req.query.all === "true";
        const available = includeAll ? all : all.filter((p) => !linked.has(p.id));
        return res.status(200).json({
          available,
          all,
          total: all.length,
          linked_count: linked.size,
        });
      }
      if (resource === "month_close") {
        const yearMonth =
          typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
            ? req.query.month
            : previousYearMonth();
        const clientId =
          typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
        const portfolio = await buildMonthPortfolio(yearMonth, {
          clientId: clientId || undefined,
        });
        const fees = {
          management_fees_cents: portfolio.mrg_commission_cents,
          hst_cohost_cents: portfolio.hst_cohost_cents ?? 0,
          hst_invoice_cents: portfolio.hst_invoice_cents,
        };
        let company = emptyCompanyMonthPnl(yearMonth, fees);
        try {
          company = await buildCompanyMonthPnl(yearMonth, fees);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "";
          if (!/pm_company_|does not exist|schema cache/i.test(msg)) throw err;
        }
        return res.status(200).json({ portfolio, company });
      }
      if (resource === "owner_statement") {
        const yearMonth =
          typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
            ? req.query.month
            : previousYearMonth();
        const clientId =
          typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
        if (!clientId) {
          return res.status(400).json({ error: "client_id required." });
        }
        try {
          const statement = await buildOwnerStatement(clientId, yearMonth);
          return res.status(200).json({ statement });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Could not build statement.";
          const status = msg.includes("not found") ? 404 : 400;
          return res.status(status).json({ error: msg });
        }
      }
      if (resource === "month_end") {
        // Partner session only. Read-only: what would go out this month and what needs a look.
        const yearMonth =
          typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : previousYearMonth();
        const { buildMonthEnd } = await import("../pm/monthEnd.js");
        res.setHeader("Cache-Control", "private, no-store");
        return res.status(200).json(await buildMonthEnd(yearMonth));
      }
      if (resource === "monthly_report") {
        // Preview only (partner session). Nothing is sent from here.
        const yearMonth =
          typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
            ? req.query.month
            : previousYearMonth();
        const clientId =
          typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
        if (!clientId) return res.status(400).json({ error: "client_id required." });
        const { buildMonthlyReport } = await import("../pm/monthlyReport.js");
        try {
          const report = await buildMonthlyReport(clientId, yearMonth);
          res.setHeader("Cache-Control", "private, no-store");
          if (req.query.format === "json") {
            return res.status(200).json({ tie: report.tie, pages: report.pages, invoice: report.invoice });
          }
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader("X-Robots-Tag", "noindex, nofollow");
          return res.status(200).send(report.html);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Could not build the report.";
          return res.status(msg.includes("not found") ? 404 : 400).json({ error: msg });
        }
      }
      if (resource === "earnings") {
        const propertyId =
          typeof req.query.property_id === "string" ? req.query.property_id.trim() : "";
        const yearMonth =
          typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
            ? req.query.month
            : previousYearMonth();
        if (!propertyId) return res.status(400).json({ error: "property_id required." });

        const detail = await getPmPropertyDetail(propertyId);
        if (!detail) return res.status(400).json({ error: "Property not found." });

        let statement = await buildMonthStatement(propertyId, yearMonth);
        let autoSynced = false;
        let syncReason = "";

        const wantAuto =
          req.query.auto_sync !== "0" &&
          Boolean(detail.hospitable_property_id);

        if (wantAuto) {
          const need = await propertyNeedsAutoSync(propertyId, yearMonth);
          if (need.needed) {
            if (need.reason === "zero_financials") {
              // Re-pull the viewed month so payouts re-parse correctly.
              await syncHospitableReservations({ propertyId, yearMonth });
            } else {
              await syncHospitableReservations({
                propertyId,
                lookbackMonths: AUTO_SYNC_LOOKBACK_MONTHS,
              });
            }
            statement = await buildMonthStatement(propertyId, yearMonth);
            autoSynced = true;
            syncReason = need.reason;
          }
        }

        return res.status(200).json({
          statement,
          auto_synced: autoSynced,
          sync_reason: syncReason || undefined,
        });
      }
      if (resource === "expense_receipt") {
        const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
        if (!id) return res.status(400).json({ error: "id required." });
        const url = await getExpenseReceiptUrl(id);
        return res.status(200).json({ url });
      }
      if (resource === "property_cover") {
        const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
        if (!id) return res.status(400).json({ error: "id required." });
        const url = await getPropertyCoverUrl(id);
        if (!url) return res.status(404).json({ error: "No cover photo." });
        return res.status(200).json({ url });
      }
      if (resource === "client_checklist") {
        const clientId = typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
        if (!clientId) return res.status(400).json({ error: "client_id is required." });
        const checklist = await loadClientChecklist(clientId);
        return res.status(200).json({ steps: checklist.steps, notes: checklist.notes });
      }
      if (resource === "contracts") {
        const clientId =
          typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
        const propertyId =
          typeof req.query.property_id === "string" ? req.query.property_id.trim() : "";
        const contracts = await listContracts({
          client_id: clientId || undefined,
          property_id: propertyId || undefined,
        });
        return res.status(200).json({ contracts });
      }
      if (resource === "contract_url") {
        const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
        if (!id) return res.status(400).json({ error: "id required." });
        const source =
          req.query.source === "1" ||
          req.query.source === "true" ||
          req.query.edit === "1";
        const url = source
          ? await getContractEditPdfUrl(id)
          : await getContractDownloadUrl(id);
        if (req.query.redirect === "1") {
          res.setHeader("Cache-Control", "no-store");
          res.redirect(302, url);
          return;
        }
        return res.status(200).json({ url });
      }
      if (resource === "contract_templates") {
        const include =
          req.query.include_archived === "1" || req.query.include_archived === "true";
        const templates = await listContractTemplates(include);
        return res.status(200).json({ templates });
      }
      if (resource === "contract_template_url") {
        const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
        if (!id) return res.status(400).json({ error: "id required." });
        const url = await getTemplateDownloadUrl(id);
        return res.status(200).json({ url });
      }
      if (resource === "portal_preview") {
        const clientId =
          typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
        if (!clientId) return res.status(400).json({ error: "client_id required." });
        const client = await getPmClient(clientId);
        if (!client) return res.status(404).json({ error: "Client not found." });
        const user = await ensurePortalUserForClient({
          pm_client_id: clientId,
          email: client.email,
          fullName: client.name,
        });
        return res.status(200).json({
          slug: user.slug,
          preview_token: createOwnerPreviewToken(user.slug),
          owner_url: ownerPortalUrl(user.slug),
        });
      }
      if (resource === "portal_user") {
        const clientId =
          typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
        if (!clientId) return res.status(400).json({ error: "client_id required." });
        const user = await getPortalUserByClientId(clientId);
        const { getAwaitingContractForClient, listSignedContractsForClient } =
          await import("../pm/contractStore.js");
        const awaiting = user ? await getAwaitingContractForClient(clientId) : null;
        const signed = user ? await listSignedContractsForClient(clientId) : [];
        return res.status(200).json({
          portal_user: user ? publicPortalUser(user) : null,
          owner_url: user ? ownerPortalUrl(user.slug) : null,
          awaiting_contract: awaiting
            ? {
                id: awaiting.id,
                title: awaiting.title,
                status: awaiting.status,
                template_id: awaiting.template_id || null,
                sign_fields: awaiting.sign_fields ?? [],
              }
            : null,
          signed_contracts: signed.map((c) => ({
            id: c.id,
            title: c.title,
            signed_on: c.signed_on,
            status: c.status,
          })),
        });
      }
      if (resource === "board") {
        // The Tasks board for a partner; opening it syncs the calendar and closes resolved tasks.
        const viewer = { name: (typeof req.query.viewer === "string" && req.query.viewer.trim()) || "Shane", partner: true };
        return res.status(200).json(req.query.open === "1" ? await boardOpen(viewer) : await boardPayload(viewer));
      }
      if (resource === "tasks") {
        const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
        if (id) {
          const task = await getPmTask(id);
          if (!task) return res.status(404).json({ error: "Task not found." });
          return res.status(200).json({ task });
        }
        const statusRaw =
          typeof req.query.status === "string" ? req.query.status.trim() : "openish";
        const status =
          statusRaw === "all" || statusRaw === "openish"
            ? statusRaw
            : asTaskStatus(statusRaw) || "openish";
        const assignee =
          typeof req.query.assignee === "string" ? req.query.assignee.trim() : "";
        const taskTypeRaw =
          typeof req.query.task_type === "string" ? req.query.task_type.trim() : "";
        const task_type = asTaskType(taskTypeRaw) || "";
        const tasks = await listPmTasks({
          status,
          assignee: assignee || undefined,
          task_type: task_type || undefined,
        });
        return res.status(200).json({ tasks });
      }
      if (resource === "design") {
        const ds = await import("../pm/designStore.js");
        const actor = { role: "partner" as const, name: "Shane" };
        const pid = typeof req.query.id === "string" ? req.query.id.trim() : "";
        const view = typeof req.query.view === "string" ? req.query.view : "";
        if (view === "ledger") return res.status(200).json({ rows: await ds.ledger() });
        if (view === "designers") return res.status(200).json({ designers: await ds.designerNames() });
        if (view === "units") return res.status(200).json({ units: await ds.unitsForDesign() });
        if (pid && view === "inputs") return res.status(200).json(await ds.projectInputs(pid, actor));
        if (pid) return res.status(200).json(await ds.getProject(pid, actor));
        return res.status(200).json({ projects: await ds.listProjects(actor) });
      }
      if (resource === "reports") {
        /* Reports tab (Report 1): partners only, like everything behind this admin session. */
        const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
        if (req.query.op === "usage") return res.status(200).json(await reportsUsage());
        if (id) return res.status(200).json({ report: await getReport(id) });
        return res.status(200).json({ reports: await listReports(), usage: await reportsUsage().catch(() => null) });
      }
      if (resource === "onboarding") {
        const op =
          typeof req.query.op === "string" ? req.query.op.trim() : "";
        if (op === "intake_progress") {
          const unitId =
            typeof req.query.unitId === "string"
              ? req.query.unitId.trim()
              : typeof req.query.unit_id === "string"
                ? req.query.unit_id.trim()
                : "";
          if (!unitId) return res.status(400).json({ error: "unitId required." });
          const stream =
            req.query.stream === "1" ||
            req.query.stream === "true";
          if (stream) {
            return res.status(200).json(await getIntakeProgressStream(unitId));
          }
          return res.status(200).json(await getIntakeProgress(unitId));
        }
        if (op === "unit_review") {
          const unitId = typeof req.query.unitId === "string" ? req.query.unitId.trim() : "";
          if (!unitId) return res.status(400).json({ error: "unitId required." });
          const [review, golive, procurement] = await Promise.all([
            getClientReview(unitId),
            getGoLive(unitId),
            getProcurement(unitId).catch((e) => ({ linked: true, report: null, lines: [], setupError: e instanceof Error ? e.message : "Could not load procurement." })),
          ]);
          let me = "Admin";
          try {
            const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
            me = (partner?.name || "").trim().split(/\s+/)[0] || "Admin";
          } catch {
            me = "Admin";
          }
          return res.status(200).json({ review, golive, procurement, me });
        }
        if (op === "unit_stravo") {
          const unitId = typeof req.query.unitId === "string" ? req.query.unitId.trim() : "";
          if (!unitId) return res.status(400).json({ error: "unitId required." });
          if (req.query.part === "launch") return res.status(200).json({ launch: await launchInfo(unitId) });
          return res.status(200).json({ app: await appSetupCounts(unitId) });
        }
        if (op === "for_client") {
          const cid = typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
          if (!cid) return res.status(400).json({ error: "client_id required." });
          return res.status(200).json({ units: await unitsForClient(cid) });
        }
        if (op === "search_stravo_properties") {
          const q =
            typeof req.query.q === "string"
              ? req.query.q
              : typeof req.query.term === "string"
                ? req.query.term
                : "";
          const properties = await searchStravoProperties(q);
          return res.status(200).json({ properties });
        }
        const [snap, welcomeTemplates] = await Promise.all([
          onboardingSnapshot(torontoToday()),
          getCrmSettings()
            .then((st) =>
              (st.welcome_message_templates || []).map((t) => ({
                name: t.name,
                message: t.message,
                isDefault: Boolean(t.is_default) || !String(t.trigger || "").trim(),
              })),
            )
            .catch(() => []),
        ]);
        return res.status(200).json({ ...snap, welcomeTemplates });
      }
      if (resource === "team_members") {
        const members = await listPmTeamMembers();
        return res.status(200).json({ members });
      }
      if (resource === "team_callers") {
        const callers = await listTeamCallers();
        return res.status(200).json({ callers });
      }
      if (resource === "staff_users") {
        const users = await listStaffUsers();
        return res.status(200).json({
          users: users.map(publicStaffUser),
        });
      }
      if (resource === "time_entries") {
        const staffId =
          typeof req.query.staff_user_id === "string"
            ? req.query.staff_user_id.trim()
            : "";
        const since =
          typeof req.query.since === "string" ? req.query.since.trim() : weekStartIso();
        const entries = await listTimeEntriesAdmin({
          staff_user_id: staffId || undefined,
          since: since || undefined,
        });
        const total_hours = entries.reduce((sum, e) => sum + e.hours, 0);
        return res.status(200).json({ entries, since, total_hours });
      }
      if (resource === "sops") {
        const slug = typeof req.query.slug === "string" ? req.query.slug.trim() : "";
        if (slug) {
          const sop = await getSopBySlug(slug);
          return res.status(200).json({ sop });
        }
        const category = typeof req.query.category === "string" ? req.query.category.trim() : undefined;
        const sops = await listSops({ category });
        return res.status(200).json({ sops });
      }
      if (resource === "company_subscriptions") {
        const subscriptions = await listCompanySubscriptions();
        return res.status(200).json({ subscriptions });
      }
      if (resource === "review_replies") {
        const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
        if (id) {
          const job = await getReviewReplyJob(id);
          if (!job) return res.status(404).json({ error: "Review reply not found." });
          return res.status(200).json({ job });
        }
        const statusRaw =
          typeof req.query.status === "string" ? req.query.status.trim() : "pending";
        const status =
          statusRaw === "all" ||
          statusRaw === "pending" ||
          statusRaw === "posted" ||
          statusRaw === "held" ||
          statusRaw === "removal"
            ? statusRaw
            : "pending";
        const jobs = await listReviewReplyJobs({ status });
        return res.status(200).json({ jobs });
      }
      return res.status(400).json({ error: "Unknown resource." });
    }

    if (req.method === "POST") {
      const body = readBody(req);
      const op = str(body.op);

      if (resource === "month_end" && op === "send") {
        // The one place month end goes out. Needs the partner's explicit confirm from the confirm sheet.
        const clientId = str(body.client_id).trim();
        const yearMonth = str(body.month);
        if (body.confirm !== true) return res.status(400).json({ error: "Send needs a confirm." });
        if (!clientId || !/^\d{4}-\d{2}$/.test(yearMonth)) return res.status(400).json({ error: "client_id and month required." });
        const expect = typeof body.expect_total_cents === "number" ? Math.round(body.expect_total_cents) : NaN;
        if (!Number.isFinite(expect)) return res.status(400).json({ error: "expect_total_cents required." });
        let me = "Admin";
        try {
          const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
          me = (partner?.name || "").trim().split(/\s+/)[0] || "Admin";
        } catch {
          me = "Admin";
        }
        const { sendMonthEnd } = await import("../pm/monthEndSend.js");
        try {
          const out = await sendMonthEnd({ clientId, yearMonth, by: me, expectTotalCents: expect });
          return res.status(200).json({ ok: true, ...out });
        } catch (err) {
          return res.status(400).json({ error: err instanceof Error ? err.message : "The send failed." });
        }
      }

      if (resource === "month_end" && op === "save") {
        // Save email edits or Approve. Never sends anything.
        const clientId = str(body.client_id).trim();
        const yearMonth = str(body.month);
        if (!clientId || !/^\d{4}-\d{2}$/.test(yearMonth)) return res.status(400).json({ error: "client_id and month required." });
        let me = "Admin";
        try {
          const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
          me = (partner?.name || "").trim().split(/\s+/)[0] || "Admin";
        } catch {
          me = "Admin";
        }
        const { saveMonthEndDraft } = await import("../pm/monthEnd.js");
        await saveMonthEndDraft(
          clientId,
          yearMonth,
          {
            approve: body.approve === true,
            email_to: typeof body.email_to === "string" ? body.email_to : undefined,
            email_subject: typeof body.email_subject === "string" ? body.email_subject : undefined,
            email_message: typeof body.email_message === "string" ? body.email_message : undefined,
          },
          me,
        );
        return res.status(200).json({ ok: true });
      }

      if (resource === "clients") {
        if (op === "create") {
          const client = await createPmClient({
            name: str(body.name),
            email: str(body.email),
            phone: str(body.phone),
            status: body.status === "paused" ? "paused" : "active",
            kind: body.kind === "contact" || body.kind === "owner" || body.kind === "client" ? body.kind : "client",
            stage: body.stage === "onboarding" ? "onboarding" : "live",
          });
          return res.status(200).json({ client });
        }
        if (op === "update") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          const client = await updatePmClient(id, {
            name: body.name != null ? str(body.name) : undefined,
            email: body.email != null ? str(body.email) : undefined,
            phone: body.phone != null ? str(body.phone) : undefined,
            status:
              body.status === "paused" || body.status === "active"
                ? body.status
                : undefined,
            kind: body.kind === "client" || body.kind === "contact" || body.kind === "owner" ? body.kind : undefined,
            stage: body.stage === "live" || body.stage === "onboarding" ? body.stage : undefined,
          });
          return res.status(200).json({ client });
        }
        if (op === "delete") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await deletePmClient(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "properties") {
        if (op === "delete") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          return res.status(200).json({ deleted: await deletePmProperty(id, str(body.confirm_name)) });
        }
        if (op === "create") {
          let hstBps: number | undefined;
          if (typeof body.hst_bps === "number") hstBps = body.hst_bps;
          else if (typeof body.hst_percent === "number" || typeof body.hst_percent === "string") {
            hstBps = percentToRateBps(Number(body.hst_percent));
          }
          let rateBps: number | undefined;
          if (typeof body.rate_bps === "number") rateBps = body.rate_bps;
          else if (typeof body.rate_percent === "number" || typeof body.rate_percent === "string") {
            rateBps = percentToRateBps(Number(body.rate_percent));
          }
          const property = await createPmProperty({
            client_id: str(body.client_id),
            name: str(body.name),
            address: str(body.address),
            hospitable_property_id: str(body.hospitable_property_id),
            cleaning_fee_keeper:
              body.cleaning_fee_keeper === "host" || body.cleaning_fee_keeper === "mrg"
                ? body.cleaning_fee_keeper
                : undefined,
            commission_base_mode:
              body.commission_base_mode === "nightly" ||
              body.commission_base_mode === "nightly_minus_host_fee"
                ? body.commission_base_mode
                : undefined,
            hst_mode:
              body.hst_mode === "invoice" || body.hst_mode === "cohost"
                ? body.hst_mode
                : undefined,
            hst_bps: hstBps,
            rate_bps: rateBps,
          });
          await syncUnitsFromOps().catch(() => undefined);
          // Cover photo from the listing's hero shot (first Hospitable/Airbnb image). Never blocks creation.
          const cover = await pullHospitableCover(property.id).catch((err: unknown) => ({
            pulled: false,
            reason: err instanceof Error ? err.message : "Could not pull the listing photo.",
          }));
          // Billing terms from the client's signed CRM contract (confirmed on the Go-live check). Never blocks creation.
          const prefill = await applyContractPrefill(property.id).catch((err: unknown) => ({
            applied: false,
            reason: err instanceof Error ? err.message : "Could not read the signed contract.",
            property: null,
          }));
          return res.status(200).json({
            property: prefill.property ?? (cover.pulled ? (await getPmPropertyDetail(property.id)) ?? property : property),
            billing_prefill: { applied: prefill.applied, reason: prefill.reason },
            cover_photo: cover,
          });
        }
        if (op === "import_hospitable") {
          let hstBps: number | undefined;
          if (typeof body.hst_bps === "number") hstBps = body.hst_bps;
          else if (typeof body.hst_percent === "number" || typeof body.hst_percent === "string") {
            hstBps = percentToRateBps(Number(body.hst_percent));
          }
          let rateBps: number | undefined;
          if (typeof body.rate_bps === "number") rateBps = body.rate_bps;
          else if (typeof body.rate_percent === "number" || typeof body.rate_percent === "string") {
            rateBps = percentToRateBps(Number(body.rate_percent));
          }
          const property = await importHospitableProperty({
            client_id: str(body.client_id),
            hospitable_property_id: str(body.hospitable_property_id),
            name: str(body.name),
            address: str(body.address),
            cleaning_fee_keeper:
              body.cleaning_fee_keeper === "host" || body.cleaning_fee_keeper === "mrg"
                ? body.cleaning_fee_keeper
                : undefined,
            commission_base_mode:
              body.commission_base_mode === "nightly" ||
              body.commission_base_mode === "nightly_minus_host_fee"
                ? body.commission_base_mode
                : undefined,
            hst_mode:
              body.hst_mode === "invoice" || body.hst_mode === "cohost"
                ? body.hst_mode
                : undefined,
            hst_bps: hstBps,
            rate_bps: rateBps,
          });
          await syncUnitsFromOps().catch(() => undefined);
          // Cover photo from the listing's hero shot (first Hospitable/Airbnb image). Never blocks creation.
          const cover = await pullHospitableCover(property.id).catch((err: unknown) => ({
            pulled: false,
            reason: err instanceof Error ? err.message : "Could not pull the listing photo.",
          }));
          // Billing terms from the client's signed CRM contract (confirmed on the Go-live check). Never blocks creation.
          const prefill = await applyContractPrefill(property.id).catch((err: unknown) => ({
            applied: false,
            reason: err instanceof Error ? err.message : "Could not read the signed contract.",
            property: null,
          }));
          return res.status(200).json({
            property: prefill.property ?? (cover.pulled ? (await getPmPropertyDetail(property.id)) ?? property : property),
            billing_prefill: { applied: prefill.applied, reason: prefill.reason },
            cover_photo: cover,
          });
        }
        if (op === "update") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          let hstBps: number | undefined;
          if (typeof body.hst_bps === "number") hstBps = body.hst_bps;
          else if (typeof body.hst_percent === "number" || typeof body.hst_percent === "string") {
            hstBps = percentToRateBps(Number(body.hst_percent));
          }
          const keeper =
            body.cleaning_fee_keeper === "host" || body.cleaning_fee_keeper === "mrg"
              ? body.cleaning_fee_keeper
              : undefined;
          const baseMode =
            body.commission_base_mode === "nightly" ||
            body.commission_base_mode === "nightly_minus_host_fee"
              ? body.commission_base_mode
              : undefined;
          const hstMode =
            body.hst_mode === "invoice" || body.hst_mode === "cohost"
              ? body.hst_mode
              : undefined;
          const property = await updatePmProperty(id, {
            name: body.name != null ? str(body.name) : undefined,
            address: body.address != null ? str(body.address) : undefined,
            client_id: body.client_id != null ? str(body.client_id) : undefined,
            hospitable_property_id:
              body.hospitable_property_id != null
                ? str(body.hospitable_property_id)
                : undefined,
            guidebook_property_id:
              body.guidebook_property_id != null
                ? str(body.guidebook_property_id)
                : undefined,
            hub_property_id:
              body.hub_property_id != null ? str(body.hub_property_id) : undefined,
            hospitable_dashboard_id:
              body.hospitable_dashboard_id != null
                ? str(body.hospitable_dashboard_id)
                : undefined,
            active: typeof body.active === "boolean" ? body.active : undefined,
            cleaning_fee_keeper: keeper,
            commission_base_mode: baseMode,
            hst_mode: hstMode,
            hst_bps: hstBps,
            str_permit_number:
              body.str_permit_number != null ? str(body.str_permit_number) : undefined,
            str_municipality:
              body.str_municipality != null ? str(body.str_municipality) : undefined,
            str_permit_applied_on:
              body.str_permit_applied_on === null
                ? null
                : body.str_permit_applied_on != null
                  ? str(body.str_permit_applied_on) || null
                  : undefined,
            str_permit_issued_on:
              body.str_permit_issued_on === null
                ? null
                : body.str_permit_issued_on != null
                  ? str(body.str_permit_issued_on) || null
                  : undefined,
            str_day_cap:
              typeof body.str_day_cap === "number"
                ? body.str_day_cap
                : body.str_day_cap != null
                  ? Number(body.str_day_cap)
                  : undefined,
            mat_required:
              typeof body.mat_required === "boolean" ? body.mat_required : undefined,
          });
          if (body.name != null || body.address != null || typeof body.active === "boolean") {
            await syncUnitsFromOps().catch(() => undefined);
          }
          return res.status(200).json({ property });
        }
        if (op === "mark_mat_filing") {
          const propertyId = str(body.property_id || body.id);
          if (!propertyId) return res.status(400).json({ error: "property_id required." });
          const year = Number(body.year);
          const quarter = Number(body.quarter);
          if (!Number.isFinite(year) || !Number.isFinite(quarter)) {
            return res.status(400).json({ error: "year and quarter required." });
          }
          const filed =
            body.filed === true || body.filed === 1 || body.filed === "1";
          await markMatFiling({
            property_id: propertyId,
            year,
            quarter,
            filed,
            filed_on:
              body.filed_on === null
                ? null
                : body.filed_on != null
                  ? str(body.filed_on) || null
                  : undefined,
            notes: body.notes != null ? str(body.notes) : undefined,
          });
          const property = await getPmPropertyDetail(propertyId);
          return res.status(200).json({ property });
        }
        if (op === "save_billing") {
          const propertyId = str(body.property_id || body.id);
          if (!propertyId) return res.status(400).json({ error: "property_id required." });
          // Who confirmed comes from the session (partner sign-in), never from the request body.
          let by = "Admin";
          try {
            const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
            by = (partner?.name || "").trim().split(/\s+/)[0] || "Admin";
          } catch {
            by = "Admin";
          }
          const { contract_source: _cs, confirmed_by: _cb, ...input } = body as unknown as SaveBillingInput;
          const property = await savePropertyBilling({ ...input, property_id: propertyId, confirmed_by: by });
          return res.status(200).json({ property, benchmarks: await listBenchmarks(propertyId) });
        }
        if (op === "seed_benchmarks") {
          const propertyId = str(body.property_id || body.id);
          if (!propertyId) return res.status(400).json({ error: "property_id required." });
          const year = Math.round(Number(body.year));
          if (!Number.isFinite(year) || year < 2020 || year > 2100) return res.status(400).json({ error: "year required." });
          const source = body.source === "market" ? "market" : "last_year";
          return res.status(200).json(await seedBenchmarks(propertyId, year, source));
        }
        if (op === "change_rate") {
          const propertyId = str(body.property_id || body.id);
          if (!propertyId) return res.status(400).json({ error: "property_id required." });
          let rateBps: number;
          if (typeof body.rate_bps === "number") rateBps = body.rate_bps;
          else if (typeof body.rate_percent === "number") {
            rateBps = percentToRateBps(body.rate_percent);
          } else if (typeof body.rate_percent === "string") {
            rateBps = percentToRateBps(Number(body.rate_percent));
          } else {
            return res.status(400).json({ error: "rate_percent required." });
          }
          const property = await changePmCommission({
            property_id: propertyId,
            rate_bps: rateBps,
            effective_from: str(body.effective_from),
            note: str(body.note),
          });
          return res.status(200).json({ property });
        }
        if (op === "link_hospitable") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          const hid = str(body.hospitable_property_id);
          if (hid) {
            const linked = await listLinkedHospitableIds();
            const existing = await getPmPropertyDetail(id);
            if (linked.has(hid) && existing?.hospitable_property_id !== hid) {
              return res.status(400).json({
                error: "That Hospitable unit is already linked to another property.",
              });
            }
          }
          let property = await updatePmProperty(id, {
            hospitable_property_id: hid,
          });
          let cover: { pulled: boolean; reason: string } | null = null;
          if (hid) {
            cover = await pullHospitableCover(id).catch((err: unknown) => ({
              pulled: false,
              reason: err instanceof Error ? err.message : "Could not pull the listing photo.",
            }));
            if (cover.pulled) property = (await getPmPropertyDetail(id)) ?? property;
          }
          return res.status(200).json({ property, cover_photo: cover });
        }
        if (op === "link_apps") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          if (body.hospitable_property_id != null) {
            const hid = str(body.hospitable_property_id);
            if (hid) {
              const linked = await listLinkedHospitableIds();
              const existing = await getPmPropertyDetail(id);
              if (linked.has(hid) && existing?.hospitable_property_id !== hid) {
                return res.status(400).json({
                  error: "That Hospitable unit is already linked to another property.",
                });
              }
            }
          }
          const property = await updatePmProperty(id, {
            hospitable_property_id:
              body.hospitable_property_id != null
                ? str(body.hospitable_property_id)
                : undefined,
            guidebook_property_id:
              body.guidebook_property_id != null
                ? str(body.guidebook_property_id)
                : undefined,
            hub_property_id:
              body.hub_property_id != null ? str(body.hub_property_id) : undefined,
            hospitable_dashboard_id:
              body.hospitable_dashboard_id != null
                ? str(body.hospitable_dashboard_id)
                : undefined,
          });
          return res.status(200).json({ property });
        }
        if (op === "push_to_cleaner") {
          const id = str(body.id || body.property_id);
          if (!id) return res.status(400).json({ error: "id required." });
          const result = await pushPropertyToCleanerHub(id);
          const property = await getPmPropertyDetail(id);
          return res.status(200).json({ ...result, property });
        }
        if (op === "link_health") {
          const links = await listPmPropertyLinkHealth();
          const summary = {
            total: links.length,
            linked: links.filter((l) => l.status === "linked").length,
            missing_hospitable: links.filter((l) => l.status === "missing_hospitable")
              .length,
            missing_hub: links.filter((l) => l.status === "missing_hub").length,
            missing_guidebook: links.filter((l) => l.status === "missing_guidebook")
              .length,
            partial: links.filter((l) => l.status === "partial").length,
          };
          return res.status(200).json({ links, summary });
        }
        if (op === "resolve_hospitable") {
          const hid = str(body.hospitable_property_id || body.id);
          if (!hid) {
            return res.status(400).json({ error: "hospitable_property_id required." });
          }
          const identity = await resolveByHospitablePropertyId(hid);
          if (!identity) return res.status(404).json({ error: "Property not found." });
          return res.status(200).json({ identity });
        }
        if (op === "workflow_negative_reviews") {
          const propertyId = str(body.property_id || body.id) || undefined;
          const result = await ensureNegativeReviewTasks({
            propertyId,
            maxStars: typeof body.max_stars === "number" ? body.max_stars : 4,
          });
          return res.status(200).json(result);
        }
        if (op === "workflow_supply_reorder") {
          const propertyId = str(body.property_id || body.id);
          if (!propertyId) return res.status(400).json({ error: "property_id required." });
          const task = await ensureSupplyReorderTask({
            propertyId,
            itemName: str(body.item_name) || "Supply",
            detail: str(body.detail),
          });
          return res.status(200).json({ task });
        }
        if (op === "workflow_turnover_qa") {
          const propertyId = str(body.property_id || body.id);
          if (!propertyId) return res.status(400).json({ error: "property_id required." });
          const task = await ensureTurnoverQaTask({
            propertyId,
            cleaningTaskId: str(body.cleaning_task_id) || undefined,
            detail: str(body.detail),
          });
          return res.status(200).json({ task });
        }
        if (op === "upload_cover") {
          const id = str(body.id || body.property_id);
          if (!id) return res.status(400).json({ error: "id required." });
          const b64 = str(body.image_base64 || body.cover_base64);
          if (!b64) return res.status(400).json({ error: "image_base64 required." });
          let buffer: Buffer;
          try {
            buffer = Buffer.from(b64, "base64");
          } catch {
            return res.status(400).json({ error: "Invalid image_base64." });
          }
          const property = await uploadPropertyCover({
            property_id: id,
            filename: str(body.filename) || "cover.jpg",
            mime: str(body.mime) || "image/jpeg",
            buffer,
          });
          return res.status(200).json({ property });
        }
        if (op === "remove_cover") {
          const id = str(body.id || body.property_id);
          if (!id) return res.status(400).json({ error: "id required." });
          const property = await removePropertyCover(id);
          return res.status(200).json({ property });
        }
      }

      if (resource === "earnings") {
        if (op === "sync") {
          const yearMonth =
            str(body.month) && /^\d{4}-\d{2}$/.test(str(body.month))
              ? str(body.month)
              : previousYearMonth();
          const propertyId = str(body.property_id) || undefined;
          const lookback =
            body.lookback === true || body.lookback === 1 || body.lookback === "1";
          const result = await syncHospitableReservations(
            lookback
              ? { propertyId, lookbackMonths: AUTO_SYNC_LOOKBACK_MONTHS }
              : { yearMonth, propertyId },
          );
          let reviewsSynced = 0;
          try {
            const rev = await syncHospitableReviews(
              propertyId ? { propertyId } : undefined,
            );
            reviewsSynced = rev.synced;
          } catch {
            /* reviews optional until migration */
          }
          const statement = propertyId
            ? await buildMonthStatement(propertyId, yearMonth)
            : null;
          return res.status(200).json({
            ...result,
            reviews_synced: reviewsSynced,
            statement,
            month: yearMonth,
          });
        }
        if (op === "month_check") {
          const propertyId = str(body.property_id);
          const yearMonth = str(body.month);
          if (!propertyId || !/^\d{4}-\d{2}$/.test(yearMonth)) {
            return res.status(400).json({ error: "property_id and month required." });
          }
          const { setBillingMonthCheck } = await import("../pm/statementMath.js");
          await setBillingMonthCheck(
            propertyId,
            yearMonth,
            {
              checked_codes: Array.isArray(body.checked_codes) ? body.checked_codes.map((c) => String(c)) : undefined,
            },
            "admin",
          );
          const statement = await buildMonthStatement(propertyId, yearMonth);
          return res.status(200).json({ statement });
        }
        if (op === "sync_reviews") {
          const propertyId = str(body.property_id) || undefined;
          const result = await syncHospitableReviews(
            propertyId ? { propertyId } : undefined,
          );
          return res.status(200).json(result);
        }
        if (op === "add_expense") {
          const amountCents =
            typeof body.amount_cents === "number"
              ? Math.round(body.amount_cents)
              : moneyToCents(body.amount);
          if (!Number.isFinite(amountCents)) {
            return res.status(400).json({ error: "amount required." });
          }
          let receipt:
            | { filename: string; mime: string; buffer: Buffer }
            | null = null;
          const receiptB64 = str(body.receipt_base64);
          const receiptPath = str(body.receipt_uploaded_path);
          if (receiptPath) {
            const { takeIncomingUpload } = await import("../pm/contractStore.js");
            receipt = {
              filename: str(body.receipt_filename) || "receipt.pdf",
              mime: str(body.receipt_mime) || "application/pdf",
              buffer: await takeIncomingUpload(receiptPath),
            };
          } else if (receiptB64) {
            if (receiptB64.length > 14_000_000) {
              return res.status(400).json({ error: "Receipt too large (max ~10MB)." });
            }
            try {
              receipt = {
                filename: str(body.receipt_filename) || "receipt.pdf",
                mime: str(body.receipt_mime) || "application/pdf",
                buffer: Buffer.from(receiptB64, "base64"),
              };
            } catch {
              return res.status(400).json({ error: "Invalid receipt base64." });
            }
          }
          const expense = await createManualExpense({
            property_id: str(body.property_id),
            expense_date: str(body.expense_date),
            category: str(body.category) || "other",
            label: str(body.label) || str(body.note),
            amount_cents: amountCents,
            note: str(body.note),
            receipt,
          });
          return res.status(200).json({ expense });
        }
        if (op === "delete_expense") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await deleteManualExpense(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "contracts") {
        if (op === "upload_url") {
          const filename = str(body.filename);
          if (!filename) return res.status(400).json({ error: "filename required." });
          const { createContractUploadUrl } = await import("../pm/contractStore.js");
          const ticket = await createContractUploadUrl(filename);
          return res.status(200).json(ticket ? { direct: true, ...ticket } : { direct: false });
        }
        if (op === "create") {
          const filename = str(body.filename);
          const base64 = str(body.contentBase64);
          const uploadedPath = str(body.uploadedPath);
          if (!filename || (!base64 && !uploadedPath)) {
            return res.status(400).json({ error: "filename + file required." });
          }
          let buffer: Buffer;
          if (uploadedPath) {
            const { takeIncomingUpload } = await import("../pm/contractStore.js");
            buffer = await takeIncomingUpload(uploadedPath);
          } else {
            if (base64.length > 14_000_000) {
              return res.status(400).json({ error: "File too large (max ~10MB)." });
            }
            try {
              buffer = Buffer.from(base64, "base64");
            } catch {
              return res.status(400).json({ error: "Invalid base64." });
            }
          }
          const contract = await createContract({
            client_id: str(body.client_id) || null,
            property_id: str(body.property_id) || null,
            title: str(body.title) || filename,
            filename,
            mime: str(body.mime) || "application/pdf",
            buffer,
            signed_on: str(body.signed_on) || null,
            effective_from: str(body.effective_from) || null,
            effective_to: str(body.effective_to) || null,
            status:
              body.status === "draft" ||
              body.status === "expired" ||
              body.status === "awaiting_signature"
                ? body.status
                : "signed",
            note: str(body.note),
          });
          return res.status(200).json({ contract });
        }
        if (op === "delete") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await deleteContract(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "contract_templates") {
        if (op === "create") {
          const filename = str(body.filename);
          const base64 = str(body.contentBase64);
          if (!filename || !base64) {
            return res.status(400).json({ error: "filename + contentBase64 required." });
          }
          let buffer: Buffer;
          try {
            buffer = Buffer.from(base64, "base64");
          } catch {
            return res.status(400).json({ error: "Invalid base64." });
          }
          const template = await createContractTemplate({
            label: str(body.label) || filename,
            filename,
            mime: str(body.mime) || "application/pdf",
            buffer,
          });
          return res.status(200).json({ template });
        }
        if (op === "archive") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await archiveContractTemplate(id);
          return res.status(200).json({ ok: true });
        }
        if (op === "delete") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await deleteContractTemplate(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "portal_invite") {
        if (op === "send") {
          const clientId = str(body.client_id);
          if (!clientId) return res.status(400).json({ error: "client_id required." });
          const client = await getPmClient(clientId);
          if (!client) return res.status(404).json({ error: "Client not found." });

          const email = str(body.email) || client.email;
          const name = str(body.name) || client.name;
          if (!email) return res.status(400).json({ error: "Email required." });

          if (str(body.email) && str(body.email) !== client.email) {
            await updatePmClient(clientId, { email: str(body.email) });
          }
          if (str(body.phone)) {
            await updatePmClient(clientId, { phone: str(body.phone) });
          }
          if (str(body.name) && str(body.name) !== client.name) {
            await updatePmClient(clientId, { name: str(body.name) });
          }

          const existingHost =
            body.existing_host === true || str(body.kind) === "existing";
          const replaceId = str(body.replace_contract_id);
          const existingPortal = await getPortalUserByClientId(clientId);
          // After the host has signed in, never reset their password when sending
          // a new/replacement agreement — they keep the same portal login.
          const keepPortalLogin = Boolean(
            existingPortal?.last_login_at && !existingHost,
          );

          let user = existingPortal;
          let tempPassword: string | undefined;
          if (!keepPortalLogin) {
            const invited = await createOrRefreshPortalInvite({
              pm_client_id: clientId,
              email,
              fullName: name,
              slug: str(body.slug) || undefined,
            });
            user = invited.user;
            tempPassword = invited.tempPassword;
          }
          if (!user) {
            return res.status(500).json({ error: "Could not load portal user." });
          }

          const props = await listPmProperties(clientId).catch(() => []);
          const propertyId = str(body.property_id) || props[0]?.id || null;
          const propertyLabel = props.find((p) => p.id === propertyId)
            ? `${props.find((p) => p.id === propertyId)!.name}`
            : props[0]?.name;

          if (existingHost) {
            await cancelAwaitingContracts(
              clientId,
              "Superseded — existing host access (no new signature)",
            );

            const signedName = str(body.signed_filename);
            const signedB64 = str(body.signed_contentBase64);
            if (signedName && signedB64) {
              await createContract({
                client_id: clientId,
                property_id: propertyId,
                title: str(body.signed_title) || "Management agreement",
                filename: signedName,
                mime: str(body.signed_mime) || "application/pdf",
                buffer: Buffer.from(signedB64, "base64"),
                signed_on: str(body.signed_on) || new Date().toISOString().slice(0, 10),
                status: "signed",
                note: "Uploaded signed copy for existing host",
              });
            }

            const mail = await sendOwnerInviteEmail({
              to: email,
              firstName: user.first_name || "there",
              propertyLabel,
              slug: user.slug,
              tempPassword,
              kind: "existing",
            });

            return res.status(200).json({
              ok: true,
              kind: "existing",
              portal_user: publicPortalUser(user),
              owner_url: ownerPortalUrl(user.slug),
              email_sent: mail.ok,
              email_error: mail.ok ? null : mail.message || "Email failed",
            });
          }

          const templateId = str(body.template_id);
          const oneOffName = str(body.filename);
          const oneOffB64 = str(body.contentBase64);
          let pdf: { buffer: Buffer; filename: string; mime: string; title: string; template_id: string | null };

          if (replaceId) {
            const prev = await getContract(replaceId);
            if (!prev) return res.status(404).json({ error: "Contract not found." });
            if (prev.client_id !== clientId) {
              return res.status(400).json({ error: "That agreement is not on this client." });
            }
            if (prev.status === "signed") {
              return res.status(400).json({
                error: "This agreement is already signed. Send a new one instead of editing it.",
              });
            }
          }

          // Prefer a newly chosen template/PDF. Only reuse the prior source when
          // replace is field-layout-only (same PDF, no new file/template).
          if (templateId) {
            const t = await downloadTemplateBuffer(templateId);
            pdf = {
              buffer: t.buffer,
              filename: t.filename,
              mime: t.mime,
              title: t.label,
              template_id: templateId,
            };
          } else if (oneOffName && oneOffB64) {
            pdf = {
              buffer: Buffer.from(oneOffB64, "base64"),
              filename: oneOffName,
              mime: str(body.mime) || "application/pdf",
              title: str(body.title) || oneOffName,
              template_id: null,
            };
          } else if (replaceId) {
            const src = await downloadContractSourceBuffer(replaceId);
            pdf = {
              buffer: src.buffer,
              filename: src.filename,
              mime: src.mime,
              title: src.title,
              template_id: src.template_id,
            };
          } else {
            return res.status(400).json({
              error: "Pick a contract template or upload a PDF for this deal.",
            });
          }

          const signFields = normalizeSignFields(body.sign_fields);
          if (!hasHostSignature(signFields)) {
            return res.status(400).json({
              error: "Place at least one Host signature box on the PDF before sending.",
            });
          }
          const ours = mrgFields(signFields).map((f) =>
            f.type === "date" && !f.value?.trim() ? { ...f, value: todayIsoDate() } : f,
          );
          const missingMrgSign = ours.some(
            (f) => f.type === "signature" && !f.signature_png,
          );
          if (missingMrgSign) {
            return res.status(400).json({
              error: "Sign the MRG signature boxes before sending.",
            });
          }

          if (body.save_as_template === true && !templateId && oneOffName && oneOffB64) {
            await createContractTemplate({
              label: str(body.template_label) || str(body.title) || oneOffName,
              filename: oneOffName,
              mime: str(body.mime) || "application/pdf",
              buffer: pdf.buffer,
            }).catch(() => undefined);
          }
          // Do not write this deal's boxes onto the shared template — every customer
          // starts from a blank PDF and gets their own field layout.

          let buffer = pdf.buffer;
          if (ours.length) {
            buffer = await stampSignedPdf({
              pdfBuffer: buffer,
              fields: ours,
              signerName: ours.find((f) => f.type === "name" && f.value)?.value || "Mandel Realty Group",
              signedOnLabel: todayIsoDate(),
            });
          }

          const revised = Boolean(replaceId) || keepPortalLogin;
          const delivered = await deliverAwaitingContract({
            clientId,
            propertyId,
            title: pdf.title,
            filename: pdf.filename,
            mime: pdf.mime,
            buffer,
            sourceBuffer: pdf.buffer,
            templateId: pdf.template_id,
            signFields,
            email,
            firstName: user.first_name || "there",
            propertyLabel,
            slug: user.slug,
            tempPassword,
            kind: revised ? "revised" : "new",
          });
          const contract = delivered.contract;
          const mail = { ok: delivered.emailOk, message: delivered.emailError || undefined };

          return res.status(200).json({
            ok: true,
            portal_user: publicPortalUser(user),
            owner_url: ownerPortalUrl(user.slug),
            contracts_url: ownerPortalUrl(user.slug, "contracts"),
            contract,
            email_sent: mail.ok,
            email_error: mail.ok ? null : mail.message || "Email failed",
            temp_password_preview: process.env.NODE_ENV === "production" ? undefined : tempPassword,
          });
        }
      }

      if (resource === "settings") {
        if (op === "update") {
          let bps: number | undefined;
          if (typeof body.default_commission_bps === "number") {
            bps = body.default_commission_bps;
          } else if (
            typeof body.default_commission_percent === "number" ||
            typeof body.default_commission_percent === "string"
          ) {
            bps = percentToRateBps(Number(body.default_commission_percent));
          }
          let hstBps: number | undefined;
          if (typeof body.default_hst_bps === "number") {
            hstBps = body.default_hst_bps;
          } else if (
            typeof body.default_hst_percent === "number" ||
            typeof body.default_hst_percent === "string"
          ) {
            hstBps = percentToRateBps(Number(body.default_hst_percent));
          }
          const settings = await updatePmSettings({
            default_commission_bps: bps,
            default_hst_bps: hstBps,
          });
          return res.status(200).json({
            settings,
            hospitable_connected: await isHospitableConfigured(),
            hospitable_mcp: await isHospitableMcpConfigured(),
          });
        }
        if (op === "save_hospitable_pat") {
          const pat = str(body.hospitable_pat);
          if (!pat) return res.status(400).json({ error: "PAT is required." });
          await verifyHospitablePat(pat);
          const settings = await updatePmSettings({ hospitable_pat: pat });
          return res.status(200).json({
            settings,
            hospitable_connected: true,
            hospitable_mcp: await isHospitableMcpConfigured(),
          });
        }
        if (op === "clear_hospitable_pat") {
          const settings = await updatePmSettings({ hospitable_pat: "" });
          return res.status(200).json({
            settings,
            hospitable_connected: await isHospitableConfigured(),
            hospitable_mcp: await isHospitableMcpConfigured(),
          });
        }
        if (op === "save_hospitable_mcp") {
          const token = cleanMcpToken(str(body.hospitable_mcp_token));
          if (!token) return res.status(400).json({ error: "The MCP token is required." });
          try {
            await verifyHospitableMcpToken(token);
            const settings = await updatePmSettings({ hospitable_mcp_token: token });
            return res.status(200).json({
              settings,
              hospitable_connected: await isHospitableConfigured(),
              hospitable_mcp: true,
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : "Could not save the MCP token.";
            if (/hospitable_mcp_token|schema cache/i.test(message)) {
              return res.status(400).json({
                error: "The MCP token column is not on the database yet. Run supabase/pm_hospitable_mcp_token_v1.sql, then save the token again.",
              });
            }
            return res.status(400).json({ error: message });
          }
        }
        if (op === "clear_hospitable_mcp") {
          const settings = await updatePmSettings({ hospitable_mcp_token: "" });
          return res.status(200).json({
            settings,
            hospitable_connected: await isHospitableConfigured(),
            hospitable_mcp: await isHospitableMcpConfigured(),
          });
        }
      }

      if (resource === "board") {
        const viewer = { name: (typeof body.viewer === "string" && body.viewer.trim()) || "Shane", partner: true };
        try {
          return res.status(200).json(await boardAction(body as Record<string, unknown>, viewer));
        } catch (err) {
          if (err instanceof TasksNotReady) return res.status(200).json(await boardPayload(viewer));
          return res.status(400).json({ error: err instanceof Error ? err.message : "That didn't save. Try again." });
        }
      }

      if (resource === "tasks") {
        if (op === "create") {
          const assignees = asAssignees(body.assignees);
          const task = await createPmTask({
            title: str(body.title),
            detail: str(body.detail),
            status: asTaskStatus(body.status),
            priority: asTaskPriority(body.priority),
            assignees,
            assignee: assignees ? undefined : str(body.assignee),
            due_on: body.due_on == null || body.due_on === "" ? null : str(body.due_on),
            property_id:
              body.property_id == null || body.property_id === ""
                ? null
                : str(body.property_id),
            client_id:
              body.client_id == null || body.client_id === ""
                ? null
                : str(body.client_id),
            year_month: str(body.year_month),
            task_type: asTaskType(body.task_type),
            created_by: str(body.created_by),
            repeat_rule: asTaskRepeat(body.repeat_rule),
          });
          return res.status(200).json({ task });
        }
        if (op === "update") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          const patch: Parameters<typeof updatePmTask>[1] = {};
          if (body.title != null) patch.title = str(body.title);
          if (body.detail != null) patch.detail = str(body.detail);
          if (body.status != null) {
            const s = asTaskStatus(body.status);
            if (s) patch.status = s;
          }
          if (body.priority != null) {
            const p = asTaskPriority(body.priority);
            if (p) patch.priority = p;
          }
          if (body.assignees !== undefined) {
            patch.assignees = asAssignees(body.assignees) ?? [];
          } else if (body.assignee != null) {
            patch.assignee = str(body.assignee);
          }
          if (body.due_on !== undefined) {
            patch.due_on =
              body.due_on == null || body.due_on === "" ? null : str(body.due_on);
          }
          if (body.property_id !== undefined) {
            patch.property_id =
              body.property_id == null || body.property_id === ""
                ? null
                : str(body.property_id);
          }
          if (body.client_id !== undefined) {
            patch.client_id =
              body.client_id == null || body.client_id === ""
                ? null
                : str(body.client_id);
          }
          if (body.year_month != null) patch.year_month = str(body.year_month);
          if (body.task_type != null) {
            const t = asTaskType(body.task_type);
            if (t) patch.task_type = t;
          }
          if (body.repeat_rule != null) {
            const r = asTaskRepeat(body.repeat_rule);
            if (r) patch.repeat_rule = r;
          }
          const task = await updatePmTask(id, patch);
          return res.status(200).json({ task });
        }
        if (op === "delete") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await deletePmTask(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "design") {
        const ds = await import("../pm/designStore.js");
        let by = "Shane";
        try {
          const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
          by = (partner?.name || "").trim().split(/\s+/)[0] || "Shane";
        } catch {
          by = "Shane";
        }
        try {
          return res.status(200).json(await ds.runDesignOp(str(body.op), body, { role: "partner", name: by }));
        } catch (e) {
          return res.status(400).json({ error: e instanceof Error ? e.message : "Could not save." });
        }
      }

      if (resource === "reports") {
        const op = str(body.op);
        let by = "Admin";
        try {
          const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
          by = (partner?.name || "").trim().split(/\s+/)[0] || "Admin";
        } catch {
          by = "Admin";
        }
        const id = str(body.id);
        if (op === "create") {
          return res.status(200).json(await createReport((body.inputs || {}) as ReportInputs, by, { leadId: str(body.lead_id) || undefined, clientId: str(body.client_id) || undefined }));
        }
        if (!id && op !== "upload_proof") return res.status(400).json({ error: "id required." });
        if (op === "upload") {
          const kind = str(body.kind);
          if (kind !== "photo" && kind !== "actuals") return res.status(400).json({ error: "Unknown file kind." });
          return res.status(200).json(await uploadReportFile(id, kind, str(body.name), str(body.data_url)));
        }
        if (op === "upload_proof") {
          const kind = str(body.kind);
          if (kind !== "proof_before" && kind !== "proof_after") return res.status(400).json({ error: "Unknown file kind." });
          return res.status(200).json(await uploadReportFile(id, kind, str(body.name), str(body.data_url)));
        }
        if (op === "remove_file") {
          await removeReportFile(id, str(body.kind) === "actuals" ? "actuals" : "photo", Number(body.index));
          return res.status(200).json({ ok: true });
        }
        if (op === "step") {
          const step = str(body.step) as ReportStep;
          if (!REPORT_STEPS.includes(step)) return res.status(400).json({ error: "Unknown step." });
          return res.status(200).json(await runReportStep(id, step));
        }
        if (op === "save") {
          await saveReportText(id, (body.text || {}) as Record<string, string>, body.notes === undefined ? undefined : str(body.notes));
          return res.status(200).json({ ok: true });
        }
        if (op === "export") return res.status(200).json(await markReportExported(id));
        if (op === "range") return res.status(200).json(await setReportRange(id, Number(body.range_km)));
        if (op === "rebuild") return res.status(200).json(await rebuildReport(id));
        if (op === "stop" || op === "resume") {
          await setReportStopped(id, op === "stop");
          return res.status(200).json({ ok: true });
        }
        if (op === "delete") {
          await deleteReport(id);
          return res.status(200).json({ ok: true });
        }
        if (op === "cover") {
          await setReportCover(id, str(body.choice) === "none" ? "none" : "auto");
          return res.status(200).json({ ok: true });
        }
        if (op === "mark_sent") return res.status(200).json(await markReportSent(id, by));
        return res.status(400).json({ error: "Unknown op." });
      }
      if (resource === "onboarding") {
        const unit = str(body.unit_id);
        if (op === "add_unit") {
          let made;
          try {
            made = await addOnboardingUnit(
            {
              address: str(body.address),
              type: str(body.type),
              owner: str(body.owner),
              assignee: str(body.assignee),
              plan: str(body.plan) || undefined,
              planTier: str(body.plan_tier) || undefined,
              furniture: str(body.furniture) || undefined,
              furnitureBudget: typeof body.furniture_budget === "number" ? body.furniture_budget : undefined,
              strLicence: str(body.str_licence) || undefined,
              strPermitStatus: str(body.str_permit_status) || undefined,
              contractStatus: str(body.contract_status) || undefined,
              ownerPhone: str(body.owner_phone) || undefined,
              ownerWhatsapp: str(body.owner_whatsapp) || undefined,
              feeStatus: str(body.onboarding_fee_status) || undefined,
              feeAmount: typeof body.onboarding_fee_amount === "number" ? body.onboarding_fee_amount : undefined,
              existingAirbnbUrl: str(body.existing_airbnb_url) || undefined,
              buildingName: str(body.building_name) || undefined,
              unitFloor: str(body.unit_floor) || undefined,
              startedOn: str(body.started_on) || undefined,
              ownerEmail: str(body.owner_email) || undefined,
              leadSource: str(body.lead_source) || undefined,
              referredBy: str(body.referred_by) || undefined,
              bookedBy: str(body.booked_by) || undefined,
              closedBy: str(body.closed_by) || undefined,
              feeReason: str(body.onboarding_fee_reason) || undefined,
              leadId: str(body.lead_id) || undefined,
              clientId: str(body.client_id) || undefined,
              createLead: body.create_lead === true,
            },
            torontoToday(),
          );
          } catch (err) {
            // The same client never starts twice: send the partner to the unit that already exists.
            if (err instanceof AlreadyOnboarding) return res.status(409).json({ error: err.message, existing_unit_id: err.unitId, address: err.address });
            throw err;
          }
          return res.status(200).json({ unit_id: made.id, lead_id: made.leadId, notified: made.notified });
        }
        if (op === "toggle_task") {
          await toggleOnboardingTask(str(body.id), body.done === true, str(body.done_by) || undefined);
          return res.status(200).json({ ok: true });
        }
        if (op === "advance") {
          await advanceOnboardingUnit(unit, torontoToday(), {
            nextAssignee: str(body.next_assignee) || undefined,
            nextDue: str(body.next_due) || undefined,
            advancedBy: str(body.advanced_by) || "Admin",
          });
          return res.status(200).json({ ok: true });
        }
        if (op === "archive_unit" || op === "delete_unit") {
          if (!unit) return res.status(400).json({ error: "unit_id required." });
          await archiveOnboardingUnit(unit, str(body.by) || "Admin");
          return res.status(200).json({ ok: true });
        }
        if (op === "add_line") {
          const made = await addOnboardingLineItem(unit, {
            item: str(body.item),
            room: str(body.room) || undefined,
            store: str(body.store) || undefined,
            qty: typeof body.qty === "number" ? body.qty : undefined,
            price: typeof body.price === "number" ? body.price : undefined,
            ryan: body.ryan === true,
            client: str(body.client) || undefined,
            deliver: str(body.deliver) || undefined,
          });
          return res.status(200).json({ id: made.id });
        }
        if (op === "update_line") {
          await updateOnboardingLineItem(str(body.id), {
            ryan: body.ryan === undefined ? undefined : body.ryan === true,
            client: body.client !== undefined ? str(body.client) : undefined,
            deliver: body.deliver !== undefined ? str(body.deliver) : undefined,
            item: body.item !== undefined ? str(body.item) : undefined,
            room: body.room !== undefined ? str(body.room) : undefined,
            store: body.store !== undefined ? str(body.store) : undefined,
            qty: typeof body.qty === "number" ? body.qty : undefined,
            price: typeof body.price === "number" ? body.price : undefined,
          });
          return res.status(200).json({ ok: true });
        }
        if (op === "remove_line") {
          await removeOnboardingLineItem(str(body.id));
          return res.status(200).json({ ok: true });
        }
        if (op === "flag") { await flagOnboardingUnit(unit); return res.status(200).json({ ok: true }); }
        if (op === "request_changes") {
          await requestChangesOnUnit(unit, str(body.note) || undefined);
          return res.status(200).json({ ok: true });
        }
        if (op === "submit") { await submitOnboardingStage(unit); return res.status(200).json({ ok: true }); }
        if (op === "skip_stage") {
          await skipOnboardingStage(unit, str(body.stage), "Admin");
          return res.status(200).json({ ok: true });
        }
        if (op === "unskip_stage") {
          await unskipOnboardingStage(unit, str(body.stage), "Admin");
          return res.status(200).json({ ok: true });
        }
        if (op === "na_task") {
          await markOnboardingTaskNa(str(body.id), body.na === true);
          return res.status(200).json({ ok: true });
        }
        if (op === "update_handoff") {
          const patch = (body.patch && typeof body.patch === "object" ? body.patch : {}) as Partial<HandoffRow>;
          await upsertOnboardingHandoff(unit, patch);
          return res.status(200).json({ ok: true });
        }
        if (op === "set_field") {
          if (!unit) return res.status(400).json({ error: "unit_id required." });
          let by = "Admin";
          try {
            const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
            by = (partner?.name || "").trim().split(/\s+/)[0] || "Admin";
          } catch {
            by = "Admin";
          }
          await setOnboardingUnitField(unit, str(body.key), body.value ?? null, by, str(body.label) || undefined);
          return res.status(200).json({ ok: true, by });
        }
        if (op === "welcome_sent") {
          if (!unit) return res.status(400).json({ error: "unit_id required." });
          const template = body.template == null ? null : str(body.template);
          return res.status(200).json({ ok: true, ...(await setOnboardingWelcomeSent(unit, template)) });
        }
        if (op === "add_doc") {
          await addOnboardingDoc(unit, str(body.name), str(body.url), str(body.doc_type), "Admin");
          return res.status(200).json({ ok: true });
        }
        if (op === "remove_doc") {
          await removeOnboardingDoc(str(body.doc_id));
          return res.status(200).json({ ok: true });
        }
        if (op === "update_unit") {
          const allowed = [
            "plan",
            "plan_tier",
            "furniture",
            "furniture_budget",
            "str_licence",
            "str_permit_status",
            "contract_status",
            "hospitable_property_id",
            "cleaner_property_id",
            "airbnb_url",
            "deliver_to",
            "owner_phone",
            "owner_whatsapp",
            "onboarding_fee_status",
            "onboarding_fee_amount",
            "existing_airbnb_url",
            "building_name",
            "unit_floor",
            "building_manager",
            "elevator_booking_required",
            "moving_hours",
            "coi_required",
            "building_notes",
            "assignee",
            "stage_due_on",
            "owner_name",
            "owner_email",
            "client_id",
            "onboarding_fee_reason",
          ];
          const patch: Record<string, unknown> = {};
          for (const k of allowed) {
            if (body[k] !== undefined) patch[k] = body[k];
          }
          const sync = Object.keys(patch).length ? await updateOnboardingUnitFields(unit, patch) : {};
          return res.status(200).json({ ok: true, ...sync });
        }
        if (op === "review_send" || op === "review_waive" || op === "golive_tick" || op === "golive_signoff" || op === "procurement") {
          if (!unit) return res.status(400).json({ error: "unit_id required." });
          /* Partner sign-ins know who you are; the shared admin password signs as "Admin". */
          let by = "Admin";
          try {
            const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
            by = (partner?.name || "").trim().split(/\s+/)[0] || "Admin";
          } catch {
            by = "Admin";
          }
          if (op === "procurement") return res.status(200).json(await procurementAction(unit, str(body.action), body, by));
          if (op === "review_send") return res.status(200).json(await markReviewSent(unit, by));
          if (op === "review_waive") {
            await waiveReviewItem(unit, str(body.item_id), str(body.reason), by);
            return res.status(200).json({ ok: true });
          }
          if (op === "golive_tick") {
            const st = str(body.state);
            await setGoLiveTick(unit, str(body.key), st === "done" || st === "yes" || st === "no" ? st : null, by);
            return res.status(200).json({ ok: true, by });
          }
          return res.status(200).json(await signOffGoLive(unit, by));
        }
        if (op === "intake_reset") {
          /* Admin-only: this API only accepts the partners' admin session. The typed name is re-checked on the server. */
          if (!unit) return res.status(400).json({ error: "unit_id required." });
          const typed = str(body.confirm_name) || str(body.confirmName);
          if (!typed) return res.status(400).json({ error: "Type the property name to confirm." });
          return res.status(200).json(await resetIntakeChecklist(unit, typed));
        }
        if (op === "ack_intake_flag") {
          if (!unit) return res.status(400).json({ error: "unit_id required." });
          const flagId = str(body.flag_id) || str(body.flagId);
          if (!flagId) return res.status(400).json({ error: "flag_id required." });
          /* Partner sign-ins know who you are; the shared admin password does not. */
          let by = "";
          try {
            const partner = await loadPartnerFromSessionToken(getSessionFromRequest(req.headers.cookie));
            by = (partner?.name || "").trim().split(/\s+/)[0] || "";
          } catch {
            by = "";
          }
          await acknowledgeIntakeFlag(unit, flagId, by);
          return res.status(200).json({ ok: true });
        }
        if (op === "create_stravo_property") {
          const unitId = unit || str(body.unitId);
          if (!unitId) return res.status(400).json({ error: "unit_id required." });
          const { data: row } = await getSupabaseAdmin()!
            .from("onboarding_units")
            .select("address, hospitable_property_id")
            .eq("id", unitId)
            .single();
          const r = (row ?? {}) as { address?: string; hospitable_property_id?: string };
          if (!r.address) return res.status(404).json({ error: "Unit not found." });
          const made = await createCleanerPropertyForUnit({
            name: r.address.split(",")[0]!.trim() || r.address,
            address: r.address,
            hospitable_property_id: r.hospitable_property_id || undefined,
          });
          await linkStravoProperty(unitId, made.property_id);
          return res.status(200).json({ ok: true, cleaner_property_id: made.property_id, created: made.created });
        }
        if (op === "link_stravo_property") {
          const unitId = unit || str(body.unitId);
          const cleanerPropertyId =
            str(body.cleanerPropertyId) || str(body.cleaner_property_id);
          if (!unitId || !cleanerPropertyId) {
            return res.status(400).json({ error: "unitId and cleanerPropertyId required." });
          }
          await linkStravoProperty(unitId, cleanerPropertyId);
          return res.status(200).json({ ok: true, cleaner_property_id: cleanerPropertyId });
        }
        if (op === "send_portal_link") {
          const unitId = unit || str(body.unitId);
          let email = str(body.onboarderEmail) || str(body.onboarder_email) || str(body.email);
          if (!unitId) return res.status(400).json({ error: "unitId required." });
          const link = await getUnitIntakeLink(unitId);
          let displayName = str(body.display_name) || str(body.onboarderName);
          if (!email) {
            const users = await listStaffUsers();
            const match = users.find(
              (u) =>
                displayName &&
                u.display_name.trim().toLowerCase() === displayName.trim().toLowerCase(),
            );
            if (match) {
              email = match.email;
              displayName = match.display_name;
            }
          }
          if (!email) {
            return res.status(400).json({
              error: "onboarderEmail required (or a staff user matching the onboarder name).",
            });
          }
          if (!displayName) displayName = email.split("@")[0] || "Onboarder";
          const invited = await createOrRefreshStaffInvite({
            email,
            displayName,
          });
          try {
            await setPmTeamMemberType({
              name: invited.user.display_name,
              staff_type: "onboarder",
            });
          } catch {
            /* Roster write is best-effort; invite still goes out. */
          }
          const mail = await sendStaffInviteEmail({
            to: email,
            firstName: invited.user.first_name || "there",
            slug: invited.user.slug,
            userId: invited.user.id,
            displayName: invited.user.display_name,
            role: "Onboarder",
          });
          const sentAt = await markPortalLinkSent(unitId);
          return res.status(200).json({
            ok: true,
            email_sent: mail.ok,
            email_error: mail.ok ? null : mail.message || "Email failed",
            portal_link_sent_at: sentAt,
            address: link.address,
            team_url: teamPortalUrl(invited.user.slug),
          });
        }
        if (op === "add_note") {
          const text = str(body.text);
          if (!unit || !text) return res.status(400).json({ error: "unit_id and text required." });
          const stage = str(body.stage);
          await logOnboardingHistory(unit, "Note", stage ? `${stage}: ${text}` : text, "Admin");
          return res.status(200).json({ ok: true });
        }
        if (op === "update_schedule") {
          const patch = (body.patch && typeof body.patch === "object" ? body.patch : {}) as Record<string, unknown>;
          const notified = await updateScheduleItem(str(body.id), { ...(patch.who !== undefined ? { who: str(patch.who) } : {}), ...(patch.start ? { start: str(patch.start) } : {}), ...(patch.span ? { span: Number(patch.span) } : {}), ...(patch.time !== undefined ? { time: str(patch.time) } : {}), ...(patch.status ? { status: str(patch.status) } : {}) });
          return res.status(200).json({ ok: true, notified });
        }
        if (op === "add_schedule") {
          if (!unit) return res.status(400).json({ error: "unit_id required." });
          const made = await addOnboardingScheduleItem({
            unitId: unit,
            who: str(body.who),
            stage: str(body.stage),
            task: str(body.task),
            start: str(body.start),
            span: typeof body.span === "number" ? body.span : undefined,
            status: str(body.status) || undefined,
          });
          return res.status(200).json({ ok: true, id: made.id });
        }
        if (op === "add_task") {
          if (!unit) return res.status(400).json({ error: "unit_id required." });
          const made = await addOnboardingCustomTask(unit, {
            stage: str(body.stage),
            label: str(body.label) || str(body.task),
            assignee: str(body.assignee) || str(body.who),
            dueOn: str(body.due_on) || str(body.due) || undefined,
          });
          return res.status(200).json({ ok: true, id: made.id });
        }
      }

      if (resource === "team_members") {
        if (op === "set_type") {
          const member = await setPmTeamMemberType({ name: str(body.name), staff_type: str(body.staff_type) });
          return res.status(200).json({ member });
        }
        if (op === "set_phone") {
          const member = await setPmTeamMemberPhone({ id: str(body.id), phone: str(body.phone) });
          return res.status(200).json({ member });
        }
        if (op === "create") {
          const member = await createPmTeamMember({ name: str(body.name) });
          return res.status(200).json({ member });
        }
        if (op === "delete") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await deletePmTeamMember(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "staff_invite") {
        if (op === "send") {
          const email = str(body.email);
          const displayName = str(body.display_name) || str(body.name);
          const staffTypeRaw = str(body.staff_type) || str(body.role);
          if (!email) return res.status(400).json({ error: "email required." });
          if (!displayName) {
            return res.status(400).json({ error: "display_name required." });
          }
          const ROLE_EMAIL: Record<string, string> = {
            appointment_setter: "Appointment setter",
            booker: "Booker",
            va: "VA — Back Office",
            onboarder: "Onboarder",
            operations: "Operations",
            designer: "Designer",
            partner: "Partner",
          };
          const staffType = staffTypeRaw.toLowerCase();
          if (!ROLE_EMAIL[staffType]) {
            return res.status(400).json({
              error: "staff_type required (appointment_setter, booker, va, onboarder, operations, designer, or partner).",
            });
          }
          const invited = await createOrRefreshStaffInvite({
            email,
            displayName,
            slug: str(body.slug) || undefined,
          });
          // Roster role — so bootstrap staff_type matches and the portal opens correctly.
          // Do not block the invite email if the roster write fails (e.g. old CHECK without booker).
          let roster_error: string | null = null;
          try {
            await setPmTeamMemberType({
              name: invited.user.display_name,
              staff_type: staffType,
            });
          } catch (rosterErr) {
            roster_error =
              rosterErr instanceof Error
                ? rosterErr.message
                : "Could not save staff type on the roster.";
            console.error("[staff_invite] setPmTeamMemberType", roster_error);
          }
          const mail = await sendStaffInviteEmail({
            to: email,
            firstName: invited.user.first_name || "there",
            slug: invited.user.slug,
            userId: invited.user.id,
            displayName: invited.user.display_name,
            role: ROLE_EMAIL[staffType],
          });
          return res.status(200).json({
            ok: true,
            created: invited.created,
            staff_user: publicStaffUser(invited.user),
            staff_type: staffType,
            team_url: teamPortalUrl(invited.user.slug),
            temp_password: invited.tempPassword,
            email_sent: mail.ok,
            email_error: mail.ok ? null : mail.message || "Email failed",
            roster_error,
          });
        }
      }

      if (resource === "places") {
        return handlePlacesOp({ action: str(body.action), input: str(body.input), placeId: str(body.placeId) }, res);
      }

      if (resource === "staff_users") {
        if (op === "deactivate") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          const user = await deactivateStaffUser(id);
          // They also leave the assignee roster. Tasks already given to the name keep it.
          if (user) {
            const roster = await listPmTeamMembers();
            const hit = roster.find((m) => m.name.trim().toLowerCase() === user.display_name.trim().toLowerCase());
            if (hit) await deletePmTeamMember(hit.id);
          }
          return res.status(200).json({ ok: true });
        }
        if (op === "delete") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await deleteStaffUser(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "sops") {
        if (op === "upload_video") {
          const slug = str(body.slug);
          if (!slug) return res.status(400).json({ error: "slug required." });
          const videoB64 = str(body.video_base64);
          if (!videoB64) return res.status(400).json({ error: "video_base64 required." });
          const buffer = Buffer.from(videoB64, "base64");
          const mime = str(body.mime) || "video/webm";
          const videoUrl = await uploadSopVideo(slug, buffer, mime);
          return res.status(200).json({ ok: true, video_url: videoUrl });
        }
        if (op === "upload_image") {
          const slug = str(body.slug);
          const stepId = str(body.step_id) || "step";
          const kind = str(body.kind) || "baked";
          const imageB64 = str(body.image_base64);
          if (!slug || !imageB64) {
            return res.status(400).json({ error: "slug and image_base64 required." });
          }
          const mime = str(body.mime) || "image/jpeg";
          const dataUrl = `data:${mime};base64,${imageB64}`;
          const url = await uploadStepImageDataUrl(slug, `${stepId}-${kind}`, dataUrl);
          return res.status(200).json({ ok: true, url });
        }
        if (op === "save") {
          const rawSop = (body.sop && typeof body.sop === "object") ? (body.sop as Record<string, unknown>) : body;
          const rawId = str(rawSop.id || body.id).trim();
          const sopId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId)
            ? rawId
            : undefined;
          const sop = await upsertSop({
            id: sopId,
            title: str(rawSop.title || body.title),
            slug: str(rawSop.slug || body.slug) || undefined,
            category: ((rawSop.category || body.category) as any) || "outreach",
            target_role: ((rawSop.target_role || body.target_role) as any) || "va",
            summary: str(rawSop.summary || body.summary) || "",
            estimated_minutes: Number(rawSop.estimated_minutes || body.estimated_minutes) || 15,
            steps: Array.isArray(rawSop.steps)
              ? (rawSop.steps as any)
              : Array.isArray(body.steps)
              ? (body.steps as any)
              : [],
            video_url: str(rawSop.video_url || body.video_url) || undefined,
            author: str(rawSop.author || body.author) || "MRG Admin",
            is_published:
              typeof rawSop.is_published === "boolean"
                ? rawSop.is_published
                : body.is_published !== false,
          });
          return res.status(200).json({ sop });
        }
        if (op === "delete") {
          const id = str(body.id) || str(body.slug);
          if (!id) return res.status(400).json({ error: "id required." });
          await deleteSop(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "company_subscriptions") {
        if (op === "upsert") {
          const amountCents =
            typeof body.amount_cents === "number"
              ? Math.round(body.amount_cents)
              : moneyToCents(body.amount);
          if (!Number.isFinite(amountCents)) {
            return res.status(400).json({ error: "amount required." });
          }
          const subscription = await upsertCompanySubscription({
            id: str(body.id) || undefined,
            name: str(body.name),
            category: str(body.category),
            amount_cents: amountCents,
            cadence: str(body.cadence),
            active: typeof body.active === "boolean" ? body.active : undefined,
            start_year_month: str(body.start_year_month),
          });
          return res.status(200).json({ subscription });
        }
        if (op === "delete") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await deleteCompanySubscription(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "company_expenses") {
        if (op === "create") {
          const amountCents =
            typeof body.amount_cents === "number"
              ? Math.round(body.amount_cents)
              : moneyToCents(body.amount);
          if (!Number.isFinite(amountCents)) {
            return res.status(400).json({ error: "amount required." });
          }
          const expense = await createCompanyExpense({
            year_month: str(body.year_month || body.month),
            expense_date: str(body.expense_date) || undefined,
            category: str(body.category),
            label: str(body.label),
            amount_cents: amountCents,
            note: str(body.note),
            override_subscription_id: str(body.override_subscription_id) || null,
          });
          return res.status(200).json({ expense });
        }
        if (op === "delete") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          await deleteCompanyExpense(id);
          return res.status(200).json({ ok: true });
        }
      }

      if (resource === "review_replies") {
        if (op === "process" || op === "sync") {
          const propertyId = str(body.property_id) || undefined;
          // Refresh: light unanswered sync across linked units, draft newest per listing.
          const skipSync = body.skip_sync === true;
          const syncMode = body.sync_mode === "full" || op === "sync" ? "full" : "recent";
          const maxDrafts =
            typeof body.max_drafts === "number" && Number.isFinite(body.max_drafts)
              ? body.max_drafts
              : 4;
          const result = await processUnansweredReviews({
            propertyId,
            notify: false,
            skipSync,
            syncMode,
            maxDrafts,
            skipContext: body.skip_context !== false,
          });
          return res.status(200).json(result);
        }
        if (op === "update") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          const job = await updateReviewReplyJob(id, {
            edited_reply:
              typeof body.edited_reply === "string" ? body.edited_reply : undefined,
            sign_off:
              typeof body.sign_off === "boolean" ? body.sign_off : undefined,
            status:
              body.status === "held" || body.status === "pending"
                ? body.status
                : undefined,
            removal_filed:
              typeof body.removal_filed === "boolean"
                ? body.removal_filed
                : undefined,
            removal_outcome:
              typeof body.removal_outcome === "string"
                ? body.removal_outcome
                : undefined,
          });
          return res.status(200).json({ job });
        }
        if (op === "approve" || op === "post") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          const job = await approveAndPostReviewReply({
            id,
            reply: typeof body.reply === "string" ? body.reply : undefined,
            sign_off:
              typeof body.sign_off === "boolean" ? body.sign_off : undefined,
            posted_by: str(body.posted_by) || "ryan",
          });
          return res.status(200).json({ job });
        }
        if (op === "hold") {
          const id = str(body.id);
          if (!id) return res.status(400).json({ error: "id required." });
          const job = await updateReviewReplyJob(id, { status: "held" });
          return res.status(200).json({ job });
        }
      }

      return res.status(400).json({ error: "Unknown op." });
    }

    return res.status(405).json({ error: "Method not allowed." });
  } catch (err) {
    return res.status(400).json({ error: apiErrorMessage(err) });
  }
}
