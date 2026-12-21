"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { gateway } from "@/lib/api";

export type SavedTemplate = {
  templateId: string;
  groupId: string | null;
  html: string;
  text: string;
};

export type LayoutId = "welcome" | "account" | "update" | "newsletter";

export type MailDesign = {
  name: string;
  layout: LayoutId;
  subject: string;
  brand: string;
  logoUrl: string;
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
};

const META = "<!--mail-design:";

export const LAYOUTS: { id: LayoutId; label: string; hint: string }[] = [
  { id: "welcome", label: "Welcome", hint: "Illustration, heading, and a linked name" },
  { id: "account", label: "Account notice", hint: "Logo, title, and an account badge" },
  { id: "update", label: "Service update", hint: "Logo and formatted paragraphs with links" },
  { id: "newsletter", label: "Newsletter", hint: "Header band, message, and a button" },
];

export function presetDesign(layout: LayoutId): MailDesign {
  const base: MailDesign = {
    name: "",
    layout,
    subject: "",
    brand: "Your brand",
    logoUrl: "",
    heading: "",
    highlight: "",
    highlightUrl: "https://example.com",
    greeting: "",
    body: "",
    buttonLabel: "Learn more",
    buttonUrl: "https://example.com",
    showButton: false,
    showBadge: false,
    badgeText: "{{email}}",
    showIllustration: true,
    footer: "",
    accent: "#1a73e8",
    background: "#f1f3f4",
    card: "#ffffff",
    textColor: "#202124",
    align: "center",
    includeFooter: "no",
  };

  if (layout === "welcome") {
    return {
      ...base,
      name: "Welcome email",
      subject: "Welcome to your free plan",
      brand: "Dessin Foundry",
      heading: "Welcome to your free plan for",
      highlight: "dessinfoundry.com!",
      highlightUrl: "https://dessinfoundry.com",
      body: "Get familiar with our documentation, tools, and features available now.",
      accent: "#f26b1d",
      background: "#ffffff",
      align: "center",
    };
  }
  if (layout === "account") {
    return {
      ...base,
      name: "Account notice",
      subject: "You shared some account data with a connected app",
      brand: "Your brand",
      heading: "Keep track of your account data",
      body: "You shared some account data with a connected app. You can review this access at any time from your account settings.",
      showBadge: true,
      badgeText: "{{email}}",
      showIllustration: true,
      accent: "#4285f4",
      align: "center",
    };
  }
  if (layout === "update") {
    return {
      ...base,
      name: "Service update",
      subject: "Quarterly reminder about our Terms of Service and Privacy Policy",
      brand: "Your brand",
      heading: "",
      body:
        "This email is a quarterly reminder that your use of our service is subject to the [Terms of Service](https://example.com/terms), [Community Guidelines](https://example.com/guidelines) and our [Privacy Policy](https://example.com/privacy). While our Terms of Service remain a legal document, we've done our best to make them easy to understand.\n\nThe [Community Guidelines](https://example.com/guidelines), which are part of our [Terms of Service](https://example.com/terms), aim to make our service a safer community while giving creators the freedom to share a broad range of experiences and perspectives.",
      showIllustration: false,
      accent: "#1a73e8",
      align: "left",
    };
  }
  return {
    ...base,
    name: "Newsletter",
    subject: "News from your brand",
    heading: "Something new for you",
    body: "Write your announcement here. Use a blank line to start a new paragraph, and [link text](https://example.com) to add a link.",
    showButton: true,
    buttonLabel: "Read more",
    showIllustration: false,
    accent: "#121212",
    align: "left",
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

function paragraphs(value: string, accent: string, color: string, align: string) {
  return value
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(
      (part) =>
        `<p style="margin:0 0 16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:${color};text-align:${align};">${inline(part, accent).replaceAll("\n", "<br>")}</p>`,
    )
    .join("");
}

function illustration(design: MailDesign, accent: string) {
  if (!design.showIllustration) return "";
  if (design.logoUrl.trim() && design.layout === "welcome") {
    return `<img src="${safeUrl(design.logoUrl)}" alt="" width="320" style="display:block;margin:0 auto 24px;max-width:100%;height:auto;border:0;">`;
  }
  if (design.layout === "welcome") {
    return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:8px auto 28px;"><tr>
      <td style="width:260px;height:170px;border-radius:90px;background:${accent};background-image:linear-gradient(120deg,${accent},#ffb35c);text-align:center;vertical-align:middle;">
        <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="background:#ffffff;border-radius:10px;border-top:18px solid #ffffff;box-shadow:0 10px 24px rgba(0,0,0,.12);">
          <tr><td style="padding:16px 22px 20px;">
            <div style="height:8px;width:150px;border-radius:4px;background:#f4c7a8;margin:0 0 10px;"></div>
            <div style="height:8px;width:130px;border-radius:4px;background:#f4c7a8;margin:0 0 10px;"></div>
            <div style="height:8px;width:150px;border-radius:4px;background:#f4c7a8;margin:0 0 10px;"></div>
            <div style="height:8px;width:110px;border-radius:4px;background:#f4c7a8;"></div>
          </td></tr>
        </table>
      </td></tr></table>`;
  }
  if (design.layout === "account") {
    return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:18px auto 8px;"><tr>
      <td style="width:120px;height:150px;border:2px solid #d7dbe0;border-radius:18px;text-align:center;vertical-align:middle;background:#ffffff;">
        <div style="width:54px;height:54px;border-radius:27px;background:#e8f0fe;margin:0 auto 10px;line-height:54px;font-size:24px;color:#5f6368;">&#9679;</div>
        <div style="width:34px;height:34px;border-radius:17px;background:${accent};margin:0 auto;color:#ffffff;line-height:34px;font-family:Arial,sans-serif;font-weight:bold;">${escapeHtml(design.brand.trim().slice(0, 1).toUpperCase() || "A")}</div>
      </td></tr></table>`;
  }
  return "";
}

function logo(design: MailDesign, accent: string) {
  if (design.layout === "welcome") return "";
  if (design.logoUrl.trim()) {
    return `<img src="${safeUrl(design.logoUrl)}" alt="${escapeHtml(design.brand)}" height="36" style="display:block;margin:${design.align === "center" ? "0 auto" : "0"} 0 22px;height:36px;width:auto;border:0;">`;
  }
  const initial = design.layout === "account";
  if (initial) {
    return `<div style="width:48px;height:48px;border-radius:24px;margin:${design.align === "center" ? "0 auto" : "0"} 22px;background:#ffffff;border:1px solid #e3e6ea;text-align:center;line-height:48px;font-family:Arial,sans-serif;font-size:26px;font-weight:700;color:${accent};">${escapeHtml(design.brand.trim().slice(0, 1).toUpperCase() || "A")}</div>`;
  }
  return `<p style="margin:0 0 22px;font-family:Arial,Helvetica,sans-serif;font-size:24px;font-weight:700;color:${design.textColor};text-align:${design.align};"><span style="display:inline-block;width:30px;height:22px;border-radius:6px;background:${accent};vertical-align:middle;margin-right:8px;"></span>${escapeHtml(design.brand)}</p>`;
}

export function renderDesign(design: MailDesign): { html: string; text: string } {
  const accent = safeColor(design.accent, "#1a73e8");
  const background = safeColor(design.background, "#ffffff");
  const card = safeColor(design.card, "#ffffff");
  const color = safeColor(design.textColor, "#202124");
  const align = design.align === "left" ? "left" : "center";
  const font = "font-family:Arial,Helvetica,sans-serif;";

  const heading = design.heading.trim()
    ? `<h1 style="margin:0 0 6px;${font}font-size:${design.layout === "welcome" ? 26 : 24}px;line-height:1.3;font-weight:700;color:${color};text-align:${align};">${inline(design.heading, accent)}</h1>`
    : "";
  const highlight = design.highlight.trim()
    ? `<p style="margin:0 0 18px;${font}font-size:${design.layout === "welcome" ? 26 : 18}px;line-height:1.3;font-weight:700;text-align:${align};"><a href="${safeUrl(design.highlightUrl)}" style="color:${accent};text-decoration:underline;">${escapeHtml(design.highlight)}</a></p>`
    : "";
  const greeting = design.greeting.trim()
    ? `<p style="margin:0 0 14px;${font}font-size:15px;color:${color};text-align:${align};">${inline(design.greeting, accent)}</p>`
    : "";
  const badge = design.showBadge
    ? `<table role="presentation" cellpadding="0" cellspacing="0" align="${align === "center" ? "center" : "left"}" style="margin:0 0 18px;"><tr><td style="border:1px solid #dadce0;border-radius:18px;padding:6px 14px;${font}font-size:13px;color:${color};"><span style="display:inline-block;width:18px;height:18px;border-radius:9px;background:#7b3fc4;color:#ffffff;text-align:center;line-height:18px;font-size:11px;margin-right:8px;vertical-align:middle;">${escapeHtml((design.badgeText.replace(/\{\{.*?\}\}/g, "") || "a").trim().slice(0, 1).toUpperCase() || "A")}</span>${escapeHtml(design.badgeText)}</td></tr></table><div style="border-top:1px solid #e8eaed;margin:4px 0 22px;"></div>`
    : "";
  const button =
    design.showButton && design.buttonLabel.trim()
      ? `<table role="presentation" cellpadding="0" cellspacing="0" align="${align === "center" ? "center" : "left"}" style="margin:10px 0 18px;"><tr><td style="border-radius:8px;background:${accent};"><a href="${safeUrl(design.buttonUrl)}" style="display:inline-block;padding:12px 24px;${font}font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">${escapeHtml(design.buttonLabel)}</a></td></tr></table>`
      : "";
  const footer = design.footer.trim()
    ? `<p style="margin:24px 0 0;${font}font-size:12px;line-height:1.5;color:#6b7280;text-align:${align};">${inline(design.footer, accent)}</p>`
    : "";

  const top = design.layout === "welcome" ? illustration(design, accent) : logo(design, accent);
  const bottom = design.layout === "welcome" ? "" : illustration(design, accent);
  const band =
    design.layout === "newsletter"
      ? `<div style="height:6px;background:${accent};border-radius:8px 8px 0 0;font-size:0;line-height:0;">&nbsp;</div>`
      : "";

  const content = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(design.subject)}</title></head>
<body style="margin:0;padding:0;background:${background};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${background};"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${card};border-radius:8px;">
${band ? `<tr><td>${band}</td></tr>` : ""}
<tr><td style="padding:32px 36px;">
${top}
${heading}
${highlight}
${badge}
${greeting}
${paragraphs(design.body, accent, color, design.layout === "update" ? "left" : align)}
${button}
${bottom}
${footer}
</td></tr></table>
</td></tr></table>
</body></html>`;

  const html = `${META}${encodeURIComponent(JSON.stringify(design))}-->\n${content}`;
  const plain = [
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

function templateKey(name: string) {
  const slug = name
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return slug || `design_${Date.now()}`;
}

function Label({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm">
      <span className="cb-muted text-[12.5px] font-semibold">{label}</span>
      {children}
    </label>
  );
}

export function MailDesigner({
  token,
  templates,
  onSaved,
  onUse,
  notify,
}: {
  token: string;
  templates: SavedTemplate[];
  onSaved: () => Promise<void>;
  onUse: (template: SavedTemplate) => void;
  notify: (message: string) => void;
}) {
  const [design, setDesign] = useState<MailDesign>(() => presetDesign("welcome"));
  const [editingId, setEditingId] = useState("");
  const [saving, setSaving] = useState(false);
  const [showHtml, setShowHtml] = useState(false);
  const rendered = useMemo(() => renderDesign(design), [design]);

  function set<K extends keyof MailDesign>(key: K, value: MailDesign[K]) {
    setDesign((current) => ({ ...current, [key]: value }));
  }

  function chooseLayout(layout: LayoutId) {
    setDesign(presetDesign(layout));
    setEditingId("");
  }

  function edit(template: SavedTemplate) {
    const saved = readDesign(template);
    if (saved) {
      setDesign({ ...saved, name: saved.name || template.templateId });
    } else {
      setDesign({
        ...presetDesign("newsletter"),
        name: template.templateId,
        heading: template.templateId,
        body: template.text || template.html.replace(/<[^>]+>/g, " ").trim(),
      });
    }
    setEditingId(template.templateId);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function save(asCopy = false) {
    if (!design.name.trim()) {
      notify("Give this design a name before saving");
      return;
    }
    const id = editingId && !asCopy ? editingId : templateKey(asCopy ? `${design.name} copy` : design.name);
    setSaving(true);
    try {
      const res = await gateway("/panel/templates", {
        headers: { authorization: `Bearer ${token}` },
        body: { templateId: id, html: rendered.html, text: rendered.text, groupId: "custom-design" },
      });
      if (res.status !== 200) {
        notify((res.data as { error?: string })?.error ?? "Could not save the design");
        return;
      }
      setEditingId(id);
      await onSaved();
      notify(`Saved “${design.name}”`);
    } finally {
      setSaving(false);
    }
  }

  async function remove(template: SavedTemplate) {
    if (!window.confirm(`Delete “${templateLabel(template)}”?`)) return;
    const res = await gateway(`/panel/templates/${encodeURIComponent(template.templateId)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    if (res.status !== 200) {
      notify("Could not delete the design");
      return;
    }
    if (editingId === template.templateId) setEditingId("");
    await onSaved();
    notify("Design deleted");
  }

  return (
    <div className="grid gap-4">
      <section className="cb-pane p-5" aria-label="Saved designs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Saved designs</h2>
            <p className="cb-muted text-[12.5px]">Open a design to edit it, or use it in Compose and Campaigns.</p>
          </div>
          <Button onClick={() => chooseLayout("welcome")}>New design</Button>
        </div>
        {templates.length === 0 ? (
          <p className="cb-muted text-sm">No saved designs yet. Pick a starting layout below and save it.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {templates.map((template) => (
              <article
                key={template.templateId}
                className={`cb-well overflow-hidden rounded-2xl ${editingId === template.templateId ? "ring-2 ring-[var(--cb-primary)]" : ""}`}
              >
                <iframe
                  title={`Preview of ${templateLabel(template)}`}
                  sandbox=""
                  srcDoc={template.html || `<pre style="font-family:Arial;padding:16px;white-space:pre-wrap">${escapeHtml(template.text)}</pre>`}
                  className="pointer-events-none h-40 w-full border-0 bg-white"
                  tabIndex={-1}
                />
                <div className="grid gap-2 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{templateLabel(template)}</p>
                    <p className="cb-muted truncate text-xs">{templateSubject(template)}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button variant="ink" onClick={() => onUse(template)}>
                      Use
                    </Button>
                    <Button onClick={() => edit(template)}>Edit</Button>
                    <Button variant="ghost" onClick={() => void remove(template)}>
                      Delete
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="cb-pane p-5" aria-label="Email designer">
        <div className="mb-4">
          <h2 className="text-[17px] font-semibold tracking-[-0.01em]">
            {editingId ? `Editing ${editingId}` : "Create a custom email"}
          </h2>
          <p className="cb-muted text-[12.5px]">Choose a starting layout, change the content and style, then save it to reuse.</p>
        </div>
        <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {LAYOUTS.map((layout) => (
            <button
              key={layout.id}
              type="button"
              onClick={() => chooseLayout(layout.id)}
              className={`cb-well rounded-2xl p-3 text-left transition ${design.layout === layout.id ? "ring-2 ring-[var(--cb-primary)]" : ""}`}
            >
              <span className="block text-sm font-semibold">{layout.label}</span>
              <span className="cb-muted block text-xs">{layout.hint}</span>
            </button>
          ))}
        </div>

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="grid content-start gap-3">
            <div className="grid gap-3 md:grid-cols-2">
              <Label label="Design name">
                <input className="cb-input" value={design.name} onChange={(e) => set("name", e.target.value)} placeholder="Welcome email" />
              </Label>
              <Label label="Email subject">
                <input className="cb-input" value={design.subject} onChange={(e) => set("subject", e.target.value)} />
              </Label>
              <Label label="Brand name">
                <input className="cb-input" value={design.brand} onChange={(e) => set("brand", e.target.value)} />
              </Label>
              <Label label="Logo image URL (optional)">
                <input className="cb-input" value={design.logoUrl} onChange={(e) => set("logoUrl", e.target.value)} placeholder="https://..." />
              </Label>
            </div>
            <Label label="Heading">
              <input className="cb-input" value={design.heading} onChange={(e) => set("heading", e.target.value)} />
            </Label>
            <div className="grid gap-3 md:grid-cols-2">
              <Label label="Highlighted link text">
                <input className="cb-input" value={design.highlight} onChange={(e) => set("highlight", e.target.value)} placeholder="yourdomain.com" />
              </Label>
              <Label label="Highlighted link URL">
                <input className="cb-input" value={design.highlightUrl} onChange={(e) => set("highlightUrl", e.target.value)} />
              </Label>
            </div>
            <Label label="Greeting">
              <input className="cb-input" value={design.greeting} onChange={(e) => set("greeting", e.target.value)} placeholder="Hello {{name}}," />
            </Label>
            <Label label="Message. Blank line starts a paragraph. [Link text](https://...) adds a link. **bold** makes text bold.">
              <textarea className="cb-input min-h-40" rows={7} value={design.body} onChange={(e) => set("body", e.target.value)} />
            </Label>

            <div className="cb-well grid gap-3 rounded-2xl p-3">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={design.showButton} onChange={(e) => set("showButton", e.target.checked)} />
                Show a button
              </label>
              {design.showButton && (
                <div className="grid gap-3 md:grid-cols-2">
                  <Label label="Button text">
                    <input className="cb-input" value={design.buttonLabel} onChange={(e) => set("buttonLabel", e.target.value)} />
                  </Label>
                  <Label label="Button link">
                    <input className="cb-input" value={design.buttonUrl} onChange={(e) => set("buttonUrl", e.target.value)} />
                  </Label>
                </div>
              )}
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={design.showBadge} onChange={(e) => set("showBadge", e.target.checked)} />
                Show an account badge
              </label>
              {design.showBadge && (
                <Label label="Badge text. {{email}} becomes the recipient address.">
                  <input className="cb-input" value={design.badgeText} onChange={(e) => set("badgeText", e.target.value)} />
                </Label>
              )}
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={design.showIllustration} onChange={(e) => set("showIllustration", e.target.checked)} />
                Show illustration
              </label>
            </div>

            <Label label="Footer note">
              <textarea className="cb-input min-h-16" rows={2} value={design.footer} onChange={(e) => set("footer", e.target.value)} />
            </Label>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {(
                [
                  ["accent", "Accent color"],
                  ["background", "Outer background"],
                  ["card", "Email background"],
                  ["textColor", "Text color"],
                ] as const
              ).map(([key, label]) => (
                <Label key={key} label={label}>
                  <span className="flex items-center gap-2">
                    <input
                      type="color"
                      className="h-10 w-12 cursor-pointer rounded-lg border border-[var(--cb-line)] bg-transparent"
                      value={safeColor(design[key], "#000000")}
                      onChange={(e) => set(key, e.target.value)}
                    />
                    <input className="cb-input" value={design[key]} onChange={(e) => set(key, e.target.value)} />
                  </span>
                </Label>
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Label label="Text alignment">
                <select className="cb-input" value={design.align} onChange={(e) => set("align", e.target.value === "left" ? "left" : "center")}>
                  <option value="center">Center</option>
                  <option value="left">Left</option>
                </select>
              </Label>
              <Label label="Add account footer when sending">
                <select className="cb-input" value={design.includeFooter} onChange={(e) => set("includeFooter", e.target.value === "yes" ? "yes" : "no")}>
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </Label>
            </div>
            <p className="cb-muted text-xs">
              Placeholders: {"{{name}}"} and {"{{email}}"} are filled for each recipient when the design is sent.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="ink" disabled={saving} onClick={() => void save(false)}>
                {saving ? "Saving..." : editingId ? "Save changes" : "Save design"}
              </Button>
              {editingId && (
                <Button disabled={saving} onClick={() => void save(true)}>
                  Save as a copy
                </Button>
              )}
              <Button variant="ghost" onClick={() => setShowHtml((value) => !value)}>
                {showHtml ? "Hide HTML" : "View HTML"}
              </Button>
            </div>
            {showHtml && <textarea className="cb-input min-h-40 font-mono text-xs" readOnly value={rendered.html} />}
          </div>

          <div className="min-w-0 xl:sticky xl:top-4 xl:self-start">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold">Live preview</p>
              <p className="cb-muted truncate text-xs">{design.subject}</p>
            </div>
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={rendered.html.replaceAll("{{email}}", "customer@example.com").replaceAll("{{name}}", "Customer")}
              className="h-[680px] w-full rounded-2xl border border-[var(--cb-line)] bg-white"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
