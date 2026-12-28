export type DlrStatus = "sent" | "soft" | "hard" | "suppressed";

export type DlrRecord = {
  status: DlrStatus;
  eventCode: string;
  statusDesc: string;
  espReason: string;
  retry: boolean;
};

export type RelayOutcome = {
  ok: boolean;
  responseCode?: number;
  response?: string;
  errorCode?: string;
};

const HARD_SMTP = new Set([421, 450, 451, 452, 455, 500, 501, 502, 503, 504, 521, 530, 550, 551, 552, 553, 554, 555, 599]);

const ENHANCED: Record<string, { status: DlrStatus; desc: string }> = {
  "2.0.0": { status: "sent", desc: "Delivered to destination MTA" },
  "2.6.0": { status: "sent", desc: "Delivered to destination MTA" },
  "2.5.0": { status: "sent", desc: "Delivered to destination MTA" },
  "2.1.5": { status: "sent", desc: "Delivered to destination MTA" },
  "5.0.0": { status: "hard", desc: "Unknown issue" },
  "5.1.0": { status: "hard", desc: "Other address status" },
  "5.1.1": { status: "hard", desc: "Bad destination mailbox address" },
  "5.1.2": { status: "hard", desc: "Bad destination system address" },
  "5.1.3": { status: "hard", desc: "Bad destination mailbox address syntax" },
  "5.1.4": { status: "hard", desc: "Destination mailbox address ambiguous" },
  "5.1.5": { status: "hard", desc: "Destination mailbox address valid" },
  "5.1.6": { status: "hard", desc: "Mailbox has moved" },
  "5.1.7": { status: "hard", desc: "Bad sender's mailbox address syntax" },
  "5.1.8": { status: "hard", desc: "Bad sender's system address" },
  "5.1.9": { status: "hard", desc: "Message relayed to non-compliant mailer" },
  "5.1.10": { status: "hard", desc: "Recipient address has null MX" },
  "5.2.0": { status: "soft", desc: "Other or undefined mailbox status" },
  "5.2.1": { status: "soft", desc: "Mailbox disabled, not accepting messages" },
  "5.2.2": { status: "soft", desc: "Mailbox full" },
  "5.2.3": { status: "hard", desc: "Message length exceeds administrative limit" },
  "5.2.4": { status: "hard", desc: "Mailing list expansion problem" },
  "5.3.0": { status: "hard", desc: "Other or undefined mail system status" },
  "5.3.1": { status: "soft", desc: "Mail system full" },
  "5.3.2": { status: "hard", desc: "System not accepting network messages" },
  "5.3.3": { status: "hard", desc: "System not capable of selected features" },
  "5.3.4": { status: "hard", desc: "Message too big for system" },
  "5.3.5": { status: "hard", desc: "System incorrectly configured" },
  "5.3.6": { status: "hard", desc: "Requested priority was changed" },
  "5.4.0": { status: "hard", desc: "Other or undefined network or routing status" },
  "5.4.1": { status: "hard", desc: "No answer from host" },
  "5.4.2": { status: "hard", desc: "Bad connection" },
  "5.4.3": { status: "hard", desc: "Routing server failure" },
  "5.4.4": { status: "hard", desc: "Unable to route" },
  "5.4.5": { status: "soft", desc: "Network congestion" },
  "5.4.6": { status: "hard", desc: "Routing loop detected" },
  "5.4.7": { status: "hard", desc: "Delivery time expired" },
  "5.5.0": { status: "hard", desc: "Other or undefined protocol status" },
  "5.5.1": { status: "hard", desc: "Invalid command" },
  "5.5.2": { status: "hard", desc: "Syntax error" },
  "5.5.3": { status: "soft", desc: "Too many recipients" },
  "5.5.4": { status: "hard", desc: "Invalid command arguments" },
  "5.5.5": { status: "hard", desc: "Wrong protocol version" },
  "5.5.6": { status: "hard", desc: "Authentication Exchange line is too long" },
  "5.6.0": { status: "hard", desc: "Other or undefined media error" },
  "5.6.1": { status: "hard", desc: "Media not supported" },
  "5.6.2": { status: "hard", desc: "Conversion required and prohibited" },
  "5.6.3": { status: "hard", desc: "Conversion required but not supported" },
  "5.6.4": { status: "hard", desc: "Conversion with loss performed" },
  "5.6.5": { status: "hard", desc: "Conversion failed" },
  "5.6.6": { status: "hard", desc: "Message content not available" },
  "5.6.7": { status: "hard", desc: "Non-ASCII addresses not permitted for that sender/recipient" },
  "5.6.8": { status: "hard", desc: "UTF-8 string reply is required, but not permitted by the SMTP client" },
  "5.6.9": { status: "hard", desc: "UTF-8 header message cannot be transferred to one or more recipients" },
  "5.6.10": { status: "hard", desc: "UTF-8 string reply is required, but not permitted by the SMTP client" },
  "5.7.0": { status: "hard", desc: "Other or undefined security status" },
  "5.7.1": { status: "hard", desc: "Delivery not authorized, message refused" },
  "5.7.2": { status: "hard", desc: "Mailing list expansion prohibited" },
  "5.7.3": { status: "hard", desc: "Security conversion required but not possible" },
  "5.7.4": { status: "hard", desc: "Security features not supported" },
  "5.7.5": { status: "hard", desc: "Cryptographic failure" },
  "5.7.6": { status: "hard", desc: "Cryptographic algorithm not supported" },
  "5.7.7": { status: "hard", desc: "Message integrity failure" },
  "5.7.8": { status: "hard", desc: "Authentication credentials invalid" },
  "5.7.9": { status: "hard", desc: "Authentication mechanism is too weak" },
  "5.7.10": { status: "hard", desc: "Encryption Needed" },
  "5.7.11": { status: "hard", desc: "Encryption required for requested authentication mechanism" },
  "5.7.12": { status: "hard", desc: "A password transition is needed" },
  "5.7.13": { status: "hard", desc: "User Account Disabled" },
  "5.7.14": { status: "hard", desc: "Trust relationship required" },
  "5.7.15": { status: "hard", desc: "Priority Level is too low" },
  "5.7.16": { status: "hard", desc: "Message is too big for the specified priority" },
  "5.7.17": { status: "hard", desc: "Mailbox owner has changed" },
  "5.7.18": { status: "hard", desc: "Domain owner has changed" },
  "5.7.19": { status: "hard", desc: "RRVS test cannot be completed" },
  "5.7.20": { status: "hard", desc: "No passing DKIM signature found" },
  "5.7.21": { status: "hard", desc: "No acceptable DKIM signature found" },
  "5.7.22": { status: "hard", desc: "No valid author-matched DKIM signature found" },
  "5.7.23": { status: "hard", desc: "SPF validation failed" },
  "5.7.24": { status: "hard", desc: "SPF validation error" },
  "5.7.25": { status: "hard", desc: "Reverse DNS validation failed" },
  "5.7.26": { status: "hard", desc: "Multiple authentication checks failed" },
  "5.7.27": { status: "hard", desc: "Sender address has null MX" },
};

export function classifyRelay(outcome: RelayOutcome): DlrRecord {
  if (outcome.ok) {
    return {
      status: "sent",
      eventCode: "2.0.0",
      statusDesc: "Delivered to destination MTA",
      espReason: outcome.response ?? "OK",
      retry: false,
    };
  }

  const reason = outcome.response || outcome.errorCode || "Relay failed";
  if (/rate\s*limit|try again later|too many (requests|messages|connections)|throttl/i.test(reason)) {
    return {
      status: "soft",
      eventCode: extractEnhanced(reason) ?? (outcome.responseCode ? String(outcome.responseCode) : "4.7.0"),
      statusDesc: "Rate-limited by relay, retrying automatically",
      espReason: reason,
      retry: true,
    };
  }
  const enhanced = extractEnhanced(reason);
  if (enhanced && ENHANCED[enhanced]) {
    const mapped = ENHANCED[enhanced]!;
    return {
      status: mapped.status,
      eventCode: enhanced,
      statusDesc: mapped.desc,
      espReason: reason,
      retry: mapped.status === "soft",
    };
  }

  const code = outcome.responseCode;
  if (code && (HARD_SMTP.has(code) || code >= 500)) {
    return {
      status: "hard",
      eventCode: String(code),
      statusDesc: "Permanent relay failure",
      espReason: reason,
      retry: false,
    };
  }

  if ((code && code >= 400 && code < 500) || isSoftNetworkError(outcome.errorCode)) {
    return {
      status: "soft",
      eventCode: code ? String(code) : "5.4.5",
      statusDesc: "Temporary relay failure, retry in progress",
      espReason: reason,
      retry: true,
    };
  }

  return {
    status: "hard",
    eventCode: code ? String(code) : "5.0.0",
    statusDesc: "Permanent relay failure",
    espReason: reason,
    retry: false,
  };
}

export function suppressedDlr(reason: string): DlrRecord {
  const normalized = reason.toLowerCase();
  if (normalized === "unsubscribe") {
    return {
      status: "suppressed",
      eventCode: "124",
      statusDesc: "Unsubscription",
      espReason: "Recipient unsubscribed",
      retry: false,
    };
  }
  if (normalized === "blacklist") {
    return {
      status: "suppressed",
      eventCode: "125",
      statusDesc: "Blacklist",
      espReason: "Recipient is blacklisted",
      retry: false,
    };
  }
  if (normalized === "credits") {
    return {
      status: "suppressed",
      eventCode: "100",
      statusDesc: "Out-of-credits",
      espReason: "Account has no credits",
      retry: false,
    };
  }
  return {
    status: "suppressed",
    eventCode: "121",
    statusDesc: "Invalid recipient address",
    espReason: "Recipient suppressed before processing",
    retry: false,
  };
}

export function expiredRetryDlr(lastReason: string): DlrRecord {
  return {
    status: "hard",
    eventCode: "5.4.7",
    statusDesc: "Delivery time expired",
    espReason: lastReason,
    retry: false,
  };
}

function extractEnhanced(reason: string): string | null {
  const match = /\b([245]\.\d{1,3}\.\d{1,3})\b/.exec(reason);
  return match?.[1] ?? null;
}

function isSoftNetworkError(code?: string): boolean {
  if (!code) return false;
  return ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "ECONNRESET", "EAI_AGAIN", "ETLS"].includes(code);
}
