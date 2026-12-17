import "dotenv/config";
import { ftpPort, httpsPort, listenPort, sftpPort, smtpIngressPort } from "./config.js";
import { openDb } from "./db.js";
import { buildApp } from "./app.js";
import { seedDemo } from "./seed.js";
import { createTransport } from "./transport.js";
import { startDeliveryWorker } from "./worker.js";
import { startSmtpIngress } from "./smtpIngress.js";
import { startSftpServer } from "./sftpServer.js";
import { startFtpServer } from "./ftpServer.js";
import { stubRequest } from "./auth.js";
import { loadTlsMaterial } from "./tls.js";

const db = openDb();
seedDemo(db);
const tls = loadTlsMaterial();
const app = buildApp(db);
const httpsApp = buildApp(db, { https: { key: tls.key, cert: tls.cert } });
const transport = createTransport();
const stopWorker = startDeliveryWorker(db, transport);
const smtpIngress = startSmtpIngress(db, (ip) => stubRequest(ip), smtpIngressPort());
const sftpServer = startSftpServer(db, sftpPort());
const ftpServer = startFtpServer(db, ftpPort());
await smtpIngress.ready;
await sftpServer.ready;
await ftpServer.ready;

const port = listenPort();
await app.listen({ port, host: "0.0.0.0" });
await httpsApp.listen({ port: httpsPort(), host: "0.0.0.0" });
console.log(`email-gateway listening on http://127.0.0.1:${port}`);
console.log(`email-gateway HTTPS listening on https://127.0.0.1:${httpsPort()}`);
console.log(`smtp ingress listening on port ${smtpIngressPort()}`);
console.log(`sftp ingress listening on port ${sftpPort()}`);
console.log(`ftp ingress listening on port ${ftpPort()}`);
console.log(`delivery route: ${transport.route}`);

const shutdown = async () => {
  stopWorker();
  smtpIngress.close();
  sftpServer.close();
  ftpServer.close();
  await app.close();
  await httpsApp.close();
  db.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
