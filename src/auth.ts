import type { FastifyRequest } from "fastify";
import type { GatewayDb } from "./db.js";
import { getTenantByUsername, listTenantIps } from "./db.js";
import { verifySecret } from "./crypto.js";
import { tenantMatchesApiKey } from "./tenants.js";
import type { SendPayload, Tenant } from "./types.js";
import { asString } from "./errors.js";

export type AuthResult =
  | { ok: true; tenant: Tenant }
  | { ok: false; code: 201 };

function parseBasic(header: string): { username: string; password: string } | null {
  const raw = header.slice(6).trim();
  try {
    const decoded = Buffer.from(raw, "base64").toString("utf8");
    const idx = decoded.indexOf(":");
    if (idx < 0) return null;
    return { username: decoded.slice(0, idx), password: decoded.slice(idx + 1) };
  } catch {
    return null;
  }
}

export function authenticate(db: GatewayDb, request: FastifyRequest, payload: SendPayload): AuthResult {
  const header = request.headers.authorization?.trim() ?? "";

  if (header.toLowerCase().startsWith("basic ")) {
    const parsed = parseBasic(header);
    if (!parsed) return { ok: false, code: 201 };
    return authenticatePassword(db, parsed.username, parsed.password);
  }

  if (header.toLowerCase().startsWith("bearer ")) {
    const key = header.slice(7).trim();
    if (!key) return { ok: false, code: 201 };
    const tenant = tenantMatchesApiKey(db, key);
    return tenant ? { ok: true, tenant } : { ok: false, code: 201 };
  }

  const key = asString(payload.key);
  if (key) {
    const tenant = tenantMatchesApiKey(db, key);
    return tenant ? { ok: true, tenant } : { ok: false, code: 201 };
  }

  const username = asString(payload.userName);
  const password = asString(payload.password);
  if (username && password) {
    return authenticatePassword(db, username, password);
  }

  return { ok: false, code: 201 };
}

function authenticatePassword(db: GatewayDb, username: string, password: string): AuthResult {
  const tenant = getTenantByUsername(db, username);
  if (!tenant || !verifySecret(password, tenant.passwordHash)) {
    return { ok: false, code: 201 };
  }
  return { ok: true, tenant };
}

export function stubRequest(ip = "127.0.0.1"): FastifyRequest {
  return { ip, headers: {}, query: {}, body: {} } as FastifyRequest;
}

export function requestIp(request: FastifyRequest): string {
  const forwarded = request.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0]!.trim();
  }
  return request.ip;
}

export function ipAllowed(db: GatewayDb, tenantId: string, ip: string): boolean {
  const allowed = listTenantIps(db, tenantId);
  if (allowed.length === 0) return false;
  const normalized = normalizeIp(ip);
  return allowed.some((entry) => normalizeIp(entry) === normalized || entry === "*");
}

function normalizeIp(ip: string): string {
  if (ip.startsWith("::ffff:")) return ip.slice(7);
  if (ip === "::1") return "127.0.0.1";
  return ip;
}
