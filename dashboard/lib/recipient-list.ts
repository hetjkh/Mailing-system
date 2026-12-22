export type RecipientRow = Record<string, string>;

export const MAX_COPIES = 100;

const EMAIL_HEADERS = ["toemail", "email", "recipient", "e-mail", "emailaddress", "mail", "to"];

function normalizeHeader(header: string) {
  return header.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

export function csvCell(value: string) {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function parseCsvText(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const text = content.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const delimiter = firstLine.includes(",") ? "," : firstLine.includes("\t") ? "\t" : firstLine.includes(";") ? ";" : ",";
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((item) => item.some((value) => value.trim()));
}

export function tableToRows(table: string[][]): RecipientRow[] {
  if (!table.length) return [];
  const first = table[0]!.map((value) => String(value ?? "").trim());
  const hasHeader = first.some((value) => EMAIL_HEADERS.includes(normalizeHeader(value))) || !first.some((value) => value.includes("@"));
  const headers = hasHeader ? first.map((value, index) => value || `column${index + 1}`) : first.map((_, index) => (index === 0 ? "toEmail" : `column${index + 1}`));
  const body = hasHeader ? table.slice(1) : table;
  return body
    .map((values) => {
      const row: RecipientRow = {};
      headers.forEach((header, index) => {
        row[header] = String(values[index] ?? "").trim();
      });
      return row;
    })
    .filter((row) => Object.values(row).some(Boolean));
}

async function inflateRaw(data: Uint8Array) {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("This file is not a valid Excel workbook.");
  const entries = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  const decoder = new TextDecoder();
  for (let i = 0; i < entries; i += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.subarray(start, start + compressedSize);
    if (method === 0) files.set(name, compressed);
    else if (method === 8) files.set(name, await inflateRaw(compressed));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function columnIndex(reference: string) {
  const letters = reference.replace(/[0-9]/g, "");
  let index = 0;
  for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64;
  return Math.max(0, index - 1);
}

function xmlText(node: Element) {
  return Array.from(node.getElementsByTagName("t"))
    .map((item) => item.textContent ?? "")
    .join("");
}

async function readXlsx(buffer: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buffer);
  const decoder = new TextDecoder();
  const parser = new DOMParser();
  const workbookXml = files.get("xl/workbook.xml");
  let sheetPath = "xl/worksheets/sheet1.xml";
  if (workbookXml && files.has("xl/_rels/workbook.xml.rels")) {
    const workbook = parser.parseFromString(decoder.decode(workbookXml), "application/xml");
    const rels = parser.parseFromString(decoder.decode(files.get("xl/_rels/workbook.xml.rels")), "application/xml");
    const firstSheet = workbook.getElementsByTagName("sheet")[0];
    const relationId = firstSheet?.getAttribute("r:id");
    const relation = Array.from(rels.getElementsByTagName("Relationship")).find((item) => item.getAttribute("Id") === relationId);
    const target = relation?.getAttribute("Target");
    if (target) sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  }
  const sheetFile = files.get(sheetPath) ?? files.get("xl/worksheets/sheet1.xml");
  if (!sheetFile) throw new Error("No worksheet was found in this Excel file.");

  const shared: string[] = [];
  const sharedFile = files.get("xl/sharedStrings.xml");
  if (sharedFile) {
    const doc = parser.parseFromString(decoder.decode(sharedFile), "application/xml");
    for (const item of Array.from(doc.getElementsByTagName("si"))) shared.push(xmlText(item));
  }

  const sheet = parser.parseFromString(decoder.decode(sheetFile), "application/xml");
  const table: string[][] = [];
  for (const row of Array.from(sheet.getElementsByTagName("row"))) {
    const values: string[] = [];
    for (const cell of Array.from(row.getElementsByTagName("c"))) {
      const index = columnIndex(cell.getAttribute("r") ?? "");
      const type = cell.getAttribute("t");
      let value = "";
      if (type === "inlineStr") value = xmlText(cell);
      else {
        const raw = cell.getElementsByTagName("v")[0]?.textContent ?? "";
        value = type === "s" ? (shared[Number(raw)] ?? "") : raw;
      }
      while (values.length < index) values.push("");
      values[index] = value;
    }
    table.push(values);
  }
  return table.filter((row) => row.some((value) => value.trim()));
}

export async function readRecipientFile(file: File): Promise<{ rows: RecipientRow[]; format: "csv" | "jsonl"; content?: string }> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".jsonl")) return { rows: [], format: "jsonl", content: await file.text() };
  if (name.endsWith(".xlsx")) return { rows: tableToRows(await readXlsx(await file.arrayBuffer())), format: "csv" };
  if (name.endsWith(".xls")) {
    throw new Error("Older .xls files are not supported. Save the sheet as .xlsx or .csv and import it again.");
  }
  if (name.endsWith(".csv") || name.endsWith(".txt")) {
    return { rows: tableToRows(parseCsvText(await file.text())), format: "csv" };
  }
  throw new Error("Choose an Excel (.xlsx), CSV, or JSONL file.");
}

export function recipientEmail(row: RecipientRow) {
  for (const [key, value] of Object.entries(row)) {
    if (EMAIL_HEADERS.includes(normalizeHeader(key)) && value) return value;
  }
  return Object.values(row).find((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) ?? "";
}

export function recipientName(row: RecipientRow) {
  for (const [key, value] of Object.entries(row)) {
    if (["name", "fullname", "firstname", "customername"].includes(normalizeHeader(key))) return value;
  }
  return "";
}

function pick(row: RecipientRow, names: string[]) {
  for (const [key, value] of Object.entries(row)) {
    if (names.includes(normalizeHeader(key)) && value) return value;
  }
  return "";
}

export function clampCopies(value: unknown) {
  const number = Math.floor(Number(value));
  if (!Number.isFinite(number) || number < 1) return 1;
  return Math.min(MAX_COPIES, number);
}

export function buildCampaignCsv(
  rows: RecipientRow[],
  options: {
    copies: number;
    subject: string;
    html: string;
    text: string;
    templateId: string;
    fromName: string;
    includeFooter: string;
    personalize?: (value: string, row: RecipientRow, html: boolean) => string;
    valuesFor?: (row: RecipientRow) => Record<string, string>;
    attachments?: { name: string; attachmentData: string }[];
    fromEmail?: string;
    replyTo?: string;
    recipientAttachmentColumn?: string;
  },
) {
  const lines: string[] = [];
  const stamp = Date.now();
  let count = 0;
  rows.forEach((row, index) => {
    const email = recipientEmail(row);
    if (!email) return;
    const name = recipientName(row);
    const copies = clampCopies(pick(row, ["copies", "times", "repeat", "count"]) || options.copies);
    const values: Record<string, string> = { name, email };
    for (const [key, value] of Object.entries(row)) {
      values[key] = value;
      values[normalizeHeader(key) || key] = value;
      values[key.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")] = value;
    }
    Object.assign(values, options.valuesFor?.(row) ?? {});
    for (let copy = 1; copy <= copies; copy += 1) {
      const fill = (value: string, html = false) =>
        options.personalize
          ? options.personalize(value, row, html)
          : value.replaceAll("{{name}}", name).replaceAll("{{email}}", email).replaceAll("{name}", name).replaceAll("{email}", email);
      const rowTemplate = row.abContentOverride === "yes" ? "" : pick(row, ["templateid"]) || options.templateId;
      lines.push(
        JSON.stringify({
          toEmail: email,
          custRef: pick(row, ["custref"]) ? `${pick(row, ["custref"])}-${copy}` : `list${stamp}${index}x${copy}`,
          subject: fill(pick(row, ["subject"]) || options.subject || "Message"),
          text: fill(pick(row, ["text", "msgplain"]) || options.text),
          html: rowTemplate ? "" : fill(pick(row, ["html", "msghtml"]) || options.html, true),
          templateId: rowTemplate,
          name,
          fromName: fill(pick(row, ["fromname"]) || options.fromName),
          fromEmail: options.fromEmail || "",
          replyTo: options.replyTo || "",
          includeFooter: pick(row, ["includefooter"]) || options.includeFooter,
          templateValues: JSON.stringify(values),
          ...(options.attachments?.length ? { attachments: JSON.stringify(options.attachments) } : {}),
          ...(options.recipientAttachmentColumn && row[options.recipientAttachmentColumn]
            ? { recipientAttachments: row[options.recipientAttachmentColumn] }
            : {}),
          ...(row.abVariant === "A" || row.abVariant === "B" ? { abVariant: row.abVariant } : {}),
        }),
      );
      count += 1;
    }
  });
  return { content: lines.join("\n"), count };
}
