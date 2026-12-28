import { deliveryMaxAttempts, deliveryRetryBaseMs, deliveryPollMs } from "./config.js";
import type { GatewayDb } from "./db.js";
import {
  getMessageByMid,
  getSuppression,
  updateMessageStatus,
} from "./db.js";
import { classifyRelay, expiredRetryDlr, suppressedDlr, type DlrRecord } from "./dlr.js";
import { isValidEmail } from "./email.js";
import { newId } from "./ids.js";
import { buildMail } from "./mime.js";
import {
  claimDueJobs,
  completeJob,
  enqueueAcceptedMessages,
  retryJob,
  type DeliveryJob,
} from "./queue.js";
import type { MailTransport } from "./transport.js";
import { applyTracking } from "./tracking.js";
import type { SendPayload } from "./types.js";
import { enqueueWebhook, processDueWebhooks } from "./webhook.js";
import { processQueuedBatches } from "./batch.js";
import { stubRequest } from "./auth.js";

export async function processDueJobs(db: GatewayDb, transport: MailTransport, limit = 20): Promise<number> {
  enqueueAcceptedMessages(db);
  const jobs = claimDueJobs(db, limit);
  const concurrency = Math.max(1, Number(process.env.DELIVERY_CONCURRENCY ?? 8));
  for (let i = 0; i < jobs.length; i += concurrency) {
    const slice = jobs.slice(i, i + concurrency);
    await Promise.all(slice.map((job) => processJob(db, transport, job)));
  }
  return jobs.length;
}

export function startDeliveryWorker(db: GatewayDb, transport: MailTransport): () => void {
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    try {
      await processQueuedBatches(db, stubRequest(), { rowBudget: 500 });
      await processDueJobs(db, transport, Number(process.env.DELIVERY_BATCH_SIZE ?? 20));
      await processDueWebhooks(db);
    } catch (error) {
      console.error("delivery worker error", error);
    }
    if (!stopped) timer = setTimeout(tick, deliveryPollMs());
  };
  let timer = setTimeout(tick, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

async function processJob(db: GatewayDb, transport: MailTransport, job: DeliveryJob): Promise<void> {
  const stored = getMessageByMid(db, job.message_id);
  if (!stored) {
    completeJob(db, job.id);
    return;
  }

  const payload = JSON.parse(stored.payload_json) as SendPayload;
  const mail = buildMail(db, stored.tenant_id, payload);
  const attempt = job.attempts + 1;
  updateMessageStatus(db, stored.message_id, "sending");

  const reports: DlrRecord[] = [];
  for (const recipient of mail.recipients) {
    const suppressed = suppressionFor(db, stored.tenant_id, recipient);
    if (suppressed) {
      reports.push(suppressed);
      writeReport(db, stored, recipient, mail, suppressed, attempt, "suppression");
      continue;
    }

    const tracked = applyTracking(db, {
      tenantId: stored.tenant_id,
      messageId: stored.message_id,
      custRef: stored.cust_ref,
      recipient,
      mail,
    });
    const pool = String((stored as { traffic_type?: string }).traffic_type ?? "pure_trans");
    let outcome = await transport.send({ ...tracked, recipients: [recipient] }, {
      messageId: stored.message_id,
      custRef: stored.cust_ref,
    });
    let classified = classifyRelay(outcome);

    // If the relay rate-limited this recipient (e.g. "try again later in 2 seconds"),
    // wait for the requested window and retry only this recipient inline so earlier
    // recipients are never duplicated.
    for (let rateRetry = 1; rateRetry <= 4 && classified.retry && /rate\s*limit|try again later|throttl/i.test(classified.espReason); rateRetry += 1) {
      const secMatch = classified.espReason.match(/in\s+(\d+)\s+second/i);
      const waitMs = Math.min(10_000, Math.max(1200, (secMatch ? Number(secMatch[1]) : 2) * 1000 + 300));
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      outcome = await transport.send({ ...tracked, recipients: [recipient] }, {
        messageId: stored.message_id,
        custRef: stored.cust_ref,
      });
      classified = classifyRelay(outcome);
    }

    reports.push(classified);
    writeReport(db, stored, recipient, mail, classified, attempt, `${transport.route}/${pool}`);
  }

  const summary = summarize(reports);
  if (summary.retry && attempt < deliveryMaxAttempts()) {
    const delay = deliveryRetryBaseMs() * 2 ** (attempt - 1);
    updateMessageStatus(db, stored.message_id, "soft");
    retryJob(db, job.id, attempt, delay, summary.espReason);
    return;
  }

  const finalStatus = summary.retry ? expiredRetryDlr(summary.espReason) : summary;
  if (summary.retry) {
    for (const recipient of mail.recipients) {
      writeReport(db, stored, recipient, mail, finalStatus, attempt, transport.route);
    }
  }
  updateMessageStatus(db, stored.message_id, finalStatus.status);
  completeJob(db, job.id);
}

function suppressionFor(db: GatewayDb, tenantId: string, recipient: string): DlrRecord | null {
  if (!isValidEmail(recipient)) return suppressedDlr("invalid");
  const row = getSuppression(db, tenantId, recipient);
  if (!row) return null;
  return suppressedDlr(row.reason);
}

function writeReport(
  db: GatewayDb,
  stored: { tenant_id: string; message_id: string; cust_ref: string },
  recipient: string,
  mail: { fromEmail: string; subject: string },
  dlr: DlrRecord,
  attempt: number,
  route: string,
): void {
  const reportId = newId("dlr");
  db.prepare(
    `INSERT INTO delivery_reports (
      id, tenant_id, message_id, cust_ref, to_email, from_email, subject,
      status, event_code, status_desc, esp_reason, attempt, route, processed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    reportId,
    stored.tenant_id,
    stored.message_id,
    stored.cust_ref,
    recipient,
    mail.fromEmail,
    mail.subject,
    dlr.status,
    dlr.eventCode,
    dlr.statusDesc,
    dlr.espReason,
    attempt,
    route,
    new Date().toISOString(),
  );
  enqueueWebhook(db, stored.tenant_id, reportId, stored.message_id);
}

function summarize(reports: DlrRecord[]): DlrRecord {
  if (reports.some((item) => item.status === "soft")) {
    return reports.find((item) => item.status === "soft")!;
  }
  if (reports.some((item) => item.status === "hard")) {
    return reports.find((item) => item.status === "hard")!;
  }
  if (reports.every((item) => item.status === "suppressed")) {
    return reports[0] ?? suppressedDlr("invalid");
  }
  return reports.find((item) => item.status === "sent") ?? reports[0]!;
}
