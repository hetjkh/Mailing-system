import "dotenv/config";
import { listenPort, smtpIngressPort } from "./config.js";
import { openDb } from "./db.js";
import { buildApp } from "./app.js";
import { seedDemo } from "./seed.js";
import { createTransport } from "./transport.js";
import { startDeliveryWorker } from "./worker.js";
import { startSmtpIngress } from "./smtpIngress.js";
import { stubRequest } from "./auth.js";

const db = openDb();
seedDemo(db);
const app = buildApp(db);
const transport = createTransport();
const stopWorker = startDeliveryWorker(db, transport);
const smtpIngress = startSmtpIngress(db, (ip) => stubRequest(ip), smtpIngressPort());
await smtpIngress.ready;

const port = listenPort();
await app.listen({ port, host: "0.0.0.0" });
console.log(`email-gateway listening on http://127.0.0.1:${port}`);
console.log(`smtp ingress listening on port ${smtpIngressPort()}`);
console.log(`delivery route: ${transport.route}`);

const shutdown = async () => {
  stopWorker();
  smtpIngress.close();
  await app.close();
  db.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
