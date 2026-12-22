import type { GatewayDb } from "./db.js";
import { newId } from "./ids.js";
import { isValidEmail } from "./email.js";

export type SegmentRule = {
  field: string;
  operator: "equals" | "not_equals" | "contains" | "not_empty" | "empty";
  value: string;
};

const OPERATORS = new Set(["equals", "not_equals", "contains", "not_empty", "empty"]);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const ALLOWED_FILE_EXT = ["pdf", "txt", "csv", "png", "jpg", "jpeg", "doc", "docx", "xls", "xlsx", "zip"];

export function ensureContactTables(db: GatewayDb) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS contact_lists (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      columns_json TEXT NOT NULL DEFAULT '[]',
      source_file TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      list_id TEXT NOT NULL,
      email TEXT NOT NULL,
      fields_json TEXT NOT NULL DEFAULT '{}',
      tags_json TEXT NOT NULL DEFAULT '[]',
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
      FOREIGN KEY (list_id) REFERENCES contact_lists(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contact_segments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      list_id TEXT NOT NULL,
      name TEXT NOT NULL,
      match_mode TEXT NOT NULL DEFAULT 'all',
      rules_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
      FOREIGN KEY (list_id) REFERENCES contact_lists(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recipient_files (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      attachment_data TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );
  `);
}

function now() {
  return new Date().toISOString();
}

function parseJson<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? "")) as T;
  } catch {
    return fallback;
  }
}

function cleanTags(value: unknown): string[] {
  const items = Array.isArray(value) ? value : String(value ?? "").split(/[,;|]/);
  const tags: string[] = [];
  for (const item of items) {
    const tag = String(item ?? "").trim().slice(0, 40);
    if (tag && !tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  return tags.slice(0, 20);
}

function ownsList(db: GatewayDb, tenantId: string, listId: string) {
  return Boolean(db.prepare("SELECT id FROM contact_lists WHERE id = ? AND tenant_id = ?").get(listId, tenantId));
}

export function listContactLists(db: GatewayDb, tenantId: string) {
  ensureContactTables(db);
  const rows = db
    .prepare(
      `SELECT l.id, l.name, l.columns_json, l.source_file, l.created_at, l.updated_at,
              (SELECT COUNT(*) FROM contacts c WHERE c.list_id = l.id) AS contact_count,
              (SELECT COUNT(*) FROM contact_segments s WHERE s.list_id = l.id) AS segment_count
       FROM contact_lists l
       WHERE l.tenant_id = ?
       ORDER BY l.updated_at DESC`,
    )
    .all(tenantId) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    columns: parseJson<string[]>(row.columns_json, []),
    sourceFile: row.source_file ? String(row.source_file) : "",
    contactCount: Number(row.contact_count ?? 0),
    segmentCount: Number(row.segment_count ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

export function createContactList(
  db: GatewayDb,
  tenantId: string,
  input: { name?: unknown; sourceFile?: unknown; columns?: unknown; rows?: unknown },
) {
  ensureContactTables(db);
  const name = String(input.name ?? "").trim().slice(0, 120);
  if (!name) return { ok: false as const, error: "Enter a name for the contact list" };
  const rows = Array.isArray(input.rows) ? (input.rows as Record<string, unknown>[]) : [];
  if (!rows.length) return { ok: false as const, error: "The list has no contacts" };
  if (rows.length > 100_000) return { ok: false as const, error: "A saved list can contain up to 100,000 contacts" };

  const columns: string[] = [];
  const addColumn = (column: string) => {
    const clean = column.trim();
    if (clean && !columns.includes(clean)) columns.push(clean);
  };
  if (Array.isArray(input.columns)) input.columns.forEach((column) => addColumn(String(column)));
  for (const row of rows.slice(0, 500)) {
    const fields = row.fields && typeof row.fields === "object" ? (row.fields as Record<string, unknown>) : row;
    Object.keys(fields).forEach((key) => {
      if (!["email", "fields", "tags", "id"].includes(key) || key === "email") addColumn(key);
    });
  }

  const id = newId("list");
  const timestamp = now();
  db.prepare(
    `INSERT INTO contact_lists (id, tenant_id, name, columns_json, source_file, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, tenantId, name, JSON.stringify(columns), input.sourceFile ? String(input.sourceFile).slice(0, 200) : null, timestamp, timestamp);

  const insert = db.prepare(
    `INSERT INTO contacts (id, tenant_id, list_id, email, fields_json, tags_json, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let saved = 0;
  let skipped = 0;
  db.exec("BEGIN");
  try {
    rows.forEach((row, index) => {
      const source = row.fields && typeof row.fields === "object" ? (row.fields as Record<string, unknown>) : row;
      const fields: Record<string, string> = {};
      for (const [key, value] of Object.entries(source)) {
        if (key === "tags" || key === "fields" || key === "id") continue;
        fields[key] = value == null ? "" : String(value);
      }
      const email = String(row.email ?? findEmail(fields)).trim().toLowerCase();
      if (!isValidEmail(email)) {
        skipped += 1;
        return;
      }
      const tagSource = row.tags ?? fields.tags ?? fields.Tags ?? "";
      insert.run(newId("ct"), tenantId, id, email, JSON.stringify(fields), JSON.stringify(cleanTags(tagSource)), index, timestamp, timestamp);
      saved += 1;
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  if (!saved) {
    db.prepare("DELETE FROM contact_lists WHERE id = ?").run(id);
    return { ok: false as const, error: "No valid email addresses were found in the list" };
  }
  return { ok: true as const, id, saved, skipped };
}

function findEmail(fields: Record<string, string>) {
  const names = ["email", "toemail", "recipient", "e-mail", "emailaddress", "mail", "to"];
  for (const [key, value] of Object.entries(fields)) {
    if (names.includes(key.trim().toLowerCase().replace(/[\s_-]+/g, "")) && value) return value;
  }
  return Object.values(fields).find((value) => isValidEmail(value)) ?? "";
}

export function renameContactList(db: GatewayDb, tenantId: string, listId: string, name: unknown) {
  ensureContactTables(db);
  const clean = String(name ?? "").trim().slice(0, 120);
  if (!clean) return false;
  const result = db
    .prepare("UPDATE contact_lists SET name = ?, updated_at = ? WHERE id = ? AND tenant_id = ?")
    .run(clean, now(), listId, tenantId);
  return Number(result.changes) > 0;
}

export function deleteContactList(db: GatewayDb, tenantId: string, listId: string) {
  ensureContactTables(db);
  const result = db.prepare("DELETE FROM contact_lists WHERE id = ? AND tenant_id = ?").run(listId, tenantId);
  return Number(result.changes) > 0;
}

function contactRow(row: Record<string, unknown>) {
  const fields = parseJson<Record<string, string>>(row.fields_json, {});
  const tags = parseJson<string[]>(row.tags_json, []);
  return {
    id: String(row.id),
    listId: String(row.list_id),
    email: String(row.email),
    fields,
    tags,
    position: Number(row.position ?? 0),
  };
}

export function listContacts(db: GatewayDb, tenantId: string, listId: string) {
  ensureContactTables(db);
  if (!ownsList(db, tenantId, listId)) return null;
  const list = db.prepare("SELECT id, name, columns_json, source_file FROM contact_lists WHERE id = ?").get(listId) as Record<string, unknown>;
  const contacts = (
    db.prepare("SELECT * FROM contacts WHERE list_id = ? AND tenant_id = ? ORDER BY position ASC").all(listId, tenantId) as Record<
      string,
      unknown
    >[]
  ).map(contactRow);
  const segments = listSegments(db, tenantId, listId);
  return {
    list: {
      id: String(list.id),
      name: String(list.name),
      columns: parseJson<string[]>(list.columns_json, []),
      sourceFile: list.source_file ? String(list.source_file) : "",
    },
    contacts,
    segments,
  };
}

export function updateContact(
  db: GatewayDb,
  tenantId: string,
  contactId: string,
  input: { email?: unknown; fields?: unknown; tags?: unknown },
) {
  ensureContactTables(db);
  const existing = db.prepare("SELECT * FROM contacts WHERE id = ? AND tenant_id = ?").get(contactId, tenantId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) return { ok: false as const, error: "contact not found" };
  const email = input.email === undefined ? String(existing.email) : String(input.email).trim().toLowerCase();
  if (!isValidEmail(email)) return { ok: false as const, error: "Enter a valid email address" };
  const fields =
    input.fields && typeof input.fields === "object" && !Array.isArray(input.fields)
      ? Object.fromEntries(Object.entries(input.fields as Record<string, unknown>).map(([key, value]) => [key.slice(0, 80), String(value ?? "").slice(0, 2000)]))
      : parseJson<Record<string, string>>(existing.fields_json, {});
  const tags = input.tags === undefined ? parseJson<string[]>(existing.tags_json, []) : cleanTags(input.tags);
  db.prepare("UPDATE contacts SET email = ?, fields_json = ?, tags_json = ?, updated_at = ? WHERE id = ?").run(
    email,
    JSON.stringify(fields),
    JSON.stringify(tags),
    now(),
    contactId,
  );
  if (input.fields && typeof input.fields === "object") {
    const list = db.prepare("SELECT columns_json FROM contact_lists WHERE id = ?").get(String(existing.list_id)) as { columns_json: string };
    const columns = parseJson<string[]>(list.columns_json, []);
    for (const key of Object.keys(fields)) if (!columns.includes(key)) columns.push(key);
    db.prepare("UPDATE contact_lists SET columns_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(columns), now(), String(existing.list_id));
  }
  db.prepare("UPDATE contact_lists SET updated_at = ? WHERE id = ?").run(now(), String(existing.list_id));
  return { ok: true as const };
}

export function addContact(
  db: GatewayDb,
  tenantId: string,
  listId: string,
  input: { email?: unknown; fields?: unknown; tags?: unknown },
) {
  ensureContactTables(db);
  if (!ownsList(db, tenantId, listId)) return { ok: false as const, error: "list not found" };
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!isValidEmail(email)) return { ok: false as const, error: "Enter a valid email address" };
  const fields =
    input.fields && typeof input.fields === "object" && !Array.isArray(input.fields)
      ? Object.fromEntries(Object.entries(input.fields as Record<string, unknown>).map(([key, value]) => [key, String(value ?? "")]))
      : {};
  const position = Number(
    (db.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS next FROM contacts WHERE list_id = ?").get(listId) as { next: number }).next,
  );
  const id = newId("ct");
  const timestamp = now();
  db.prepare(
    `INSERT INTO contacts (id, tenant_id, list_id, email, fields_json, tags_json, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, tenantId, listId, email, JSON.stringify({ ...fields, email }), JSON.stringify(cleanTags(input.tags)), position, timestamp, timestamp);
  db.prepare("UPDATE contact_lists SET updated_at = ? WHERE id = ?").run(timestamp, listId);
  return { ok: true as const, id };
}

export function deleteContact(db: GatewayDb, tenantId: string, contactId: string) {
  ensureContactTables(db);
  const result = db.prepare("DELETE FROM contacts WHERE id = ? AND tenant_id = ?").run(contactId, tenantId);
  return Number(result.changes) > 0;
}

export function addTagToContacts(db: GatewayDb, tenantId: string, contactIds: unknown, tag: unknown, remove = false) {
  ensureContactTables(db);
  const clean = String(tag ?? "").trim().slice(0, 40);
  if (!clean || !Array.isArray(contactIds)) return { ok: false as const, error: "Choose contacts and enter a tag" };
  let updated = 0;
  const select = db.prepare("SELECT tags_json FROM contacts WHERE id = ? AND tenant_id = ?");
  const update = db.prepare("UPDATE contacts SET tags_json = ?, updated_at = ? WHERE id = ? AND tenant_id = ?");
  for (const id of contactIds.slice(0, 100_000)) {
    const row = select.get(String(id), tenantId) as { tags_json: string } | undefined;
    if (!row) continue;
    const current = parseJson<string[]>(row.tags_json, []);
    const next = remove
      ? current.filter((item) => item.toLowerCase() !== clean.toLowerCase())
      : cleanTags([...current, clean]);
    update.run(JSON.stringify(next), now(), String(id), tenantId);
    updated += 1;
  }
  return { ok: true as const, updated };
}

function cleanRules(value: unknown): SegmentRule[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((raw) => {
      const rule = (raw ?? {}) as Record<string, unknown>;
      const operator = String(rule.operator ?? "equals");
      return {
        field: String(rule.field ?? "").trim().slice(0, 80),
        operator: (OPERATORS.has(operator) ? operator : "equals") as SegmentRule["operator"],
        value: String(rule.value ?? "").slice(0, 200),
      };
    })
    .filter((rule) => rule.field)
    .slice(0, 10);
}

export function listSegments(db: GatewayDb, tenantId: string, listId: string) {
  ensureContactTables(db);
  const rows = db
    .prepare("SELECT * FROM contact_segments WHERE tenant_id = ? AND list_id = ? ORDER BY created_at ASC")
    .all(tenantId, listId) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    listId: String(row.list_id),
    name: String(row.name),
    matchMode: row.match_mode === "any" ? "any" : "all",
    rules: parseJson<SegmentRule[]>(row.rules_json, []),
  }));
}

export function saveSegment(
  db: GatewayDb,
  tenantId: string,
  input: { id?: unknown; listId?: unknown; name?: unknown; matchMode?: unknown; rules?: unknown },
) {
  ensureContactTables(db);
  const listId = String(input.listId ?? "");
  if (!ownsList(db, tenantId, listId)) return { ok: false as const, error: "list not found" };
  const name = String(input.name ?? "").trim().slice(0, 120);
  if (!name) return { ok: false as const, error: "Enter a name for the segment" };
  const rules = cleanRules(input.rules);
  if (!rules.length) return { ok: false as const, error: "Add at least one condition" };
  const matchMode = input.matchMode === "any" ? "any" : "all";
  const existingId = String(input.id ?? "");
  if (existingId) {
    const result = db
      .prepare("UPDATE contact_segments SET name = ?, match_mode = ?, rules_json = ? WHERE id = ? AND tenant_id = ? AND list_id = ?")
      .run(name, matchMode, JSON.stringify(rules), existingId, tenantId, listId);
    if (Number(result.changes) > 0) return { ok: true as const, id: existingId };
  }
  const id = newId("seg");
  db.prepare(
    `INSERT INTO contact_segments (id, tenant_id, list_id, name, match_mode, rules_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, tenantId, listId, name, matchMode, JSON.stringify(rules), now());
  return { ok: true as const, id };
}

export function deleteSegment(db: GatewayDb, tenantId: string, segmentId: string) {
  ensureContactTables(db);
  const result = db.prepare("DELETE FROM contact_segments WHERE id = ? AND tenant_id = ?").run(segmentId, tenantId);
  return Number(result.changes) > 0;
}

export function listSuppression(db: GatewayDb, tenantId: string) {
  return db
    .prepare("SELECT email, reason, created_at FROM suppression WHERE tenant_id = ? ORDER BY created_at DESC, email ASC")
    .all(tenantId) as { email: string; reason: string; created_at: string }[];
}

export function addSuppression(db: GatewayDb, tenantId: string, email: unknown, reason: unknown) {
  const address = String(email ?? "").trim().toLowerCase();
  if (!isValidEmail(address)) return { ok: false as const, error: `“${address || "empty"}” is not a valid email address` };
  const kind = String(reason ?? "").toLowerCase() === "unsubscribe" ? "unsubscribe" : "blacklist";
  db.prepare(
    "INSERT OR REPLACE INTO suppression (tenant_id, email, reason, created_at) VALUES (?, ?, ?, ?)",
  ).run(tenantId, address, kind, now());
  return { ok: true as const };
}

export function removeSuppression(db: GatewayDb, tenantId: string, email: unknown) {
  const result = db
    .prepare("DELETE FROM suppression WHERE tenant_id = ? AND email = ?")
    .run(tenantId, String(email ?? "").trim().toLowerCase());
  return Number(result.changes) > 0;
}

export function importSuppression(db: GatewayDb, tenantId: string, rows: unknown, defaultReason: unknown) {
  if (!Array.isArray(rows)) return { ok: false as const, error: "No addresses were found to import" };
  let added = 0;
  const invalid: string[] = [];
  for (const raw of rows.slice(0, 100_000)) {
    const item = (raw ?? {}) as Record<string, unknown>;
    const email = typeof raw === "string" ? raw : item.email;
    const reason = typeof raw === "string" ? defaultReason : item.reason || defaultReason;
    const result = addSuppression(db, tenantId, email, reason);
    if (result.ok) added += 1;
    else invalid.push(String(email ?? ""));
  }
  return { ok: true as const, added, invalid: invalid.slice(0, 20), invalidCount: invalid.length };
}

export function listRecipientFiles(db: GatewayDb, tenantId: string, includeData = false) {
  ensureContactTables(db);
  const rows = db
    .prepare(
      `SELECT id, name, size, created_at${includeData ? ", attachment_data" : ""} FROM recipient_files WHERE tenant_id = ? ORDER BY name ASC`,
    )
    .all(tenantId) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    size: Number(row.size),
    createdAt: String(row.created_at),
    ...(includeData ? { attachmentData: String(row.attachment_data) } : {}),
  }));
}

export function saveRecipientFile(db: GatewayDb, tenantId: string, name: unknown, data: unknown) {
  ensureContactTables(db);
  const filename = String(name ?? "").trim().split(/[\\/]/).pop() ?? "";
  const content = String(data ?? "");
  const ext = filename.includes(".") ? filename.split(".").pop()!.toLowerCase() : "";
  if (!filename || !ALLOWED_FILE_EXT.includes(ext)) {
    return { ok: false as const, error: `${filename || "File"}: this file type is not allowed` };
  }
  const size = Buffer.from(content, "base64").length;
  if (!content || size === 0) return { ok: false as const, error: `${filename}: the file is empty` };
  if (size > MAX_FILE_BYTES) return { ok: false as const, error: `${filename}: larger than 2 MB` };
  const existing = db
    .prepare("SELECT id FROM recipient_files WHERE tenant_id = ? AND lower(name) = lower(?)")
    .get(tenantId, filename) as { id: string } | undefined;
  if (existing) {
    db.prepare("UPDATE recipient_files SET attachment_data = ?, size = ?, created_at = ? WHERE id = ?").run(content, size, now(), existing.id);
    return { ok: true as const, id: existing.id, replaced: true };
  }
  const id = newId("file");
  db.prepare(
    "INSERT INTO recipient_files (id, tenant_id, name, attachment_data, size, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, tenantId, filename, content, size, now());
  return { ok: true as const, id, replaced: false };
}

export function deleteRecipientFile(db: GatewayDb, tenantId: string, id: string) {
  ensureContactTables(db);
  const result = db.prepare("DELETE FROM recipient_files WHERE id = ? AND tenant_id = ?").run(id, tenantId);
  return Number(result.changes) > 0;
}
