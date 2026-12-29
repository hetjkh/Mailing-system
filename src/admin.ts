import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { adminApiKey, publicBaseUrl } from "./config.js";
import type { GatewayDb } from "./db.js";
import {
  getMessageByMid,
  listDeliveryReports,
  listEngagementEvents,
  listTemplates,
  listTrackingTokens,
  listWebhookJobs,
  setTenantFooter,
  setTenantWebhook,
  addPromoConsent,
  listPromoConsent,
  listBatches,
  getBatch,
} from "./db.js";
import { createBatch, processQueuedBatches } from "./batch.js";
import { creditUnitsForBytes } from "./credits.js";
import { tenantAnalytics } from "./analytics.js";
import { requestDoubleOptIn } from "./consent.js";
import { isValidWebhookUrl } from "./webhook.js";
import { isValidEmail } from "./email.js";
import {
  AVAILABLE_PERMISSIONS,
  assignRoleToTenant,
  createRole,
  deleteRole,
  getTenantRoles,
  listRoles,
  removeRoleFromTenant,
  setTenantRoles,
  updateRole,
} from "./roles.js";
import {
  addFromAddress,
  addReplyTo,
  adjustCredits,
  createTenant,
  listTenantViews,
  replaceIps,
  updateTenant,
  upsertTemplate,
  viewTenant,
  type CreateTenantInput,
} from "./tenants.js";

function requireAdmin(request: FastifyRequest, reply: FastifyReply): boolean {
  const header = request.headers.authorization ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const alt = typeof request.headers["x-admin-key"] === "string" ? request.headers["x-admin-key"] : "";
  if (bearer === adminApiKey() || alt === adminApiKey()) return true;
  reply.code(401).send({ error: "unauthorized" });
  return false;
}

export function registerAdminRoutes(app: FastifyInstance, db: GatewayDb): void {
  app.post("/admin/tenants", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const body = request.body as CreateTenantInput;
    if (!body?.name || !body?.username || !body?.password) {
      return reply.code(400).send({ error: "name, username, and password are required" });
    }
    if (body.fromAddresses?.some((item) => !isValidEmail(item.email))) {
      return reply.code(400).send({ error: "invalid from address" });
    }
    if (body.replyTo?.some((email) => !isValidEmail(email))) {
      return reply.code(400).send({ error: "invalid reply-to address" });
    }
    try {
      const created = createTenant(db, body);
      return reply.code(201).send(created);
    } catch (error) {
      return reply.code(409).send({ error: error instanceof Error ? error.message : "conflict" });
    }
  });

  app.get("/admin/tenants", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    return { tenants: listTenantViews(db) };
  });

  app.get("/admin/tenants/:id", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    const tenant = viewTenant(db, id);
    if (!tenant) return reply.code(404).send({ error: "tenant not found" });
    return tenant;
  });

  app.patch("/admin/tenants/:id", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    const tenant = updateTenant(db, id, request.body as Parameters<typeof updateTenant>[2]);
    if (!tenant) return reply.code(404).send({ error: "tenant not found" });
    return tenant;
  });

  app.put("/admin/tenants/:id/ips", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const ips = ((request.body as { ips?: string[] }).ips ?? []).map(String);
    replaceIps(db, id, ips);
    return viewTenant(db, id);
  });

  app.post("/admin/tenants/:id/from-addresses", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const body = request.body as { email?: string; displayName?: string };
    if (!body.email || !isValidEmail(body.email)) {
      return reply.code(400).send({ error: "valid email is required" });
    }
    addFromAddress(db, id, body.email, body.displayName);
    return viewTenant(db, id);
  });

  app.post("/admin/tenants/:id/reply-to", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const email = (request.body as { email?: string }).email;
    if (!email || !isValidEmail(email)) {
      return reply.code(400).send({ error: "valid email is required" });
    }
    addReplyTo(db, id, email);
    return viewTenant(db, id);
  });

  app.post("/admin/tenants/:id/credits", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    const delta = Number((request.body as { delta?: number }).delta);
    if (!Number.isFinite(delta) || delta === 0) {
      return reply.code(400).send({ error: "delta must be a non-zero number" });
    }
    const tenant = adjustCredits(db, id, delta, "admin_adjust");
    if (!tenant) return reply.code(404).send({ error: "tenant not found" });
    return tenant;
  });

  app.post("/admin/tenants/:id/templates", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const body = request.body as { templateId?: string; html?: string; text?: string; groupId?: string };
    if (!body.templateId) return reply.code(400).send({ error: "templateId is required" });
    upsertTemplate(db, id, body.templateId, body.html ?? "", body.text ?? "", body.groupId);
    return { ok: true, templateId: body.templateId };
  });

  app.get("/admin/tenants/:id/templates", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    return {
      templates: listTemplates(db, id).map((row) => ({
        templateId: row.template_id,
        groupId: row.group_id,
        html: row.html,
        text: row.text,
      })),
    };
  });

  app.put("/admin/tenants/:id/footer", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const footerText = String((request.body as { footerText?: string }).footerText ?? "").trim();
    if (!footerText) return reply.code(400).send({ error: "footerText is required" });
    setTenantFooter(db, id, footerText);
    return viewTenant(db, id);
  });

  app.get("/admin/credit-units", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const bytes = Number((request.query as { bytes?: string }).bytes);
    if (!Number.isFinite(bytes) || bytes < 0) {
      return reply.code(400).send({ error: "bytes must be a non-negative number" });
    }
    return { bytes, units: creditUnitsForBytes(bytes) };
  });

  app.get("/admin/messages", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const rows = db
      .prepare(
        `SELECT message_id, cust_ref, status, credit_units, created_at, tenant_id
         FROM messages ORDER BY created_at DESC LIMIT 50`,
      )
      .all();
    return { messages: rows };
  });

  app.get("/admin/messages/:messageId", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { messageId } = request.params as { messageId: string };
    const row = getMessageByMid(db, messageId);
    if (!row) return reply.code(404).send({ error: "message not found" });
    const base = publicBaseUrl();
    return {
      ...row,
      reports: listDeliveryReports(db, messageId),
      webhooks: listWebhookJobs(db, messageId),
      events: listEngagementEvents(db, messageId),
      tracking: listTrackingTokens(db, messageId).map((item) => ({
        ...item,
        url:
          item.kind === "open"
            ? `${base}/t/o/${item.token}`
            : item.kind === "click"
              ? `${base}/t/c/${item.token}`
              : `${base}/t/u/${item.token}`,
      })),
    };
  });

  app.get("/admin/messages/:messageId/events", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { messageId } = request.params as { messageId: string };
    if (!getMessageByMid(db, messageId)) return reply.code(404).send({ error: "message not found" });
    return { events: listEngagementEvents(db, messageId), tracking: listTrackingTokens(db, messageId) };
  });

  app.put("/admin/tenants/:id/webhook", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const body = request.body as { url?: string | null; format?: "json" | "query" };
    if (body.url && !isValidWebhookUrl(body.url)) {
      return reply.code(400).send({ error: "webhook url must be http or https" });
    }
    setTenantWebhook(db, id, body.url?.trim() || null, body.format === "query" ? "query" : "json");
    return viewTenant(db, id);
  });

  app.post("/admin/tenants/:id/suppression", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const body = request.body as { email?: string; reason?: string };
    if (!body.email || !isValidEmail(body.email)) {
      return reply.code(400).send({ error: "valid email is required" });
    }
    const reason = body.reason === "unsubscribe" ? "unsubscribe" : "blacklist";
    db.prepare(
      "INSERT OR REPLACE INTO suppression (tenant_id, email, reason, created_at) VALUES (?, ?, ?, ?)",
    ).run(id, body.email.toLowerCase(), reason, new Date().toISOString());
    return { ok: true, email: body.email.toLowerCase(), reason };
  });

  app.post("/admin/tenants/:id/consent", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const body = request.body as { email?: string; source?: string };
    if (!body.email || !isValidEmail(body.email)) {
      return reply.code(400).send({ error: "valid email is required" });
    }
    const bodyWithMode = request.body as { email?: string; source?: string; mode?: string };
    if (bodyWithMode.mode === "double" || bodyWithMode.source === "double-opt-in") {
      const pending = requestDoubleOptIn(db, id, body.email);
      return { ok: true, pending: true, email: body.email.toLowerCase(), confirmUrl: pending.confirmUrl };
    }
    addPromoConsent(db, id, body.email, body.source ?? "admin");
    return { ok: true, email: body.email.toLowerCase(), consent: listPromoConsent(db, id) };
  });

  app.get("/admin/tenants/:id/consent", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    return { consent: listPromoConsent(db, id) };
  });

  app.post("/admin/tenants/:id/batches", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const body = request.body as { filename?: string; content?: string; format?: "csv" | "jsonl" };
    if (!body?.content) return reply.code(400).send({ error: "content is required" });
    const format = body.format === "jsonl" ? "jsonl" : "csv";
    try {
      const created = createBatch(db, id, body.filename ?? `upload.${format}`, format, body.content);
      await processQueuedBatches(db, request);
      return { ...created, batch: getBatch(db, created.batchId) };
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : "batch failed" });
    }
  });

  app.get("/admin/batches", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    return { batches: listBatches(db) };
  });

  app.get("/admin/analytics", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const tenantId = String((request.query as { tenantId?: string }).tenantId ?? "");
    return tenantAnalytics(db, tenantId || undefined);
  });

  app.get("/admin/permissions", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    return { permissions: AVAILABLE_PERMISSIONS };
  });

  app.get("/admin/roles", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    return { roles: listRoles(db) };
  });

  app.post("/admin/roles", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const body = request.body as { name?: string; description?: string; permissions?: string[] };
    if (!body?.name || !Array.isArray(body.permissions)) {
      return reply.code(400).send({ error: "name and permissions array are required" });
    }
    try {
      const role = createRole(db, {
        name: body.name,
        description: body.description,
        permissions: body.permissions,
      });
      return reply.code(201).send({ role });
    } catch (error) {
      const message = error instanceof Error ? error.message : "failed to create role";
      return reply.code(message.includes("already exists") ? 409 : 400).send({ error: message });
    }
  });

  app.patch("/admin/roles/:roleId", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { roleId } = request.params as { roleId: string };
    const body = request.body as { name?: string; description?: string; permissions?: string[] };
    try {
      const role = updateRole(db, roleId, body ?? {});
      if (!role) return reply.code(404).send({ error: "role not found" });
      return { role };
    } catch (error) {
      const message = error instanceof Error ? error.message : "failed to update role";
      return reply.code(message.includes("already exists") ? 409 : 400).send({ error: message });
    }
  });

  app.delete("/admin/roles/:roleId", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { roleId } = request.params as { roleId: string };
    const outcome = deleteRole(db, roleId);
    if (!outcome.ok) {
      return reply.code(outcome.error === "role not found" ? 404 : 400).send({ error: outcome.error });
    }
    return { ok: true, deletedId: roleId };
  });

  app.get("/admin/tenants/:id/roles", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    return { tenantId: id, ...getTenantRoles(db, id) };
  });

  app.put("/admin/tenants/:id/roles", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const body = request.body as { roleIds?: string[] };
    if (!Array.isArray(body?.roleIds)) {
      return reply.code(400).send({ error: "roleIds array is required" });
    }
    try {
      setTenantRoles(db, id, body.roleIds);
      return { tenantId: id, ...getTenantRoles(db, id) };
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : "failed to assign roles" });
    }
  });

  app.post("/admin/tenants/:id/roles", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    const body = request.body as { roleId?: string };
    if (!body?.roleId) {
      return reply.code(400).send({ error: "roleId is required" });
    }
    try {
      assignRoleToTenant(db, id, body.roleId);
      return { tenantId: id, ...getTenantRoles(db, id) };
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : "failed to assign role" });
    }
  });

  app.delete("/admin/tenants/:id/roles/:roleId", async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id, roleId } = request.params as { id: string; roleId: string };
    if (!viewTenant(db, id)) return reply.code(404).send({ error: "tenant not found" });
    removeRoleFromTenant(db, id, roleId);
    return { tenantId: id, ...getTenantRoles(db, id) };
  });
}
