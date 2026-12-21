import Fastify from "fastify";
import type { GatewayDb } from "./db.js";
import { registerAdminRoutes } from "./admin.js";
import { custRefOf, fail } from "./errors.js";
import { handleSendEmail } from "./sendEmail.js";
import { handleGetDlr } from "./status.js";
import {
  getTrackingToken,
  isSafeRedirect,
  recordEngagement,
  suppressUnsubscribed,
  trackingPixel,
} from "./tracking.js";
import type { SendPayload } from "./types.js";
import { requestIp } from "./auth.js";
import { handleQuerySend } from "./querySend.js";
import { confirmDoubleOptIn, requestDoubleOptInByUsername } from "./consent.js";
import {
  loginPanel,
  panelAnalytics,
  panelConsent,
  panelCreateBatch,
  panelListBatches,
  panelListConsent,
  panelMessageDetail,
  panelMessages,
  panelProfile,
  panelSetWebhook,
  panelDlr,
  panelTemplates,
  panelSaveTemplate,
  panelDeleteTemplate,
  requirePanel,
} from "./panel.js";
import { ftpPort, httpsPort, sftpPort, smtpIngressPort } from "./config.js";
import { isValidEmail } from "./email.js";
import { getTenantById } from "./db.js";
import { asString } from "./errors.js";

export function buildApp(db: GatewayDb, options: { https?: { key: Buffer; cert: Buffer } } = {}) {
  const app = Fastify({
    logger: false,
    bodyLimit: 32 * 1024 * 1024,
    trustProxy: true,
    ...(options.https ? { https: options.https } : {}),
  });

  app.get("/health", async () => ({
    ok: true,
    phase: "0-6",
    smtpIngressPort: smtpIngressPort(),
    httpsPort: httpsPort(),
    sftpPort: sftpPort(),
    ftpPort: ftpPort(),
    https: Boolean(options.https),
  }));

  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(String(body))));
  });

  app.get("/email", async (request, reply) => reply.send(handleQuerySend(db, request)));
  app.post("/email", async (request, reply) => reply.send(handleQuerySend(db, request)));

  app.get("/t/o/:token", async (request, reply) => {
    const token = getTrackingToken(db, (request.params as { token: string }).token);
    if (!token || token.kind !== "open") return reply.code(404).send("not found");
    recordEngagement(db, token, "1");
    return reply
      .header("content-type", "image/gif")
      .header("cache-control", "no-store, no-cache, must-revalidate")
      .send(trackingPixel());
  });

  app.get("/t/c/:token", async (request, reply) => {
    const token = getTrackingToken(db, (request.params as { token: string }).token);
    if (!token || token.kind !== "click" || !token.destination_url || !isSafeRedirect(token.destination_url)) {
      return reply.code(404).send("not found");
    }
    recordEngagement(db, token, "2", token.destination_url);
    return reply.redirect(token.destination_url);
  });

  app.get("/t/u/:token", async (request, reply) => {
    const token = getTrackingToken(db, (request.params as { token: string }).token);
    if (!token || token.kind !== "unsubscribe") return reply.code(404).type("text/html").send("<p>Link is invalid.</p>");
    suppressUnsubscribed(db, token);
    recordEngagement(db, token, "unsubscribe", null, requestIp(request));
    return reply
      .type("text/html")
      .send(
        `<!doctype html><html><body><h1>You are unsubscribed</h1><p>${escapeHtml(token.to_email)} will no longer receive mail from this sender.</p></body></html>`,
      );
  });

  app.post("/t/u/:token", async (request, reply) => {
    const token = getTrackingToken(db, (request.params as { token: string }).token);
    if (!token || token.kind !== "unsubscribe") return reply.code(404).send({ error: "not found" });
    suppressUnsubscribed(db, token);
    recordEngagement(db, token, "unsubscribe", null, requestIp(request));
    return { ok: true, email: token.to_email };
  });

  app.post("/sendEmail", async (request, reply) => {
    const contentType = String(request.headers["content-type"] ?? "");
    if (!contentType.toLowerCase().includes("application/json")) {
      return reply.send(fail(216, custRefOf(request.body)));
    }
    const payload = (request.body ?? {}) as SendPayload;
    return reply.send(handleSendEmail(db, request, payload));
  });

  app.post("/demo/webhook", async (request) => {
    db.prepare("INSERT INTO demo_webhook_events (id, payload_json, created_at) VALUES (?, ?, ?)").run(
      `demo_${Date.now()}`,
      JSON.stringify(request.body ?? {}),
      new Date().toISOString(),
    );
    return { ok: true };
  });

  app.get("/demo/webhook", async () => {
    const rows = db
      .prepare("SELECT payload_json, created_at FROM demo_webhook_events ORDER BY created_at DESC LIMIT 20")
      .all() as { payload_json: string; created_at: string }[];
    return {
      events: rows.map((row) => ({ receivedAt: row.created_at, payload: JSON.parse(row.payload_json) })),
    };
  });

  app.post("/consent/request", async (request, reply) => {
    const body = (request.body ?? {}) as { username?: string; email?: string };
    if (!body.username || !body.email || !isValidEmail(body.email)) {
      return reply.code(400).send({ error: "username and valid email are required" });
    }
    const created = requestDoubleOptInByUsername(db, body.username, body.email);
    if (!created) return reply.code(404).send({ error: "tenant not found" });
    return { ok: true, pending: true, confirmUrl: created.confirmUrl };
  });

  app.get("/consent/confirm/:token", async (request, reply) => {
    const confirmed = confirmDoubleOptIn(db, (request.params as { token: string }).token);
    if (!confirmed) return reply.code(404).type("text/html").send("<p>Confirmation link is invalid.</p>");
    return reply
      .type("text/html")
      .send(`<!doctype html><html><body><h1>Subscription confirmed</h1><p>${escapeHtml(confirmed.email)} can now receive promotional mail.</p></body></html>`);
  });

  app.post("/panel/login", async (request, reply) => {
    const body = (request.body ?? {}) as { username?: string; password?: string };
    const session = loginPanel(db, String(body.username ?? ""), String(body.password ?? ""));
    if (!session) return reply.code(401).send({ error: "unauthorized" });
    return session;
  });

  app.get("/panel/analytics", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    return panelAnalytics(db, tenantId);
  });

  app.get("/panel/messages", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    return { messages: panelMessages(db, tenantId) };
  });

  app.get("/panel/me", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    return panelProfile(db, tenantId);
  });

  app.get("/panel/templates", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    return { templates: panelTemplates(db, tenantId) };
  });

  app.post("/panel/templates", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    const body = (request.body ?? {}) as { templateId?: string; html?: string; text?: string; groupId?: string | null };
    const saved = panelSaveTemplate(db, tenantId, body);
    if (!saved.ok) return reply.code(400).send({ error: saved.error });
    return saved;
  });

  app.delete("/panel/templates/:templateId", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    const templateId = (request.params as { templateId: string }).templateId;
    if (!panelDeleteTemplate(db, tenantId, templateId)) return reply.code(404).send({ error: "template not found" });
    return { ok: true };
  });

  app.get("/panel/messages/:messageId", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    const detail = panelMessageDetail(db, tenantId, (request.params as { messageId: string }).messageId);
    if (!detail) return reply.code(404).send({ error: "message not found" });
    return detail;
  });

  app.post("/panel/batches", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    const body = (request.body ?? {}) as { filename?: string; content?: string; format?: "csv" | "jsonl" };
    if (!body.content) return reply.code(400).send({ error: "content is required" });
    try {
      return await panelCreateBatch(db, tenantId, {
        filename: body.filename,
        format: body.format,
        content: body.content,
      });
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : "batch failed" });
    }
  });

  app.get("/panel/batches", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    return { batches: panelListBatches(db, tenantId) };
  });

  app.put("/panel/webhook", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    const body = (request.body ?? {}) as { url?: string | null; format?: "json" | "query" };
    const result = panelSetWebhook(db, tenantId, body.url ?? null, body.format === "query" ? "query" : "json");
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return panelProfile(db, tenantId);
  });

  app.get("/panel/consent", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    return { consent: panelListConsent(db, tenantId) };
  });

  app.post("/panel/consent", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    const body = (request.body ?? {}) as { email?: string; mode?: string };
    const result = panelConsent(db, tenantId, String(body.email ?? ""), body.mode === "double" ? "double" : "single");
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post("/panel/send", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    const tenant = getTenantById(db, tenantId);
    if (!tenant) return reply.code(401).send({ error: "unauthorized" });
    const payload = (request.body ?? {}) as SendPayload;
    return reply.send(
      handleSendEmail(db, request, { ...payload, userName: tenant.username }, { tenantId, skipIpCheck: true, ingress: "json" }),
    );
  });

  app.post("/panel/dlr", async (request, reply) => {
    const tenantId = requirePanel(db, request, reply);
    if (!tenantId) return;
    const messageId = asString((request.body as { messageId?: unknown })?.messageId);
    const report = panelDlr(db, tenantId, messageId);
    if (!report) return reply.code(404).send({ error: "message not found" });
    return report;
  });

  app.post("/getDlr", async (request, reply) => {
    const contentType = String(request.headers["content-type"] ?? "");
    if (!contentType.toLowerCase().includes("application/json")) {
      return reply.send(fail(216, custRefOf(request.body)));
    }
    const payload = (request.body ?? {}) as SendPayload & { messageId?: unknown };
    return reply.send(handleGetDlr(db, request, payload));
  });

  app.setErrorHandler((error, request, reply) => {
    const err = error as { statusCode?: number; code?: string };
    if (err.statusCode === 413 || err.code === "FST_ERR_CTP_BODY_TOO_LARGE") {
      return reply.send(fail(219, custRefOf(request.body)));
    }
    if (err.statusCode === 400) {
      return reply.send(fail(217, custRefOf(request.body)));
    }
    return reply.send(fail(211, custRefOf(request.body)));
  });

  registerAdminRoutes(app, db);
  return app;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
