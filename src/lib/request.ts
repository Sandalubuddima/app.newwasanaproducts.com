import type { Dictionary } from "@/i18n";

export type RequestResult = { ok: true; data: unknown } | { ok: false; code?: string; message: string; fields: string[] };

/** Calls our API and turns error codes into text the user can read. */
export async function sendJson(t: Dictionary, method: string, url: string, body?: unknown): Promise<RequestResult> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, message: t.error_network, fields: [] };
  }
  if (response.ok) return { ok: true, data: await response.json().catch(() => null) };
  const data: { error?: string; fields?: string[] } = await response.json().catch(() => ({}));
  const key = `error_${data.error}` as keyof Dictionary;
  return { ok: false, code: data.error, message: t[key] ?? t.error_server, fields: data.fields ?? [] };
}
