import type { GatewayDb } from "./db.js";
import { getTenantById, getTenantByUsername, listTenants } from "./db.js";
import { hashSecret, newApiKey, verifySecret } from "./crypto.js";
import { newId } from "./ids.js";
import type { AccountType, ReportingMode, Tenant, TrafficType } from "./types.js";

export type CreateTenantInput = {
  name: string;
  username: string;
  password: string;
  apiKey?: string;
  active?: boolean;
  apiAccess?: boolean;
  mediaAssigned?: boolean;
  accountType?: AccountType;
  trafficType?: TrafficType;
  reporting?: ReportingMode;
  credits?: number;
  creditsExpireAt?: string | null;
  subjectMaxLength?: number;
  maxRecipients?: number;
  maxMessageBytes?: number;
  maxAttachmentBytes?: number;
  allowedAttachmentExt?: string[];
  requireNumericCustRef?: boolean;
  webhookUrl?: string | null;
  webhookFormat?: "json" | "query";
  allowedIps?: string[];
  fromAddresses?: { email: string; displayName?: string }[];
  replyTo?: string[];
};

export type TenantView = Omit<Tenant, "passwordHash" | "apiKeyHash"> & {
  allowedIps: string[];
  fromAddresses: string[];
  replyTo: string[];
};

function nowIso(): string {
  return new Date().toISOString();
}

export function createTenant(db: GatewayDb, input: CreateTenantInput): { tenant: TenantView; apiKey: string } {
  if (getTenantByUsername(db, input.username)) {
    throw new Error("username already exists");
  }

  const apiKey = input.apiKey?.trim() || newApiKey();
  const id = newId("ten");
  const createdAt = nowIso();

  db.prepare(
    `INSERT INTO tenants (
      id, name, username, password_hash, api_key_hash, active, api_access, media_assigned,
      account_type, traffic_type, reporting, credits, credits_expire_at, subject_max_length,
      max_recipients, max_message_bytes, max_attachment_bytes, allowed_attachment_ext,
      require_numeric_cust_ref, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.name,
    input.username,
    hashSecret(input.password),
    hashSecret(apiKey),
    input.active === false ? 0 : 1,
    input.apiAccess === false ? 0 : 1,
    input.mediaAssigned === false ? 0 : 1,
    input.accountType ?? "prepaid",
    input.trafficType ?? "pure_trans",
    input.reporting ?? "webhook",
    input.credits ?? 0,
    input.creditsExpireAt ?? null,
    input.subjectMaxLength ?? 255,
    input.maxRecipients ?? 1,
    input.maxMessageBytes ?? 2 * 1024 * 1024,
    input.maxAttachmentBytes ?? 2 * 1024 * 1024,
    (input.allowedAttachmentExt ?? ["pdf", "txt", "csv", "png", "jpg", "jpeg", "doc", "docx", "xls", "xlsx", "zip"]).join(
      ",",
    ),
    input.requireNumericCustRef ? 1 : 0,
    createdAt,
  );

  replaceIps(db, id, input.allowedIps ?? []);
  for (const from of input.fromAddresses ?? []) {
    addFromAddress(db, id, from.email, from.displayName);
  }
  for (const email of input.replyTo ?? []) {
    addReplyTo(db, id, email);
  }
  if ((input.credits ?? 0) !== 0) {
    writeLedger(db, id, input.credits ?? 0, "initial_balance");
  }
  if (input.webhookUrl) {
    db.prepare("UPDATE tenants SET webhook_url = ?, webhook_format = ? WHERE id = ?").run(
      input.webhookUrl,
      input.webhookFormat ?? "json",
      id,
    );
  }

  return { tenant: viewTenant(db, id)!, apiKey };
}

export function viewTenant(db: GatewayDb, id: string): TenantView | null {
  const tenant = getTenantById(db, id);
  if (!tenant) return null;
  const { passwordHash: _passwordHash, apiKeyHash: _apiKeyHash, ...safe } = tenant;
  return {
    ...safe,
    allowedIps: (
      db.prepare("SELECT ip FROM tenant_ips WHERE tenant_id = ?").all(id) as { ip: string }[]
    ).map((row) => row.ip),
    fromAddresses: (
      db.prepare("SELECT email FROM tenant_from WHERE tenant_id = ?").all(id) as { email: string }[]
    ).map((row) => row.email),
    replyTo: (
      db.prepare("SELECT email FROM tenant_reply_to WHERE tenant_id = ?").all(id) as { email: string }[]
    ).map((row) => row.email),
  };
}

export function listTenantViews(db: GatewayDb): TenantView[] {
  return listTenants(db)
    .map((tenant) => viewTenant(db, tenant.id))
    .filter((tenant): tenant is TenantView => tenant !== null);
}

export function updateTenant(
  db: GatewayDb,
  id: string,
  patch: Partial<{
    name: string;
    password: string;
    active: boolean;
    apiAccess: boolean;
    mediaAssigned: boolean;
    accountType: AccountType;
    trafficType: TrafficType;
    reporting: ReportingMode;
    creditsExpireAt: string | null;
    subjectMaxLength: number;
    maxRecipients: number;
    maxMessageBytes: number;
    maxAttachmentBytes: number;
    allowedAttachmentExt: string[];
    requireNumericCustRef: boolean;
  }>,
): TenantView | null {
  const current = getTenantById(db, id);
  if (!current) return null;

  db.prepare(
    `UPDATE tenants SET
      name = ?, password_hash = ?, active = ?, api_access = ?, media_assigned = ?,
      account_type = ?, traffic_type = ?, reporting = ?, credits_expire_at = ?,
      subject_max_length = ?, max_recipients = ?, max_message_bytes = ?,
      max_attachment_bytes = ?, allowed_attachment_ext = ?, require_numeric_cust_ref = ?
     WHERE id = ?`,
  ).run(
    patch.name ?? current.name,
    patch.password ? hashSecret(patch.password) : current.passwordHash,
    (patch.active ?? current.active) ? 1 : 0,
    (patch.apiAccess ?? current.apiAccess) ? 1 : 0,
    (patch.mediaAssigned ?? current.mediaAssigned) ? 1 : 0,
    patch.accountType ?? current.accountType,
    patch.trafficType ?? current.trafficType,
    patch.reporting ?? current.reporting,
    patch.creditsExpireAt === undefined ? current.creditsExpireAt : patch.creditsExpireAt,
    patch.subjectMaxLength ?? current.subjectMaxLength,
    patch.maxRecipients ?? current.maxRecipients,
    patch.maxMessageBytes ?? current.maxMessageBytes,
    patch.maxAttachmentBytes ?? current.maxAttachmentBytes,
    (patch.allowedAttachmentExt ?? current.allowedAttachmentExt).join(","),
    (patch.requireNumericCustRef ?? current.requireNumericCustRef) ? 1 : 0,
    id,
  );
  return viewTenant(db, id);
}

export function replaceIps(db: GatewayDb, tenantId: string, ips: string[]): void {
  db.prepare("DELETE FROM tenant_ips WHERE tenant_id = ?").run(tenantId);
  const insert = db.prepare("INSERT INTO tenant_ips (tenant_id, ip) VALUES (?, ?)");
  for (const ip of ips) {
    const value = ip.trim();
    if (value) insert.run(tenantId, value);
  }
}

export function addFromAddress(
  db: GatewayDb,
  tenantId: string,
  email: string,
  displayName?: string,
): void {
  db.prepare(
    "INSERT OR REPLACE INTO tenant_from (tenant_id, email, display_name) VALUES (?, ?, ?)",
  ).run(tenantId, email.trim().toLowerCase(), displayName ?? null);
}

export function addReplyTo(db: GatewayDb, tenantId: string, email: string): void {
  db.prepare("INSERT OR REPLACE INTO tenant_reply_to (tenant_id, email) VALUES (?, ?)").run(
    tenantId,
    email.trim().toLowerCase(),
  );
}

export function upsertTemplate(
  db: GatewayDb,
  tenantId: string,
  templateId: string,
  html: string,
  text: string,
  groupId?: string | null,
): void {
  db.prepare(
    `INSERT OR REPLACE INTO templates (tenant_id, template_id, group_id, html, text)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(tenantId, templateId, groupId ?? null, html, text);
}

export function adjustCredits(db: GatewayDb, tenantId: string, delta: number, reason: string): TenantView | null {
  const tenant = getTenantById(db, tenantId);
  if (!tenant) return null;
  db.prepare("UPDATE tenants SET credits = credits + ? WHERE id = ?").run(delta, tenantId);
  writeLedger(db, tenantId, delta, reason);
  return viewTenant(db, tenantId);
}

export function writeLedger(
  db: GatewayDb,
  tenantId: string,
  delta: number,
  reason: string,
  messageId?: string,
): void {
  db.prepare(
    "INSERT INTO credit_ledger (id, tenant_id, delta, reason, message_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(newId("led"), tenantId, delta, reason, messageId ?? null, nowIso());
}

export function tenantMatchesApiKey(db: GatewayDb, apiKey: string): Tenant | null {
  const tenants = listTenants(db);
  return tenants.find((tenant) => verifySecret(apiKey, tenant.apiKeyHash)) ?? null;
}
