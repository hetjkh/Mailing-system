import type { GatewayDb } from "./db.js";
import { newId } from "./ids.js";

export type DeliveryJob = {
  id: string;
  tenant_id: string;
  message_id: string;
  status: string;
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
};

export function enqueueDelivery(
  db: GatewayDb,
  tenantId: string,
  messageId: string,
  pool = "pure_trans",
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO delivery_jobs (
      id, tenant_id, message_id, status, attempts, next_attempt_at, last_error, created_at, updated_at, pool
    ) VALUES (?, ?, ?, 'queued', 0, ?, NULL, ?, ?, ?)`,
  ).run(newId("job"), tenantId, messageId, now, now, now, pool);
}

export function enqueueAcceptedMessages(db: GatewayDb): void {
  const rows = db
    .prepare(
      `SELECT m.tenant_id, m.message_id, m.traffic_type
       FROM messages m
       LEFT JOIN delivery_jobs j ON j.message_id = m.message_id
       WHERE m.status = 'accepted' AND j.id IS NULL`,
    )
    .all() as { tenant_id: string; message_id: string; traffic_type: string | null }[];
  for (const row of rows) enqueueDelivery(db, row.tenant_id, row.message_id, row.traffic_type ?? "pure_trans");
}

export function claimDueJobs(db: GatewayDb, limit = 10): DeliveryJob[] {
  const now = new Date().toISOString();
  const due = db
    .prepare(
      `SELECT * FROM delivery_jobs
       WHERE status = 'queued' AND next_attempt_at <= ?
         AND NOT EXISTS (
           SELECT 1 FROM messages m
           JOIN batches b ON b.id = m.batch_id
           WHERE m.message_id = delivery_jobs.message_id
             AND b.status IN ('paused', 'cancelled')
         )
       ORDER BY CASE COALESCE(pool, 'pure_trans')
         WHEN 'pure_trans' THEN 0
         WHEN 'semi_trans' THEN 1
         ELSE 2
       END, next_attempt_at ASC
       LIMIT ?`,
    )
    .all(now, limit) as DeliveryJob[];

  const claimed: DeliveryJob[] = [];
  for (const job of due) {
    const result = db
      .prepare(
        `UPDATE delivery_jobs
         SET status = 'processing', updated_at = ?
         WHERE id = ? AND status = 'queued'`,
      )
      .run(now, job.id);
    if (Number(result.changes) === 1) claimed.push({ ...job, status: "processing" });
  }
  return claimed;
}

export function completeJob(db: GatewayDb, jobId: string): void {
  db.prepare("UPDATE delivery_jobs SET status = 'done', updated_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    jobId,
  );
}

export function retryJob(db: GatewayDb, jobId: string, attempts: number, delayMs: number, error: string): void {
  const next = new Date(Date.now() + delayMs).toISOString();
  db.prepare(
    `UPDATE delivery_jobs
     SET status = 'queued', attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
     WHERE id = ?`,
  ).run(attempts, next, error, new Date().toISOString(), jobId);
}
