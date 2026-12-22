import { recipientEmail, type RecipientRow } from "./recipient-list";

export type VariableMapping = Record<string, string>;

export type VariableInfo = {
  key: string;
  token: string;
  column: string;
  label: string;
};

const DEFAULT_VARIABLES = ["name", "email", "company_name", "price"];

const ALIASES: Record<string, string[]> = {
  name: ["fullname", "firstname", "customername", "recipientname", "contactname"],
  email: ["toemail", "recipient", "emailaddress", "mail", "to"],
  companyname: ["company", "organisation", "organization", "businessname"],
  price: ["amount", "cost", "total"],
};

export function normalizeVariable(value: string) {
  return value.trim().toLowerCase().replace(/[\s_.-]+/g, "");
}

export function variableKey(header: string) {
  const key = header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return key || "column";
}

export function listColumns(rows: RecipientRow[]) {
  const columns: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!columns.includes(key)) columns.push(key);
    }
  }
  return columns;
}

export function columnsAsVariables(columns: string[]): VariableInfo[] {
  const used = new Set<string>();
  return columns.map((column) => {
    let key = variableKey(column);
    let suffix = 2;
    while (used.has(key)) {
      key = `${variableKey(column)}_${suffix}`;
      suffix += 1;
    }
    used.add(key);
    return { key, token: `{{${key}}}`, column, label: column };
  });
}

export function defaultVariables(): VariableInfo[] {
  return DEFAULT_VARIABLES.map((key) => ({
    key,
    token: `{{${key}}}`,
    column: "",
    label: key.replaceAll("_", " "),
  }));
}

export function findVariables(...sources: string[]) {
  const found: string[] = [];
  const seen = new Set<string>();
  const source = sources
    .join("\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");
  const add = (raw: string) => {
    const key = raw.trim();
    if (!key || seen.has(normalizeVariable(key))) return;
    seen.add(normalizeVariable(key));
    found.push(key);
  };
  for (const match of source.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
    const name = match[1]!.trim();
    if (name.startsWith("#") || name.startsWith("/") || name === "else") continue;
    add(name.split("|")[0]!);
  }
  for (const match of source.matchAll(/(?<!\{)\{([A-Za-z][A-Za-z0-9_ .-]*)\}(?!\})/g)) add(match[1]!);
  for (const name of conditionVariables(source)) add(name);
  return found;
}

export function autoMapColumn(variable: string, columns: string[]) {
  const wanted = normalizeVariable(variable);
  const exact = columns.find((column) => normalizeVariable(column) === wanted);
  if (exact) return exact;
  const aliases = ALIASES[wanted] ?? [];
  return columns.find((column) => aliases.includes(normalizeVariable(column))) ?? "";
}

export function resolveMapping(variables: string[], columns: string[], overrides: VariableMapping) {
  const mapping: VariableMapping = {};
  for (const variable of variables) {
    const override = overrides[variable];
    if (override !== undefined) {
      mapping[variable] = columns.includes(override) ? override : "";
      continue;
    }
    mapping[variable] = autoMapColumn(variable, columns);
  }
  return mapping;
}

export function valuesForRow(
  row: RecipientRow,
  variables: string[],
  mapping: VariableMapping,
  columnVariables: VariableInfo[],
) {
  const values: Record<string, string> = {};
  for (const item of columnVariables) {
    values[item.key] = row[item.column] ?? "";
    values[item.column] = row[item.column] ?? "";
  }
  const email = recipientEmail(row);
  if (email && values.email === undefined) values.email = email;
  for (const variable of variables) {
    const column = mapping[variable];
    if (column && row[column] !== undefined) values[variable] = row[column] ?? "";
  }
  return values;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function lookupValue(values: Record<string, string>, variable: string) {
  if (Object.prototype.hasOwnProperty.call(values, variable)) return values[variable];
  const wanted = normalizeVariable(variable);
  const match = Object.keys(values).find((key) => normalizeVariable(key) === wanted);
  return match === undefined ? undefined : values[match];
}

export function conditionMatches(condition: string, lookup: (name: string) => string | undefined) {
  const match = /^\s*(.+?)(?:\s*(==|!=|=)\s*|\s+(contains)\s+)(.*?)\s*$/.exec(condition) ?? /^\s*(.+?)\s*$/.exec(condition);
  if (!match) return false;
  const actual = (lookup(match[1]!) ?? "").trim();
  const operator = match.length > 2 ? match[2] || match[3] : undefined;
  const expected = (match[4] ?? "").replace(/^["']|["']$/g, "").trim();
  if (!operator) return actual.length > 0;
  if (operator === "contains") return actual.toLowerCase().includes(expected.toLowerCase());
  if (operator === "!=") return actual.toLowerCase() !== expected.toLowerCase();
  return actual.toLowerCase() === expected.toLowerCase();
}

export function applyConditions(source: string, lookup: (name: string) => string | undefined) {
  let result = source;
  for (let pass = 0; pass < 5 && result.includes("{{#if"); pass += 1) {
    result = result.replace(
      /\{\{#if\s+([^{}]+?)\s*\}\}((?:(?!\{\{#if)[\s\S])*?)(?:\{\{else\}\}((?:(?!\{\{#if)[\s\S])*?))?\{\{\/if\}\}/g,
      (_match, condition: string, yes: string, no?: string) => (conditionMatches(condition, lookup) ? yes : no ?? ""),
    );
  }
  return result;
}

export function applyPersonalization(
  source: string,
  values: Record<string, string>,
  options?: { html?: boolean; fallbacks?: Record<string, string> },
) {
  const conditioned = applyConditions(source, (name) => lookupValue(values, name));
  const replace = (match: string, raw: string) => {
    const [namePart, ...fallbackParts] = raw.split("|");
    const name = namePart!.trim();
    const inlineFallback = fallbackParts.length ? fallbackParts.join("|").trim() : undefined;
    const configured = options?.fallbacks ? lookupValue(options.fallbacks, name) : undefined;
    const fallback = inlineFallback ?? (configured || undefined);
    const value = lookupValue(values, name);
    if (value === undefined || (value.trim() === "" && fallback !== undefined)) {
      if (fallback !== undefined) return options?.html ? escapeHtml(fallback) : fallback;
      return match;
    }
    return options?.html ? escapeHtml(value) : value;
  };
  return conditioned
    .replace(/\{\{\s*([^{}]+?)\s*\}\}/g, replace)
    .replace(/(?<!\{)\{([A-Za-z][A-Za-z0-9_ .-]*)\}(?!\})/g, replace);
}

export function unresolvedVariables(source: string, values: Record<string, string>) {
  return findVariables(source).filter((variable) => lookupValue(values, variable) === undefined);
}

export function variableName(raw: string) {
  return raw.split("|")[0]!.trim();
}

export function conditionVariables(source: string) {
  const names: string[] = [];
  for (const match of source.matchAll(/\{\{#if\s+([^{}]+?)\s*\}\}/g)) {
    const condition = /^\s*(.+?)(?:\s*(?:==|!=|=)\s*|\s+contains\s+).*$/.exec(match[1]!) ?? /^\s*(.+?)\s*$/.exec(match[1]!);
    if (condition?.[1] && !names.includes(condition[1].trim())) names.push(condition[1].trim());
  }
  return names;
}

export function isValidRecipientEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

export type ListCheck = {
  total: number;
  valid: number;
  invalid: { row: number; value: string }[];
  duplicates: { row: number; value: string }[];
  missing: number;
};

export function checkRecipientList(rows: RecipientRow[]): ListCheck {
  const invalid: ListCheck["invalid"] = [];
  const duplicates: ListCheck["duplicates"] = [];
  const seen = new Set<string>();
  let valid = 0;
  let missing = 0;
  rows.forEach((row, index) => {
    const email = recipientEmail(row).trim();
    if (!email) {
      missing += 1;
      invalid.push({ row: index + 1, value: "(empty)" });
      return;
    }
    if (!isValidRecipientEmail(email)) {
      invalid.push({ row: index + 1, value: email });
      return;
    }
    const key = email.toLowerCase();
    if (seen.has(key)) {
      duplicates.push({ row: index + 1, value: email });
      return;
    }
    seen.add(key);
    valid += 1;
  });
  return { total: rows.length, valid, invalid, duplicates, missing };
}

export function cleanRecipientList(rows: RecipientRow[], options: { removeInvalid: boolean; removeDuplicates: boolean }) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const email = recipientEmail(row).trim();
    const valid = isValidRecipientEmail(email);
    if (options.removeInvalid && !valid) return false;
    if (!valid) return true;
    const key = email.toLowerCase();
    if (options.removeDuplicates && seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
