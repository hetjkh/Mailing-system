import { csvCell, type RecipientRow } from "@/lib/recipient-list";

export type SavedList = {
  id: string;
  name: string;
  columns: string[];
  sourceFile: string;
  contactCount: number;
  segmentCount: number;
  createdAt: string;
  updatedAt: string;
};

export type Contact = {
  id: string;
  listId: string;
  email: string;
  fields: Record<string, string>;
  tags: string[];
  position: number;
};

export type SegmentRule = {
  field: string;
  operator: "equals" | "not_equals" | "contains" | "not_empty" | "empty";
  value: string;
};

export type Segment = {
  id: string;
  listId: string;
  name: string;
  matchMode: "all" | "any";
  rules: SegmentRule[];
};

export type RecipientFile = {
  id: string;
  name: string;
  size: number;
  createdAt: string;
};

export const OPERATOR_LABELS: Record<SegmentRule["operator"], string> = {
  equals: "is",
  not_equals: "is not",
  contains: "contains",
  not_empty: "has a value",
  empty: "is empty",
};

export function contactToRow(contact: Contact): RecipientRow {
  const row: RecipientRow = { ...contact.fields };
  const emailKey = Object.keys(row).find((key) => ["email", "toemail", "recipient", "emailaddress"].includes(key.toLowerCase().replace(/[\s_-]+/g, "")));
  if (emailKey) row[emailKey] = contact.email;
  else row.email = contact.email;
  if (contact.tags.length || !Object.keys(row).some((key) => key.toLowerCase() === "tags")) {
    if (contact.tags.length) {
      const existing = Object.entries(row).find(([key]) => key.toLowerCase() === "tags")?.[1] ?? "";
      const merged = [...existing.split(/[,;|]/).map((item) => item.trim()).filter(Boolean)];
      for (const tag of contact.tags) if (!merged.some((item) => item.toLowerCase() === tag.toLowerCase())) merged.push(tag);
      row.tags = merged.join(", ");
    }
  }
  return row;
}

export function fieldValue(contact: Contact, field: string) {
  if (field === "email") return contact.email;
  if (field === "tags" || field === "__tags") {
    const fromFields = Object.entries(contact.fields).find(([key]) => key.toLowerCase() === "tags")?.[1] ?? "";
    return [...new Set([...contact.tags, ...fromFields.split(/[,;|]/).map((item) => item.trim()).filter(Boolean)])].join(", ");
  }
  const key = Object.keys(contact.fields).find((item) => item.toLowerCase() === field.toLowerCase());
  return key ? contact.fields[key] ?? "" : "";
}

export function ruleMatches(contact: Contact, rule: SegmentRule) {
  const actual = fieldValue(contact, rule.field).trim();
  const expected = rule.value.trim();
  const left = actual.toLowerCase();
  const right = expected.toLowerCase();
  if (rule.field === "tags" || rule.field === "__tags") {
    const tags = actual.split(/[,;|]/).map((item) => item.trim().toLowerCase()).filter(Boolean);
    if (rule.operator === "equals") return tags.includes(right);
    if (rule.operator === "not_equals") return !tags.includes(right);
  }
  switch (rule.operator) {
    case "equals":
      return left === right;
    case "not_equals":
      return left !== right;
    case "contains":
      return left.includes(right);
    case "not_empty":
      return actual.length > 0;
    case "empty":
      return actual.length === 0;
  }
}

export function segmentMatches(contact: Contact, segment: Pick<Segment, "matchMode" | "rules">) {
  const rules = segment.rules.filter((rule) => rule.field);
  if (!rules.length) return true;
  return segment.matchMode === "any" ? rules.some((rule) => ruleMatches(contact, rule)) : rules.every((rule) => ruleMatches(contact, rule));
}

export function groupValues(contacts: Contact[], field: string) {
  const counts = new Map<string, { label: string; count: number }>();
  for (const contact of contacts) {
    const value = fieldValue(contact, field);
    const parts = field === "tags" || field === "__tags" ? value.split(/[,;|]/).map((item) => item.trim()).filter(Boolean) : [value.trim()];
    for (const part of parts.length ? parts : [""]) {
      const key = part.toLowerCase();
      const current = counts.get(key);
      if (current) current.count += 1;
      else counts.set(key, { label: part || "(empty)", count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const ATTACHMENT_COLUMNS = ["recipientattachments", "attachment", "attachments", "attachmentfile", "attachmentfilename", "invoice", "invoicefile", "file", "filename"];

export function normalizeColumn(name: string) {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

export function detectAttachmentColumn(rows: RecipientRow[]) {
  const columns = new Set<string>();
  rows.slice(0, 200).forEach((row) => Object.keys(row).forEach((key) => columns.add(key)));
  for (const preferred of ATTACHMENT_COLUMNS) {
    const match = [...columns].find((column) => normalizeColumn(column) === preferred);
    if (match) return match;
  }
  return "";
}

export function attachmentNames(value: string) {
  return value
    .split(/[;|,]/)
    .map((part) => part.trim().split(/[\\/]/).pop()?.trim() ?? "")
    .filter(Boolean);
}

export function attachmentMatch(rows: RecipientRow[], column: string, files: { name: string }[]) {
  const available = new Set(files.map((file) => file.name.toLowerCase()));
  let matched = 0;
  let recipientsWithFiles = 0;
  const missing = new Map<string, number>();
  for (const row of rows) {
    const names = column ? attachmentNames(row[column] ?? "") : [];
    if (!names.length) continue;
    recipientsWithFiles += 1;
    let all = true;
    for (const name of names) {
      if (!available.has(name.toLowerCase())) {
        all = false;
        missing.set(name, (missing.get(name) ?? 0) + 1);
      }
    }
    if (all) matched += 1;
  }
  return { matched, recipientsWithFiles, missing: [...missing.entries()].map(([name, count]) => ({ name, count })) };
}

export function rowsToCsv(rows: RecipientRow[]) {
  const columns: string[] = [];
  rows.forEach((row) => Object.keys(row).forEach((key) => {
    if (!columns.includes(key)) columns.push(key);
  }));
  return [columns.map(csvCell).join(","), ...rows.map((row) => columns.map((column) => csvCell(row[column] ?? "")).join(","))].join("\n");
}

export function downloadText(filename: string, content: string, type = "text/csv;charset=utf-8") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBytes(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
