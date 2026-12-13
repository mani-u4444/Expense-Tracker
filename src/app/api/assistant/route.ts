import { NextResponse } from "next/server";
import { authenticatedUser, supabaseConfigured } from "@/lib/supabase-server";
import { buildSystemPrompt } from "@/lib/assistant-context";
import { ApiError, describeProviderError, extractErrorInfo, isBadKey } from "@/lib/assistant-errors";
import { rateLimited } from "@/lib/assistant-limit";
import { describeNetworkError } from "@/lib/assistant-http";
import { providerFetch, resolveEndpoint, presetBaseUrl, verifyProvider, type Endpoint } from "@/lib/assistant-provider";
import { loadFinanceForAssistant, publicStatus, readAssistantState, removeEntry, saveEntry } from "@/lib/assistant-store";
import { isProviderId, keyMismatchMessage, providerById, type ProviderId } from "@/lib/ai-providers";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // saving a key verifies it with the provider; chat answers stream for up to a minute

/**
 * AI assistant. Works with OpenAI, OpenRouter, Google AI Studio (Gemini), Groq, Mistral, DeepSeek, xAI, Together,
 * Anthropic, or any OpenAI-compatible service. Every provider's key is stored encrypted, per user.
 *   GET    status: which providers have a key, which one is in use (never returns a key)
 *   PUT    { provider?, apiKey?, model?, share?, baseUrl? }  save a key / switch provider / change model. The key is verified first.
 *   DELETE { provider? }  remove one provider's key
 *   POST   { messages, today?, currency? }  ask a question; the answer streams back as plain text
 * A request without "provider" means OpenAI, exactly as before providers existed. Every call verifies the Supabase
 * access token server-side and only ever touches that user's rows.
 */
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status });
const encryptionReady = () => (process.env.API_KEY_ENCRYPTION_SECRET || "").length >= 24;

function failure(error: unknown, fallback = 400) {
  if (error instanceof ApiError) return reply({ error: error.message }, error.status);
  const message = error instanceof Error ? error.message : "Something went wrong.";
  // authenticatedUser() throws these two messages; the existing routes answer them with 401 as well.
  if (/^(Sign in to your Supabase|Your session has expired)/.test(message)) return reply({ error: message }, 401);
  if (fallback >= 500) { console.error("[assistant]", error); return reply({ error: "The assistant hit an unexpected problem. Please try again." }, fallback); }
  return reply({ error: message }, fallback);
}

const MODEL_NAME = /^[\w.:/@~+-]{1,120}$/;
const bodyOf = async (request: Request) => ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
function providerFrom(value: unknown): ProviderId {
  if (value === undefined || value === null || value === "") return "openai";
  if (!isProviderId(value)) throw new ApiError("Choose one of the listed providers.", 400);
  return value;
}

async function statusOf(userId: string) {
  return { encryptionReady: encryptionReady(), ...publicStatus(await readAssistantState(userId)) };
}

export async function GET(request: Request) {
  if (!supabaseConfigured()) return reply({ error: "Supabase is not configured." }, 503);
  try {
    const user = await authenticatedUser(request);
    return reply(await statusOf(user.id));
  } catch (error) { return failure(error, 401); }
}

export async function PUT(request: Request) {
  if (!supabaseConfigured()) return reply({ error: "Supabase is not configured." }, 503);
  try {
    const user = await authenticatedUser(request);
    const body = await bodyOf(request);
    const id = providerFrom(body.provider);
    const preset = providerById(id);
    if (!encryptionReady()) throw new ApiError("Set API_KEY_ENCRYPTION_SECRET in Vercel (at least 24 random characters) to save your API keys securely.", 400);

    const state = await readAssistantState(user.id);
    const existing = state.entries[id];
    const saved = existing && "entry" in existing ? existing.entry : null;
    const apiKey = text(body.apiKey);
    if (apiKey) {
      if (apiKey.length < 16 || apiKey.length > 400 || /\s/.test(apiKey)) throw new ApiError("That does not look like an API key. Paste the whole key without spaces.", 400);
      const wrong = keyMismatchMessage(id, apiKey, { skipPrefix: id !== "custom" && presetBaseUrl(id) !== preset.baseUrl.replace(/\/+$/, "") });
      if (wrong) throw new ApiError(wrong, 400);
    }
    const key = apiKey || saved?.key;
    if (!key) throw new ApiError(existing ? `The saved ${preset.label} key can no longer be read. Enter it again.` : `Enter your ${preset.label} API key first.`, 400);

    const model = text(body.model) || saved?.model || preset.defaultModel;
    if (!model) throw new ApiError("Enter the model name your provider should use.", 400);
    if (!MODEL_NAME.test(model)) throw new ApiError("Enter a valid model name, for example gpt-4o-mini.", 400);

    const baseUrl = id === "custom" ? text(body.baseUrl) || saved?.baseUrl || "" : undefined;
    // For a custom provider this validates the address (public https only) before anything is called.
    const endpoint = resolveEndpoint(id, { key, baseUrl }, new URL(request.url).origin);
    const entry = { key, model, ...(id === "custom" ? { baseUrl: endpoint.baseUrl } : {}) };

    const changed = !!apiKey || model !== saved?.model || (id === "custom" && endpoint.baseUrl !== saved?.baseUrl);
    if (changed) await verifyProvider(endpoint, model);
    await saveEntry(user.id, id, entry, typeof body.share === "boolean" ? body.share : state.share);
    return reply({ ok: true, ...(await statusOf(user.id)) });
  } catch (error) { return failure(error, 400); }
}

export async function DELETE(request: Request) {
  if (!supabaseConfigured()) return reply({ error: "Supabase is not configured." }, 503);
  try {
    const user = await authenticatedUser(request);
    const body = await bodyOf(request);
    const state = await readAssistantState(user.id);
    const id = body.provider === undefined ? (state.active ?? "openai") : providerFrom(body.provider);
    await removeEntry(user.id, id);
    return reply({ ok: true, ...(await statusOf(user.id)) });
  } catch (error) { return failure(error, 400); }
}

type Msg = { role: "user" | "assistant"; content: string };
const textOf = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map(p => (typeof p === "string" ? p : typeof (p as { text?: unknown })?.text === "string" ? (p as { text: string }).text : "")).join("") : "";

/** Some models reject a separate "system" message; fold it into the first user message instead. */
function foldSystem(system: string, history: Msg[]): Msg[] {
  const out = history.map(m => ({ ...m }));
  const first = out.findIndex(m => m.role === "user");
  out[first < 0 ? 0 : first].content = `${system}\n\n---\nUser question:\n${out[first < 0 ? 0 : first].content}`;
  return out;
}

export async function POST(request: Request) {
  if (!supabaseConfigured()) return reply({ error: "Supabase is not configured." }, 503);
  try {
    const user = await authenticatedUser(request);
    const body = (await request.json().catch(() => null)) as { messages?: unknown; today?: unknown; currency?: unknown } | null;
    const history: Msg[] = (Array.isArray(body?.messages) ? (body!.messages as unknown[]) : []).flatMap((entry): Msg[] => {
      const m = entry as { role?: unknown; content?: unknown };
      if ((m?.role !== "user" && m?.role !== "assistant") || typeof m.content !== "string") return [];
      const content = m.content.trim().slice(0, 4000);
      return content ? [{ role: m.role, content }] : [];
    }).slice(-12);
    if (!history.length || history[history.length - 1].role !== "user") throw new ApiError("Type a question first.", 400);
    if (rateLimited("chat", user.id, 25)) throw new ApiError("You are sending messages very quickly. Wait a few minutes and try again.", 429);
    const today = typeof body?.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);
    const currency = typeof body?.currency === "string" && /^[A-Z]{3}$/.test(body.currency) ? body.currency : "USD";

    const state = await readAssistantState(user.id);
    const id = state.active;
    const stored = id ? state.entries[id] : undefined;
    if (!id || !stored) throw new ApiError("Add an API key in Settings → AI assistant to start chatting.", 400);
    if ("unreadable" in stored) throw new ApiError("The saved API key can no longer be read (the encryption secret changed). Enter it again in Settings → AI assistant.", 400);
    const { model } = stored.entry;
    const endpoint = resolveEndpoint(id, stored.entry, new URL(request.url).origin);
    const data = state.share ? await loadFinanceForAssistant(user.id) : null;
    const system = buildSystemPrompt({ data, today, currency });

    const send = async (messages: Msg[], withSystem: boolean): Promise<Response> => {
      try {
        return await providerFetch(endpoint, "/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, stream: true, messages: [...(withSystem ? [{ role: "system", content: system }] : []), ...messages] }),
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(55_000)]),
        });
      } catch (e) { throw new ApiError(describeNetworkError(e, endpoint.label), 502); }
    };
    const fail = (res: Response, detail: unknown): never => {
      const info = extractErrorInfo(detail);
      // Never pass a provider's 401 through: the app would read it as "you are signed out of dailywise".
      throw new ApiError(describeProviderError(endpoint.label, res.status, detail, model, id === "custom"), isBadKey(res.status, info) || res.status === 404 ? 400 : 502);
    };

    let upstream = await send(history, true);
    if (!upstream.ok) {
      const detail = await upstream.json().catch(() => null);
      const info = extractErrorInfo(detail);
      if ((upstream.status === 400 || upstream.status === 422) && /system|developer|instruction/i.test(info.message)) {
        upstream = await send(foldSystem(system, history), false);
        if (!upstream.ok) fail(upstream, await upstream.json().catch(() => null));
      } else fail(upstream, detail);
    }
    return answerFrom(upstream, endpoint, model);
  } catch (error) { return failure(error, 500); }
}

const TEXT_HEADERS = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" };

/** Turns the provider's reply (a server-sent-event stream, or a plain JSON answer from servers that ignore "stream") into streamed text. */
async function answerFrom(upstream: Response, endpoint: Endpoint, model: string): Promise<Response> {
  const type = upstream.headers.get("content-type") || "";
  if (!type.includes("text/event-stream") && type.includes("application/json")) {
    const body = (await upstream.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[] } | null;
    const answer = textOf(body?.choices?.[0]?.message?.content);
    const info = extractErrorInfo(body);
    if (!answer && info.message) throw new ApiError(describeProviderError(endpoint.label, 502, body, model), 502);
    return new Response(answer, { headers: TEXT_HEADERS });
  }
  if (!upstream.body) throw new ApiError(`${endpoint.label} sent an empty answer. Try again.`, 502);
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let buffer = "";
      let failed = false;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const raw of lines) {
            const line = raw.trim();
            if (!line.startsWith("data:")) continue; // also skips ": keep-alive" comments some providers send
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") continue;
            let frame: { error?: unknown; choices?: { delta?: { content?: unknown } }[] };
            try { frame = JSON.parse(payload); } catch { continue; }
            if (frame.error && !failed) {
              failed = true;
              const info = extractErrorInfo(frame);
              controller.enqueue(encoder.encode(`\n\n⚠️ ${endpoint.label} stopped the answer${info.message ? `: ${info.message.slice(0, 160)}` : "."}`));
              continue;
            }
            const delta = textOf(frame.choices?.[0]?.delta?.content);
            if (delta) controller.enqueue(encoder.encode(delta));
          }
        }
      } catch { controller.enqueue(encoder.encode(`\n\n⚠️ The connection to ${endpoint.label} was interrupted. Please try again.`)); }
      finally { controller.close(); }
    },
    cancel() { void reader.cancel().catch(() => undefined); },
  });
  return new Response(stream, { headers: TEXT_HEADERS });
}
