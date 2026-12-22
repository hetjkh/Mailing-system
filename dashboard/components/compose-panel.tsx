"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  Code2,
  Eye,
  FileText,
  FolderOpen,
  LayoutTemplate,
  Minus,
  Paperclip,
  PenLine,
  Plus,
  Send,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAX_COPIES, clampCopies } from "@/lib/recipient-list";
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
  return (
    <section className="grid gap-3">
      <div className="flex items-start gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--cb-pill)] text-[12px] font-bold text-[var(--cb-on-pill)]">
          {number}
        </span>
        <div>
          <h3 className="text-[15px] font-semibold leading-7">{title}</h3>
          <p className="cb-muted text-[12.5px]">{hint}</p>
        </div>
      </div>
      <div className="grid gap-3 sm:pl-10">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-3 border-b border-[var(--cb-line)] py-2">
      <span className="cb-muted text-[13px] font-semibold">{label}</span>
      {children}
    </label>
  );
}

const lineInput =
  "min-w-0 w-full bg-transparent py-1 text-[14px] outline-none placeholder:text-[var(--cb-faint)]";

export function ComposePanel(props: ComposePanelProps) {
  const [moreOpen, setMoreOpen] = useState(false);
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
    props.setMailType(type);
    if (type === "template" && !props.selectedDesign && props.designs[0]) props.onSelectDesign(props.designs[0].templateId);
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)]">
      <section className="cb-pane grid content-start gap-7 p-5 sm:p-6" aria-label="Compose email">
        <header>
          <h2 className="text-[20px] font-semibold tracking-[-0.02em]">New email</h2>
          <p className="cb-muted mt-1 text-sm">Choose the type of email, fill in who receives it, and check the preview before you send.</p>
        </header>

        <div role="tablist" aria-label="Type of email" className="grid gap-2 sm:grid-cols-3">
          {MAIL_TYPES.map((type) => {
            const active = props.mailType === type.id;
            const Icon = type.id === "text" ? PenLine : type.id === "html" ? Code2 : LayoutTemplate;
            return (
              <button
                key={type.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => chooseType(type.id)}
                className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${
                  active
                    ? "border-[var(--cb-primary)] bg-[var(--cb-pill)] text-[var(--cb-on-pill)]"
                    : "border-[var(--cb-line)] bg-[var(--cb-surface)] hover:bg-[var(--cb-well)]"
                }`}
              >
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${active ? "bg-white/15" : "bg-[var(--cb-well)]"}`}>
                  <Icon size={18} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{type.label}</span>
                  <span className={`block truncate text-xs ${active ? "opacity-75" : "cb-muted"}`}>{type.hint}</span>
                </span>
              </button>
            );
          })}
        </div>

        <Step number={1} title="Who is it for?" hint="Enter the recipient and the subject they will see.">
          <div className="rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] px-4">
            <Row label="To">
              <input
                className={lineInput}
                value={usingList ? `${listRecipients.length} recipients from ${props.listFile || "the uploaded list"}` : props.recipient}
                readOnly={usingList}
                disabled={usingList}
                onChange={(e) => props.setRecipient(e.target.value)}
                placeholder="customer@example.com"
                autoComplete="off"
              />
            </Row>
            <Row label="Subject">
              <input
                ref={subjectRef}
                className={`${lineInput} font-semibold`}
                value={props.subject}
                onChange={(e) => props.setSubject(e.target.value)}
                onFocus={() => setInsertTarget("subject")}
                placeholder="What is this email about? You can add variables such as {{name}}"
              />
            </Row>
            <div className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-3 py-2">
              <span className="cb-muted text-[13px] font-semibold">From</span>
              <span className="truncate text-[14px]">
                {props.fromName ? `${props.fromName} · ` : ""}
                {props.fromEmail}
              </span>
            </div>
          </div>
          {recipients.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {recipients.map((email, index) => (
                <span key={`${email}-${index}`} className="cb-well rounded-full px-2.5 py-1 text-xs font-semibold">
                  {email}
                </span>
              ))}
            </div>
          )}
          <p className="cb-faint -mt-1 text-xs">
            {usingList
              ? "The uploaded list supplies the recipients. Remove the list to enter addresses here."
              : "To send to more than one person, separate the addresses with commas."}
          </p>

          <div className="cb-well flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <div>
              <p className="text-sm font-semibold">Send this email more than once</p>
              <p className="cb-muted text-xs">Each recipient gets the same email this many times.</p>
            </div>
            <div className="flex items-center gap-1 rounded-full bg-[var(--cb-surface)] p-1 shadow-[inset_0_0_0_1px_var(--cb-line)]">
              <button
                type="button"
                aria-label="Send fewer times"
                className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-well)] disabled:opacity-30"
                disabled={copies <= 1}
                onClick={() => props.setCopies(clampCopies(copies - 1))}
              >
                <Minus size={15} />
              </button>
              <input
                aria-label="Number of times to send"
                type="number"
                min={1}
                max={MAX_COPIES}
                value={copies}
                onChange={(e) => props.setCopies(clampCopies(e.target.value))}
                className="w-12 bg-transparent text-center text-[15px] font-semibold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <button
                type="button"
                aria-label="Send more times"
                className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--cb-well)] disabled:opacity-30"
                disabled={copies >= MAX_COPIES}
                onClick={() => props.setCopies(clampCopies(copies + 1))}
              >
                <Plus size={15} />
              </button>
            </div>
          </div>
        </Step>

        <Step
          number={2}
          title={props.mailType === "text" ? "Write the plain text message" : props.mailType === "html" ? "Write the HTML email" : "Choose a template"}
          hint={
            props.mailType === "text"
              ? "The recipient receives this as plain text."
              : props.mailType === "html"
                ? "Write or paste HTML. The preview shows how it will look."
                : "Pick a saved template and fill in its placeholders."
          }
        >
          {props.mailType === "text" && (
            <div className="grid gap-2">
              <textarea
                ref={textRef}
                className="cb-input min-h-52 resize-y text-[15px] leading-6"
                value={props.text}
                onChange={(e) => props.setText(e.target.value)}
                onFocus={() => setInsertTarget("message")}
                placeholder="Type your message here..."
                aria-label="Plain text message"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="cb-faint">{props.text.length} characters</span>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={props.includeFooter === "yes"}
                    onChange={(e) => props.setIncludeFooter(e.target.checked ? "yes" : "no")}
                  />
                  Add the account footer
                </label>
              </div>
            </div>
          )}

          {props.mailType === "html" && (
            <div className="grid gap-2">
              <textarea
                ref={htmlRef}
                className="cb-input min-h-60 resize-y font-mono text-xs leading-5"
                value={props.html}
                onFocus={() => setInsertTarget("message")}
                onChange={(e) => props.setHtml(e.target.value)}
                placeholder={'<h1>Hello</h1>\n<p>Write your HTML email here.</p>'}
                aria-label="HTML email"
                spellCheck={false}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="cb-faint text-xs">Use standard HTML tags such as headings, paragraphs, links, and tables.</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="cb-btn"
                    onClick={() =>
                      props.setHtml(
                        '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#202124;">\n  <h1 style="font-size:24px;margin:0 0 12px;">Hello {{name}}</h1>\n  <p style="font-size:15px;line-height:1.6;margin:0 0 18px;">Write your message here.</p>\n  <a href="https://example.com" style="display:inline-block;background:#121212;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;">Learn more</a>\n</div>',
                      )
                    }
                  >
                    Insert sample HTML
                  </button>
                  {props.text.trim() && (
                    <button type="button" className="cb-btn" onClick={() => props.setHtml(textToHtml(props.text))}>
                      Use plain text as HTML
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {props.mailType === "template" && (
          <>
          <div className="cb-scroll -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {props.designs.map((design) => (
              <button
                key={design.templateId}
                type="button"
                onClick={() => props.onSelectDesign(design.templateId)}
                className={`flex min-w-[132px] max-w-[150px] shrink-0 flex-col items-start gap-2 rounded-2xl border p-3 text-left transition ${
                  props.selectedDesign === design.templateId
                    ? "border-[var(--cb-primary)] bg-[var(--cb-surface)]"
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
                <span className="w-full break-words text-[13px] font-semibold leading-4">{design.label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={props.onCreateDesign}
              className="flex min-w-[132px] shrink-0 flex-col items-start gap-2 rounded-2xl border border-dashed border-[var(--cb-line-2)] p-3 text-left transition hover:bg-[var(--cb-well)]"
            >
              <span className="grid h-16 w-full place-items-center rounded-xl">
                <LayoutTemplate size={20} />
              </span>
              <span className="text-[13px] font-semibold">Create a design</span>
            </button>
          </div>

          {props.designs.length === 0 && (
            <p className="cb-muted text-sm">There are no saved templates yet. Create one from the Templates tab.</p>
          )}

          {selectedTemplate && (
            <div className="grid gap-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface)] p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm">
                  <span className="cb-muted text-[12.5px] font-semibold">Template ID</span>
                  <input className="cb-input font-mono text-xs" value={selectedTemplate.templateId} readOnly />
                </label>
                <label className="grid gap-1.5 text-sm">
                  <span className="cb-muted text-[12.5px] font-semibold">Template group ID</span>
                  <input
                    className="cb-input font-mono text-xs"
                    value={props.templateGroupId}
                    onChange={(e) => props.setTemplateGroupId(e.target.value)}
                    placeholder={selectedTemplate.groupId ? selectedTemplate.groupId : "Optional"}
                  />
                </label>
              </div>
              <p className="text-sm">
                <span className="font-semibold">{selectedLabel}</span>
                <span className="cb-muted"> is selected. Its content is shown in the preview.</span>
              </p>
              {placeholders.length > 0 ? (
                <div className="grid gap-3">
                  <div>
                    <p className="text-sm font-semibold">Placeholder values</p>
                    <p className="cb-muted text-xs">
                      {usingList
                        ? "Values matched to the uploaded list come from each recipient's row."
                        : "These values replace the matching placeholders in the template."}
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {placeholders.map((key) => (
                      <label key={key} className="grid gap-1.5 text-sm">
                        <span className="font-mono text-xs font-semibold">{`{{${key}}}`}</span>
                        <input
                          className="cb-input"
                          value={resolvedValues[key] ?? ""}
                          readOnly={usingList && Boolean(mapping[key])}
                          onChange={(e) => props.setTemplateValues({ ...props.templateValues, [key]: e.target.value })}
                          placeholder={`Value for ${key}`}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="cb-muted text-sm">This template has no placeholders to fill in.</p>
              )}
            </div>
          )}
          </>
          )}
        </Step>

        {props.recipientSources}

        <PersonalizationPanel
          rows={props.listRows}
          fileName={props.listFile}
          error={props.listError}
          onLoad={props.onLoadList}
          onClear={props.onClearList}
          variables={usedVariables}
          mapping={mapping}
          onMappingChange={props.onMappingChange}
          customVariables={props.customVariables}
          onAddCustomVariable={props.onAddCustomVariable}
          onInsert={insertVariable}
          insertTarget={insertTarget}
          onInsertTargetChange={setInsertTarget}
          previewIndex={props.previewIndex}
          onPreviewIndexChange={props.onPreviewIndexChange}
          previewValues={listValues}
          showFromName
        />
        {props.mailType === "template" && insertTarget === "message" && (
          <p className="cb-faint -mt-2 text-xs">
            The template content is edited on the Templates tab. Variables inserted here while Template is selected go into the subject.
          </p>
        )}

        <Step number={3} title="Add files" hint="Optional. Attach one or more files.">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              props.onAddFiles(e.dataTransfer.files, false);
            }}
            className={`grid justify-items-center gap-3 rounded-2xl border border-dashed px-4 py-6 text-center transition ${
              dragging ? "border-[var(--cb-primary)] bg-[var(--cb-well)]" : "border-[var(--cb-line-2)]"
            }`}
          >
            <span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--cb-well)]">
              <Upload size={19} />
            </span>
            <p className="text-sm">
              <span className="font-semibold">Drop files here</span>
              <span className="cb-muted"> or choose them from your computer</span>
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <label className="cb-btn cb-btn-ink cursor-pointer">
                <Paperclip size={15} />
                {props.files.length ? "Add more files" : "Choose files"}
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
              <label className="cb-btn cursor-pointer">
                <FolderOpen size={15} />
                Choose a folder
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
            </div>
            <p className="cb-faint text-xs">PDF, Word, Excel, CSV, images, text, and ZIP. Up to 2 MB per file.</p>
          </div>
          {props.uploadError && <p className="text-sm text-[var(--cb-down)]">{props.uploadError}</p>}
          {props.files.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2">
              {props.files.map((file) => (
                <li key={file.id} className="cb-well flex items-center gap-3 rounded-xl px-3 py-2 text-sm">
                  <FileText size={17} className="shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{file.name}</span>
                    <span className="cb-muted block text-xs">{formatSize(file.size)}</span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--cb-surface)]"
                    onClick={() => props.onRemoveFile(file.id)}
                  >
                    <X size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {props.files.length > 1 && (
            <button type="button" className="justify-self-start text-sm font-semibold underline underline-offset-4" onClick={props.onRemoveAllFiles}>
              Remove all files
            </button>
          )}
          {totalSize > 2 * 1024 * 1024 && (
            <p className="text-sm text-[var(--cb-down)]">The attached files together are larger than 2 MB. Remove some files before sending.</p>
          )}
        </Step>

        <div className="rounded-2xl border border-[var(--cb-line)]">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold"
            onClick={() => setMoreOpen((value) => !value)}
            aria-expanded={moreOpen}
          >
            More options
            <ChevronDown size={16} className={`transition ${moreOpen ? "rotate-180" : ""}`} />
          </button>
          {moreOpen && (
            <div className="grid gap-3 border-t border-[var(--cb-line)] p-4 md:grid-cols-2">
              <label className="grid gap-1.5 text-sm">
                <span className="cb-muted text-[12.5px] font-semibold">Send from</span>
                <select className="cb-input" value={props.fromEmail} onChange={(e) => props.setFromEmail(e.target.value)}>
                  {props.fromAddresses.map((email) => (
                    <option key={email} value={email}>
                      {email}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="cb-muted text-[12.5px] font-semibold">Sender name</span>
                <input
                  ref={fromNameRef}
                  className="cb-input"
                  value={props.fromName}
                  onChange={(e) => props.setFromName(e.target.value)}
                  onFocus={() => setInsertTarget("fromName")}
                />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="cb-muted text-[12.5px] font-semibold">Replies go to</span>
                <select className="cb-input" value={props.replyTo} onChange={(e) => props.setReplyTo(e.target.value)}>
                  {props.replyAddresses.map((email) => (
                    <option key={email} value={email}>
                      {email}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="cb-muted text-[12.5px] font-semibold">Add the account footer</span>
                <select className="cb-input" value={props.includeFooter} onChange={(e) => props.setIncludeFooter(e.target.value)}>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <button type="button" className="justify-self-start text-sm font-semibold underline underline-offset-4 md:col-span-2" onClick={props.onImportList}>
                Send to a list from Excel instead
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cb-line)] pt-5">
          <p className="cb-muted text-sm">
            {usingList
              ? `Will send ${listRecipients.length * copies} personalized ${listRecipients.length * copies === 1 ? "email" : "emails"} to ${listRecipients.length} ${listRecipients.length === 1 ? "recipient" : "recipients"} from the list.`
              : recipients.length === 0
                ? "Add a recipient to send."
                : `Will send ${totalEmails} ${totalEmails === 1 ? "email" : "emails"} to ${recipients.length} ${recipients.length === 1 ? "recipient" : "recipients"}.`}
          </p>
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
            {props.busy ? "Sending..." : usingList ? "Send personalized emails" : copies > 1 ? `Send ${copies} times` : "Send email"}
          </Button>
        </div>
      </section>

      <aside className="cb-pane flex min-w-0 flex-col overflow-hidden xl:sticky xl:top-0 xl:self-start" aria-label="Live preview">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--cb-line)] px-5 py-4">
          <div className="flex items-center gap-2">
            <Eye size={17} />
            <h2 className="text-[15px] font-semibold">Live preview</h2>
          </div>
          <span className="cb-well rounded-full px-2.5 py-1 text-xs font-semibold">
            {MAIL_TYPES.find((type) => type.id === props.mailType)?.label} email
          </span>
        </header>
        <div className="bg-[var(--cb-well)] p-3 sm:p-4">
          <div className="overflow-hidden rounded-2xl bg-white text-[#202124] shadow-[0_18px_40px_-24px_rgba(0,0,0,.35)]">
            <div className="border-b border-[#e8eaed] px-5 py-4">
              <p className="truncate text-[18px] font-semibold">{previewSubject.trim() || "No subject"}</p>
              <div className="mt-3 flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#121212] text-sm font-semibold text-white">
                  {(previewFromName || props.fromEmail || "?").trim().slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 text-[13px] leading-5">
                  <p className="truncate">
                    <span className="font-semibold">{previewFromName || props.fromEmail}</span>{" "}
                    <span className="text-[#5f6368]">&lt;{props.fromEmail}&gt;</span>
                  </p>
                  <p className="truncate text-[#5f6368]">
                    to {previewRow ? recipientEmail(previewRow) : recipients.length ? recipients.join(", ") : props.previewRecipient}
                  </p>
                </div>
              </div>
            </div>
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={previewDocument}
              className="block h-[560px] w-full border-0 bg-white"
            />
            {(props.files.length > 0 || props.includeFooter === "yes") && (
              <div className="grid gap-3 border-t border-[#e8eaed] px-5 py-4">
                {props.files.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {props.files.map((file) => (
                      <span key={file.id} className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[#dadce0] px-3 py-1.5 text-xs">
                        <Paperclip size={13} />
                        <span className="truncate font-medium">{file.name}</span>
                        <span className="text-[#5f6368]">{formatSize(file.size)}</span>
                      </span>
                    ))}
                  </div>
                )}
                {props.includeFooter === "yes" && (
                  <p className="border-t border-[#e8eaed] pt-3 text-xs text-[#5f6368]">{props.footerText}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
