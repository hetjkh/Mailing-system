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

const SOFT_CODES = new Set([
  421, 450, 451, 452, 455,
]);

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

  const code = outcome.responseCode;
  const reason = outcome.response || outcome.errorCode || "Relay failed";

  if (code && code >= 500) {
    return {
      status: "hard",
      eventCode: String(code),
      statusDesc: "Permanent relay failure",
      espReason: reason,
      retry: false,
    };
  }

  if ((code && (SOFT_CODES.has(code) || (code >= 400 && code < 500))) || isSoftNetworkError(outcome.errorCode)) {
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

function isSoftNetworkError(code?: string): boolean {
  if (!code) return false;
  return ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "ECONNRESET", "EAI_AGAIN", "ETLS"].includes(code);
}
