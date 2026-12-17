import type { ApiFailure } from "./types.js";

export const ERRORS = {
  201: "Access Denied due to unauthorized Username / Password / IP / Media / Service",
  202: "Invalid Source/ReplyTo/Reciepient E-mail ID/Field . As per Email standard, the Email ID should not have invalid characters.",
  203: "Not authorized to access from your IP",
  204: "Account deactivated/expired",
  205: "Email Credits Expired",
  206: "Email Media not Assigned",
  207: "Invalid Template ID/ Template values not provided properly",
  208: "No credits available in the account",
  209: "From email id not configured",
  210: "Reply-To email id not configured",
  211: "System error",
  212: "Account do not have API Access",
  213: "Subject should not be left blank OR Subject length exceeds morethan configured",
  214: "Invalid Template group ID/ please configure proper template group id",
  215: "Invalid Template Id configured for groupId/ please configure proper Template Id for associated groupId",
  216: "Request param header does not match with configured request param header.",
  217: "Missing configured parameters in the request",
  218: "Error in external parameters request received and not same as configured",
  219: "Message size exceeded",
  220: "Too many recipients",
  221: "Mandatory Parameters should not be empty",
  222: "Invalid attachment type/attachment size is greater than configured size",
  400: "MID is mandatory for this account. Please ensure MID is sent.",
  401: "Invalid MID. Please provide a valid numeric identifier.",
} as const;

export type ErrorCode = keyof typeof ERRORS;

export function fail(code: ErrorCode, custRef = ""): ApiFailure {
  return {
    requestStatus: "failed",
    statusCode: String(code),
    statusDesc: ERRORS[code],
    ackId: "",
    custRef,
  };
}

export function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function custRefOf(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const message = (payload as { message?: { custRef?: unknown } }).message;
  return asString(message?.custRef);
}
