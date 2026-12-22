export type AccountType = "prepaid" | "postpaid";
export type TrafficType = "pure_trans" | "semi_trans" | "promotional";
export type ReportingMode = "webhook" | "panel" | "both";

export type Tenant = {
  id: string;
  name: string;
  username: string;
  passwordHash: string;
  apiKeyHash: string;
  active: boolean;
  apiAccess: boolean;
  mediaAssigned: boolean;
  accountType: AccountType;
  trafficType: TrafficType;
  reporting: ReportingMode;
  credits: number;
  creditsExpireAt: string | null;
  subjectMaxLength: number;
  maxRecipients: number;
  maxMessageBytes: number;
  maxAttachmentBytes: number;
  allowedAttachmentExt: string[];
  requireNumericCustRef: boolean;
  webhookUrl: string | null;
  webhookFormat: "json" | "query";
  footerText: string;
  createdAt: string;
};

export type SendMessage = {
  custRef?: unknown;
  html?: unknown;
  text?: unknown;
  subject?: unknown;
  fromEmail?: unknown;
  fromName?: unknown;
  replyTo?: unknown;
  recipient?: unknown;
  mtag?: unknown;
  template?: unknown;
  templateValues?: unknown;
  attachments?: unknown;
  trafficType?: unknown;
};

export type SendPayload = {
  version?: unknown;
  userName?: unknown;
  password?: unknown;
  key?: unknown;
  includeFooter?: unknown;
  requestType?: unknown;
  trafficType?: unknown;
  message?: SendMessage;
};

export type ApiSuccess = {
  requestStatus: "success";
  statusCode: "200";
  statusDesc: "Request accepted successfully";
  ackId: string;
  messageId: string;
  custRef: string;
};

export type ApiFailure = {
  requestStatus: "failed";
  statusCode: string;
  statusDesc: string;
  ackId: string;
  custRef: string;
};

export type ApiResponse = ApiSuccess | ApiFailure;
