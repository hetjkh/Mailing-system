import { EXTRACTED_EMAILS } from "./extracted-emails";

const CITIES = ["Riyadh", "Jeddah", "Dammam", "Dubai", "Abu Dhabi", "Doha", "London", "New York"];
const CUSTOMER_TYPES = ["Business", "Retail", "Enterprise"];
const TAGS = ["vip", "newsletter", "vip;newsletter", "onboarding", "active"];

function csvField(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ").trim();
  if (clean.includes(",") || clean.includes('"')) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function sampleCsvHref(
  kind: "recipient" | "contacts" | "personalized",
  count = EXTRACTED_EMAILS.length,
): string {
  const rows: string[] = [];
  const total = Math.min(count, EXTRACTED_EMAILS.length);

  if (kind === "recipient") {
    rows.push("email,name,copies");
    for (let i = 0; i < total; i++) {
      const entry = EXTRACTED_EMAILS[i]!;
      rows.push(`${csvField(entry.email)},${csvField(entry.company || `Recipient ${i + 1}`)},1`);
    }
  } else if (kind === "contacts") {
    rows.push("email,name,company,city,customer type,tags,attachment");
    for (let i = 0; i < total; i++) {
      const entry = EXTRACTED_EMAILS[i]!;
      const company = entry.company || `Company ${i + 1}`;
      const city = CITIES[i % CITIES.length]!;
      const type = CUSTOMER_TYPES[i % CUSTOMER_TYPES.length]!;
      const tag = TAGS[i % TAGS.length]!;
      rows.push(
        `${csvField(entry.email)},${csvField(company)},${csvField(company)},${city},${type},${tag},invoice-${i + 1}.pdf`,
      );
    }
  } else {
    rows.push("email,name,company name,price");
    for (let i = 0; i < total; i++) {
      const entry = EXTRACTED_EMAILS[i]!;
      const company = entry.company || `Company ${i + 1}`;
      const price = 500 + ((i * 75) % 2500);
      rows.push(`${csvField(entry.email)},${csvField(company)},${csvField(company)},${price}`);
    }
  }

  return `data:text/csv;charset=utf-8,${encodeURIComponent(`${rows.join("\n")}\n`)}`;
}
