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

export function buildApp(db: GatewayDb) {
  const app = Fastify({
    logger: false,
    bodyLimit: 32 * 1024 * 1024,
    trustProxy: true,
  });

  app.get("/health", async () => ({
    ok: true,
    phase: "0-6",
    smtpIngressPort: Number(process.env.SMTP_INGRESS_PORT ?? 2525),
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
