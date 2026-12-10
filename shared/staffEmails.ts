import { sendResendEmail } from "./auditEmails.js";
import { createStaffInviteToken, createStaffResetToken } from "./staffAuth.js";
import { staffPasswordResetEmail, staffPortalInviteEmail, taskAssignedEmail } from "./emailTemplates.js";
import { publicSiteOrigin } from "./ownerEmails.js";

export function teamPortalUrl(slug: string, path = ""): string {
  const clean = slug.trim().toLowerCase();
  const suffix = path ? `/${path.replace(/^\/+/, "")}` : "";
  return `${publicSiteOrigin()}/team/${clean}${suffix}`;
}

export async function sendStaffInviteEmail(input: {
  to: string;
  firstName: string;
  slug: string;
  /** Kept for old callers. The email no longer shows it. */
  tempPassword?: string;
  /** staff_users.id. Makes the one-click invite link. */
  userId: string;
  displayName?: string;
  role?: string;
}): Promise<{ ok: boolean; message?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim() || "";
  if (!apiKey) return { ok: false, message: "RESEND_API_KEY not configured." };
  const from =
    process.env.RESEND_FROM?.trim() ||
    "Mandel Realty Group <host@mandelrealtygroup.com>";
  const replyTo = process.env.RESEND_REPLY_TO?.trim() || "host@mandelrealtygroup.com";
  const portal = teamPortalUrl(input.slug);
  const inviteLink = `${portal}?invite=${encodeURIComponent(createStaffInviteToken(input.userId))}`;

  const html = staffPortalInviteEmail({
    firstName: input.firstName,
    role: input.role?.trim() || "Team member",
    email: input.to,
    inviteUrl: inviteLink,
  });

  const roleLabel = input.role?.trim() || "Team member";
  const text = [
    `Welcome to the MRG team, ${input.firstName}`,
    "",
    "This is your MRG team portal to view your tasks and log your hours.",
    "",
    `Role: ${roleLabel}`,
    `Email: ${input.to}`,
    "",
    "Set up your portal (choose your password):",
    "",
    inviteLink,
    "",
    `This link works for 7 days. After that, sign in at ${portal}`,
    "",
    "Questions? Contact Shane.",
    "— Mandel Realty Group",
  ].join("\n");

  return sendResendEmail({
    apiKey,
    from,
    to: [input.to],
    subject: "Your MRG team portal invite",
    html,
    text,
    replyTo,
    headers: {
      "List-Unsubscribe": `<mailto:${replyTo}?subject=unsubscribe>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}

export type AssignedTask = { label: string; due: string };

/** Tells an employee which onboarding tasks were given to them, for one unit, with their due dates. */
export async function sendTaskAssignedEmail(input: {
  to: string;
  firstName: string;
  slug: string;
  unit: string;
  tasks: AssignedTask[];
}): Promise<{ ok: boolean; message?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim() || "";
  if (!apiKey) return { ok: false, message: "RESEND_API_KEY not configured." };
  const from = process.env.RESEND_FROM?.trim() || "Mandel Realty Group <host@mandelrealtygroup.com>";
  const replyTo = process.env.RESEND_REPLY_TO?.trim() || "host@mandelrealtygroup.com";
  const portal = teamPortalUrl(input.slug);
  const many = input.tasks.length > 1;
  const subject = many ? `${input.tasks.length} tasks for you: ${input.unit}` : `A task for you: ${input.unit}`;
  const primary = input.tasks[0];
  const taskType = many
    ? input.tasks.map((t) => t.label).join(", ")
    : primary?.label || "Task";
  const date = primary?.due
    ? many
      ? `Due ${primary.due}${input.tasks.length > 1 ? ` (+${input.tasks.length - 1} more)` : ""}`
      : primary.due
    : "—";
  const html = taskAssignedEmail({
    firstName: input.firstName,
    propertyName: input.unit,
    taskType,
    date,
    assignedBy: "MRG",
    portalUrl: portal,
  });
  const text = [
    `Hi ${input.firstName},`,
    "",
    `You have been given ${many ? "these tasks" : "this task"} for ${input.unit}:`,
    ...input.tasks.map((t) => `- ${t.label}${t.due ? " (due " + t.due + ")" : ""}`),
    "",
    `Team portal: ${portal}`,
    `Questions? Reply to this email (${replyTo}).`,
    "— Mandel Realty Group",
  ].join("\n");
  return sendResendEmail({ apiKey, from, to: [input.to], subject, html, text, replyTo });
}

export async function sendStaffResetEmail(input: {
  to: string;
  firstName: string;
  slug: string;
  userId: string;
  passwordHash: string;
}): Promise<{ ok: boolean; message?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim() || "";
  if (!apiKey) return { ok: false, message: "RESEND_API_KEY not configured." };
  const from = process.env.RESEND_FROM?.trim() || "Mandel Realty Group <host@mandelrealtygroup.com>";
  const replyTo = process.env.RESEND_REPLY_TO?.trim() || "host@mandelrealtygroup.com";
  const link = `${teamPortalUrl(input.slug)}?reset=${encodeURIComponent(createStaffResetToken(input.userId, input.passwordHash))}`;
  return sendResendEmail({
    apiKey,
    from,
    to: [input.to],
    subject: "Reset your MRG team portal password",
    html: staffPasswordResetEmail({ firstName: input.firstName, resetUrl: link }),
    text: [`Hi ${input.firstName},`, "", "Choose a new password for your MRG team portal:", "", link, "", "This link works for 1 hour. If you did not ask for it, ignore this email.", "— Mandel Realty Group"].join("\n"),
    replyTo,
  });
}
