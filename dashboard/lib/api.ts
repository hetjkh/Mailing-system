export type Json = Record<string, unknown> | unknown[] | string | number | boolean | null;

async function parse(res: Response): Promise<Json> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as Json;
  } catch {
    return text;
  }
}

export async function gateway(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    adminKey?: string;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.adminKey) headers.authorization = `Bearer ${options.adminKey}`;

  const res = await fetch(`/gateway${path}`, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return { status: res.status, data: await parse(res) };
}
