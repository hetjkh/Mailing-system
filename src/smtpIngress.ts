import { createServer, type Socket } from "node:net";
import { TLSSocket, createSecureContext, type SecureContext } from "node:tls";
import type { FastifyRequest } from "fastify";
import type { GatewayDb } from "./db.js";
import { getTenantByUsername, listFromEmails } from "./db.js";
import { verifySecret } from "./crypto.js";
import { parseMimeMessage } from "./mimeParse.js";
import { handleSendEmail } from "./sendEmail.js";
import { loadTlsMaterial } from "./tls.js";

type Session = {
  authed: boolean;
  username: string;
  tenantId: string;
  mailFrom: string;
  rcptTo: string[];
  dataMode: boolean;
  data: string;
  buffer: string;
  secure: boolean;
};

export function startSmtpIngress(
  db: GatewayDb,
  requestFactory: (ip: string) => FastifyRequest,
  port: number,
): { close: () => void; ready: Promise<number> } {
  if (!port && port !== 0) return { close: () => undefined, ready: Promise.resolve(0) };

  let tls: SecureContext | null = null;
  try {
    const material = loadTlsMaterial();
    tls = createSecureContext({ key: material.key, cert: material.cert });
  } catch {
    tls = null;
  }

  const server = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    handleSocket(db, requestFactory, socket, tls);
  });
  const ready = new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : port);
    });
  });
  return { close: () => server.close(), ready };
}

function handleSocket(
  db: GatewayDb,
  requestFactory: (ip: string) => FastifyRequest,
  socket: Socket,
  tls: SecureContext | null,
): void {
  const session: Session = {
    authed: false,
    username: "",
    tenantId: "",
    mailFrom: "",
    rcptTo: [],
    dataMode: false,
    data: "",
    buffer: "",
    secure: socket instanceof TLSSocket,
  };
  bindSocket(db, requestFactory, socket, session, tls);
}

function bindSocket(
  db: GatewayDb,
  requestFactory: (ip: string) => FastifyRequest,
  socket: Socket,
  session: Session,
  tls: SecureContext | null,
): void {
  const ip = socket.remoteAddress ?? "127.0.0.1";
  if (!session.secure) socket.write("220 email-gateway ESMTP ready\r\n");

  socket.on("data", (chunk) => {
    session.buffer += chunk.toString("latin1");
    if (session.dataMode) {
      const end = session.buffer.indexOf("\r\n.\r\n");
      if (end < 0) return;
      session.data = session.buffer.slice(0, end);
      session.buffer = session.buffer.slice(end + 5);
      session.dataMode = false;
      finishData(db, requestFactory, socket, session, ip);
      return;
    }

    let idx = session.buffer.indexOf("\r\n");
    while (idx >= 0) {
      const line = session.buffer.slice(0, idx);
      session.buffer = session.buffer.slice(idx + 2);
      const upgraded = handleLine(db, socket, session, line, tls, requestFactory);
      if (upgraded) return;
      if (session.dataMode) break;
      idx = session.buffer.indexOf("\r\n");
    }
  });
}

function handleLine(
  db: GatewayDb,
  socket: Socket,
  session: Session,
  line: string,
  tls: SecureContext | null,
  requestFactory: (ip: string) => FastifyRequest,
): boolean {
  const upper = line.toUpperCase();
  if (upper.startsWith("EHLO") || upper.startsWith("HELO")) {
    const caps = ["250-email-gateway"];
    if (tls && !session.secure) caps.push("250-STARTTLS");
    caps.push("250 AUTH LOGIN PLAIN");
    socket.write(`${caps.join("\r\n")}\r\n`);
    return false;
  }
  if (upper === "STARTTLS") {
    if (!tls || session.secure) {
      socket.write("502 Command not implemented\r\n");
      return false;
    }
    socket.write("220 Ready to start TLS\r\n");
    socket.removeAllListeners("data");
    const secure = new TLSSocket(socket, { isServer: true, secureContext: tls });
    secure.on("error", () => secure.destroy());
    session.secure = true;
    session.buffer = "";
    bindSocket(db, requestFactory, secure, session, tls);
    return true;
  }
  if (upper.startsWith("AUTH PLAIN")) {
    const token = line.slice(10).trim() || "";
    if (!token) {
      socket.write("334 \r\n");
      session.username = "__plain_wait__";
      return false;
    }
    authPlain(db, socket, session, token);
    return false;
  }
  if (session.username === "__plain_wait__") {
    session.username = "";
    authPlain(db, socket, session, line.trim());
    return false;
  }
  if (upper === "AUTH LOGIN") {
    socket.write(`334 ${Buffer.from("Username:").toString("base64")}\r\n`);
    session.username = "__login_user__";
    return false;
  }
  if (session.username === "__login_user__") {
    session.username = Buffer.from(line.trim(), "base64").toString("utf8");
    socket.write(`334 ${Buffer.from("Password:").toString("base64")}\r\n`);
    session.mailFrom = "__login_pass__";
    return false;
  }
  if (session.mailFrom === "__login_pass__") {
    const password = Buffer.from(line.trim(), "base64").toString("utf8");
    finishAuth(db, socket, session, session.username, password);
    session.mailFrom = "";
    return false;
  }
  if (upper.startsWith("MAIL FROM:")) {
    if (!session.authed) {
      socket.write("530 Authentication required\r\n");
      return false;
    }
    session.mailFrom = extractAddress(line.slice(10));
    session.rcptTo = [];
    socket.write("250 OK\r\n");
    return false;
  }
  if (upper.startsWith("RCPT TO:")) {
    if (!session.authed) {
      socket.write("530 Authentication required\r\n");
      return false;
    }
    session.rcptTo.push(extractAddress(line.slice(8)));
    socket.write("250 OK\r\n");
    return false;
  }
  if (upper === "DATA") {
    if (!session.authed || !session.mailFrom || session.rcptTo.length === 0) {
      socket.write("503 Bad sequence\r\n");
      return false;
    }
    session.dataMode = true;
    session.data = "";
    socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
    return false;
  }
  if (upper === "RSET") {
    session.mailFrom = "";
    session.rcptTo = [];
    session.data = "";
    socket.write("250 OK\r\n");
    return false;
  }
  if (upper === "QUIT") {
    socket.write("221 Bye\r\n");
    socket.end();
    return false;
  }
  if (upper === "NOOP") {
    socket.write("250 OK\r\n");
    return false;
  }
  socket.write("502 Command not implemented\r\n");
  return false;
}

function authPlain(db: GatewayDb, socket: Socket, session: Session, token: string): void {
  try {
    const decoded = Buffer.from(token, "base64").toString("utf8");
    const parts = decoded.split("\0").filter(Boolean);
    const username = parts.length === 2 ? parts[0]! : parts[1]!;
    const password = parts.length === 2 ? parts[1]! : parts[2]!;
    finishAuth(db, socket, session, username, password);
  } catch {
    socket.write("535 Authentication failed\r\n");
  }
}

function finishAuth(db: GatewayDb, socket: Socket, session: Session, username: string, password: string): void {
  const tenant = getTenantByUsername(db, username);
  if (!tenant || !verifySecret(password, tenant.passwordHash)) {
    socket.write("535 Authentication failed\r\n");
    return;
  }
  session.authed = true;
  session.username = username;
  session.tenantId = tenant.id;
  socket.write("235 Authentication successful\r\n");
}

function finishData(
  db: GatewayDb,
  requestFactory: (ip: string) => FastifyRequest,
  socket: Socket,
  session: Session,
  ip: string,
): void {
  const parsed = parseMimeMessage(session.data);
  const fromEmail = parsed.fromEmail || session.mailFrom || listFromEmails(db, session.tenantId)[0] || "";
  const result = handleSendEmail(
    db,
    requestFactory(ip),
    {
      version: "1.0",
      includeFooter: parsed.includeFooter || "yes",
      requestType: session.rcptTo.length > 1 ? "Multiple" : "Single",
      message: {
        custRef: parsed.custRef || `smtp${Date.now()}`,
        fromEmail,
        fromName: parsed.fromName || "SMTP",
        replyTo: parsed.replyTo || fromEmail,
        recipient: session.rcptTo.join(","),
        subject: parsed.subject || "SMTP message",
        text: parsed.text,
        html: parsed.html,
        attachments: parsed.attachments.length ? parsed.attachments : undefined,
      },
    },
    { tenantId: session.tenantId, ip, ingress: "smtp" },
  );

  if (result.requestStatus === "success") {
    socket.write(`250 accepted MID=${result.messageId}\r\n`);
  } else {
    socket.write(`550 ${result.statusCode} ${result.statusDesc}\r\n`);
  }
  session.mailFrom = "";
  session.rcptTo = [];
  session.data = "";
}

function extractAddress(value: string): string {
  const angle = /<([^>]+)>/.exec(value);
  return (angle?.[1] ?? value).trim().replace(/^<|>$/g, "");
}
