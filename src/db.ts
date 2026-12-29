import { DatabaseSync } from "node:sqlite";
import { dbPath, ensureDbDir } from "./config.js";
import { seedDefaultRoles } from "./roles.js";
import type { Tenant } from "./types.js";

export type GatewayDb = DatabaseSync;

type TenantRow = {
  id: string;
  name: string;
  username: string;
  password_hash: string;
  api_key_hash: string;
  active: number;
  api_access: number;
  media_assigned: number;
  account_type: Tenant["accountType"];
  traffic_type: Tenant["trafficType"];
  reporting: Tenant["reporting"];
  credits: number;
  credits_expire_at: string | null;
  subject_max_length: number;
  max_recipients: number;
  max_message_bytes: number;
  max_attachment_bytes: number;
  allowed_attachment_ext: string;
  require_numeric_cust_ref: number;
  webhook_url: string | null;
  webhook_format: "json" | "query" | null;
  footer_text: string | null;
  created_at: string;
};

export function openDb(path = dbPath()): GatewayDb {
  ensureDbDir(path);
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  return db;
}

export function migrate(db: GatewayDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      api_key_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      api_access INTEGER NOT NULL DEFAULT 1,
      media_assigned INTEGER NOT NULL DEFAULT 1,
      account_type TEXT NOT NULL DEFAULT 'prepaid',
      traffic_type TEXT NOT NULL DEFAULT 'pure_trans',
      reporting TEXT NOT NULL DEFAULT 'webhook',
      credits INTEGER NOT NULL DEFAULT 0,
      credits_expire_at TEXT,
      subject_max_length INTEGER NOT NULL DEFAULT 255,
      max_recipients INTEGER NOT NULL DEFAULT 1,
      max_message_bytes INTEGER NOT NULL DEFAULT 2097152,
      max_attachment_bytes INTEGER NOT NULL DEFAULT 2097152,
      allowed_attachment_ext TEXT NOT NULL DEFAULT 'pdf,txt,csv,png,jpg,jpeg,doc,docx,xls,xlsx,zip',
      require_numeric_cust_ref INTEGER NOT NULL DEFAULT 0,
      webhook_url TEXT,
      webhook_format TEXT NOT NULL DEFAULT 'json',
      footer_text TEXT NOT NULL DEFAULT 'You received this email from an authorized sender.',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_ips (
      tenant_id TEXT NOT NULL,
      ip TEXT NOT NULL,
      PRIMARY KEY (tenant_id, ip),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tenant_from (
      tenant_id TEXT NOT NULL,
      email TEXT NOT NULL,
      display_name TEXT,
      PRIMARY KEY (tenant_id, email),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tenant_reply_to (
      tenant_id TEXT NOT NULL,
      email TEXT NOT NULL,
      PRIMARY KEY (tenant_id, email),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS templates (
      tenant_id TEXT NOT NULL,
      template_id TEXT NOT NULL,
      group_id TEXT,
      html TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (tenant_id, template_id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      message_id TEXT NOT NULL UNIQUE,
      cust_ref TEXT NOT NULL,
      ack_id TEXT NOT NULL,
      request_ip TEXT NOT NULL,
      credit_units INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE IF NOT EXISTS credit_ledger (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT NOT NULL,
      message_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE IF NOT EXISTS delivery_jobs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      message_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TEXT NOT NULL,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (message_id) REFERENCES messages(message_id)
    );

    CREATE TABLE IF NOT EXISTS delivery_reports (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      cust_ref TEXT NOT NULL,
      to_email TEXT NOT NULL,
      from_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT NOT NULL,
      event_code TEXT NOT NULL,
      status_desc TEXT NOT NULL,
      esp_reason TEXT NOT NULL,
      attempt INTEGER NOT NULL,
      route TEXT NOT NULL,
      processed_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (message_id) REFERENCES messages(message_id)
    );

    CREATE TABLE IF NOT EXISTS suppression (
      tenant_id TEXT NOT NULL,
      email TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, email),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS webhook_jobs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      report_id TEXT NOT NULL UNIQUE,
      message_id TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TEXT NOT NULL,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (report_id) REFERENCES delivery_reports(id)
    );

    CREATE TABLE IF NOT EXISTS webhook_attempts (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      url TEXT NOT NULL,
      http_status INTEGER,
      ok INTEGER NOT NULL,
      error TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (job_id) REFERENCES webhook_jobs(id)
    );

    CREATE TABLE IF NOT EXISTS demo_webhook_events (
      id TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_tokens (
      token TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      cust_ref TEXT NOT NULL,
      to_email TEXT NOT NULL,
      kind TEXT NOT NULL,
      destination_url TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (message_id) REFERENCES messages(message_id)
    );

    CREATE TABLE IF NOT EXISTS engagement_events (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      cust_ref TEXT NOT NULL,
      to_email TEXT NOT NULL,
      event_type TEXT NOT NULL,
      destination_url TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (message_id) REFERENCES messages(message_id)
    );

    CREATE TABLE IF NOT EXISTS promo_consent (
      tenant_id TEXT NOT NULL,
      email TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, email),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS batches (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      format TEXT NOT NULL,
      status TEXT NOT NULL,
      total_rows INTEGER NOT NULL DEFAULT 0,
      accepted_rows INTEGER NOT NULL DEFAULT 0,
      failed_rows INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      processed_rows INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE IF NOT EXISTS engagement_webhook_jobs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      event_id TEXT NOT NULL UNIQUE,
      message_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TEXT NOT NULL,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (event_id) REFERENCES engagement_events(id)
    );

    CREATE TABLE IF NOT EXISTS promo_consent_pending (
      token TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS panel_sessions (
      token TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);
  addColumnIfMissing(db, "tenants", "webhook_url", "webhook_url TEXT");
  addColumnIfMissing(db, "tenants", "webhook_format", "webhook_format TEXT NOT NULL DEFAULT 'json'");
  addColumnIfMissing(
    db,
    "tenants",
    "footer_text",
    "footer_text TEXT NOT NULL DEFAULT 'You received this email from an authorized sender.'",
  );
  addColumnIfMissing(db, "messages", "traffic_type", "traffic_type TEXT NOT NULL DEFAULT 'pure_trans'");
  addColumnIfMissing(db, "messages", "ingress", "ingress TEXT NOT NULL DEFAULT 'json'");
  addColumnIfMissing(db, "messages", "batch_id", "batch_id TEXT");
  addColumnIfMissing(db, "delivery_jobs", "pool", "pool TEXT NOT NULL DEFAULT 'pure_trans'");
  addColumnIfMissing(db, "batches", "processed_rows", "processed_rows INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "batches", "scheduled_at", "scheduled_at TEXT");
  addColumnIfMissing(db, "batches", "name", "name TEXT");
  addColumnIfMissing(db, "batches", "kind", "kind TEXT NOT NULL DEFAULT 'campaign'");
  addColumnIfMissing(db, "batches", "parent_batch_id", "parent_batch_id TEXT");
  addColumnIfMissing(db, "batches", "options_json", "options_json TEXT");
  addColumnIfMissing(db, "messages", "ab_variant", "ab_variant TEXT");
  db.exec(`
    CREATE TABLE IF NOT EXISTS campaign_drafts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      content_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      permissions_json TEXT NOT NULL DEFAULT '[]',
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_roles (
      tenant_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      assigned_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, role_id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
    );
  `);
  seedDefaultRoles(db);
}

function addColumnIfMissing(db: GatewayDb, table: string, column: string, ddl: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

function mapTenant(row: TenantRow): Tenant {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    passwordHash: row.password_hash,
    apiKeyHash: row.api_key_hash,
    active: row.active === 1,
    apiAccess: row.api_access === 1,
    mediaAssigned: row.media_assigned === 1,
    accountType: row.account_type,
    trafficType: row.traffic_type,
    reporting: row.reporting,
    credits: row.credits,
    creditsExpireAt: row.credits_expire_at,
    subjectMaxLength: row.subject_max_length,
    maxRecipients: row.max_recipients,
    maxMessageBytes: row.max_message_bytes,
    maxAttachmentBytes: row.max_attachment_bytes,
    allowedAttachmentExt: row.allowed_attachment_ext
      .split(",")
      .map((ext) => ext.trim().toLowerCase())
      .filter(Boolean),
    requireNumericCustRef: row.require_numeric_cust_ref === 1,
    webhookUrl: row.webhook_url ?? null,
    webhookFormat: row.webhook_format === "query" ? "query" : "json",
    footerText: row.footer_text || "You received this email from an authorized sender.",
    createdAt: row.created_at,
  };
}

export function getTenantById(db: GatewayDb, id: string): Tenant | null {
  const row = db.prepare("SELECT * FROM tenants WHERE id = ?").get(id) as TenantRow | undefined;
  return row ? mapTenant(row) : null;
}

export function getTenantByUsername(db: GatewayDb, username: string): Tenant | null {
  const row = db.prepare("SELECT * FROM tenants WHERE username = ?").get(username) as
    | TenantRow
    | undefined;
  return row ? mapTenant(row) : null;
}

export function listTenants(db: GatewayDb): Tenant[] {
  const rows = db.prepare("SELECT * FROM tenants ORDER BY created_at ASC").all() as TenantRow[];
  return rows.map(mapTenant);
}

export function listTenantIps(db: GatewayDb, tenantId: string): string[] {
  const rows = db.prepare("SELECT ip FROM tenant_ips WHERE tenant_id = ?").all(tenantId) as {
    ip: string;
  }[];
  return rows.map((row) => row.ip);
}

export function listFromEmails(db: GatewayDb, tenantId: string): string[] {
  const rows = db
    .prepare("SELECT email FROM tenant_from WHERE tenant_id = ?")
    .all(tenantId) as { email: string }[];
  return rows.map((row) => row.email.toLowerCase());
}

export function listReplyTo(db: GatewayDb, tenantId: string): string[] {
  const rows = db
    .prepare("SELECT email FROM tenant_reply_to WHERE tenant_id = ?")
    .all(tenantId) as { email: string }[];
  return rows.map((row) => row.email.toLowerCase());
}

export function getTemplate(
  db: GatewayDb,
  tenantId: string,
  templateId: string,
): { templateId: string; groupId: string | null; html: string; text: string } | null {
  const row = db
    .prepare(
      "SELECT template_id, group_id, html, text FROM templates WHERE tenant_id = ? AND template_id = ?",
    )
    .get(tenantId, templateId) as
    | { template_id: string; group_id: string | null; html: string; text: string }
    | undefined;
  if (!row) return null;
  return {
    templateId: row.template_id,
    groupId: row.group_id,
    html: row.html,
    text: row.text,
  };
}

export type StoredMessage = {
  id: string;
  tenant_id: string;
  message_id: string;
  cust_ref: string;
  ack_id: string;
  request_ip: string;
  credit_units: number;
  payload_json: string;
  status: string;
  created_at: string;
  traffic_type?: string;
  ingress?: string;
  batch_id?: string | null;
};

export function getMessageByMid(db: GatewayDb, messageId: string): StoredMessage | undefined {
  return db.prepare("SELECT * FROM messages WHERE message_id = ?").get(messageId) as
    | StoredMessage
    | undefined;
}

export function updateMessageStatus(db: GatewayDb, messageId: string, status: string): void {
  db.prepare("UPDATE messages SET status = ? WHERE message_id = ?").run(status, messageId);
}

export function getSuppression(
  db: GatewayDb,
  tenantId: string,
  email: string,
): { email: string; reason: string } | null {
  const row = db
    .prepare("SELECT email, reason FROM suppression WHERE tenant_id = ? AND email = ?")
    .get(tenantId, email.toLowerCase()) as { email: string; reason: string } | undefined;
  return row ?? null;
}

export function listDeliveryReports(db: GatewayDb, messageId: string) {
  return db
    .prepare("SELECT * FROM delivery_reports WHERE message_id = ? ORDER BY processed_at ASC")
    .all(messageId) as Record<string, unknown>[];
}

export function getDeliveryReport(db: GatewayDb, reportId: string) {
  return db.prepare("SELECT * FROM delivery_reports WHERE id = ?").get(reportId) as
    | Record<string, unknown>
    | undefined;
}

export function setTenantWebhook(
  db: GatewayDb,
  tenantId: string,
  url: string | null,
  format: "json" | "query" = "json",
): void {
  db.prepare("UPDATE tenants SET webhook_url = ?, webhook_format = ? WHERE id = ?").run(url, format, tenantId);
}

export function listWebhookJobs(db: GatewayDb, messageId: string) {
  return db
    .prepare("SELECT * FROM webhook_jobs WHERE message_id = ? ORDER BY created_at ASC")
    .all(messageId) as Record<string, unknown>[];
}

export function listTemplates(db: GatewayDb, tenantId: string) {
  return db
    .prepare("SELECT template_id, group_id, html, text FROM templates WHERE tenant_id = ? ORDER BY template_id ASC")
    .all(tenantId) as { template_id: string; group_id: string | null; html: string; text: string }[];
}

export function setTenantFooter(db: GatewayDb, tenantId: string, footerText: string): void {
  db.prepare("UPDATE tenants SET footer_text = ? WHERE id = ?").run(footerText, tenantId);
}

export function listEngagementEvents(db: GatewayDb, messageId: string) {
  return db
    .prepare("SELECT * FROM engagement_events WHERE message_id = ? ORDER BY created_at ASC")
    .all(messageId) as Record<string, unknown>[];
}

export function hasPromoConsent(db: GatewayDb, tenantId: string, email: string): boolean {
  const row = db
    .prepare("SELECT email FROM promo_consent WHERE tenant_id = ? AND email = ?")
    .get(tenantId, email.toLowerCase()) as { email: string } | undefined;
  return Boolean(row);
}

export function addPromoConsent(db: GatewayDb, tenantId: string, email: string, source = "admin"): void {
  db.prepare(
    "INSERT OR REPLACE INTO promo_consent (tenant_id, email, source, created_at) VALUES (?, ?, ?, ?)",
  ).run(tenantId, email.toLowerCase(), source, new Date().toISOString());
}

export function listPromoConsent(db: GatewayDb, tenantId: string) {
  return db
    .prepare("SELECT email, source, created_at FROM promo_consent WHERE tenant_id = ? ORDER BY email ASC")
    .all(tenantId) as { email: string; source: string; created_at: string }[];
}

export function listBatches(db: GatewayDb, tenantId?: string) {
  if (tenantId) {
    return db
      .prepare("SELECT * FROM batches WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50")
      .all(tenantId) as Record<string, unknown>[];
  }
  return db.prepare("SELECT * FROM batches ORDER BY created_at DESC LIMIT 50").all() as Record<string, unknown>[];
}

export function getBatch(db: GatewayDb, id: string) {
  return db.prepare("SELECT * FROM batches WHERE id = ?").get(id) as Record<string, unknown> | undefined;
}

export function listTrackingTokens(db: GatewayDb, messageId: string) {
  return db
    .prepare("SELECT token, kind, to_email, destination_url FROM tracking_tokens WHERE message_id = ?")
    .all(messageId) as { token: string; kind: string; to_email: string; destination_url: string | null }[];
}
