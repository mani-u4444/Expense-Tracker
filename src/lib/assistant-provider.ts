import "server-only";
import { ApiError, describeProviderError, extractErrorInfo, isBadKey } from "./assistant-errors";
import { allowPrivateHosts, BlockedUrlError, describeNetworkError, safeFetch, validateBaseUrl } from "./assistant-http";
import { normalizeModelId, providerById, type ProviderId } from "./ai-providers";

/** A provider, resolved to an address and credentials, ready to call. */
export type Endpoint = { id: ProviderId; label: string; baseUrl: string; key: string; trusted: boolean; origin?: string };

/**
 * Built-in providers use their documented address. The owner can point one elsewhere (a proxy or gateway) with
 * ASSISTANT_<PROVIDER>_BASE_URL, e.g. ASSISTANT_OPENROUTER_BASE_URL; OPENAI_BASE_URL still works for OpenAI.
 */
export function presetBaseUrl(id: ProviderId, env: NodeJS.ProcessEnv = process.env): string {
  const override = id === "openai" ? env.OPENAI_BASE_URL : env[`ASSISTANT_${id.toUpperCase()}_BASE_URL`];
  return (override?.trim() || providerById(id).baseUrl).replace(/\/+$/, "");
}

export function resolveEndpoint(id: ProviderId, entry: { key: string; baseUrl?: string }, origin?: string): Endpoint {
  const preset = providerById(id);
  if (id === "custom") {
    try {
      return { id, label: preset.label.split(" ")[0], baseUrl: validateBaseUrl(entry.baseUrl ?? "", allowPrivateHosts()), key: entry.key, trusted: false, origin };
    } catch (e) {
      throw new ApiError(e instanceof BlockedUrlError ? e.message : "The custom base URL is not valid.", 400);
    }
  }
  return { id, label: preset.label, baseUrl: presetBaseUrl(id), key: entry.key, trusted: true, origin };
}

type Init = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal };

export function providerFetch(ep: Endpoint, path: string, init: Init = {}): Promise<Response> {
  const headers: Record<string, string> = { ...(ep.key ? { Authorization: `Bearer ${ep.key}` } : {}) };
  if (ep.id === "anthropic") Object.assign(headers, { "x-api-key": ep.key, "anthropic-version": "2023-06-01" });
  if (ep.id === "openrouter") Object.assign(headers, { "X-Title": "dailywise", ...(ep.origin ? { "HTTP-Referer": ep.origin } : {}) });
  Object.assign(headers, init.headers);
  const url = `${ep.baseUrl}${path}`;
  if (ep.trusted) return fetch(url, { method: init.method ?? "GET", headers, body: init.body, signal: init.signal, cache: "no-store" });
  return safeFetch(url, { method: init.method, headers, body: init.body, signal: init.signal }, allowPrivateHosts());
}

async function readLimited(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let out = "";
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > max) {
      await reader.cancel().catch(() => undefined);
      break;
    }
    out += decoder.decode(value, { stream: true });
  }
  return out + decoder.decode();
}

type Reply = { status: number; ok: boolean; body: unknown };

async function callJson(ep: Endpoint, path: string, init: { method?: string; payload?: unknown } = {}, timeoutMs = 10_000): Promise<Reply> {
  let res: Response;
  try {
    res = await providerFetch(ep, path, { method: init.method, headers: init.payload ? { "Content-Type": "application/json" } : undefined, body: init.payload ? JSON.stringify(init.payload) : undefined, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new ApiError(describeNetworkError(e, ep.label), 502);
  }
  let text = "";
  try {
    text = await readLimited(res, 5_000_000);
  } catch (e) {
    throw new ApiError(describeNetworkError(e, ep.label), 502);
  }
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, ok: res.ok, body };
}

/** Understands the different shapes of "list models": {data:[{id}]}, a bare array, {models:[{name}]}, "models/…" ids. */
export function parseModelIds(body: unknown): string[] | null {
  const holder = body as { data?: unknown; models?: unknown } | null;
  const list = Array.isArray(body) ? body : Array.isArray(holder?.data) ? holder.data : Array.isArray(holder?.models) ? holder.models : null;
  if (!list) return null;
  const ids = list
    .map((m: unknown) => (typeof m === "string" ? m : typeof (m as { id?: unknown })?.id === "string" ? (m as { id: string }).id : typeof (m as { name?: unknown })?.name === "string" ? (m as { name: string }).name : ""))
    .filter(Boolean)
    .map(normalizeModelId);
  return ids.length ? Array.from(new Set(ids)) : null;
}

export type ModelList = { ok: true; ids: string[] | null } | { ok: false; status: number; body: unknown };

export async function listModelIds(ep: Endpoint): Promise<ModelList> {
  const reply = await callJson(ep, "/models");
  return reply.ok ? { ok: true, ids: parseModelIds(reply.body) } : { ok: false, status: reply.status, body: reply.body };
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1);
function suggest(ids: string[], model: string, n = 5) {
  const want = new Set(words(model));
  return ids
    .map(id => ({ id, score: words(id).filter(w => want.has(w)).length }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, n)
    .map(x => x.id);
}

const modelInList = (ids: string[], model: string, id: ProviderId) => {
  const wanted = normalizeModelId(model);
  // OpenRouter accepts routing suffixes (":nitro", ":online", ":floor") that are not listed as separate models.
  return ids.includes(wanted) || (id === "openrouter" && ids.includes(wanted.split(":")[0]));
};

/**
 * Confirms the key works and the model exists before anything is saved. Costs nothing in the usual case (it only lists
 * models); a one-line chat is sent only when the provider has no usable model list.
 */
export async function verifyProvider(ep: Endpoint, model: string): Promise<void> {
  const preset = providerById(ep.id);
  const custom = ep.id === "custom";
  const badKey = () => new ApiError(`${ep.label} rejected the API key. Check that you pasted the whole key for ${ep.label} and that it has not been revoked.`, 400);

  if (ep.id === "openrouter") {
    // OpenRouter's model list is public, so it cannot prove the key is valid. This endpoint can.
    const who = await callJson(ep, "/key");
    if (who.status === 401 || who.status === 403) throw badKey();
  }

  const list = await callJson(ep, "/models");
  if (list.ok) {
    const ids = parseModelIds(list.body);
    if (ids) {
      if (modelInList(ids, model, ep.id) || !preset.listIsAuthoritative) return;
      throw new ApiError(`${ep.label} does not offer a model called “${model}”. Some available models: ${suggest(ids, model).join(", ")}. Use “Load models” to see them all.`, 400);
    }
  } else {
    const info = extractErrorInfo(list.body);
    if (isBadKey(list.status, info)) throw badKey();
    if (list.status === 429 || list.status >= 500) return; // cannot tell; do not block saving on an outage
  }

  // No usable model list (for example a custom endpoint without /models): ask the model for one word instead.
  const probe = await callJson(ep, "/chat/completions", { method: "POST", payload: { model, messages: [{ role: "user", content: "Reply with the single word OK." }] } }, 20_000);
  if (probe.ok || probe.status === 429 || probe.status >= 500) return;
  throw new ApiError(describeProviderError(ep.label, probe.status, probe.body, model, custom), 400);
}
