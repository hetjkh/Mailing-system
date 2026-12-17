import { createServer, type Socket } from "node:net";
import type { FastifyRequest } from "fastify";
import type { GatewayDb } from "./db.js";
import { getTenantByUsername, listFromEmails } from "./db.js";
import { verifySecret } from "./crypto.js";
import { handleSendEmail } from "./sendEmail.js";

type Session = {
  authed: boolean;
  username: string;
  tenantId: string;
  mailFrom: string;
  rcptTo: string[];
  dataMode: boolean;
  data: string;
  buffer: string;
};

export function startSmtpIngress(
  db: GatewayDb,
  requestFactory: (ip: string) => FastifyRequest,
  port: number,
): { close: () => void; ready: Promise<number> } {
  if (!port && port !== 0) return { close: () => undefined, ready: Promise.resolve(0) };

  const server = createServer((socket) => handleSocket(db, requestFactory, socket));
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
  };
  const ip = socket.remoteAddress ?? "127.0.0.1";
  socket.write("220 email-gateway ESMTP ready\r\n");

  socket.on("data", (chunk) => {
    session.buffer += chunk.toString("utf8");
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
      handleLine(db, socket, session, line);
      if (session.dataMode) break;
      idx = session.buffer.indexOf("\r\n");
    }
  });
}

function handleLine(db: GatewayDb, socket: Socket, session: Session, line: string): void {
  const upper = line.toUpperCase();
  if (upper.startsWith("EHLO") || upper.startsWith("HELO")) {
    socket.write("250-email-gateway\r\n250 AUTH LOGIN PLAIN\r\n");
    return;
  }
  if (upper.startsWith("AUTH PLAIN")) {
    const token = line.slice(10).trim() || "";
    if (!token) {
      socket.write("334 \r\n");
      session.username = "__plain_wait__";
      return;
    }
    authPlain(db, socket, session, token);
    return;
  }
  if (session.username === "__plain_wait__") {
    session.username = "";
    authPlain(db, socket, session, line.trim());
    return;
  }
  if (upper === "AUTH LOGIN") {
    socket.write(`334 ${Buffer.from("Username:").toString("base64")}\r\n`);
    session.username = "__login_user__";
    return;
  }
  if (session.username === "__login_user__") {
    session.username = Buffer.from(line.trim(), "base64").toString("utf8");
    socket.write(`334 ${Buffer.from("Password:").toString("base64")}\r\n`);
    session.mailFrom = "__login_pass__";
    return;
  }
  if (session.mailFrom === "__login_pass__") {
    const password = Buffer.from(line.trim(), "base64").toString("utf8");
    finishAuth(db, socket, session, session.username, password);
    session.mailFrom = "";
    return;
  }
  if (upper.startsWith("MAIL FROM:")) {
    if (!session.authed) {
      socket.write("530 Authentication required\r\n");
      return;
    }
    session.mailFrom = extractAddress(line.slice(10));
    session.rcptTo = [];
    socket.write("250 OK\r\n");
    return;
  }
  if (upper.startsWith("RCPT TO:")) {
    if (!session.authed) {
      socket.write("530 Authentication required\r\n");
      return;
    }
    session.rcptTo.push(extractAddress(line.slice(8)));
    socket.write("250 OK\r\n");
    return;
  }
  if (upper === "DATA") {
    if (!session.authed || !session.mailFrom || session.rcptTo.length === 0) {
      socket.write("503 Bad sequence\r\n");
      return;
    }
    session.dataMode = true;
    session.data = "";
    socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
    return;
  }
  if (upper === "RSET") {
    session.mailFrom = "";
    session.rcptTo = [];
    session.data = "";
    socket.write("250 OK\r\n");
    return;
  }
  if (upper === "QUIT") {
    socket.write("221 Bye\r\n");
    socket.end();
    return;
  }
  if (upper === "NOOP") {
    socket.write("250 OK\r\n");
    return;
  }
  socket.write("502 Command not implemented\r\n");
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
  const parsed = parseSimpleMime(session.data);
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

function parseSimpleMime(raw: string): {
  fromEmail: string;
  fromName: string;
  replyTo: string;
  subject: string;
  text: string;
  html: string;
  custRef: string;
  includeFooter: string;
} {
  const split = raw.indexOf("\r\n\r\n");
  const headerText = split >= 0 ? raw.slice(0, split) : raw;
  const body = split >= 0 ? raw.slice(split + 4) : "";
  const headers = parseHeaders(headerText);
  const from = headers.from ?? "";
  const fromEmail = extractAddress(from);
  const fromName = from.includes("<") ? from.split("<")[0]!.replaceAll('"', "").trim() : "SMTP";
  const contentType = (headers["content-type"] ?? "text/plain").toLowerCase();
  let text = "";
  let html = "";
  if (contentType.includes("multipart/")) {
    const boundary = /boundary="?([^";]+)"?/i.exec(headers["content-type"] ?? "")?.[1];
    if (boundary) {
      for (const part of body.split(`--${boundary}`)) {
        const lower = part.toLowerCase();
        const partSplit = part.indexOf("\r\n\r\n");
        const partBody = partSplit >= 0 ? part.slice(partSplit + 4).trim() : "";
        if (lower.includes("text/html")) html = partBody;
        else if (lower.includes("text/plain")) text = partBody;
      }
    }
  } else if (contentType.includes("text/html")) {
    html = body;
  } else {
    text = body;
  }
  return {
    fromEmail,
    fromName,
    replyTo: extractAddress(headers["reply-to"] ?? fromEmail),
    subject: headers.subject ?? "",
    text,
    html,
    custRef: headers["x-cust-ref"] ?? "",
    includeFooter: headers["x-include-footer"] ?? "yes",
  };
}

function parseHeaders(raw: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const unfolded = raw.replace(/\r\n[ \t]/g, " ");
  for (const line of unfolded.split("\r\n")) {
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
  }
  return headers;
}

function extractAddress(value: string): string {
  const angle = /<([^>]+)>/.exec(value);
  return (angle?.[1] ?? value).trim().replace(/^<|>$/g, "");
}
