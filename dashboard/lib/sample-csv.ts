const FIRST_NAMES = [
  "Alex", "Sam", "Jordan", "Taylor", "Morgan", "Casey", "Riley", "Avery", "Quinn", "Jamie",
  "Liam", "Noah", "Emma", "Olivia", "Sophia", "Mason", "Lucas", "Aria", "Ethan", "Maya",
];

const COMPANIES = [
  "Northwind Traders", "Contoso", "Unicorn Global", "Dessin Foundry", "Apex Logistics",
  "Vertex Cloud", "Horizon Retail", "Meridian Tech", "Crescent Labs", "Summit Systems",
];

const CITIES = ["Riyadh", "Jeddah", "Dammam", "Dubai", "Abu Dhabi", "Doha", "London", "New York"];
const CUSTOMER_TYPES = ["Business", "Retail", "Enterprise"];
const TAGS = ["vip", "newsletter", "vip;newsletter", "onboarding", "active"];

export function sampleCsvHref(kind: "recipient" | "contacts" | "personalized", count = 100): string {
  const rows: string[] = [];

  if (kind === "recipient") {
    rows.push("email,name,copies");
    for (let i = 1; i <= count; i++) {
      const name = `${FIRST_NAMES[(i - 1) % FIRST_NAMES.length]} ${i}`;
      rows.push(`user${i}@example.com,${name},1`);
    }
  } else if (kind === "contacts") {
    rows.push("email,name,company,city,customer type,tags,attachment");
    for (let i = 1; i <= count; i++) {
      const name = `${FIRST_NAMES[(i - 1) % FIRST_NAMES.length]} ${i}`;
      const company = COMPANIES[(i - 1) % COMPANIES.length];
      const city = CITIES[(i - 1) % CITIES.length];
      const type = CUSTOMER_TYPES[(i - 1) % CUSTOMER_TYPES.length];
      const tag = TAGS[(i - 1) % TAGS.length];
      rows.push(`user${i}@example.com,${name},${company},${city},${type},${tag},invoice-${i}.pdf`);
    }
  } else {
    rows.push("email,name,company name,price");
    for (let i = 1; i <= count; i++) {
      const name = `${FIRST_NAMES[(i - 1) % FIRST_NAMES.length]} ${i}`;
      const company = COMPANIES[(i - 1) % COMPANIES.length];
      const price = 500 + ((i * 75) % 2500);
      rows.push(`user${i}@example.com,${name},${company},${price}`);
    }
  }

  return `data:text/csv;charset=utf-8,${encodeURIComponent(`${rows.join("\n")}\n`)}`;
}
