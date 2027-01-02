export type TrafficType = "pure_trans" | "semi_trans" | "promotional" | "all";

export type TrafficProfileConfig = {
  id: TrafficType;
  label: string;
  shortLabel: string;
  priorityLabel: string;
  description: string;
  primaryTabs: string[];
  toolTabs: string[];
  recommendedLayouts: string[];
  forceFooter: boolean;
  showCodeSnippets: boolean;
  requireConsent: boolean;
  showAbTesting: boolean;
};

const PROFILES: Record<TrafficType, TrafficProfileConfig> = {
  pure_trans: {
    id: "pure_trans",
    label: "Pure Transactional",
    shortLabel: "OTP & Alerts",
    priorityLabel: "Priority 0 · Fastest",
    description: "Built for OTPs, password resets, and critical security alerts.",
    primaryTabs: ["dashboard", "compose", "bulk", "template", "automations", "delivery", "analytics"],
    toolTabs: ["webhooks"],
    recommendedLayouts: ["otp", "account", "update"],
    forceFooter: false,
    showCodeSnippets: true,
    requireConsent: false,
    showAbTesting: false,
  },
  semi_trans: {
    id: "semi_trans",
    label: "Semi-Transactional",
    shortLabel: "Invoices & Updates",
    priorityLabel: "Priority 1 · High",
    description: "Built for invoices, order receipts, bookings, and account updates.",
    primaryTabs: ["dashboard", "compose", "bulk", "template", "automations", "delivery", "analytics"],
    toolTabs: ["tracking", "webhooks"],
    recommendedLayouts: ["invoice", "account", "update", "welcome"],
    forceFooter: false,
    showCodeSnippets: false,
    requireConsent: false,
    showAbTesting: false,
  },
  promotional: {
    id: "promotional",
    label: "Promotional",
    shortLabel: "Marketing & Bulk",
    priorityLabel: "Priority 2 · Bulk",
    description: "Built for offers, newsletters, scheduled campaigns, and opt-in audiences.",
    primaryTabs: ["dashboard", "compose", "bulk", "template", "automations", "delivery", "campaigns", "contacts", "analytics"],
    toolTabs: ["tracking", "webhooks", "consent"],
    recommendedLayouts: ["promo", "event", "newsletter", "welcome"],
    forceFooter: true,
    showCodeSnippets: false,
    requireConsent: true,
    showAbTesting: true,
  },
  all: {
    id: "all",
    label: "All-in-One Suite",
    shortLabel: "All 3 Merged",
    priorityLabel: "OTP · Billing · Marketing",
    description: "Unified dashboard combining pure transactional, semi-transactional, and promotional tools.",
    primaryTabs: ["dashboard", "compose", "bulk", "template", "automations", "delivery", "campaigns", "contacts", "analytics"],
    toolTabs: ["tracking", "webhooks", "consent"],
    recommendedLayouts: ["otp", "invoice", "promo", "event", "newsletter", "welcome", "account", "update"],
    forceFooter: false,
    showCodeSnippets: true,
    requireConsent: false,
    showAbTesting: true,
  },
};

export function getTrafficProfile(value?: string | null): TrafficProfileConfig {
  if (value === "all") return PROFILES.all;
  if (value === "semi_trans") return PROFILES.semi_trans;
  if (value === "promotional") return PROFILES.promotional;
  return PROFILES.pure_trans;
}
