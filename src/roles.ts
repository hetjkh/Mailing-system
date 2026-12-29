import type { GatewayDb } from "./db.js";
import { newId } from "./ids.js";

export type PermissionDefinition = {
  key: string;
  label: string;
};

export const AVAILABLE_PERMISSIONS: PermissionDefinition[] = [
  { key: "tenants:read", label: "View tenants" },
  { key: "tenants:write", label: "Create and edit tenants" },
  { key: "roles:read", label: "View roles and permissions" },
  { key: "roles:write", label: "Create, edit, and delete roles" },
  { key: "roles:assign", label: "Assign roles to tenants" },
  { key: "emails:send", label: "Send emails (JSON & query-string)" },
  { key: "batches:upload", label: "Upload CSV/JSONL batch campaigns" },
  { key: "templates:read", label: "View email templates" },
  { key: "templates:write", label: "Create and edit email templates" },
  { key: "webhooks:read", label: "View webhook config and events" },
  { key: "webhooks:write", label: "Configure webhook URL" },
  { key: "reports:read", label: "View delivery reports and message status" },
  { key: "tracking:read", label: "View open, click, and unsubscribe events" },
  { key: "credits:manage", label: "Adjust tenant credits" },
  { key: "suppression:manage", label: "Manage suppression/blacklist" },
  { key: "consent:manage", label: "Manage promotional opt-in consent" },
];

const VALID_PERMISSION_KEYS = new Set(AVAILABLE_PERMISSIONS.map((p) => p.key));

export const DEFAULT_ROLES: {
  id: string;
  name: string;
  description: string;
  permissions: string[];
}[] = [
  {
    id: "role_super_admin",
    name: "Super Admin",
    description: "Full administrative access across all tenants, roles, campaigns, and reports.",
    permissions: AVAILABLE_PERMISSIONS.map((p) => p.key),
  },
  {
    id: "role_campaign_manager",
    name: "Campaign Manager",
    description: "Send emails, upload CSV batches, manage templates, consent, and view reports.",
    permissions: [
      "emails:send",
      "batches:upload",
      "templates:read",
      "templates:write",
      "reports:read",
      "tracking:read",
      "consent:manage",
      "suppression:manage",
    ],
  },
  {
    id: "role_sender",
    name: "Sender",
    description: "Send individual emails and check delivery status.",
    permissions: ["emails:send", "reports:read", "templates:read"],
  },
  {
    id: "role_viewer",
    name: "Viewer",
    description: "Read-only access to tenants, templates, delivery reports, webhooks, and tracking.",
    permissions: [
      "tenants:read",
      "roles:read",
      "templates:read",
      "webhooks:read",
      "reports:read",
      "tracking:read",
    ],
  },
];

export type RoleRecord = {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  isSystem: boolean;
  createdAt: string;
};

type RoleRow = {
  id: string;
  name: string;
  description: string;
  permissions_json: string;
  is_system: number;
  created_at: string;
};

function mapRole(row: RoleRow): RoleRecord {
  let permissions: string[] = [];
  try {
    const parsed = JSON.parse(row.permissions_json);
    if (Array.isArray(parsed)) {
      permissions = parsed.map(String);
    }
  } catch {
    permissions = [];
  }
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    permissions,
    isSystem: row.is_system === 1,
    createdAt: row.created_at,
  };
}

function normalizePermissions(permissions: string[]): string[] {
  const unique = new Set<string>();
  for (const raw of permissions) {
    const key = String(raw).trim();
    if (key === "*") {
      for (const def of AVAILABLE_PERMISSIONS) unique.add(def.key);
      continue;
    }
    if (VALID_PERMISSION_KEYS.has(key)) {
      unique.add(key);
    }
  }
  return Array.from(unique);
}

export function seedDefaultRoles(db: GatewayDb): void {
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO roles (id, name, description, permissions_json, is_system, created_at)
     VALUES (?, ?, ?, ?, 1, ?)`,
  );
  for (const role of DEFAULT_ROLES) {
    stmt.run(role.id, role.name, role.description, JSON.stringify(role.permissions), now);
  }
}

export function listRoles(db: GatewayDb): RoleRecord[] {
  const rows = db
    .prepare("SELECT * FROM roles ORDER BY is_system DESC, name ASC")
    .all() as RoleRow[];
  return rows.map(mapRole);
}

export function getRoleById(db: GatewayDb, id: string): RoleRecord | null {
  const row = db.prepare("SELECT * FROM roles WHERE id = ?").get(id) as RoleRow | undefined;
  return row ? mapRole(row) : null;
}

export function createRole(
  db: GatewayDb,
  input: { name: string; description?: string; permissions: string[] },
): RoleRecord {
  const name = input.name.trim();
  if (!name) throw new Error("role name is required");
  const existing = db.prepare("SELECT id FROM roles WHERE lower(name) = lower(?)").get(name);
  if (existing) throw new Error("role name already exists");

  const permissions = normalizePermissions(input.permissions);
  if (permissions.length === 0) {
    throw new Error("at least one valid permission is required");
  }

  const id = newId("rol");
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO roles (id, name, description, permissions_json, is_system, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`,
  ).run(id, name, (input.description ?? "").trim(), JSON.stringify(permissions), createdAt);

  return getRoleById(db, id)!;
}

export function updateRole(
  db: GatewayDb,
  id: string,
  patch: { name?: string; description?: string; permissions?: string[] },
): RoleRecord | null {
  const current = getRoleById(db, id);
  if (!current) return null;

  const name = patch.name !== undefined ? patch.name.trim() : current.name;
  if (!name) throw new Error("role name cannot be empty");
  if (name.toLowerCase() !== current.name.toLowerCase()) {
    const conflict = db
      .prepare("SELECT id FROM roles WHERE lower(name) = lower(?) AND id != ?")
      .get(name, id);
    if (conflict) throw new Error("role name already exists");
  }

  const description = patch.description !== undefined ? patch.description.trim() : current.description;
  const permissions =
    patch.permissions !== undefined ? normalizePermissions(patch.permissions) : current.permissions;
  if (permissions.length === 0) {
    throw new Error("at least one valid permission is required");
  }

  db.prepare("UPDATE roles SET name = ?, description = ?, permissions_json = ? WHERE id = ?").run(
    name,
    description,
    JSON.stringify(permissions),
    id,
  );
  return getRoleById(db, id);
}

export function deleteRole(db: GatewayDb, id: string): { ok: boolean; error?: string } {
  const current = getRoleById(db, id);
  if (!current) return { ok: false, error: "role not found" };
  if (current.isSystem) return { ok: false, error: "cannot delete system role" };
  db.prepare("DELETE FROM tenant_roles WHERE role_id = ?").run(id);
  db.prepare("DELETE FROM roles WHERE id = ?").run(id);
  return { ok: true };
}

export function getTenantRoles(db: GatewayDb, tenantId: string): {
  roles: RoleRecord[];
  permissions: string[];
} {
  const rows = db
    .prepare(
      `SELECT r.* FROM roles r
       INNER JOIN tenant_roles tr ON tr.role_id = r.id
       WHERE tr.tenant_id = ?
       ORDER BY r.is_system DESC, r.name ASC`,
    )
    .all(tenantId) as RoleRow[];
  const roles = rows.map(mapRole);
  const perms = new Set<string>();
  for (const role of roles) {
    for (const key of role.permissions) perms.add(key);
  }
  return { roles, permissions: Array.from(perms).sort() };
}

export function assignRoleToTenant(db: GatewayDb, tenantId: string, roleId: string): void {
  const role = getRoleById(db, roleId);
  if (!role) throw new Error("role not found");
  db.prepare(
    "INSERT OR IGNORE INTO tenant_roles (tenant_id, role_id, assigned_at) VALUES (?, ?, ?)",
  ).run(tenantId, roleId, new Date().toISOString());
}

export function removeRoleFromTenant(db: GatewayDb, tenantId: string, roleId: string): void {
  db.prepare("DELETE FROM tenant_roles WHERE tenant_id = ? AND role_id = ?").run(tenantId, roleId);
}

export function setTenantRoles(db: GatewayDb, tenantId: string, roleIds: string[]): void {
  const uniqueIds = Array.from(new Set(roleIds.map((id) => String(id).trim()).filter(Boolean)));
  for (const roleId of uniqueIds) {
    if (!getRoleById(db, roleId)) {
      throw new Error(`role not found: ${roleId}`);
    }
  }
  const now = new Date().toISOString();
  db.prepare("DELETE FROM tenant_roles WHERE tenant_id = ?").run(tenantId);
  const insert = db.prepare(
    "INSERT INTO tenant_roles (tenant_id, role_id, assigned_at) VALUES (?, ?, ?)",
  );
  for (const roleId of uniqueIds) {
    insert.run(tenantId, roleId, now);
  }
}
