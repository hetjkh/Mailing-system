import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type TlsMaterial = {
  key: Buffer;
  cert: Buffer;
  keyPath: string;
  certPath: string;
};

export function tlsDir(): string {
  return resolve(process.env.TLS_DIR ?? "data/tls");
}

export function loadTlsMaterial(): TlsMaterial {
  const dir = tlsDir();
  mkdirSync(dir, { recursive: true });
  const keyPath = process.env.TLS_KEY_PATH?.trim() || join(dir, "key.pem");
  const certPath = process.env.TLS_CERT_PATH?.trim() || join(dir, "cert.pem");
  if (!existsSync(keyPath) || !existsSync(certPath)) {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-days",
        "825",
        "-nodes",
        "-subj",
        "/CN=localhost",
      ],
      { stdio: "ignore" },
    );
  }
  return {
    key: readFileSync(keyPath),
    cert: readFileSync(certPath),
    keyPath,
    certPath,
  };
}

export function loadSshHostKey(): Buffer {
  const dir = tlsDir();
  mkdirSync(dir, { recursive: true });
  const keyPath = join(dir, "ssh_host_rsa");
  if (!existsSync(keyPath)) {
    execFileSync("ssh-keygen", ["-t", "rsa", "-b", "2048", "-f", keyPath, "-N", "", "-q"], { stdio: "ignore" });
  }
  return readFileSync(keyPath);
}
