"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlignCenter,
  AlignLeft,
  Check,
  Copy,
  Eye,
  ImagePlus,
  LayoutTemplate,
  MousePointerClick,
  Palette,
  Pencil,
  Plus,
  Save,
  Send,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { gateway } from "@/lib/api";
import { columnsAsVariables, defaultVariables, listColumns } from "@/lib/personalization";
import type { RecipientRow } from "@/lib/recipient-list";

type VariableField = "subject" | "heading" | "greeting" | "body" | "footer" | "badgeText" | "buttonLabel";

const VARIABLE_FIELD_LABELS: Record<VariableField, string> = {
  subject: "Email subject",
  heading: "Heading",
  greeting: "Greeting",
  body: "Message",
  footer: "Footer note",
  badgeText: "Badge text",
  buttonLabel: "Button text",
};

export type SavedTemplate = {
  templateId: string;
  groupId: string | null;
  html: string;
  text: string;
};

export type LayoutId = "welcome" | "otp" | "promo" | "invoice" | "account" | "event" | "update" | "newsletter";

export type MailDesign = {
  name: string;
  layout: LayoutId;
  subject: string;
  brand: string;
  logoUrl: string;
  logoImage: string;
  mainImage: string;
  mainImageWidth: number;
  extraImage: string;
  extraImageWidth: number;
  heading: string;
  highlight: string;
  highlightUrl: string;
  greeting: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
  showButton: boolean;
  showBadge: boolean;
  badgeText: string;
  showIllustration: boolean;
  footer: string;
  accent: string;
  background: string;
  card: string;
  textColor: string;
  align: "left" | "center";
  includeFooter: "yes" | "no";
  fontFamily: string;
  headingSize: number;
};

const META = "<!--mail-design:";

export const LAYOUTS: { id: LayoutId; label: string; hint: string }[] = [
  { id: "welcome", label: "Welcome & Onboarding", hint: "Hero graphic, greeting, and CTA" },
  { id: "otp", label: "OTP / Verification", hint: "High-contrast 6-digit code box" },
  { id: "promo", label: "Promotional Offer", hint: "Spotlight banner, offer, and CTA" },
  { id: "invoice", label: "Receipt & Order", hint: "Order summary, total, and button" },
  { id: "account", label: "Account Security", hint: "User badge and security notice" },
  { id: "event", label: "Event / Webinar", hint: "Date badge, invite, and RSVP" },
  { id: "update", label: "Service Update", hint: "Clean editorial notice with links" },
  { id: "newsletter", label: "Newsletter", hint: "Accent header, story, and button" },
];

const FONTS = [
  { label: "Arial", value: "Arial,Helvetica,sans-serif" },
  { label: "Verdana", value: "Verdana,Geneva,sans-serif" },
  { label: "Trebuchet", value: "'Trebuchet MS',Helvetica,sans-serif" },
  { label: "Georgia", value: "Georgia,'Times New Roman',serif" },
  { label: "Times", value: "'Times New Roman',Times,serif" },
];

export function presetDesign(layout: LayoutId): MailDesign {
  const base: MailDesign = {
    name: "",
    layout,
    subject: "",
    brand: "Unicorn",
    logoUrl: "",
    logoImage: "",
    mainImage: "",
    mainImageWidth: 320,
    extraImage: "",
    extraImageWidth: 420,
    heading: "",
    highlight: "",
    highlightUrl: "https://theunicorn.global",
    greeting: "",
    body: "",
    buttonLabel: "Learn more",
    buttonUrl: "https://theunicorn.global",
    showButton: false,
    showBadge: false,
    badgeText: "{{email}}",
    showIllustration: false,
    footer: "",
    accent: "#111827",
    background: "#f4f4f5",
    card: "#ffffff",
    textColor: "#18181b",
    align: "left",
    includeFooter: "no",
    fontFamily: "Arial,Helvetica,sans-serif",
    headingSize: 26,
  };

  if (layout === "welcome") {
    return {
      ...base,
      name: "Welcome email",
      subject: "Welcome to {{brand}} — your workspace is ready",
      brand: "Unicorn",
      heading: "Welcome aboard, {{name}}",
      highlight: "Workspace Activated",
      highlightUrl: "https://emg.theunicorn.global",
      greeting: "Your high-throughput email infrastructure is ready.",
      body: "**1. Authenticate your domain** — Add SPF & DKIM records for maximum inbox placement.\n**2. Connect via API or SMTP** — Use your tenant credentials for instant delivery.\n**3. Monitor live telemetry** — Track opens, bounces, and webhooks in real time.",
      showButton: true,
      buttonLabel: "Open Client Portal",
      buttonUrl: "https://emg.theunicorn.global/client",
      footer: "Unicorn Email Gateway · Need help? Reply to this email anytime.",
      accent: "#111827",
      background: "#f4f4f5",
      align: "left",
      headingSize: 26,
    };
  }
  if (layout === "otp") {
    return {
      ...base,
      name: "OTP verification",
      subject: "Your verification code is {{code}}",
      brand: "Unicorn Security",
      heading: "Confirm your sign-in",
      highlight: "{{code}}",
      highlightUrl: "",
      greeting: "Hello {{name}},",
      body: "Enter the 6-digit verification code above to finish signing in. This code expires in **10 minutes**.\n\nIf you did not request this code, you can safely ignore this message.",
      showBadge: true,
      badgeText: "{{email}}",
      footer: "For your protection, never share this verification code with anyone.",
      accent: "#0f766e",
      background: "#f4f4f5",
      align: "center",
      headingSize: 24,
    };
  }
  if (layout === "promo") {
    return {
      ...base,
      name: "Promotional offer",
      subject: "Unlock 25% off your annual plan — limited time",
      brand: "Unicorn",
      heading: "Scale your delivery for 25% less",
      highlight: "CODE: UNICORN25",
      highlightUrl: "https://emg.theunicorn.global",
      greeting: "Hi {{name}},",
      body: "Upgrade to an annual plan this week to unlock **dedicated IP pools**, priority transactional queues, and unlimited team templates.\n\nOffer valid through Friday at midnight UTC.",
      showButton: true,
      buttonLabel: "Claim 25% Off",
      buttonUrl: "https://emg.theunicorn.global",
      footer: "You received this offer as a Unicorn workspace member · Unsubscribe anytime.",
      accent: "#4f46e5",
      background: "#f4f4f5",
      align: "center",
      headingSize: 28,
    };
  }
  if (layout === "invoice") {
    return {
      ...base,
      name: "Order receipt",
      subject: "Payment receipt for Order #{{orderId}}",
      brand: "Unicorn Billing",
      heading: "Payment received",
      highlight: "{{amount}}",
      highlightUrl: "https://emg.theunicorn.global",
      greeting: "Thank you for your payment, {{name}}.",
      body: "**Order ID:** #{{orderId}}\n**Payment Status:** Paid in full\n**Billing Account:** {{email}}\n\nA PDF copy of your tax invoice is available in your billing portal.",
      showBadge: true,
      badgeText: "{{email}}",
      showButton: true,
      buttonLabel: "Download Invoice",
      buttonUrl: "https://emg.theunicorn.global",
      footer: "Unicorn Billing Desk · Questions? Contact billing@theunicorn.global.",
      accent: "#111827",
      background: "#f4f4f5",
      align: "left",
      headingSize: 24,
    };
  }
  if (layout === "event") {
    return {
      ...base,
      name: "Event invite",
      subject: "You're invited: High-Volume Delivery Architecture Live",
      brand: "Unicorn Events",
      heading: "High-Volume Delivery Live",
      highlight: "Thursday · 2:00 PM UTC",
      highlightUrl: "https://emg.theunicorn.global",
      greeting: "Hi {{name}},",
      body: "Join our systems engineering team for a 30-minute walkthrough covering **sub-second OTP routing**, real-time delivery webhooks, and deliverability best practices.\n\nSeats are limited — reserve your spot below.",
      showButton: true,
      buttonLabel: "Reserve My Seat",
      buttonUrl: "https://emg.theunicorn.global",
      footer: "Can't attend live? Register anyway and we'll send the recording.",
      accent: "#be185d",
      background: "#f4f4f5",
      align: "center",
      headingSize: 26,
    };
  }
  if (layout === "account") {
    return {
      ...base,
      name: "Account notice",
      subject: "Security alert: new sign-in to your account",
      brand: "Unicorn Security",
      heading: "New sign-in detected",
      highlight: "Security Notice",
      highlightUrl: "https://emg.theunicorn.global",
      greeting: "Hello {{name}},",
      body: "A new sign-in or API key access was recorded on your account. If this was you, no further action is needed.\n\nIf you don't recognize this activity, review your active sessions and rotate your credentials immediately.",
      showBadge: true,
      badgeText: "{{email}}",
      showButton: true,
      buttonLabel: "Review Activity",
      buttonUrl: "https://emg.theunicorn.global",
      footer: "Automated security alert from Unicorn Email Gateway.",
      accent: "#b91c1c",
      background: "#f4f4f5",
      align: "left",
      headingSize: 24,
    };
  }
  if (layout === "update") {
    return {
      ...base,
      name: "Service update",
      subject: "Important update to our Terms of Service & Privacy Policy",
      brand: "Unicorn Trust",
      heading: "Updated Terms & Privacy Policy",
      greeting: "Hello {{name}},",
      body:
        "We've updated our [Terms of Service](https://theunicorn.global/terms), [Acceptable Use Policy](https://theunicorn.global/aup), and [Privacy Policy](https://theunicorn.global/privacy) to make our data-handling commitments clearer.\n\nNo action is required on your part — these updates take effect automatically next month.",
      footer: "Mandatory service notice for active Unicorn account holders.",
      accent: "#0369a1",
      background: "#f4f4f5",
      align: "left",
      headingSize: 24,
    };
  }
  return {
    ...base,
    name: "Newsletter",
    subject: "Monthly Digest: What's new at Unicorn",
    brand: "Unicorn Dispatch",
    heading: "What's new this month",
    highlight: "Monthly Release Notes",
    highlightUrl: "https://emg.theunicorn.global",
    greeting: "Hi {{name}},",
    body: "Here is a quick roundup of our newest delivery optimizations, template designer upgrades, and webhook improvements.\n\nExplore the full release notes or view [our API changelog](https://emg.theunicorn.global) for every detail.",
    showButton: true,
    buttonLabel: "Read Full Issue",
    buttonUrl: "https://emg.theunicorn.global",
    footer: "Unicorn Monthly Dispatch · Manage email preferences anytime.",
    accent: "#111827",
    background: "#f4f4f5",
    align: "left",
    headingSize: 25,
  };
}

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeUrl(value: string) {
  const trimmed = value.trim();
  if (/^(https?:|mailto:)/i.test(trimmed)) return escapeHtml(trimmed);
  return "#";
}

export function isValidLink(value: string) {
  return !value.trim() || /^(https?:\/\/|mailto:)/i.test(value.trim());
}

function safeColor(value: string, fallback: string) {
  return /^#[0-9a-f]{3,8}$/i.test(value.trim()) ? value.trim() : fallback;
}

function inline(value: string, accent: string) {
  const escaped = escapeHtml(value);
  return escaped
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
      const decoded = url.replaceAll("&amp;", "&");
      return `<a href="${safeUrl(decoded)}" style="color:${accent};text-decoration:underline;font-weight:600;">${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function editAttr(field: string, editable: boolean) {
  return editable ? ` data-edit="${field}"` : "";
}

function paragraphs(value: string, accent: string, color: string, align: string, font: string, editable: boolean) {
  const parts = value
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) {
    return editable
      ? `<p${editAttr("body", true)} style="margin:0 0 18px;font-family:${font};font-size:15px;line-height:1.68;color:#9aa0a6;text-align:${align};">Click to write your message</p>`
      : "";
  }
  return `<div${editAttr("body", editable)}>${parts
    .map(
      (part) =>
        `<p style="margin:0 0 18px;font-family:${font};font-size:15px;line-height:1.68;color:${color};text-align:${align};">${inline(part, accent).replaceAll("\n", "<br>")}</p>`,
    )
    .join("")}</div>`;
}

function imageTag(cid: string, dataUrl: string, width: number, preview: boolean, field: string, editable: boolean, margin = "0 auto 24px") {
  const src = preview ? dataUrl : `cid:${cid}`;
  return `<img src="${src}" alt="" width="${width}"${editable ? ` data-image="${field}"` : ""} style="display:block;margin:${margin};max-width:100%;height:auto;border:0;border-radius:8px;${editable ? "cursor:pointer;" : ""}">`;
}

function illustration(design: MailDesign, _accent: string, preview: boolean, editable: boolean) {
  if (design.mainImage) {
    return imageTag("design-main", design.mainImage, design.mainImageWidth || 320, preview, "mainImage", editable, "12px auto 22px");
  }
  if (!design.showIllustration) {
    return editable
      ? `<div data-image="mainImage" style="margin:12px auto 20px;padding:14px;border:1px dashed #d4d4d8;border-radius:10px;text-align:center;font-family:Arial,sans-serif;font-size:12px;color:#71717a;cursor:pointer;">+ Click to add an optional hero image</div>`
      : "";
  }
  return "";
}

function unicornHeader(design: MailDesign, accent: string, font: string, preview: boolean, editable: boolean) {
  const logoSrc = design.logoImage
    ? preview
      ? design.logoImage
      : "cid:design-logo"
    : design.logoUrl.trim() && /^https?:\/\//i.test(design.logoUrl.trim())
      ? safeUrl(design.logoUrl)
      : "https://emg.theunicorn.global/unicorn-logo.webp";

  const heroBg =
    design.layout === "welcome"
      ? "background:#09090b;background-image:linear-gradient(135deg,#09090b 0%,#1e1b4b 100%);"
      : design.layout === "promo"
        ? "background:#1e1b4b;background-image:linear-gradient(135deg,#1e1b4b 0%,#4f46e5 58%,#7c3aed 100%);"
        : design.layout === "event"
          ? "background:#0f172a;background-image:linear-gradient(135deg,#0f172a 0%,#881337 100%);"
          : design.layout === "newsletter"
            ? "background:#09090b;background-image:linear-gradient(135deg,#09090b 0%,#27272a 100%);"
            : `background:#09090b;border-bottom:3px solid ${accent};`;

  const tagText =
    design.layout === "welcome"
      ? "ONBOARDING"
      : design.layout === "otp"
        ? "VERIFICATION"
        : design.layout === "promo"
          ? "LIMITED OFFER"
          : design.layout === "invoice"
            ? "RECEIPT"
            : design.layout === "event"
              ? "LIVE EVENT"
              : design.layout === "account"
                ? "SECURITY ALERT"
                : design.layout === "update"
                  ? "SERVICE NOTICE"
                  : "DISPATCH";

  const isRichHero = design.layout === "welcome" || design.layout === "promo" || design.layout === "event";
  const heroHeading =
    isRichHero && (design.heading.trim() || editable)
      ? `<h1${editAttr("heading", editable)} style="margin:22px 0 0;font-family:${font};font-size:${Math.min(34, Math.max(22, Number(design.headingSize) || 26))}px;line-height:1.22;letter-spacing:-0.025em;font-weight:700;color:#ffffff;text-align:${design.align === "left" ? "left" : "center"};">${design.heading.trim() ? inline(design.heading, "#c7d2fe") : "Click to add a heading"}</h1>`
      : "";
  const heroSubPill =
    isRichHero && design.highlight.trim()
      ? `<div style="margin:14px 0 0;text-align:${design.align === "left" ? "left" : "center"};"><span${editAttr("highlight", editable)} style="display:inline-block;padding:6px 14px;border-radius:999px;background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.22);font-family:${font};font-size:12px;font-weight:700;letter-spacing:0.05em;color:#ffffff;">${escapeHtml(design.highlight)}</span></div>`
      : "";

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${heroBg}">
    <tr>
      <td style="padding:${isRichHero ? "26px 36px 32px" : "20px 36px"};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td align="left" style="vertical-align:middle;">
              <img src="${logoSrc}" alt="${escapeHtml(design.brand)}" height="24"${editable ? ' data-image="logoImage"' : ""} style="display:block;height:24px;width:auto;border:0;${editable ? "cursor:pointer;" : ""}">
            </td>
            <td align="right" style="vertical-align:middle;">
              <span${editAttr("brand", editable)} style="display:inline-block;padding:5px 11px;border-radius:999px;background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.14);font-family:${font};font-size:10px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#f4f4f5;">${escapeHtml(tagText)}</span>
            </td>
          </tr>
        </table>
        ${heroHeading}
        ${heroSubPill}
      </td>
    </tr>
  </table>`;
}

export function renderDesign(design: MailDesign, options: { preview?: boolean; editable?: boolean } = {}): { html: string; text: string } {
  const preview = Boolean(options.preview);
  const editable = Boolean(options.editable);
  const accent = safeColor(design.accent, "#111827");
  const background = safeColor(design.background, "#f4f4f5");
  const card = safeColor(design.card, "#ffffff");
  const color = safeColor(design.textColor, "#18181b");
  const align = design.align === "left" ? "left" : "center";
  const baseFont = FONTS.some((item) => item.value === design.fontFamily) ? design.fontFamily : "Arial,Helvetica,sans-serif";
  const font = baseFont === "Arial,Helvetica,sans-serif" ? "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif" : baseFont;
  const headingSize = Math.min(44, Math.max(18, Number(design.headingSize) || 26));
  const isRichHero = design.layout === "welcome" || design.layout === "promo" || design.layout === "event";

  const heading =
    !isRichHero && (design.heading.trim() || editable)
      ? `<h1${editAttr("heading", editable)} style="margin:0 0 14px;font-family:${font};font-size:${headingSize}px;line-height:1.25;letter-spacing:-0.025em;font-weight:700;color:${design.heading.trim() ? color : "#a1a1aa"};text-align:${align};">${design.heading.trim() ? inline(design.heading, accent) : "Click to add a heading"}</h1>`
      : "";

  const highlight =
    !isRichHero && design.highlight.trim()
      ? design.layout === "otp"
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 24px;"><tr><td align="${align}"><div style="display:inline-block;border-radius:14px;background:#f4f4f5;border:1.5px solid #e4e4e7;padding:20px 38px;font-family:'SFMono-Regular',Consolas,'Courier New',monospace;font-size:34px;font-weight:800;letter-spacing:0.28em;color:#09090b;text-align:center;"${editAttr("highlight", editable)}>${escapeHtml(design.highlight)}</div></td></tr></table>`
        : design.layout === "invoice"
          ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:14px;background:#fafafa;border:1px solid #e4e4e7;padding:18px 22px;font-family:${font};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="left"><div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#71717a;margin-bottom:6px;">Amount Paid</div><div${editAttr("highlight", editable)} style="font-size:32px;font-weight:800;letter-spacing:-0.03em;color:#09090b;line-height:1.1;">${escapeHtml(design.highlight)}</div></td><td align="right" style="vertical-align:top;"><span style="display:inline-block;padding:5px 11px;border-radius:999px;background:#dcfce7;color:#166534;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Paid</span></td></tr></table></td></tr></table>`
          : `<div style="margin:0 0 14px;text-align:${align};"><span${editAttr("highlight", editable)} style="display:inline-block;border-radius:999px;background:${accent};padding:6px 14px;font-family:${font};font-size:11.5px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#ffffff;">${escapeHtml(design.highlight)}</span></div>`
      : "";

  const greeting = design.greeting.trim()
    ? `<p${editAttr("greeting", editable)} style="margin:0 0 14px;font-family:${font};font-size:15.5px;line-height:1.5;font-weight:600;color:${color};text-align:${align};">${inline(design.greeting, accent)}</p>`
    : "";

  const badge = design.showBadge
    ? `<div style="margin:0 0 20px;text-align:${align};"><span style="display:inline-block;background:#f4f4f5;border:1px solid #e4e4e7;border-radius:999px;padding:6px 14px;font-family:${font};font-size:12.5px;font-weight:500;color:#3f3f46;"><span style="display:inline-block;width:16px;height:16px;border-radius:8px;background:#09090b;color:#ffffff;text-align:center;line-height:16px;font-size:10px;font-weight:700;margin-right:8px;vertical-align:middle;">${escapeHtml((design.badgeText.replace(/\{\{.*?\}\}/g, "") || "u").trim().slice(0, 1).toUpperCase() || "U")}</span><span${editAttr("badgeText", editable)}>${escapeHtml(design.badgeText)}</span></span></div>`
    : "";

  const buttonBg = design.layout === "promo" ? "#4f46e5" : design.layout === "event" ? "#be185d" : design.layout === "account" ? "#b91c1c" : "#09090b";
  const button =
    design.showButton && design.buttonLabel.trim()
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 8px;"><tr><td align="${align}"><a href="${safeUrl(design.buttonUrl)}"${editAttr("buttonLabel", editable)} style="display:inline-block;border-radius:10px;background:${buttonBg};padding:14px 28px;font-family:${font};font-size:14.5px;font-weight:700;letter-spacing:-0.01em;color:#ffffff;text-decoration:none;">${escapeHtml(design.buttonLabel)}</a></td></tr></table>`
      : "";

  const extra = design.extraImage
    ? imageTag("design-extra", design.extraImage, design.extraImageWidth || 420, preview, "extraImage", editable, "20px auto 0")
    : editable
      ? `<div data-image="extraImage" style="margin:20px auto 0;padding:14px;border:1px dashed #d4d4d8;border-radius:10px;text-align:center;font-family:${font};font-size:12px;color:#71717a;cursor:pointer;">+ Click to add an image below the message</div>`
      : "";

  const footer =
    design.footer.trim() || editable
      ? `<div style="border-top:1px solid #e4e4e7;margin:28px 0 18px;"></div><p${editAttr("footer", editable)} style="margin:0;font-family:${font};font-size:12px;line-height:1.6;color:${design.footer.trim() ? "#71717a" : "#a1a1aa"};text-align:${align};">${design.footer.trim() ? inline(design.footer, accent) : "Click to add a footer note"}</p>`
      : "";

  const headerBlock = unicornHeader(design, accent, font, preview, editable);
  const heroIllustration = illustration(design, accent, preview, editable);

  const editStyle = editable
    ? `<style>
[data-edit]{outline:1px dashed transparent;outline-offset:4px;border-radius:4px;cursor:text;transition:outline-color .15s}
[data-edit]:hover{outline-color:#9aa0a6}
[data-edit]:focus{outline:2px solid ${accent};background:rgba(0,0,0,.02)}
[data-image]:hover{outline:2px dashed ${accent};outline-offset:4px}
a[data-edit]{cursor:text}
</style>`
    : "";

  const content = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(design.subject)}</title>${editStyle}</head>
<body style="margin:0;padding:0;background:${background};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${background};"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${card};border-radius:16px;border:1px solid #e4e4e7;box-shadow:0 16px 40px -18px rgba(9,9,11,0.18);overflow:hidden;">
<tr><td>${headerBlock}</td></tr>
<tr><td style="padding:32px 36px 34px;">
${heroIllustration}
${design.layout === "welcome" || design.layout === "promo" || design.layout === "event" || design.layout === "account" || design.layout === "newsletter" ? `${highlight}${heading}` : `${heading}${highlight}`}
${badge}
${greeting}
${paragraphs(design.body, accent, color, design.layout === "update" ? "left" : align, font, editable)}
${button}
${extra}
${footer}
</td></tr></table>
</td></tr></table>
</body></html>`;

  const stored = { ...design };
  const html = preview ? content : `${META}${encodeURIComponent(JSON.stringify(stored))}-->\n${content}`;
  const plain = [
    design.layout === "welcome" ? "" : design.brand,
    design.heading,
    design.highlight,
    design.showBadge ? design.badgeText : "",
    design.greeting,
    design.body.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1 ($2)").replaceAll("**", ""),
    design.showButton && design.buttonLabel ? `${design.buttonLabel}: ${design.buttonUrl}` : "",
    design.footer,
  ]
    .filter((part) => part && part.trim())
    .join("\n\n");
  return { html, text: plain };
}

export function readDesign(template: SavedTemplate): MailDesign | null {
  const start = template.html.indexOf(META);
  if (start < 0) return null;
  const end = template.html.indexOf("-->", start);
  if (end < 0) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(template.html.slice(start + META.length, end))) as Partial<MailDesign>;
    return { ...presetDesign(parsed.layout ?? "newsletter"), ...parsed };
  } catch {
    return null;
  }
}

export function templateSubject(template: SavedTemplate) {
  return readDesign(template)?.subject || template.templateId;
}

export function templateLabel(template: SavedTemplate) {
  return readDesign(template)?.name || template.templateId;
}

export function previewHtml(html: string, text = "") {
  if (!html) return `<pre style="font-family:Arial;padding:16px;white-space:pre-wrap">${escapeHtml(text)}</pre>`;
  const design = readDesign({ templateId: "", groupId: null, html, text });
  if (!design) return html;
  return renderDesign(design, { preview: true }).html;
}

function templateKey(name: string, existing: string[]) {
  const base =
    name
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 44) || `design_${Date.now()}`;
  let key = base;
  let n = 2;
  while (existing.includes(key)) {
    key = `${base}_${n}`;
    n += 1;
  }
  return key;
}

function nodeToMarkup(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof HTMLElement)) return "";
  const inner = Array.from(node.childNodes).map(nodeToMarkup).join("");
  const tag = node.tagName.toLowerCase();
  if (tag === "br") return "\n";
  if (tag === "a") {
    const href = node.getAttribute("href") ?? "";
    return href && href !== "#" ? `[${inner}](${href})` : inner;
  }
  if (tag === "strong" || tag === "b") return `**${inner}**`;
  if (tag === "p" || tag === "div") return `${inner}\n\n`;
  return inner;
}

function editableText(element: HTMLElement, field: string) {
  if (field === "body" || field === "heading" || field === "greeting" || field === "footer") {
    return Array.from(element.childNodes)
      .map(nodeToMarkup)
      .join("")
      .replace(/\u00a0/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  return (element.textContent ?? "").replace(/\u00a0/g, " ").trim();
}

async function prepareImage(file: File, maxWidth: number): Promise<string> {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new Error("Choose a PNG, JPG, GIF, or WebP image.");
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(file);
  });
  if (file.type === "image/gif") {
    if (file.size > 900_000) throw new Error("GIF images must be smaller than 900 KB.");
    return dataUrl;
  }
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not open the image."));
    img.src = dataUrl;
  });
  const scale = Math.min(1, maxWidth / image.width);
  if (scale === 1 && file.size < 350_000 && file.type !== "image/webp") return dataUrl;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) return dataUrl;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const png = file.type === "image/png" && file.size < 700_000;
  return png ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.86);
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm">
      <span className="text-[12.5px] font-semibold">{label}</span>
      {children}
      {hint && <span className="cb-faint text-xs">{hint}</span>}
    </label>
  );
}

function Section({
  icon,
  title,
  hint,
  open,
  onToggle,
  children,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)]">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)]">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{title}</span>
          <span className="cb-muted block truncate text-xs">{hint}</span>
        </span>
        <span className={`cb-muted text-lg transition ${open ? "rotate-45" : ""}`}>+</span>
      </button>
      {open && <div className="grid gap-3 border-t border-[var(--cb-line)] p-4">{children}</div>}
    </section>
  );
}

function ImageUpload({
  label,
  hint,
  value,
  width,
  onChange,
  onWidth,
}: {
  label: string;
  hint: string;
  value: string;
  width?: number;
  onChange: (dataUrl: string) => void;
  onWidth?: (width: number) => void;
}) {
  const [error, setError] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  async function pick(file?: File) {
    if (!file) return;
    setError("");
    try {
      onChange(await prepareImage(file, 1200));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not use this image.");
    }
  }
  return (
    <div className="grid gap-2 rounded-xl border border-dashed border-[var(--cb-line-2)] p-3">
      <div className="flex items-center gap-3">
        <span className="grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-[var(--cb-well)]">
          {value ? <img src={value} alt="" className="h-full w-full object-contain" /> : <ImagePlus size={20} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{label}</p>
          <p className="cb-muted text-xs">{hint}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="cb-btn cursor-pointer">
          <ImagePlus size={15} />
          {value ? "Replace image" : "Upload image"}
          <input
            ref={ref}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="sr-only"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {value && (
          <button type="button" className="cb-btn cb-btn-ghost" onClick={() => onChange("")}>
            <X size={14} /> Remove
          </button>
        )}
        {value && onWidth && width !== undefined && (
          <label className="ml-auto flex items-center gap-2 text-xs">
            <span className="cb-muted">Width</span>
            <input type="range" min={80} max={560} step={10} value={width} onChange={(e) => onWidth(Number(e.target.value))} />
            <span className="w-12 text-right font-semibold">{width}px</span>
          </label>
        )}
      </div>
      {error && <p className="text-xs text-[var(--cb-down)]">{error}</p>}
    </div>
  );
}

type SectionId = "content" | "images" | "button" | "style";

export function MailDesigner({
  token,
  templates,
  onSaved,
  onUse,
  notify,
  listRows = [],
  trafficType,
}: {
  token: string;
  templates: SavedTemplate[];
  onSaved: () => Promise<void>;
  onUse: (template: SavedTemplate) => void;
  notify: (message: string) => void;
  listRows?: RecipientRow[];
  trafficType?: string;
}) {
  const [view, setView] = useState<"library" | "edit">("library");
  const [design, setDesign] = useState<MailDesign>(() => presetDesign("welcome"));
  const [editingId, setEditingId] = useState("");
  const [saving, setSaving] = useState(false);
  const [openSection, setOpenSection] = useState<SectionId | null>("content");
  const [dirty, setDirty] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState("");
  const [legacyHtml, setLegacyHtml] = useState<string | null>(null);
  const [legacyTemplate, setLegacyTemplate] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const mainImageInput = useRef<HTMLInputElement>(null);
  const logoImageInput = useRef<HTMLInputElement>(null);
  const extraImageInput = useRef<HTMLInputElement>(null);
  const fromPreview = useRef(false);
  const [frameVersion, setFrameVersion] = useState(0);
  const [variableField, setVariableField] = useState<VariableField>("body");
  const [customVariable, setCustomVariable] = useState("");
  const variableCursor = useRef<{ field: VariableField; start: number; end: number } | null>(null);
  const templateColumns = listColumns(listRows);
  const templateVariables = templateColumns.length ? columnsAsVariables(templateColumns) : defaultVariables();

  function rememberCursor(field: VariableField, element: HTMLInputElement | HTMLTextAreaElement) {
    setVariableField(field);
    variableCursor.current = {
      field,
      start: element.selectionStart ?? element.value.length,
      end: element.selectionEnd ?? element.value.length,
    };
  }

  function insertTemplateVariable(raw: string) {
    const name = raw.trim().replace(/[{}]/g, "");
    if (!name) return;
    const token = `{{${name}}}`;
    const cursor = variableCursor.current;
    const field = cursor?.field ?? variableField;
    setDesign((current) => {
      const value = String(current[field] ?? "");
      const start = cursor?.field === field ? Math.min(cursor.start, value.length) : value.length;
      const end = cursor?.field === field ? Math.min(cursor.end, value.length) : value.length;
      variableCursor.current = { field, start: start + token.length, end: start + token.length };
      return { ...current, [field]: `${value.slice(0, start)}${token}${value.slice(end)}` };
    });
    setDirty(true);
  }
  const designRef = useRef(design);
  designRef.current = design;

  const previewSource = useMemo(() => {
    if (legacyHtml !== null) return legacyHtml;
    return renderDesign(design, { preview: true, editable: true }).html
      .replaceAll("{{email}}", "customer@example.com")
      .replaceAll("{{name}}", "Customer");
  }, [design, legacyHtml]);

  const renderedPreview = useRef(previewSource);
  if (!fromPreview.current) renderedPreview.current = previewSource;

  useEffect(() => {
    if (fromPreview.current) {
      fromPreview.current = false;
      return;
    }
    setFrameVersion((value) => value + 1);
  }, [previewSource]);

  function update<K extends keyof MailDesign>(key: K, value: MailDesign[K]) {
    setDesign((current) => ({ ...current, [key]: value }));
    setDirty(true);
  }

  function bindPreview() {
    const doc = frameRef.current?.contentDocument;
    if (!doc || legacyHtml !== null) return;
    doc.querySelectorAll<HTMLElement>("[data-edit]").forEach((element) => {
      element.setAttribute("contenteditable", "true");
      element.setAttribute("spellcheck", "true");
      element.addEventListener("click", (event) => {
        if (element.tagName === "A") event.preventDefault();
      });
      element.addEventListener("keydown", (event) => {
        const field = element.dataset.edit;
        if (event.key === "Enter" && field !== "body" && field !== "footer") event.preventDefault();
      });
      element.addEventListener("blur", () => {
        const field = element.dataset.edit as keyof MailDesign | undefined;
        if (!field) return;
        let value = editableText(element, field);
        if ((field === "heading" && value === "Click to add a heading") || (field === "footer" && value === "Click to add a footer note") || (field === "body" && value === "Click to write your message")) {
          value = "";
        }
        if (String(designRef.current[field] ?? "") === value) return;
        fromPreview.current = true;
        setDesign((current) => ({ ...current, [field]: value }));
        setDirty(true);
      });
    });
    doc.querySelectorAll<HTMLElement>("[data-image]").forEach((element) => {
      element.addEventListener("click", () => {
        const field = element.dataset.image;
        setOpenSection("images");
        const input = field === "logoImage" ? logoImageInput : field === "extraImage" ? extraImageInput : mainImageInput;
        input.current?.click();
      });
    });
    doc.querySelectorAll("a").forEach((anchor) => {
      anchor.addEventListener("click", (event) => event.preventDefault());
    });
  }

  async function uploadFromPreview(file: File | undefined, field: "logoImage" | "mainImage" | "extraImage") {
    if (!file) return;
    try {
      const dataUrl = await prepareImage(file, 1200);
      setDesign((current) => ({
        ...current,
        [field]: dataUrl,
        showIllustration: field === "mainImage" ? true : current.showIllustration,
      }));
      setDirty(true);
    } catch (problem) {
      notify(problem instanceof Error ? problem.message : "Could not use this image.");
    }
  }

  function startNew(layout: LayoutId) {
    setDesign(presetDesign(layout));
    setEditingId("");
    setLegacyHtml(null);
    setLegacyTemplate(false);
    setDirty(false);
    setOpenSection("content");
    setView("edit");
  }

  function edit(template: SavedTemplate) {
    const saved = readDesign(template);
    setLegacyTemplate(!saved);
    if (saved) {
      setDesign({ ...saved, name: saved.name || template.templateId });
      setLegacyHtml(null);
    } else {
      setDesign({
        ...presetDesign("newsletter"),
        name: template.templateId,
        subject: template.templateId,
        heading: "",
        body: template.text || template.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      });
      setLegacyHtml(null);
    }
    setEditingId(template.templateId);
    setDirty(false);
    setOpenSection("content");
    setView("edit");
  }

  async function persist(id: string, value: MailDesign, html: string, text: string, groupId: string) {
    const res = await gateway("/panel/templates", {
      headers: { authorization: `Bearer ${token}` },
      body: { templateId: id, html, text, groupId },
    });
    if (res.status !== 200) {
      notify((res.data as { error?: string })?.error ?? "Could not save the template");
      return false;
    }
    await onSaved();
    return true;
  }

  async function save(asCopy = false) {
    if (!design.name.trim()) {
      notify("Give this template a name before saving");
      setOpenSection("content");
      return;
    }
    const ids = templates.map((item) => item.templateId);
    const id = editingId && !asCopy ? editingId : templateKey(asCopy ? `${design.name} copy` : design.name, ids);
    const original = legacyTemplate && editingId ? templates.find((item) => item.templateId === editingId) : undefined;
    if (original && !dirty && !asCopy) {
      notify(`“${design.name}” is already saved`);
      return;
    }
    const value = asCopy ? { ...design, name: `${design.name} copy` } : design;
    const rendered = original && !dirty ? { html: original.html, text: original.text } : renderDesign(value);
    setSaving(true);
    try {
      if (await persist(id, value, rendered.html, rendered.text, "custom-design")) {
        setDesign(value);
        setEditingId(id);
        setDirty(false);
        setLegacyTemplate(false);
        notify(`Saved “${value.name}”`);
      }
    } finally {
      setSaving(false);
    }
  }

  async function duplicate(template: SavedTemplate) {
    const ids = templates.map((item) => item.templateId);
    const label = `${templateLabel(template)} copy`;
    const id = templateKey(label, ids);
    const saved = readDesign(template);
    let html = template.html;
    if (saved) html = renderDesign({ ...saved, name: label }).html;
    if (await persist(id, saved ?? design, html, template.text, template.groupId ?? "custom-design")) notify(`Created “${label}”`);
  }

  async function remove(template: SavedTemplate) {
    const res = await gateway(`/panel/templates/${encodeURIComponent(template.templateId)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    setConfirmDelete("");
    if (res.status !== 200) {
      notify("Could not delete the template");
      return;
    }
    if (editingId === template.templateId) {
      setEditingId("");
      setView("library");
    }
    await onSaved();
    notify(`Deleted “${templateLabel(template)}”`);
  }

  function useCurrent() {
    const rendered = renderDesign(design);
    onUse({
      templateId: editingId || templateKey(design.name || "design", []),
      groupId: "custom-design",
      html: rendered.html,
      text: rendered.text,
    });
  }

  const linkWarnings = [
    design.highlight.trim() && !isValidLink(design.highlightUrl) ? "The highlighted link address is not valid. Start it with https://" : "",
    design.showButton && !isValidLink(design.buttonUrl) ? "The button link address is not valid. Start it with https://" : "",
  ].filter(Boolean);

  if (view === "library") {
    return (
      <div className="grid gap-4">
        <section className="cb-pane p-5 sm:p-6" aria-label="Start a template">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-[20px] font-semibold tracking-[-0.02em]">Create a template</h2>
              <p className="cb-muted mt-1 text-sm">Pick a starting style. You can change the text, images, colors, and layout afterwards.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[...LAYOUTS]
              .sort((a, b) => {
                const rec =
                  trafficType === "pure_trans"
                    ? ["otp", "account", "update"]
                    : trafficType === "semi_trans"
                      ? ["invoice", "account", "update", "welcome"]
                      : trafficType === "promotional"
                        ? ["promo", "event", "newsletter", "welcome"]
                        : [];
                const ai = rec.includes(a.id) ? 0 : 1;
                const bi = rec.includes(b.id) ? 0 : 1;
                return ai - bi;
              })
              .map((layout) => {
              const sample = renderDesign(presetDesign(layout.id), { preview: true }).html;
              const isRec =
                trafficType === "pure_trans"
                  ? ["otp", "account", "update"].includes(layout.id)
                  : trafficType === "semi_trans"
                    ? ["invoice", "account", "update", "welcome"].includes(layout.id)
                    : trafficType === "promotional"
                      ? ["promo", "event", "newsletter", "welcome"].includes(layout.id)
                      : false;
              return (
                <button
                  key={layout.id}
                  type="button"
                  onClick={() => startNew(layout.id)}
                  className="group overflow-hidden rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] text-left transition hover:-translate-y-0.5 hover:border-[var(--cb-line-2)] hover:shadow-[var(--cb-shadow)]"
                >
                  <span className="relative block h-52 overflow-hidden border-b border-[var(--cb-line)] bg-[#f4f4f5]">
                    {isRec && (
                      <span className="absolute right-2.5 top-2.5 z-10 rounded-full bg-[#0b0b0b] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm">
                        Recommended
                      </span>
                    )}
                    <iframe
                      title=""
                      tabIndex={-1}
                      sandbox=""
                      srcDoc={sample}
                      className="pointer-events-none absolute left-1/2 top-0 h-[760px] w-[640px] origin-top border-0"
                      style={{ transform: "translateX(-50%) scale(0.46)" }}
                    />
                  </span>
                  <span className="flex items-center justify-between gap-2 p-3">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{layout.label}</span>
                      <span className="cb-muted block truncate text-xs">{layout.hint}</span>
                    </span>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--cb-pill)] text-[var(--cb-on-pill)]">
                      <Plus size={15} />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="cb-pane p-5 sm:p-6" aria-label="Saved templates">
          <div className="mb-4">
            <h2 className="text-[20px] font-semibold tracking-[-0.02em]">
              Your templates{templates.length ? ` · ${templates.length}` : ""}
            </h2>
            <p className="cb-muted mt-1 text-sm">Edit, copy, or delete a template, or use it to write an email.</p>
          </div>
          {templates.length === 0 ? (
            <div className="grid justify-items-center gap-2 rounded-2xl border border-dashed border-[var(--cb-line-2)] p-8 text-center">
              <LayoutTemplate size={26} />
              <p className="text-sm font-semibold">No templates yet</p>
              <p className="cb-muted text-sm">Choose a starting style above to create your first template.</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {templates.map((template) => {
                const label = templateLabel(template);
                const deleting = confirmDelete === template.templateId;
                return (
                  <article key={template.templateId} className="overflow-hidden rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)]">
                    <button type="button" onClick={() => edit(template)} className="relative block h-56 w-full overflow-hidden border-b border-[var(--cb-line)] bg-[#f4f4f5]" aria-label={`Edit ${label}`}>
                      <iframe
                        title={`Preview of ${label}`}
                        tabIndex={-1}
                        sandbox=""
                        srcDoc={previewHtml(template.html, template.text).replaceAll("{{email}}", "customer@example.com").replaceAll("{{name}}", "Customer")}
                        className="pointer-events-none absolute left-1/2 top-0 h-[760px] w-[640px] origin-top border-0"
                        style={{ transform: "translateX(-50%) scale(0.54)" }}
                      />
                      <span className="absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-black/45 to-transparent pb-3 pt-8 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">
                        Click to edit
                      </span>
                    </button>
                    <div className="grid gap-3 p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{label}</p>
                        <p className="cb-muted truncate text-xs">Subject: {templateSubject(template)}</p>
                      </div>
                      {deleting ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--cb-well)] p-2 text-sm">
                          <span className="flex-1 font-semibold">Delete this template?</span>
                          <Button variant="ink" onClick={() => void remove(template)}>
                            Delete
                          </Button>
                          <Button onClick={() => setConfirmDelete("")}>Cancel</Button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          <Button variant="ink" onClick={() => onUse(template)}>
                            <Send size={14} /> Use
                          </Button>
                          <Button onClick={() => edit(template)}>
                            <Pencil size={14} /> Edit
                          </Button>
                          <Button onClick={() => void duplicate(template)} aria-label={`Duplicate ${label}`}>
                            <Copy size={14} /> Copy
                          </Button>
                          <Button variant="ghost" onClick={() => setConfirmDelete(template.templateId)} aria-label={`Delete ${label}`}>
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.2fr)]">
      <section className="cb-pane grid content-start gap-4 p-5" aria-label="Template editor">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <button type="button" onClick={() => setView("library")} className="cb-muted mb-1 text-xs font-semibold underline underline-offset-4">
              ← All templates
            </button>
            <h2 className="truncate text-[20px] font-semibold tracking-[-0.02em]">{editingId ? design.name || "Edit template" : "New template"}</h2>
            <p className="cb-muted text-sm">{dirty ? "You have unsaved changes." : editingId ? "All changes are saved." : "Save it when you are happy with the design."}</p>
            {legacyTemplate && (
              <p className="cb-muted mt-1 text-xs">This template was made outside the designer. Its text is shown in the Newsletter layout, and saving your changes keeps that layout.</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="lg:hidden">
              <Button onClick={() => document.getElementById("template-live-preview")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                <Eye size={15} /> Preview
              </Button>
            </span>
            <Button variant="ink" disabled={saving} onClick={() => void save(false)}>
              {dirty || !editingId ? <Save size={15} /> : <Check size={15} />}
              {saving ? "Saving..." : editingId ? "Save changes" : "Save template"}
            </Button>
          </div>
        </header>
        <input
          ref={logoImageInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(e) => {
            void uploadFromPreview(e.target.files?.[0], "logoImage");
            e.target.value = "";
          }}
        />
        <input
          ref={mainImageInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(e) => {
            void uploadFromPreview(e.target.files?.[0], "mainImage");
            e.target.value = "";
          }}
        />
        <input
          ref={extraImageInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(e) => {
            void uploadFromPreview(e.target.files?.[0], "extraImage");
            e.target.value = "";
          }}
        />

        <div>
          <p className="mb-2 text-[12.5px] font-semibold">Layout</p>
          <div className="grid grid-cols-2 gap-2">
            {LAYOUTS.map((layout) => (
              <button
                key={layout.id}
                type="button"
                onClick={() => {
                  if (design.layout === layout.id) return;
                  const preset = presetDesign(layout.id);
                  setDesign((current) => ({
                    ...current,
                    layout: layout.id,
                    align: preset.align,
                    showIllustration: preset.showIllustration || Boolean(current.mainImage),
                    showBadge: layout.id === "account" ? true : current.showBadge,
                    showButton: layout.id === "newsletter" ? true : current.showButton,
                  }));
                  setDirty(true);
                }}
                className={`rounded-xl border px-3 py-2 text-left transition ${
                  design.layout === layout.id ? "border-[var(--cb-primary)] bg-[var(--cb-well)]" : "border-[var(--cb-line)] hover:bg-[var(--cb-well)]"
                }`}
              >
                <span className="block text-sm font-semibold">{layout.label}</span>
                <span className="cb-muted block truncate text-xs">{layout.hint}</span>
              </button>
            ))}
          </div>
        </div>

        <Section icon={<Type size={17} />} title="Text" hint="Name, subject, heading, and message" open={openSection === "content"} onToggle={() => setOpenSection(openSection === "content" ? null : "content")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Template name">
              <input className="cb-input" value={design.name} onChange={(e) => update("name", e.target.value)} placeholder="Welcome email" />
            </Field>
            <Field label="Email subject">
              <input
                className="cb-input"
                value={design.subject}
                onChange={(e) => update("subject", e.target.value)}
                onFocus={(e) => rememberCursor("subject", e.currentTarget)}
                onSelect={(e) => rememberCursor("subject", e.currentTarget)}
              />
            </Field>
          </div>
          {design.layout !== "welcome" && (
            <Field label="Brand name">
              <input className="cb-input" value={design.brand} onChange={(e) => update("brand", e.target.value)} />
            </Field>
          )}
          <Field label="Heading">
            <input
              className="cb-input"
              value={design.heading}
              onChange={(e) => update("heading", e.target.value)}
              onFocus={(e) => rememberCursor("heading", e.currentTarget)}
              onSelect={(e) => rememberCursor("heading", e.currentTarget)}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Highlighted text">
              <input className="cb-input" value={design.highlight} onChange={(e) => update("highlight", e.target.value)} placeholder="yourdomain.com" />
            </Field>
            <Field label="Highlighted text links to">
              <input className="cb-input" value={design.highlightUrl} onChange={(e) => update("highlightUrl", e.target.value)} placeholder="https://..." />
            </Field>
          </div>
          <Field label="Greeting">
            <input
              className="cb-input"
              value={design.greeting}
              onChange={(e) => update("greeting", e.target.value)}
              onFocus={(e) => rememberCursor("greeting", e.currentTarget)}
              onSelect={(e) => rememberCursor("greeting", e.currentTarget)}
              placeholder="Hello {{name}},"
            />
          </Field>
          <Field label="Message" hint="Leave a blank line between paragraphs. Write [link text](https://...) for a link and **bold** for bold text.">
            <textarea
              className="cb-input min-h-36"
              rows={6}
              value={design.body}
              onChange={(e) => update("body", e.target.value)}
              onFocus={(e) => rememberCursor("body", e.currentTarget)}
              onSelect={(e) => rememberCursor("body", e.currentTarget)}
            />
          </Field>
          <Field label="Footer note">
            <textarea
              className="cb-input min-h-16"
              rows={2}
              value={design.footer}
              onChange={(e) => update("footer", e.target.value)}
              onFocus={(e) => rememberCursor("footer", e.currentTarget)}
              onSelect={(e) => rememberCursor("footer", e.currentTarget)}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={design.showBadge} onChange={(e) => update("showBadge", e.target.checked)} />
            Show an account badge
          </label>
          {design.showBadge && (
            <Field label="Badge text" hint="{{email}} is replaced with the recipient's address.">
              <input
                className="cb-input"
                value={design.badgeText}
                onChange={(e) => update("badgeText", e.target.value)}
                onFocus={(e) => rememberCursor("badgeText", e.currentTarget)}
                onSelect={(e) => rememberCursor("badgeText", e.currentTarget)}
              />
            </Field>
          )}
          <div className="grid gap-2 rounded-xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">Insert a variable</p>
              <label className="flex items-center gap-2 text-xs">
                <span className="cb-muted">Insert into</span>
                <select
                  className="cb-input h-8 w-auto py-0 text-xs"
                  value={variableField}
                  onChange={(event) => {
                    setVariableField(event.target.value as VariableField);
                    variableCursor.current = null;
                  }}
                >
                  {(Object.keys(VARIABLE_FIELD_LABELS) as VariableField[]).map((field) => (
                    <option key={field} value={field}>
                      {VARIABLE_FIELD_LABELS[field]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {templateVariables.map((variable) => (
                <button
                  key={`${variable.key}-${variable.column}`}
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insertTemplateVariable(variable.key)}
                  className="rounded-full border border-[var(--cb-line)] px-3 py-1.5 font-mono text-xs font-semibold hover:bg-[var(--cb-well)]"
                  title={variable.column ? `From the column “${variable.column}”` : "Click to insert"}
                >
                  {variable.token}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                className="cb-input h-9 max-w-56 text-sm"
                value={customVariable}
                onChange={(event) => setCustomVariable(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    insertTemplateVariable(customVariable);
                    setCustomVariable("");
                  }
                }}
                placeholder="Custom variable, e.g. invoice_no"
                aria-label="Custom template variable"
              />
              <button
                type="button"
                className="cb-btn"
                disabled={!customVariable.trim()}
                onClick={() => {
                  insertTemplateVariable(customVariable);
                  setCustomVariable("");
                }}
              >
                <Plus size={14} />
                Add variable
              </button>
            </div>
            <p className="cb-faint text-xs">
              {templateColumns.length
                ? "These variables come from the columns in the uploaded Excel list. Each recipient gets the value from their own row."
                : "Upload an Excel list in Compose to see variables for its columns. Each recipient gets the value from their own row."}
            </p>
          </div>
        </Section>

        <Section icon={<ImagePlus size={17} />} title="Images" hint="Upload a logo, a main image, or an extra image" open={openSection === "images"} onToggle={() => setOpenSection(openSection === "images" ? null : "images")}>
          {design.layout !== "welcome" && (
            <ImageUpload
              label="Logo"
              hint="Shown at the top of the email."
              value={design.logoImage}
              onChange={(value) => update("logoImage", value)}
            />
          )}
          {design.layout !== "welcome" && !design.logoImage && (
            <Field label="Or use a logo from a web address">
              <input className="cb-input" value={design.logoUrl} onChange={(e) => update("logoUrl", e.target.value)} placeholder="https://..." />
            </Field>
          )}
          <ImageUpload
            label={design.layout === "welcome" || design.layout === "account" ? "Main image" : "Image above the message"}
            hint="Replaces the built-in illustration."
            value={design.mainImage}
            width={design.mainImageWidth}
            onChange={(value) => {
              update("mainImage", value);
              if (value) update("showIllustration", true);
            }}
            onWidth={(value) => update("mainImageWidth", value)}
          />
          {!design.mainImage && (design.layout === "welcome" || design.layout === "account") && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={design.showIllustration} onChange={(e) => update("showIllustration", e.target.checked)} />
              Show the built-in illustration
            </label>
          )}
          <ImageUpload
            label="Extra image"
            hint="Shown below the message."
            value={design.extraImage}
            width={design.extraImageWidth}
            onChange={(value) => update("extraImage", value)}
            onWidth={(value) => update("extraImageWidth", value)}
          />
          <p className="cb-faint text-xs">PNG, JPG, GIF, or WebP. Large images are resized automatically so the email stays small.</p>
        </Section>

        <Section icon={<MousePointerClick size={17} />} title="Button" hint={design.showButton ? `“${design.buttonLabel}”` : "No button"} open={openSection === "button"} onToggle={() => setOpenSection(openSection === "button" ? null : "button")}>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={design.showButton} onChange={(e) => update("showButton", e.target.checked)} />
            Show a button
          </label>
          {design.showButton && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Button text">
                <input
                  className="cb-input"
                  value={design.buttonLabel}
                  onChange={(e) => update("buttonLabel", e.target.value)}
                  onFocus={(e) => rememberCursor("buttonLabel", e.currentTarget)}
                  onSelect={(e) => rememberCursor("buttonLabel", e.currentTarget)}
                />
              </Field>
              <Field label="Button opens">
                <input className="cb-input" value={design.buttonUrl} onChange={(e) => update("buttonUrl", e.target.value)} placeholder="https://..." />
              </Field>
            </div>
          )}
        </Section>

        <Section icon={<Palette size={17} />} title="Style" hint="Colors, font, size, and alignment" open={openSection === "style"} onToggle={() => setOpenSection(openSection === "style" ? null : "style")}>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["accent", "Links and buttons"],
                ["textColor", "Text"],
                ["card", "Email background"],
                ["background", "Area around email"],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label}>
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={label}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-[var(--cb-line)] bg-transparent"
                    value={safeColor(design[key], "#000000")}
                    onChange={(e) => update(key, e.target.value)}
                  />
                  <input className="cb-input" value={design[key]} onChange={(e) => update(key, e.target.value)} />
                </span>
              </Field>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Font">
              <select className="cb-input" value={design.fontFamily} onChange={(e) => update("fontFamily", e.target.value)}>
                {FONTS.map((font) => (
                  <option key={font.value} value={font.value}>
                    {font.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Heading size · ${design.headingSize}px`}>
              <input type="range" min={18} max={42} value={design.headingSize} onChange={(e) => update("headingSize", Number(e.target.value))} className="mt-3" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5 text-sm">
              <span className="text-[12.5px] font-semibold">Alignment</span>
              <div className="flex gap-1 rounded-xl bg-[var(--cb-well)] p-1">
                <button type="button" onClick={() => update("align", "left")} className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-sm ${design.align === "left" ? "bg-[var(--cb-surface)] font-semibold shadow-sm" : ""}`}>
                  <AlignLeft size={15} /> Left
                </button>
                <button type="button" onClick={() => update("align", "center")} className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-sm ${design.align === "center" ? "bg-[var(--cb-surface)] font-semibold shadow-sm" : ""}`}>
                  <AlignCenter size={15} /> Center
                </button>
              </div>
            </div>
            <label className="flex items-end gap-2 pb-2 text-sm">
              <input type="checkbox" checked={design.includeFooter === "yes"} onChange={(e) => update("includeFooter", e.target.checked ? "yes" : "no")} />
              Add the account footer when sending
            </label>
          </div>
        </Section>

        {linkWarnings.map((warning) => (
          <p key={warning} className="text-sm text-[var(--cb-down)]">{warning}</p>
        ))}

        <div className="flex flex-wrap gap-2 border-t border-[var(--cb-line)] pt-4">
          {editingId && (
            <Button disabled={saving} onClick={() => void save(true)}>
              <Copy size={15} /> Save as copy
            </Button>
          )}
          <Button onClick={useCurrent}>
            <Send size={15} /> Use in Compose
          </Button>
          {editingId && (
            <Button
              variant="ghost"
              onClick={() => {
                const template = templates.find((item) => item.templateId === editingId);
                if (template && window.confirm(`Delete “${templateLabel(template)}”?`)) void remove(template);
              }}
            >
              <Trash2 size={15} /> Delete
            </Button>
          )}
        </div>
      </section>

      <aside id="template-live-preview" className="cb-pane flex min-w-0 flex-col overflow-hidden lg:sticky lg:top-0 lg:self-start" aria-label="Live preview">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cb-line)] px-5 py-4">
          <div className="flex items-center gap-2">
            <Eye size={17} />
            <h2 className="text-[15px] font-semibold">Live preview</h2>
          </div>
          <span className="cb-muted inline-flex items-center gap-1.5 text-xs">
            <Pencil size={13} /> Click any text to edit it. Click an image to replace it.
          </span>
        </header>
        <div className="border-b border-[var(--cb-line)] px-5 py-3 text-sm">
          <span className="cb-muted">Subject: </span>
          <span className="font-semibold">{design.subject || "No subject"}</span>
        </div>
        <div className="bg-[var(--cb-well)] p-3 sm:p-4">
          <iframe
            key={frameVersion}
            ref={frameRef}
            title="Template live preview"
            sandbox="allow-same-origin"
            srcDoc={renderedPreview.current}
            onLoad={bindPreview}
            className="block h-[720px] w-full rounded-2xl border-0 bg-white shadow-[0_18px_40px_-24px_rgba(0,0,0,.35)]"
          />
        </div>
      </aside>
    </div>
  );
}
