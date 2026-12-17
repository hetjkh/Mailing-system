import type { GatewayDb } from "./db.js";

export function tenantAnalytics(db: GatewayDb, tenantId?: string) {
  const messageWhere = tenantId ? "WHERE tenant_id = ?" : "";
  const params = tenantId ? [tenantId] : [];
  const totals = db
    .prepare(
      `SELECT
         COUNT(*) AS messages,
         SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
         SUM(CASE WHEN status = 'soft' THEN 1 ELSE 0 END) AS soft,
         SUM(CASE WHEN status = 'hard' THEN 1 ELSE 0 END) AS hard,
         SUM(CASE WHEN status = 'suppressed' THEN 1 ELSE 0 END) AS suppressed,
         SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) AS accepted
       FROM messages ${messageWhere}`,
    )
    .get(...params) as Record<string, number>;

  const events = db
    .prepare(
      `SELECT
         SUM(CASE WHEN event_type = '1' THEN 1 ELSE 0 END) AS opens,
         SUM(CASE WHEN event_type = '2' THEN 1 ELSE 0 END) AS clicks,
         SUM(CASE WHEN event_type = 'unsubscribe' THEN 1 ELSE 0 END) AS unsubscribes
       FROM engagement_events ${tenantId ? "WHERE tenant_id = ?" : ""}`,
    )
    .get(...params) as Record<string, number>;

  const latency = db
    .prepare(
      `SELECT AVG((julianday(r.processed_at) - julianday(m.created_at)) * 86400000.0) AS avg_ms
       FROM delivery_reports r
       JOIN messages m ON m.message_id = r.message_id
       ${tenantId ? "WHERE m.tenant_id = ?" : ""}`,
    )
    .get(...params) as { avg_ms: number | null };

  const messages = Number(totals.messages ?? 0);
  const sent = Number(totals.sent ?? 0);
  const opens = Number(events.opens ?? 0);
  const clicks = Number(events.clicks ?? 0);
  return {
    messages,
    sent,
    soft: Number(totals.soft ?? 0),
    hard: Number(totals.hard ?? 0),
    suppressed: Number(totals.suppressed ?? 0),
    accepted: Number(totals.accepted ?? 0),
    opens,
    clicks,
    unsubscribes: Number(events.unsubscribes ?? 0),
    deliveryRate: messages ? Number(((sent / messages) * 100).toFixed(2)) : 0,
    openRate: sent ? Number(((opens / sent) * 100).toFixed(2)) : 0,
    clickRate: sent ? Number(((clicks / sent) * 100).toFixed(2)) : 0,
    avgLatencyMs: latency.avg_ms == null ? 0 : Number(latency.avg_ms.toFixed(2)),
  };
}
