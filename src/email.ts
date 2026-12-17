const EMAIL_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function isValidEmail(value: string): boolean {
  if (!value || value.length > 254) return false;
  if (value.includes(" ") || value.includes("..")) return false;
  return EMAIL_RE.test(value);
}

export function splitRecipients(value: unknown): string[] {
  if (typeof value === "string") {
    return value
      .split(/[;,]/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => splitRecipients(item));
  }
  return [];
}
