import { randomBytes, randomInt } from "node:crypto";

export function newId(prefix: string): string {
  return `${prefix}_${randomInt(1e9, 1e10)}${Date.now()}`;
}

export function newMessageId(): string {
  const time = Date.now().toString();
  const rand = randomInt(10000, 99999).toString();
  return `${time}${rand}`;
}

export function newAckId(): string {
  return `ack${Date.now()}${randomInt(1000, 9999)}`;
}

export function newToken(): string {
  return randomBytes(16).toString("hex");
}
