export type ParsedMime = {
  fromEmail: string;
  fromName: string;
  replyTo: string;
  subject: string;
  text: string;
  html: string;
  custRef: string;
  includeFooter: string;
  attachments: { name: string; attachmentData: string }[];
};

export function parseMimeMessage(raw: string): ParsedMime {
  const { headers, body } = splitHeaders(raw);
  const collected = { text: "", html: "", attachments: [] as { name: string; attachmentData: string }[] };
  collectParts(headers, body, collected);
  const from = headers.from ?? "";
  const fromEmail = extractAddress(from);
  return {
    fromEmail,
    fromName: from.includes("<") ? from.split("<")[0]!.replaceAll('"', "").trim() : "SMTP",
    replyTo: extractAddress(headers["reply-to"] ?? fromEmail),
    subject: decodeHeader(headers.subject ?? ""),
    text: collected.text,
    html: collected.html,
    custRef: headers["x-cust-ref"] ?? "",
    includeFooter: headers["x-include-footer"] ?? "yes",
    attachments: collected.attachments,
  };
}

function collectParts(
  headers: Record<string, string>,
  body: string,
  collected: { text: string; html: string; attachments: { name: string; attachmentData: string }[] },
): void {
  const contentType = (headers["content-type"] ?? "text/plain").toLowerCase();
  if (contentType.includes("multipart/")) {
    const boundary = /boundary="?([^";]+)"?/i.exec(headers["content-type"] ?? "")?.[1];
    if (!boundary) return;
    for (const part of splitMultipart(body, boundary)) {
      const parsed = splitHeaders(part);
      collectParts(parsed.headers, parsed.body, collected);
    }
    return;
  }

  const disposition = (headers["content-disposition"] ?? "").toLowerCase();
  const filename = filenameOf(headers);
  const decoded = decodeBytes(body, headers["content-transfer-encoding"]);
  if (filename || disposition.includes("attachment")) {
    collected.attachments.push({
      name: filename || "attachment.bin",
      attachmentData: decoded.toString("base64"),
    });
    return;
  }
  const text = decoded.toString("utf8");
  if (contentType.includes("text/html")) collected.html = text;
  else if (contentType.includes("text/plain") || !collected.text) collected.text = text;
}

function splitMultipart(body: string, boundary: string): string[] {
  return body
    .split(`--${boundary}`)
    .map((part) => part.replace(/^\r?\n/, "").replace(/\r?\n$/, ""))
    .filter((part) => part && part !== "--" && !part.startsWith("--"));
}

function splitHeaders(raw: string): { headers: Record<string, string>; body: string } {
  const split = raw.indexOf("\r\n\r\n") >= 0 ? raw.indexOf("\r\n\r\n") : raw.indexOf("\n\n");
  const headerText = split >= 0 ? raw.slice(0, split) : raw;
  const body = split >= 0 ? raw.slice(split).replace(/^\r?\n\r?\n/, "") : "";
  return { headers: parseHeaders(headerText), body };
}

function parseHeaders(raw: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const unfolded = raw.replace(/\r\n[ \t]/g, " ").replace(/\n[ \t]/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
  }
  return headers;
}

function decodeBytes(body: string, encoding?: string): Buffer {
  const value = (encoding ?? "7bit").toLowerCase();
  if (value.includes("base64")) {
    return Buffer.from(body.replace(/\s+/g, ""), "base64");
  }
  if (value.includes("quoted-printable")) {
    const unwrapped = body.replace(/=\r?\n/g, "");
    const bytes: number[] = [];
    for (let i = 0; i < unwrapped.length; i += 1) {
      if (unwrapped[i] === "=" && /[A-Fa-f0-9]{2}/.test(unwrapped.slice(i + 1, i + 3))) {
        bytes.push(Number.parseInt(unwrapped.slice(i + 1, i + 3), 16));
        i += 2;
      } else {
        bytes.push(unwrapped.charCodeAt(i) & 0xff);
      }
    }
    return Buffer.from(bytes);
  }
  return Buffer.from(body.replace(/\r\n/g, "\n").replace(/\n$/, ""), "latin1");
}

function filenameOf(headers: Record<string, string>): string {
  const source = `${headers["content-disposition"] ?? ""}; ${headers["content-type"] ?? ""}`;
  const match = /(?:filename|name)\*?=(?:UTF-8''|")?([^\";]+)"?/i.exec(source);
  return match?.[1]?.trim() ?? "";
}

function decodeHeader(value: string): string {
  return value.replace(/=\?UTF-8\?B\?([^?]+)\?=/gi, (_match, data: string) => Buffer.from(data, "base64").toString("utf8"));
}

function extractAddress(value: string): string {
  const angle = /<([^>]+)>/.exec(value);
  return (angle?.[1] ?? value).trim().replace(/^<|>$/g, "");
}
