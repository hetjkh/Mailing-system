import { closeSync, mkdirSync, openSync, renameSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import type { GatewayDb } from "./db.js";
import { getTenantByUsername } from "./db.js";
import { verifySecret } from "./crypto.js";
import { sftpInboxDir } from "./config.js";
import { loadSshHostKey } from "./tls.js";

const require = createRequire(import.meta.url);
const { Server, utils } = require("ssh2") as typeof import("ssh2");

const STATUS = utils.sftp.STATUS_CODE;

type OpenFile = { path: string; fd: number | null };

export function startSftpServer(db: GatewayDb, port: number): { close: () => void; ready: Promise<number> } {
  if (!port && port !== 0) return { close: () => undefined, ready: Promise.resolve(0) };

  const server = new Server({ hostKeys: [loadSshHostKey()] }, (client) => {
    let username = "";
    client.on("authentication", (ctx) => {
      if (ctx.method !== "password") {
        ctx.reject(["password"]);
        return;
      }
      const tenant = getTenantByUsername(db, ctx.username);
      if (!tenant || !verifySecret(ctx.password, tenant.passwordHash)) {
        ctx.reject();
        return;
      }
      username = ctx.username;
      ctx.accept();
    });
    client.on("ready", () => {
      client.on("session", (accept) => {
        const session = accept();
        session.on("sftp", (acceptSftp) => {
          const sftp = acceptSftp();
          const handles = new Map<string, OpenFile>();
          let handleSeq = 1;
          const dirAttrs = { mode: 0o40755, uid: 0, gid: 0, size: 0, atime: 0, mtime: 0 };
          const fileAttrs = { mode: 0o100644, uid: 0, gid: 0, size: 0, atime: 0, mtime: 0 };
          sftp.on("REALPATH", (reqid) => {
            sftp.name(reqid, [{ filename: "/", longname: "drwxr-xr-x 1 owner group 0 Jan 1 00:00 /", attrs: dirAttrs }]);
          });
          sftp.on("STAT", (reqid) => sftp.attrs(reqid, dirAttrs));
          sftp.on("LSTAT", (reqid) => sftp.attrs(reqid, dirAttrs));
          sftp.on("FSTAT", (reqid) => sftp.attrs(reqid, fileAttrs));
          sftp.on("SETSTAT", (reqid) => sftp.status(reqid, STATUS.OK));
          sftp.on("FSETSTAT", (reqid) => sftp.status(reqid, STATUS.OK));
          sftp.on("OPENDIR", (reqid) => {
            const handle = Buffer.from(`d${handleSeq++}`);
            handles.set(handle.toString("hex"), { path: "/", fd: null });
            sftp.handle(reqid, handle);
          });
          sftp.on("READDIR", (reqid, handle) => {
            sftp.status(reqid, STATUS.EOF);
            void handle;
          });
          sftp.on("OPEN", (reqid, filename) => {
            const handle = Buffer.from(`f${handleSeq++}`);
            mkdirSync(join(sftpInboxDir(), ".incoming"), { recursive: true });
            const name = basename(filename);
            const stored = name.startsWith(`${username}__`) ? name : `${username}__${name}`;
            const path = join(sftpInboxDir(), ".incoming", `${stored}.partial`);
            const fd = openSync(path, "w");
            handles.set(handle.toString("hex"), { path: stored, fd });
            sftp.handle(reqid, handle);
          });
          sftp.on("WRITE", (reqid, handle, offset, data) => {
            const file = handles.get(handle.toString("hex"));
            if (!file || file.fd == null) {
              sftp.status(reqid, STATUS.FAILURE);
              return;
            }
            writeSync(file.fd, data, 0, data.length, offset);
            sftp.status(reqid, STATUS.OK);
          });
          sftp.on("CLOSE", (reqid, handle) => {
            const file = handles.get(handle.toString("hex"));
            if (file?.fd != null) {
              closeSync(file.fd);
              if (file.path !== "/") {
                mkdirSync(sftpInboxDir(), { recursive: true });
                renameSync(join(sftpInboxDir(), ".incoming", `${file.path}.partial`), join(sftpInboxDir(), file.path));
              }
            }
            handles.delete(handle.toString("hex"));
            sftp.status(reqid, STATUS.OK);
          });
        });
      });
    });
    client.on("error", () => undefined);
  });

  const ready = new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : port);
    });
  });
  return {
    close: () => server.close(),
    ready,
  };
}
