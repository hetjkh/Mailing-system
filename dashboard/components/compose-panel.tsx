"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  LayoutTemplate,
  Minus,
  Paperclip,
  PenLine,
  Plus,
  Search,
  Send,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAX_COPIES, clampCopies } from "@/lib/recipient-list";
import { sampleCsvHref } from "@/lib/sample-csv";
import { previewHtml } from "@/components/mail-designer";
import { PersonalizationPanel, type InsertTarget } from "@/components/personalization-panel";
import {
  applyPersonalization,
  columnsAsVariables,
  findVariables,
  listColumns,
  resolveMapping,
  valuesForRow,
  type VariableMapping,
} from "@/lib/personalization";
import { recipientEmail, type RecipientRow } from "@/lib/recipient-list";

type DesignOption = { templateId: string; label: string; html: string; text: string; groupId?: string | null; subject?: string };
export type MailType = "text" | "html" | "template";

export const MAIL_TYPES: { id: MailType; label: string; hint: string }[] = [
  { id: "text", label: "Plain text", hint: "Text only" },
  { id: "html", label: "HTML", hint: "Formatted HTML" },
  { id: "template", label: "Template", hint: "Saved template" },
];

export function templatePlaceholders(html: string, text: string) {
  const source = `${html.replace(/<!--[\s\S]*?-->/g, "").replace(/<style[\s\S]*?<\/style>/gi, "")}\n${text}`;
  const found = new Set<string>();
  for (const match of source.matchAll(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g)) found.add(match[1]!);
  for (const match of source.matchAll(/(?<!\{)\{([A-Za-z][A-Za-z0-9_ .-]*)\}(?!\})/g)) found.add(match[1]!);
  return [...found];
}

export function applyValues(value: string, values: Record<string, string>, html = false) {
  return applyPersonalization(value, values, { html });
}
type AttachmentFile = { id: string; name: string; size: number; attachmentData: string };

export type ComposePanelProps = {
  fromAddresses: string[];
  replyAddresses: string[];
  fromEmail: string;
  setFromEmail: (value: string) => void;
  replyTo: string;
  setReplyTo: (value: string) => void;
  fromName: string;
  setFromName: (value: string) => void;
  recipient: string;
  setRecipient: (value: string) => void;
  subject: string;
  setSubject: (value: string) => void;
  text: string;
  setText: (value: string) => void;
  html: string;
  setHtml: (value: string) => void;
  includeFooter: string;
  setIncludeFooter: (value: string) => void;
  copies: number;
  setCopies: (value: number) => void;
  designs: DesignOption[];
  selectedDesign: string;
  onSelectDesign: (id: string) => void;
  onCreateDesign: () => void;
  onImportList: () => void;
  files: AttachmentFile[];
  uploadError: string;
  onAddFiles: (files: FileList | null, fromFolder: boolean) => void;
  onRemoveFile: (id: string) => void;
  onRemoveAllFiles: () => void;
  busy: boolean;
  onSend: () => void;
  recipientSources?: ReactNode;
  previewRecipient: string;
  previewHtml: string;
  footerText: string;
  mailType: MailType;
  setMailType: (value: MailType) => void;
  templateValues: Record<string, string>;
  setTemplateValues: (value: Record<string, string>) => void;
  templateGroupId: string;
  setTemplateGroupId: (value: string) => void;
  listRows: RecipientRow[];
  listFile: string;
  listError: string;
  onLoadList: (file: File) => void;
  onClearList: () => void;
  mappingOverrides: VariableMapping;
  onMappingChange: (variable: string, column: string) => void;
  customVariables: string[];
  onAddCustomVariable: (name: string) => void;
  previewIndex: number;
  onPreviewIndexChange: (index: number) => void;
};

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function textToHtml(value: string) {
  return value
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(
      (part) =>
        `<p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#202124;">${escapeHtml(part).replaceAll("\n", "<br>")}</p>`,
    )
    .join("");
}

export function isDesignedHtml(html: string) {
  return /<(table|img|h1|div|html|body|!DOCTYPE)/i.test(html) || html.includes("<!--mail-design:");
}

export function plainTextFromHtml(html: string) {
  if (!html.trim()) return "";
  if (!/<[a-z!/][^>]*>/i.test(html)) return html;
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function Step({ number, title, hint, children }: { number: number; title: string; hint: string; children: ReactNode }) {
  void number;
  void title;
  void hint;
  return <>{children}</>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3 border-b border-[var(--cb-line)] py-2.5 last:border-b-0">
      <span className="cb-muted text-[13px] font-semibold">{label}</span>
      {children}
    </label>
  );
}

const lineInput =
  "min-w-0 w-full bg-transparent py-1 text-[14px] outline-none placeholder:text-[var(--cb-faint)]";

export function ComposePanel(props: ComposePanelProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [excelMode, setExcelMode] = useState(false);
  const [excelPage, setExcelPage] = useState(1);
  const [excelSearch, setExcelSearch] = useState("");
  const [showLinkTool, setShowLinkTool] = useState(false);
  const [linkLabel, setLinkLabel] = useState("Visit Website");
  const [linkUrl, setLinkUrl] = useState("https://");
  const [linkKind, setLinkKind] = useState<"button" | "link">("button");
  const [savedHooks, setSavedHooks] = useState<Array<{ id: string; name: string; url: string }>>([]);
  const [dragging, setDragging] = useState(false);
  const [insertTarget, setInsertTarget] = useState<InsertTarget>("message");
  const subjectRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const htmlRef = useRef<HTMLTextAreaElement>(null);
  const fromNameRef = useRef<HTMLInputElement>(null);
  const selectedTemplate = props.designs.find((item) => item.templateId === props.selectedDesign);
  const placeholders = selectedTemplate ? templatePlaceholders(selectedTemplate.html, selectedTemplate.text) : [];
  const firstRecipient = props.recipient.split(/[,;\s]+/).map((item) => item.trim()).find(Boolean) || props.previewRecipient;
  const listRecipients = props.listRows.filter((row) => recipientEmail(row));
  const usingList = listRecipients.length > 0;
  const previewRow = usingList ? listRecipients[Math.min(props.previewIndex, listRecipients.length - 1)] : undefined;
  const columns = listColumns(props.listRows);
  const columnVariables = columnsAsVariables(columns);
  const messageSource =
    props.mailType === "template" && selectedTemplate
      ? `${selectedTemplate.html}\n${selectedTemplate.text}`
      : props.mailType === "html"
        ? props.html
        : props.text;
  const usedVariables = findVariables(props.subject, props.fromName, messageSource);
  const mappingVariables = [...usedVariables];
  for (const item of columnVariables) {
    if (!mappingVariables.some((variable) => variable.toLowerCase() === item.key.toLowerCase())) mappingVariables.push(item.key);
  }
  const mapping = resolveMapping(mappingVariables, columns, props.mappingOverrides);
  const listValues = previewRow ? valuesForRow(previewRow, mappingVariables, mapping, columnVariables) : {};
  const resolvedValues: Record<string, string> = { ...listValues };
  for (const key of placeholders) {
    if (usingList && mapping[key] && listValues[key] !== undefined) {
      resolvedValues[key] = listValues[key]!;
      continue;
    }
    resolvedValues[key] =
      props.templateValues[key] ??
      (key === "email" ? firstRecipient : key === "code" ? "123456" : key === "name" ? "Friend" : "");
  }
  if (!usingList) {
    resolvedValues.email ??= firstRecipient;
    resolvedValues.name ??= "Friend";
  }
  const previewSubject = applyPersonalization(props.subject, resolvedValues);
  const previewFromName = applyPersonalization(props.fromName, resolvedValues);
  const recipients = props.recipient
    .split(/[,;\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const copies = clampCopies(props.copies);
  const totalEmails = Math.max(1, recipients.length) * copies;
  const totalSize = props.files.reduce((sum, file) => sum + file.size, 0);
  const selectedLabel = selectedTemplate?.label;
  const personalizedText = applyPersonalization(props.text, resolvedValues);
  const personalizedHtml = applyPersonalization(props.previewHtml, resolvedValues, { html: true });
  const plainPreview = `<div style="padding:28px 32px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#202124;white-space:pre-wrap;">${
    props.text.trim() ? escapeHtml(personalizedText) : '<span style="color:#9aa0a6;">Your message will appear here.</span>'
  }</div>`;
  const htmlPreview =
    props.html.trim() && /<[a-z!/][^>]*>/i.test(props.previewHtml)
      ? personalizedHtml
      : `<div style="padding:28px 32px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#202124;white-space:pre-wrap;">${
          props.html.trim() ? escapeHtml(applyPersonalization(props.html, resolvedValues)) : '<span style="color:#9aa0a6;">Your HTML email will appear here.</span>'
        }</div>`;
  const templatePreview = selectedTemplate
    ? applyValues(
        previewHtml(selectedTemplate.html, selectedTemplate.text),
        { ...resolvedValues, email: resolvedValues.email || firstRecipient },
        true,
      )
    : `<div style="padding:28px 32px;background:#ffffff;font-family:Arial,sans-serif;color:#9aa0a6;">Choose a template to see it here.</div>`;

  function insertVariable(token: string) {
    const insert = (
      value: string,
      setValue: (next: string) => void,
      element: HTMLInputElement | HTMLTextAreaElement | null,
    ) => {
      const start = element?.selectionStart ?? value.length;
      const end = element?.selectionEnd ?? value.length;
      const next = `${value.slice(0, start)}${token}${value.slice(end)}`;
      setValue(next);
      requestAnimationFrame(() => {
        if (!element) return;
        element.focus();
        const cursor = start + token.length;
        element.setSelectionRange(cursor, cursor);
      });
    };

    if (insertTarget === "subject") {
      insert(props.subject, props.setSubject, subjectRef.current);
      return;
    }
    if (insertTarget === "fromName") {
      insert(props.fromName, props.setFromName, fromNameRef.current);
      return;
    }
    if (props.mailType === "html") {
      insert(props.html, props.setHtml, htmlRef.current);
      return;
    }
    if (props.mailType === "text") {
      insert(props.text, props.setText, textRef.current);
      return;
    }
    insert(props.subject, props.setSubject, subjectRef.current);
  }
  const previewDocument =
    props.mailType === "text"
      ? plainPreview
      : props.mailType === "template"
        ? /<[a-z!/][^>]*>/i.test(templatePreview)
          ? templatePreview
          : `<div style="padding:28px 32px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(templatePreview)}</div>`
        : htmlPreview;

  function chooseType(type: MailType) {
    setExcelMode(false);
    props.setMailType(type);
    if (type === "template" && !props.selectedDesign && props.designs[0]) props.onSelectDesign(props.designs[0].templateId);
  }

  const PAGE_SIZE = 8;
  const filteredExcelRows = excelSearch.trim()
    ? listRecipients.filter((row) =>
        Object.values(row).some((val) => String(val ?? "").toLowerCase().includes(excelSearch.trim().toLowerCase())),
      )
    : listRecipients;
  const totalExcelPages = Math.max(1, Math.ceil(filteredExcelRows.length / PAGE_SIZE));
  const safeExcelPage = Math.min(excelPage, totalExcelPages);
  const pagedExcelRows = filteredExcelRows.slice((safeExcelPage - 1) * PAGE_SIZE, safeExcelPage * PAGE_SIZE);
  const visibleColumns = columns.slice(0, 4);

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(360px,0.92fr)]">
      <section
        aria-label="Compose email"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) props.onAddFiles(e.dataTransfer.files, false);
        }}
        className={`cb-pane relative grid content-start gap-5 p-5 transition sm:p-6 ${
          dragging ? "ring-2 ring-[var(--cb-primary)]" : ""
        }`}
      >
        {/* Header + Mode Switcher */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em]">New email</h2>
            <p className="cb-muted text-xs">Fill in the details and preview before sending.</p>
          </div>
          <div
            role="tablist"
            aria-label="Type of email"
            className="inline-flex flex-wrap rounded-full bg-[var(--cb-well)] p-1 shadow-[inset_0_0_0_1px_var(--cb-line)]"
          >
            {MAIL_TYPES.map((type) => {
              const active = !excelMode && props.mailType === type.id;
              const Icon = type.id === "text" ? PenLine : type.id === "html" ? Code2 : LayoutTemplate;
              return (
                <button
                  key={type.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => chooseType(type.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition ${
                    active
                      ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)] shadow-sm"
                      : "text-[var(--cb-muted)] hover:text-[var(--cb-text)]"
                  }`}
                >
                  <Icon size={14} />
                  {type.label}
                </button>
              );
            })}
            <button
              type="button"
              role="tab"
              aria-selected={excelMode}
              onClick={() => setExcelMode(true)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition ${
                excelMode
                  ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)] shadow-sm"
                  : "text-[var(--cb-muted)] hover:text-[var(--cb-text)]"
              }`}
            >
              <FileSpreadsheet size={14} />
              Excel / CSV
              {usingList && (
                <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] leading-none ${excelMode ? "bg-white/20" : "bg-[var(--cb-well)]"}`}>
                  {listRecipients.length}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Clean Email Envelope */}
        <div className="rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] px-4 py-1">
          <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3 border-b border-[var(--cb-line)] py-2.5">
            <span className="cb-muted text-[13px] font-semibold">From</span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Send from"
                className="min-w-0 bg-transparent text-[13.5px] font-medium outline-none"
                value={props.fromEmail}
                onChange={(e) => props.setFromEmail(e.target.value)}
              >
                {props.fromAddresses.map((email) => (
                  <option key={email} value={email} className="bg-[var(--cb-float)] text-[var(--cb-text)]">
                    {email}
                  </option>
                ))}
              </select>
              {props.fromName && (
                <span className="cb-well rounded-full px-2 py-0.5 text-[11.5px] font-medium">
                  {props.fromName}
                </span>
              )}
            </div>
          </div>

          {!excelMode && (
            <Row label="To">
              <input
                className={lineInput}
                value={usingList ? `${listRecipients.length} recipients from ${props.listFile || "uploaded list"}` : props.recipient}
                readOnly={usingList}
                disabled={usingList}
                onChange={(e) => props.setRecipient(e.target.value)}
                placeholder="customer@example.com (comma-separated for multiple)"
                autoComplete="off"
              />
            </Row>
          )}

          <Row label="Subject">
            <input
              ref={subjectRef}
              className={`${lineInput} font-semibold`}
              value={props.subject}
              onChange={(e) => props.setSubject(e.target.value)}
              onFocus={() => setInsertTarget("subject")}
              placeholder="Enter email subject..."
            />
          </Row>
        </div>

        {recipients.length > 1 && (
          <div className="-mt-2 flex flex-wrap gap-1.5">
            {recipients.map((email, index) => (
              <span key={`${email}-${index}`} className="cb-well rounded-full px-2.5 py-1 text-xs font-semibold">
                {email}
              </span>
            ))}
          </div>
        )}

        {/* Template selector & body format directly under Subject */}
        {excelMode && (
            <div className="grid gap-2.5 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-3.5 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="grid gap-1">
                <label htmlFor="excel-template-select" className="text-xs font-semibold">
                  Use a saved template (optional)
                </label>
                <select
                  id="excel-template-select"
                  className="cb-input h-9 text-xs"
                  value={props.mailType === "template" ? props.selectedDesign : ""}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (id) {
                      props.onSelectDesign(id);
                      props.setMailType("template");
                    } else {
                      props.setMailType("text");
                    }
                  }}
                >
                  <option value="">Custom message (no template)</option>
                  {props.designs.map((design) => (
                    <option key={design.templateId} value={design.templateId}>
                      {design.label} ({design.templateId})
                    </option>
                  ))}
                </select>
              </div>
              <div className="inline-flex h-9 items-center rounded-full bg-[var(--cb-well)] p-0.5">
                {MAIL_TYPES.map((type) => (
                  <button
                    key={type.id}
                    type="button"
                    onClick={() => props.setMailType(type.id)}
                    className={`h-8 rounded-full px-3 text-xs font-semibold transition ${
                      props.mailType === type.id ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "cb-muted"
                    }`}
                  >
                    {type.label}
                  </button>
                ))}
              </div>
            </div>
        )}

        {/* Message / Template Body */}
        {props.mailType !== "template" && (
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!showLinkTool) {
                    try {
                      const raw = JSON.parse(localStorage.getItem("unicorn_custom_webhooks") || "[]") as Array<{ id: string; name: string; url: string }>;
                      if (Array.isArray(raw)) setSavedHooks(raw);
                    } catch {
                      setSavedHooks([]);
                    }
                  }
                  setShowLinkTool((v) => !v);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--cb-line)] bg-[var(--cb-well)] px-3 text-xs font-semibold transition hover:border-[var(--cb-pill)]"
              >
                <Plus size={13} />
                Add Website Button / Link / Webhook
              </button>
            </div>
            {showLinkTool && (
              <div className="grid gap-2.5 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-well)]/60 p-3.5">
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <input
                    className="cb-input h-9 text-xs"
                    value={linkLabel}
                    onChange={(e) => setLinkLabel(e.target.value)}
                    placeholder="Button / link label"
                  />
                  <input
                    className="cb-input h-9 text-xs"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://your-website.com"
                  />
                  <select
                    className="cb-input h-9 text-xs"
                    value=""
                    onChange={(e) => {
                      const picked = savedHooks.find((h) => h.id === e.target.value);
                      if (picked) {
                        setLinkLabel(picked.name);
                        setLinkUrl(picked.url);
                      }
                    }}
                  >
                    <option value="">Attach saved webhook (optional)</option>
                    {savedHooks.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-full bg-[var(--cb-surface)] p-0.5 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setLinkKind("button")}
                      className={`rounded-full px-3 py-1 transition ${linkKind === "button" ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "cb-muted"}`}
                    >
                      Button
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinkKind("link")}
                      className={`rounded-full px-3 py-1 transition ${linkKind === "link" ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "cb-muted"}`}
                    >
                      Text link
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className="cb-btn h-8 px-3 text-xs" onClick={() => setShowLinkTool(false)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="cb-btn cb-btn-ink h-8 px-3.5 text-xs"
                      onClick={() => {
                        const safeLabel = linkLabel.trim() || "Open Link";
                        const safeHref = linkUrl.trim() || "https://example.com";
                        if (linkKind === "button") {
                          const btnHtml = `\n<p style="margin:20px 0;"><a href="${escapeHtml(safeHref)}" style="display:inline-block;padding:12px 24px;border-radius:10px;background:#0b0b0b;color:#ffffff;font-weight:700;text-decoration:none;">${escapeHtml(safeLabel)}</a></p>\n`;
                          const baseHtml = props.html.trim() ? props.html : textToHtml(props.text);
                          props.setHtml(`${baseHtml}${btnHtml}`);
                          props.setMailType("html");
                        } else if (props.mailType === "html") {
                          props.setHtml(`${props.html}\n<a href="${escapeHtml(safeHref)}" style="color:#0b57d0;font-weight:600;text-decoration:underline;">${escapeHtml(safeLabel)}</a>\n`);
                        } else {
                          props.setText(`${props.text}${props.text.trim() ? "\n\n" : ""}${safeLabel}: ${safeHref}`);
                        }
                        setShowLinkTool(false);
                      }}
                    >
                      Insert into email
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
        {props.mailType === "text" && (
          <div className="grid gap-2">
            <textarea
              ref={textRef}
              className="cb-input min-h-[240px] resize-y text-[14.5px] leading-6"
              value={props.text}
              onChange={(e) => props.setText(e.target.value)}
              onFocus={() => setInsertTarget("message")}
              placeholder="Write your email message here..."
              aria-label="Plain text message"
            />
            <div className="flex items-center justify-between text-xs">
              <span className="cb-faint">{props.text.length} characters</span>
              <label className="cb-muted flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={props.includeFooter === "yes"}
                  onChange={(e) => props.setIncludeFooter(e.target.checked ? "yes" : "no")}
                />
                Include footer
              </label>
            </div>
          </div>
        )}

        {props.mailType === "html" && (
          <div className="grid gap-2.5">
            <textarea
              ref={htmlRef}
              className="cb-input min-h-[250px] resize-y font-mono text-xs leading-5"
              value={props.html}
              onFocus={() => setInsertTarget("message")}
              onChange={(e) => props.setHtml(e.target.value)}
              placeholder={'<h1>Hello</h1>\n<p>Write your HTML email here.</p>'}
              aria-label="HTML email"
              spellCheck={false}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="cb-faint text-xs">Paste HTML or use a starter snippet.</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="cb-btn h-8 px-3 text-xs"
                  onClick={() =>
                    props.setHtml(
                      '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#202124;">\n  <h1 style="font-size:24px;margin:0 0 12px;">Hello {{name}}</h1>\n  <p style="font-size:15px;line-height:1.6;margin:0 0 18px;">Write your message here.</p>\n  <a href="https://example.com" style="display:inline-block;background:#121212;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;">Learn more</a>\n</div>',
                    )
                  }
                >
                  Sample HTML
                </button>
                {props.text.trim() && (
                  <button type="button" className="cb-btn h-8 px-3 text-xs" onClick={() => props.setHtml(textToHtml(props.text))}>
                    Convert text to HTML
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {props.mailType === "template" && (
          <div className="grid gap-4">
            <div className="cb-scroll -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
              {props.designs.map((design) => {
                const isSelected = props.selectedDesign === design.templateId;
                return (
                  <button
                    key={design.templateId}
                    type="button"
                    onClick={() => props.onSelectDesign(design.templateId)}
                    className={`flex w-[140px] shrink-0 flex-col items-start gap-2 rounded-2xl border p-2.5 text-left transition ${
                      isSelected
                        ? "border-[var(--cb-primary)] bg-[var(--cb-surface)] shadow-sm"
                        : "border-[var(--cb-line)] hover:bg-[var(--cb-well)]"
                    }`}
                  >
                    <span className="relative block h-16 w-full overflow-hidden rounded-xl border border-[var(--cb-line)] bg-white">
                      <iframe
                        title=""
                        tabIndex={-1}
                        sandbox=""
                        srcDoc={previewHtml(design.html, design.text)}
                        className="pointer-events-none absolute left-0 top-0 h-[320px] w-[640px] origin-top-left scale-[0.2] border-0"
                      />
                    </span>
                    <span className="w-full truncate text-[12.5px] font-semibold">{design.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={props.onCreateDesign}
                className="flex w-[132px] shrink-0 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--cb-line-2)] p-3 text-center transition hover:bg-[var(--cb-well)]"
              >
                <LayoutTemplate size={18} />
                <span className="text-[12.5px] font-semibold">New template</span>
              </button>
            </div>

            {props.designs.length === 0 && (
              <p className="cb-muted text-sm">No saved templates yet. Click &ldquo;New template&rdquo; to create one.</p>
            )}

            {selectedTemplate && placeholders.length > 0 && (
              <div className="grid gap-3 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Template variables</p>
                  <span className="cb-faint font-mono text-[11.5px]">{selectedTemplate.templateId}</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {placeholders.map((key) => (
                    <label key={key} className="grid gap-1 text-sm">
                      <span className="cb-muted font-mono text-xs font-semibold">{`{{${key}}}`}</span>
                      <input
                        className="cb-input"
                        value={resolvedValues[key] ?? ""}
                        readOnly={usingList && Boolean(mapping[key])}
                        onChange={(e) => props.setTemplateValues({ ...props.templateValues, [key]: e.target.value })}
                        placeholder={`Enter ${key}`}
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Dedicated Excel / CSV Import — Clean, Compact & Simple */}
        {excelMode && (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-[var(--cb-line-2)] bg-[var(--cb-well)]/60 px-4 py-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--cb-pill)] text-[var(--cb-on-pill)]">
                  <FileSpreadsheet size={18} />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">
                    {props.listFile ? props.listFile : "Upload Excel (.xlsx) or CSV list"}
                  </div>
                  <div className="cb-muted text-xs">
                    {listRecipients.length > 0
                      ? `${listRecipients.length} recipients loaded · Click any row to preview`
                      : "Include an email column — extra columns become {{variables}}."}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="cb-btn cb-btn-ink h-9 cursor-pointer px-3.5 text-xs">
                  <Upload size={14} />
                  {props.listFile ? "Change file" : "Choose file"}
                  <input
                    type="file"
                    accept=".xlsx,.csv,.jsonl,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        setExcelPage(1);
                        props.onLoadList(file);
                      }
                      e.target.value = "";
                    }}
                  />
                </label>
                <a
                  href={sampleCsvHref("personalized", 100)}
                  download="sample-recipients-100.csv"
                  className="cb-btn h-9 px-3 text-xs"
                >
                  Sample (100 rows)
                </a>
                {props.listFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setExcelPage(1);
                      setExcelSearch("");
                      props.onClearList();
                    }}
                    className="cb-btn h-9 px-3 text-xs"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {props.listError && <p className="text-xs font-medium text-[var(--cb-down)]">{props.listError}</p>}

            {/* Quick inline variable chips when a list is loaded */}
            {listRecipients.length > 0 && visibleColumns.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="cb-muted mr-1 font-medium">Click to insert:</span>
                {visibleColumns.slice(0, 8).map((col) => {
                  const token = `{{${col.trim().toLowerCase().replace(/\s+/g, "_")}}}`;
                  return (
                    <button
                      key={col}
                      type="button"
                      onClick={() => insertVariable(token)}
                      className="rounded-full border border-[var(--cb-line)] bg-[var(--cb-surface)] px-2.5 py-0.5 font-mono text-[11px] font-semibold transition hover:bg-[var(--cb-well)]"
                    >
                      {token}
                    </button>
                  );
                })}
              </div>
            )}

            {listRecipients.length > 0 && (
              <div className="grid gap-2.5 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    Imported rows ({filteredExcelRows.length}
                    {excelSearch.trim() ? ` of ${listRecipients.length}` : ""})
                  </span>
                  <div className="relative w-full sm:w-48">
                    <Search size={13} className="cb-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      className="cb-input h-8 pl-8 text-xs"
                      value={excelSearch}
                      onChange={(e) => {
                        setExcelSearch(e.target.value);
                        setExcelPage(1);
                      }}
                      placeholder="Filter rows..."
                      aria-label="Filter imported rows"
                    />
                  </div>
                </div>

                <div className="cb-scroll max-h-52 overflow-auto rounded-xl border border-[var(--cb-line)]">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-[var(--cb-well)] text-[var(--cb-muted)]">
                      <tr>
                        <th className="px-3 py-1.5 font-semibold">#</th>
                        {visibleColumns.map((col) => (
                          <th key={col} className="px-3 py-1.5 font-semibold">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pagedExcelRows.map((row, idx) => {
                        const globalIndex = listRecipients.indexOf(row);
                        const isSelected = globalIndex === Math.min(props.previewIndex, listRecipients.length - 1);
                        return (
                          <tr
                            key={`${globalIndex}-${idx}`}
                            onClick={() => {
                              if (globalIndex >= 0) props.onPreviewIndexChange(globalIndex);
                            }}
                            className={`cursor-pointer border-t border-[var(--cb-line)] transition ${
                              isSelected ? "bg-[var(--cb-well)] font-semibold" : "hover:bg-[var(--cb-well)]/50"
                            }`}
                          >
                            <td className="cb-muted px-3 py-1.5 tabular-nums">{globalIndex + 1}</td>
                            {visibleColumns.map((col) => (
                              <td key={col} className="max-w-[160px] truncate px-3 py-1.5">
                                {String(row[col] ?? "")}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                      {pagedExcelRows.length === 0 && (
                        <tr>
                          <td colSpan={visibleColumns.length + 1} className="cb-muted px-3 py-5 text-center">
                            No rows match &ldquo;{excelSearch}&rdquo;.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {totalExcelPages > 1 && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="cb-muted tabular-nums">
                      Page {safeExcelPage} of {totalExcelPages}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeExcelPage <= 1}
                        onClick={() => setExcelPage((p) => Math.max(1, p - 1))}
                        className="cb-btn h-7 px-2 text-xs disabled:opacity-40"
                      >
                        <ChevronLeft size={13} />
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={safeExcelPage >= totalExcelPages}
                        onClick={() => setExcelPage((p) => Math.min(totalExcelPages, p + 1))}
                        className="cb-btn h-7 px-2 text-xs disabled:opacity-40"
                      >
                        Next
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
        )}

        {/* Attached Files (only shown when files exist or errors occur) */}
        {(props.files.length > 0 || props.uploadError || totalSize > 2 * 1024 * 1024) && (
          <div className="grid gap-2">
            {props.uploadError && <p className="text-sm text-[var(--cb-down)]">{props.uploadError}</p>}
            {props.files.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {props.files.map((file) => (
                  <span key={file.id} className="cb-well inline-flex items-center gap-2 rounded-full py-1 pl-3 pr-2 text-xs">
                    <FileText size={13} />
                    <span className="max-w-[180px] truncate font-semibold">{file.name}</span>
                    <span className="cb-muted">{formatSize(file.size)}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      className="grid h-5 w-5 place-items-center rounded-full hover:bg-[var(--cb-surface)]"
                      onClick={() => props.onRemoveFile(file.id)}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {props.files.length > 1 && (
                  <button type="button" className="cb-muted px-2 text-xs font-semibold underline" onClick={props.onRemoveAllFiles}>
                    Clear all
                  </button>
                )}
              </div>
            )}
            {totalSize > 2 * 1024 * 1024 && (
              <p className="text-xs text-[var(--cb-down)]">Attachments exceed 2 MB total. Remove a file before sending.</p>
            )}
          </div>
        )}

        {/* Collapsible Advanced Options (kept clean & out of the way) */}
        {moreOpen && (
          <div className="grid gap-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="cb-muted text-xs font-semibold">Sender name</span>
                <input
                  ref={fromNameRef}
                  className="cb-input"
                  value={props.fromName}
                  onChange={(e) => props.setFromName(e.target.value)}
                  onFocus={() => setInsertTarget("fromName")}
                />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="cb-muted text-xs font-semibold">Reply-To</span>
                <select className="cb-input" value={props.replyTo} onChange={(e) => props.setReplyTo(e.target.value)}>
                  {props.replyAddresses.map((email) => (
                    <option key={email} value={email} className="bg-[var(--cb-float)] text-[var(--cb-text)]">
                      {email}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="cb-muted text-xs font-semibold">Include footer</span>
                <select className="cb-input" value={props.includeFooter} onChange={(e) => props.setIncludeFooter(e.target.value)}>
                  <option value="yes" className="bg-[var(--cb-float)] text-[var(--cb-text)]">Yes</option>
                  <option value="no" className="bg-[var(--cb-float)] text-[var(--cb-text)]">No</option>
                </select>
              </label>
              <div className="grid gap-1 text-sm">
                <span className="cb-muted text-xs font-semibold">Repeat send</span>
                <div className="flex h-10 items-center justify-between rounded-[14px] bg-[var(--cb-glass-2)] px-2 shadow-[inset_0_0_0_1px_var(--cb-line-2)]">
                  <button
                    type="button"
                    aria-label="Send fewer times"
                    className="grid h-7 w-7 place-items-center rounded-lg hover:bg-[var(--cb-well)] disabled:opacity-30"
                    disabled={copies <= 1}
                    onClick={() => props.setCopies(clampCopies(copies - 1))}
                  >
                    <Minus size={14} />
                  </button>
                  <input
                    aria-label="Number of times to send"
                    type="number"
                    min={1}
                    max={MAX_COPIES}
                    value={copies}
                    onChange={(e) => props.setCopies(clampCopies(e.target.value))}
                    className="w-12 bg-transparent text-center text-sm font-semibold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                  <button
                    type="button"
                    aria-label="Send more times"
                    className="grid h-7 w-7 place-items-center rounded-lg hover:bg-[var(--cb-well)] disabled:opacity-30"
                    disabled={copies >= MAX_COPIES}
                    onClick={() => props.setCopies(clampCopies(copies + 1))}
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>
              {props.mailType === "template" && (
                <label className="grid gap-1 text-sm sm:col-span-2">
                  <span className="cb-muted text-xs font-semibold">Template group ID (optional)</span>
                  <input
                    className="cb-input font-mono text-xs"
                    value={props.templateGroupId}
                    onChange={(e) => props.setTemplateGroupId(e.target.value)}
                    placeholder={selectedTemplate?.groupId || "Optional"}
                  />
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cb-line)] pt-3 text-xs">
              <label className="cb-btn h-8 cursor-pointer px-3 text-xs">
                <FolderOpen size={13} />
                Attach folder
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                  onChange={(e) => {
                    props.onAddFiles(e.target.files, true);
                    e.target.value = "";
                  }}
                />
              </label>
              <button type="button" className="font-semibold underline underline-offset-4" onClick={props.onImportList}>
                Open bulk Campaigns instead
              </button>
            </div>
          </div>
        )}

        {/* Bottom Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cb-line)] pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className="cb-btn h-9 cursor-pointer px-3.5 text-xs">
              <Paperclip size={14} />
              Attach
              <input
                type="file"
                multiple
                accept=".pdf,.txt,.csv,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.zip"
                className="sr-only"
                onChange={(e) => {
                  props.onAddFiles(e.target.files, false);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              className="cb-btn h-9 px-3.5 text-xs"
              onClick={() => setMoreOpen((value) => !value)}
              aria-expanded={moreOpen}
            >
              Advanced
              <ChevronDown size={14} className={`transition ${moreOpen ? "rotate-180" : ""}`} />
            </button>
            <span className="cb-muted hidden text-xs sm:inline">
              {usingList
                ? `${listRecipients.length * copies} emails`
                : recipients.length > 0
                  ? `${totalEmails} ${totalEmails === 1 ? "email" : "emails"}`
                  : ""}
            </span>
          </div>

          <Button
            variant="ink"
            disabled={
              props.busy ||
              (!usingList && recipients.length === 0) ||
              !props.subject.trim() ||
              (props.mailType === "template" && !selectedTemplate) ||
              (props.mailType === "text" && !props.text.trim()) ||
              (props.mailType === "html" && !props.html.trim())
            }
            onClick={props.onSend}
          >
            <Send size={15} />
            {props.busy ? "Sending..." : usingList ? "Send personalized" : copies > 1 ? `Send ${copies}×` : "Send email"}
          </Button>
        </div>
      </section>

      {/* Live Preview */}
      <aside className="cb-pane flex min-w-0 flex-col overflow-hidden xl:sticky xl:top-0 xl:self-start" aria-label="Live preview">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--cb-line)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Eye size={16} />
            <h2 className="text-[14.5px] font-semibold">Live preview</h2>
          </div>
          <span className="cb-well rounded-full px-2.5 py-1 text-xs font-semibold">
            {excelMode
              ? usingList
                ? `Excel / CSV · Row ${Math.min(props.previewIndex, listRecipients.length - 1) + 1}/${listRecipients.length}`
                : "Excel / CSV"
              : MAIL_TYPES.find((type) => type.id === props.mailType)?.label}
          </span>
        </header>
        <div className="bg-[var(--cb-well)] p-3 sm:p-4">
          <div className="overflow-hidden rounded-2xl bg-white text-[#202124] shadow-[0_18px_40px_-24px_rgba(0,0,0,.35)]">
            <div className="border-b border-[#e8eaed] px-5 py-4">
              <p className="truncate text-[17px] font-semibold">{previewSubject.trim() || "No subject"}</p>
              <div className="mt-2.5 flex items-center gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#121212] text-xs font-semibold text-white">
                  {(previewFromName || props.fromEmail || "?").trim().slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 text-[12.5px] leading-4">
                  <p className="truncate">
                    <span className="font-semibold">{previewFromName || props.fromEmail}</span>{" "}
                    <span className="text-[#5f6368]">&lt;{props.fromEmail}&gt;</span>
                  </p>
                  <p className="mt-0.5 truncate text-[#5f6368]">
                    to {previewRow ? recipientEmail(previewRow) : recipients.length ? recipients.join(", ") : props.previewRecipient}
                  </p>
                </div>
              </div>
            </div>
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={previewDocument}
              className="block h-[500px] w-full border-0 bg-white"
            />
            {(props.files.length > 0 || props.includeFooter === "yes") && (
              <div className="grid gap-3 border-t border-[#e8eaed] px-5 py-3.5">
                {props.files.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {props.files.map((file) => (
                      <span key={file.id} className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[#dadce0] px-2.5 py-1 text-xs">
                        <Paperclip size={12} />
                        <span className="truncate font-medium">{file.name}</span>
                        <span className="text-[#5f6368]">{formatSize(file.size)}</span>
                      </span>
                    ))}
                  </div>
                )}
                {props.includeFooter === "yes" && (
                  <p className="border-t border-[#e8eaed] pt-2.5 text-xs text-[#5f6368]">{props.footerText}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
