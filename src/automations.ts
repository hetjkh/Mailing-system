import type { GatewayDb } from "./db.js";
import { getTemplate, listFromEmails, listReplyTo } from "./db.js";
import { newId } from "./ids.js";
import { isValidEmail } from "./email.js";
import { stubRequest } from "./auth.js";
import { handleSendEmail } from "./sendEmail.js";

export type AutomationKind = "event" | "behavior" | "drip" | "schedule";
export type AutomationStep = {
  delayValue: number;
  delayUnit: "minutes" | "hours" | "days";
  templateId?: string;
  subject: string;
  message?: string;
};
export type AutomationSchedule = {
  frequency: "once" | "daily" | "weekly" | "monthly";
  dayOfWeek?: number;
  time?: string;
  date?: string;
};

export type AutomationRow = {
  id: string;
  tenant_id: string;
  name: string;
  kind: AutomationKind;
  enabled: number;
  trigger: string;
  delay_value: number;
  delay_unit: string;
  target: "recipient" | "team";
  team_email: string | null;
  template_id: string | null;
  subject: string;
  message: string;
  steps_json: string;
  schedule_json: string;
  runs_count: number;
  last_run_at: string | null;
  created_at: string;
};

export function ensureAutomationTables(db: GatewayDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS automations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      trigger TEXT NOT NULL,
      delay_value INTEGER NOT NULL DEFAULT 0,
      delay_unit TEXT NOT NULL DEFAULT 'hours',
      target TEXT NOT NULL DEFAULT 'recipient',
      team_email TEXT,
      template_id TEXT,
      subject TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      steps_json TEXT NOT NULL DEFAULT '[]',
      schedule_json TEXT NOT NULL DEFAULT '{}',
      runs_count INTEGER NOT NULL DEFAULT 0,
      last_run_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_runs (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      recipient TEXT NOT NULL,
      status TEXT NOT NULL,
      detail TEXT,
      run_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

function hydrate(row: AutomationRow) {
  let steps: AutomationStep[] = [];
  let schedule: AutomationSchedule = { frequency: "weekly", dayOfWeek: 1, time: "09:00" };
  try {
    steps = JSON.parse(row.steps_json || "[]") as AutomationStep[];
  } catch {
    steps = [];
  }
  try {
    schedule = JSON.parse(row.schedule_json || "{}") as AutomationSchedule;
  } catch {
    schedule = { frequency: "weekly", dayOfWeek: 1, time: "09:00" };
  }
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    enabled: Boolean(row.enabled),
    trigger: row.trigger,
    delayValue: row.delay_value,
    delayUnit: row.delay_unit,
    target: row.target,
    teamEmail: row.team_email ?? "",
    templateId: row.template_id ?? "",
    subject: row.subject,
    message: row.message,
    steps,
    schedule,
    runsCount: row.runs_count,
    lastRunAt: row.last_run_at,
    createdAt: row.created_at,
  };
}

export function listAutomations(db: GatewayDb, tenantId: string) {
  ensureAutomationTables(db);
  const rows = db
    .prepare("SELECT * FROM automations WHERE tenant_id = ? ORDER BY created_at DESC")
    .all(tenantId) as AutomationRow[];
  const runs = db
    .prepare("SELECT * FROM automation_runs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 25")
    .all(tenantId) as Array<Record<string, unknown>>;
  return { automations: rows.map(hydrate), runs };
}

export function createAutomation(
  db: GatewayDb,
  tenantId: string,
  input: Record<string, unknown>,
) {
  ensureAutomationTables(db);
  const id = newId("auto");
  const now = new Date().toISOString();
  const kind = (["event", "behavior", "drip", "schedule"].includes(String(input.kind))
    ? String(input.kind)
    : "event") as AutomationKind;
  const name = String(input.name ?? "").trim() || "Untitled Automation";
  const trigger = String(input.trigger ?? "signup").trim();
  const delayValue = Math.max(0, Number(input.delayValue ?? 0) || 0);
  const delayUnit = ["minutes", "hours", "days"].includes(String(input.delayUnit)) ? String(input.delayUnit) : "hours";
  const target = input.target === "team" ? "team" : "recipient";
  const teamEmail = target === "team" ? String(input.teamEmail ?? "").trim() : null;
  const templateId = input.templateId ? String(input.templateId).trim() : null;
  const subject = String(input.subject ?? "").trim() || name;
  const message = String(input.message ?? "").trim();
  const steps = Array.isArray(input.steps) ? input.steps : [];
  const schedule = input.schedule && typeof input.schedule === "object" ? input.schedule : {};

  db.prepare(
    `INSERT INTO automations (
      id, tenant_id, name, kind, enabled, trigger, delay_value, delay_unit,
      target, team_email, template_id, subject, message, steps_json, schedule_json,
      runs_count, last_run_at, created_at
    ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`,
  ).run(
    id,
    tenantId,
    name,
    kind,
    trigger,
    delayValue,
    delayUnit,
    target,
    teamEmail,
    templateId,
    subject,
    message,
    JSON.stringify(steps),
    JSON.stringify(schedule),
    now,
  );

  const row = db.prepare("SELECT * FROM automations WHERE id = ?").get(id) as AutomationRow;
  return hydrate(row);
}

export function updateAutomation(
  db: GatewayDb,
  tenantId: string,
  id: string,
  input: Record<string, unknown>,
) {
  ensureAutomationTables(db);
  const existing = db
    .prepare("SELECT * FROM automations WHERE id = ? AND tenant_id = ?")
    .get(id, tenantId) as AutomationRow | undefined;
  if (!existing) return null;

  const enabled = input.enabled === undefined ? existing.enabled : input.enabled ? 1 : 0;
  const name = input.name === undefined ? existing.name : String(input.name).trim() || existing.name;
  const subject = input.subject === undefined ? existing.subject : String(input.subject).trim() || existing.subject;
  const message = input.message === undefined ? existing.message : String(input.message);
  const templateId = input.templateId === undefined ? existing.template_id : String(input.templateId || "") || null;
  const delayValue = input.delayValue === undefined ? existing.delay_value : Math.max(0, Number(input.delayValue) || 0);
  const delayUnit =
    input.delayUnit === undefined
      ? existing.delay_unit
      : ["minutes", "hours", "days"].includes(String(input.delayUnit))
        ? String(input.delayUnit)
        : existing.delay_unit;

  db.prepare(
    `UPDATE automations
     SET enabled = ?, name = ?, subject = ?, message = ?, template_id = ?, delay_value = ?, delay_unit = ?
     WHERE id = ? AND tenant_id = ?`,
  ).run(enabled, name, subject, message, templateId, delayValue, delayUnit, id, tenantId);

  const updated = db.prepare("SELECT * FROM automations WHERE id = ?").get(id) as AutomationRow;
  return hydrate(updated);
}

export function deleteAutomation(db: GatewayDb, tenantId: string, id: string): boolean {
  ensureAutomationTables(db);
  const res = db.prepare("DELETE FROM automations WHERE id = ? AND tenant_id = ?").run(id, tenantId);
  return Number(res.changes) > 0;
}

export function testRunAutomation(
  db: GatewayDb,
  tenantId: string,
  id: string,
  testRecipient: string,
): { ok: true; messageId: string; recipient: string } | { ok: false; error: string } {
  ensureAutomationTables(db);
  const row = db
    .prepare("SELECT * FROM automations WHERE id = ? AND tenant_id = ?")
    .get(id, tenantId) as AutomationRow | undefined;
  if (!row) return { ok: false, error: "Automation not found" };

  const targetEmail =
    row.target === "team" && row.team_email && isValidEmail(row.team_email)
      ? row.team_email
      : testRecipient.trim();
  if (!isValidEmail(targetEmail)) {
    return { ok: false, error: "Please enter a valid recipient email address for testing." };
  }

  const fromEmail = listFromEmails(db, tenantId)[0];
  if (!fromEmail) return { ok: false, error: "No approved sender address configured on this account." };
  const replyTo = listReplyTo(db, tenantId)[0] ?? fromEmail;

  const tpl = row.template_id ? getTemplate(db, tenantId, row.template_id) : undefined;
  const html = tpl ? tpl.html : `<p>${(row.message || `Automated email: ${row.name}`).replace(/\n/g, "<br>")}</p>`;
  const text = tpl ? tpl.text : row.message || `Automated email: ${row.name}`;

  const result = handleSendEmail(
    db,
    stubRequest(),
    {
      version: "1.0",
      includeFooter: "no",
      requestType: "Single",
      message: {
        custRef: `auto-${row.id}-${Date.now()}`,
        fromEmail,
        fromName: "Unicorn Automation",
        replyTo,
        recipient: targetEmail,
        subject: row.subject || row.name,
        html,
        text,
        template: tpl ? { templateId: tpl.templateId, templateValues: { name: "Customer", email: targetEmail } } : undefined,
      },
    } as never,
    { tenantId, skipIpCheck: true, skipPromoConsent: true, ingress: "json" },
  );

  const now = new Date().toISOString();
  const status = result.requestStatus === "success" ? "sent" : "failed";
  const msgId = result.requestStatus === "success" ? result.messageId : "";
  db.prepare(
    `INSERT INTO automation_runs (id, automation_id, tenant_id, recipient, status, detail, run_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(newId("arun"), row.id, tenantId, targetEmail, status, result.statusDesc || msgId || "", now, now);

  if (result.requestStatus === "success" && result.messageId) {
    db.prepare("UPDATE automations SET runs_count = runs_count + 1, last_run_at = ? WHERE id = ?").run(now, row.id);
    return { ok: true, messageId: result.messageId, recipient: targetEmail };
  }
  return { ok: false, error: result.statusDesc || "Could not send test automation email" };
}
