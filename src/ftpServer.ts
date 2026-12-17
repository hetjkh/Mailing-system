import { createWriteStream, mkdirSync, renameSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { basename, join } from "node:path";
import type { GatewayDb } from "./db.js";
import { getTenantByUsername } from "./db.js";
import { verifySecret } from "./crypto.js";
import { sftpInboxDir } from "./config.js";

type FtpSession = {
  user: string;
  authed: boolean;
  buffer: string;
  dataServer?: ReturnType<typeof createServer>;
};

export function startFtpServer(db: GatewayDb, port: number): { close: () => void; ready: Promise<number> } {
  if (!port && port !== 0) return { close: () => undefined, ready: Promise.resolve(0) };
  const server = createServer((socket) => handleFtp(db, socket));
  const ready = new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : port);
    });
  });
  return { close: () => server.close(), ready };
}

function handleFtp(db: GatewayDb, socket: Socket): void {
  const session: FtpSession = { user: "", authed: false, buffer: "" };
  socket.write("220 email-gateway FTP ready\r\n");
  socket.on("data", (chunk) => {
    session.buffer += chunk.toString("utf8");
    let idx = session.buffer.indexOf("\r\n");
    while (idx >= 0) {
      const line = session.buffer.slice(0, idx);
      session.buffer = session.buffer.slice(idx + 2);
      handleFtpLine(db, socket, session, line);
      idx = session.buffer.indexOf("\r\n");
    }
  });
}

function handleFtpLine(db: GatewayDb, socket: Socket, session: FtpSession, line: string): void {
  const [rawCmd, ...rest] = line.split(" ");
  const cmd = (rawCmd ?? "").toUpperCase();
  const arg = rest.join(" ").trim();
  if (cmd === "USER") {
    session.user = arg;
    session.authed = false;
    socket.write("331 Password required\r\n");
    return;
  }
  if (cmd === "PASS") {
    const tenant = getTenantByUsername(db, session.user);
    if (!tenant || !verifySecret(arg, tenant.passwordHash)) {
      socket.write("530 Login incorrect\r\n");
      return;
    }
    session.authed = true;
    socket.write("230 Login successful\r\n");
    return;
  }
  if (!session.authed) {
    socket.write("530 Please login\r\n");
    return;
  }
  if (cmd === "PWD" || cmd === "XPWD") {
    socket.write('257 "/" is current directory\r\n');
    return;
  }
  if (cmd === "TYPE" || cmd === "NOOP" || cmd === "CWD" || cmd === "XCWD") {
    socket.write("200 OK\r\n");
    return;
  }
  if (cmd === "PASV") {
    session.dataServer?.close();
    const dataServer = createServer();
    session.dataServer = dataServer;
    dataServer.listen(0, "127.0.0.1", () => {
      const address = dataServer.address();
      const port = typeof address === "object" && address ? address.port : 0;
      const p1 = Math.floor(port / 256);
      const p2 = port % 256;
      socket.write(`227 Entering Passive Mode (127,0,0,1,${p1},${p2})\r\n`);
    });
    return;
  }
  if (cmd === "STOR") {
    const dataServer = session.dataServer;
    if (!dataServer) {
      socket.write("425 Use PASV first\r\n");
      return;
    }
    socket.write("150 Opening data connection\r\n");
    dataServer.once("connection", (dataSocket) => {
      mkdirSync(join(sftpInboxDir(), ".incoming"), { recursive: true });
      const filename = `${session.user}__${basename(arg || "upload.csv")}`;
      const partial = join(sftpInboxDir(), ".incoming", `${filename}.partial`);
      const out = createWriteStream(partial);
      dataSocket.pipe(out);
      out.on("finish", () => {
        renameSync(partial, join(sftpInboxDir(), filename));
        socket.write("226 Transfer complete\r\n");
        dataServer.close();
      });
      out.on("error", () => {
        socket.write("550 Write failed\r\n");
        dataServer.close();
      });
    });
    return;
  }
  if (cmd === "QUIT") {
    socket.write("221 Bye\r\n");
    socket.end();
    return;
  }
  socket.write("502 Command not implemented\r\n");
}
