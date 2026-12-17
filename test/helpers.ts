import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InjectOptions } from "fastify";
import { openDb, type GatewayDb } from "../src/db.js";
import { buildApp } from "../src/app.js";
import { createTenant, upsertTemplate } from "../src/tenants.js";

export const ADMIN = "test-admin-key";

export function setup() {
  process.env.ADMIN_API_KEY = ADMIN;
  const dir = mkdtempSync(join(tmpdir(), "email-gateway-"));
  process.env.SFTP_INBOX_DIR = join(dir, "sftp", "inbox");
  process.env.SFTP_PROCESSED_DIR = join(dir, "sftp", "processed");
  process.env.TLS_DIR = join(dir, "tls");
  process.env.PUBLIC_BASE_URL = "http://127.0.0.1:3000";
  const db = openDb(join(dir, "test.sqlite"));
  const created = createTenant(db, {
    name: "Test Tenant",
    username: "demo",
    password: "demo-pass",
    apiKey: "demo-key",
    credits: 50,
    allowedIps: ["127.0.0.1"],
    fromAddresses: [{ email: "alerts@example.com" }],
    replyTo: ["alerts@example.com"],
  });
  upsertTemplate(db, created.tenant.id, "HTML_TMPL_ID_without_PH", "<p>Hello</p>", "Hello");
  upsertTemplate(
    db,
    created.tenant.id,
    "WELCOME",
    '<p>Hello {{name}}</p><p><a href="https://example.com">Visit our site</a></p>',
    "Hello {{name}}\nVisit https://example.com",
  );
  const app = buildApp(db);
  return { db, app, tenant: created.tenant };
}

export function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    version: "1.0",
    userName: "demo",
    password: "demo-pass",
    includeFooter: "yes",
    message: {
      custRef: "123abc45",
      html: "<p>Hello</p>",
      text: "Hello",
      subject: "Phase 1 check",
      fromEmail: "alerts@example.com",
      fromName: "Alerts",
      replyTo: "alerts@example.com",
      recipient: "user@example.com",
    },
    ...overrides,
  };
}

export async function send(
  app: ReturnType<typeof buildApp>,
  payload: unknown,
  headers: Record<string, string> = {},
) {
  return app.inject({
    method: "POST",
    url: "/sendEmail",
    headers: { "content-type": "application/json", ...headers },
    payload: payload as InjectOptions["payload"],
    remoteAddress: "127.0.0.1",
  });
}

export type TestDb = GatewayDb;
