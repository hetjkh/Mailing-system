import type { FastifyRequest } from "fastify";
import { authenticate, ipAllowed, requestIp } from "./auth.js";
import type { GatewayDb } from "./db.js";
import { getMessageByMid, getTenantById, listDeliveryReports } from "./db.js";
import { asString, fail } from "./errors.js";
import type { SendPayload } from "./types.js";

export function handleGetDlr(db: GatewayDb, request: FastifyRequest, payload: SendPayload & { messageId?: unknown }) {
  const custRef = asString(payload.message?.custRef);
  const auth = authenticate(db, request, payload);
  if (!auth.ok) return fail(201, custRef);

  const tenant = getTenantById(db, auth.tenant.id);
  if (!tenant) return fail(201, custRef);
  if (!tenant.active) return fail(204, custRef);
  if (!tenant.apiAccess) return fail(212, custRef);
  if (!ipAllowed(db, tenant.id, requestIp(request))) return fail(203, custRef);

  const messageId = asString(payload.messageId);
  if (!messageId) return fail(400, custRef);
  if (!/^\d+$/.test(messageId)) return fail(401, custRef);

  const stored = getMessageByMid(db, messageId);
  if (!stored || stored.tenant_id !== tenant.id) return fail(401, custRef);

  const reports = listDeliveryReports(db, messageId);
  const latest = reports.at(-1);
  return {
    requestStatus: "success",
    statusCode: "200",
    statusDesc: "Delivery report fetched",
    messageId,
    custRef: stored.cust_ref,
    deliveryStatus: stored.status,
    latestReport: latest ?? null,
    reports,
  };
}
