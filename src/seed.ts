import { openDb } from "./db.js";
import { getTenantByUsername } from "./db.js";
import { createTenant, upsertTemplate } from "./tenants.js";

export const DEMO = {
  username: "demo",
  password: "demo-pass",
  apiKey: "demo-key",
  fromEmail: "alerts@dessinfoundry.com",
  replyTo: "alerts@dessinfoundry.com",
};

export function seedDemo(db = openDb()) {
  const existing = getTenantByUsername(db, DEMO.username);
  if (existing) {
    upsertTemplate(
      db,
      existing.id,
      "WELCOME",
      '<p>Hello {{name}}</p><p><a href="https://example.com">Visit our site</a></p>',
      "Hello {{name}}\nVisit https://example.com",
    );
    return { created: false, tenantId: existing.id, ...DEMO };
  }

  const created = createTenant(db, {
    name: "Demo Tenant",
    username: DEMO.username,
    password: DEMO.password,
    apiKey: DEMO.apiKey,
    credits: 1000,
    accountType: "prepaid",
    trafficType: "pure_trans",
    reporting: "webhook",
    allowedIps: ["127.0.0.1", "::1", "::ffff:127.0.0.1"],
    fromAddresses: [{ email: DEMO.fromEmail, displayName: "Alerts" }],
    replyTo: [DEMO.replyTo],
  });

  upsertTemplate(db, created.tenant.id, "HTML_TMPL_ID_without_PH", "<p>Hello</p>", "Hello");
  upsertTemplate(
    db,
    created.tenant.id,
    "WELCOME",
    '<p>Hello {{name}}</p><p><a href="https://example.com">Visit our site</a></p>',
    "Hello {{name}}\nVisit https://example.com",
  );
  return { created: true, tenantId: created.tenant.id, ...DEMO };
}

const isDirect = process.argv[1]?.includes("seed");
if (isDirect) {
  const result = seedDemo();
  console.log(JSON.stringify(result, null, 2));
}
