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
  const tenantFilter = tenantId ? "AND tenant_id = ?" : "";
  const startDay = new Date();
  startDay.setUTCHours(0, 0, 0, 0);
  startDay.setUTCDate(startDay.getUTCDate() - 13);
  const dailyRows = db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS day,
              COUNT(*) AS total,
              SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
              SUM(CASE WHEN status IN ('hard', 'soft') THEN 1 ELSE 0 END) AS failed,
              SUM(CASE WHEN status = 'suppressed' THEN 1 ELSE 0 END) AS suppressed
       FROM messages
       WHERE created_at >= ? ${tenantFilter}
       GROUP BY day`,
    )
    .all(startDay.toISOString(), ...params) as { day: string; total: number; sent: number; failed: number; suppressed: number }[];
  const dailyByDay = new Map(dailyRows.map((row) => [row.day, row]));
  const daily = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(startDay);
    date.setUTCDate(startDay.getUTCDate() + index);
    const day = date.toISOString().slice(0, 10);
    const row = dailyByDay.get(day);
    return {
      day,
      total: Number(row?.total ?? 0),
      sent: Number(row?.sent ?? 0),
      failed: Number(row?.failed ?? 0),
      suppressed: Number(row?.suppressed ?? 0),
    };
  });

  const hourlyRows = db
    .prepare(
      `SELECT CAST(substr(created_at, 12, 2) AS INTEGER) AS hour, COUNT(*) AS total
       FROM messages ${messageWhere}
       GROUP BY hour`,
    )
    .all(...params) as { hour: number; total: number }[];
  const hourly = Array.from({ length: 24 }, (_, hour) => Number(hourlyRows.find((row) => Number(row.hour) === hour)?.total ?? 0));

  const contentTypes = db
    .prepare(
      `SELECT CASE
                WHEN json_extract(payload_json, '$.message.template.templateId') IS NOT NULL THEN 'template'
                WHEN instr(coalesce(json_extract(payload_json, '$.message.html'), ''), '<!--mail-design:') > 0 THEN 'template'
                WHEN length(coalesce(json_extract(payload_json, '$.message.html'), '')) > 0 THEN 'html'
                ELSE 'text'
              END AS kind,
              COUNT(*) AS total
       FROM messages ${messageWhere}
       GROUP BY kind`,
    )
    .all(...params) as { kind: string; total: number }[];

  const sources = db
    .prepare(
      `SELECT coalesce(ingress, 'json') AS source, COUNT(*) AS total
       FROM messages ${messageWhere}
       GROUP BY source
       ORDER BY total DESC`,
    )
    .all(...params) as { source: string; total: number }[];

  const trafficTypes = db
    .prepare(
      `SELECT coalesce(traffic_type, 'pure_trans') AS type, COUNT(*) AS total
       FROM messages ${messageWhere}
       GROUP BY type
       ORDER BY total DESC`,
    )
    .all(...params) as { type: string; total: number }[];

  const topSubjects = db
    .prepare(
      `SELECT coalesce(nullif(json_extract(payload_json, '$.message.subject'), ''), '(no subject)') AS subject,
              COUNT(*) AS total,
              SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent
       FROM messages ${messageWhere}
       GROUP BY subject
       ORDER BY total DESC
       LIMIT 6`,
    )
    .all(...params) as { subject: string; total: number; sent: number }[];

  const topTemplates = db
    .prepare(
      `SELECT json_extract(payload_json, '$.message.template.templateId') AS templateId, COUNT(*) AS total
       FROM messages
       WHERE json_extract(payload_json, '$.message.template.templateId') IS NOT NULL ${tenantFilter}
       GROUP BY templateId
       ORDER BY total DESC
       LIMIT 6`,
    )
    .all(...params) as { templateId: string; total: number }[];

  const credits = db
    .prepare(
      `SELECT coalesce(SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END), 0) AS used
       FROM credit_ledger ${messageWhere}`,
    )
    .get(...params) as { used: number };

  const batches = db
    .prepare(
      `SELECT COUNT(*) AS count,
              coalesce(SUM(accepted_rows), 0) AS accepted,
              coalesce(SUM(failed_rows), 0) AS failed
       FROM batches ${messageWhere}`,
    )
    .get(...params) as { count: number; accepted: number; failed: number };

  const sending = db
    .prepare(`SELECT COUNT(*) AS total FROM messages WHERE status = 'sending' ${tenantFilter}`)
    .get(...params) as { total: number };

  const recipientCount = db
    .prepare(
      `SELECT COUNT(DISTINCT json_extract(payload_json, '$.message.recipient')) AS total
       FROM messages ${messageWhere}`,
    )
    .get(...params) as { total: number };

  return {
    daily,
    hourly,
    contentTypes: contentTypes.map((row) => ({ kind: row.kind, total: Number(row.total) })),
    sources: sources.map((row) => ({ source: row.source, total: Number(row.total) })),
    trafficTypes: trafficTypes.map((row) => ({ type: row.type, total: Number(row.total) })),
    topSubjects: topSubjects.map((row) => ({ subject: String(row.subject), total: Number(row.total), sent: Number(row.sent) })),
    topTemplates: topTemplates.map((row) => ({ templateId: String(row.templateId), total: Number(row.total) })),
    creditsUsed: Number(credits.used ?? 0),
    batches: { count: Number(batches.count), accepted: Number(batches.accepted), failed: Number(batches.failed) },
    sending: Number(sending.total),
    recipients: Number(recipientCount.total),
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
