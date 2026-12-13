import { NextResponse } from "next/server";
import { authenticatedUser, supabaseConfigured } from "@/lib/supabase-server";
import { buildSystemPrompt } from "@/lib/assistant-context";
import { describeOpenAiError } from "@/lib/assistant-errors";
import { DEFAULT_MODEL, deleteAssistantConfig, keyHint, loadFinanceForAssistant, readAssistantConfig, saveAssistantConfig, type AssistantConfig } from "@/lib/assistant-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // saving a key verifies it with OpenAI; chat answers stream for up to a minute

/**
 * AI assistant.
 *   GET    status of the signed-in user's assistant (never returns the key)
 *   PUT    save / update the OpenAI key, model and "share my data" switch (the key is verified first)
 *   DELETE remove the saved key
 *   POST   ask a question; the answer streams back as plain text
 * Every call verifies the Supabase access token server-side and only ever touches that user's rows.
 */
class ApiError extends Error { constructor(message: string, readonly status: number) { super(message); } }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status });
const openAiBase = () => (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
const encryptionReady = () => (process.env.API_KEY_ENCRYPTION_SECRET || "").length >= 24;

function failure(error: unknown, fallback = 400) {
  if (error instanceof ApiError) return reply({ error: error.message }, error.status);
  const message = error instanceof Error ? error.message : "Something went wrong.";
  // authenticatedUser() throws these two messages; the existing routes answer them with 401 as well.
  if (/^(Sign in to your Supabase|Your session has expired)/.test(message)) return reply({ error: message }, 401);
  if (fallback >= 500) { console.error("[assistant]", error); return reply({ error: "The assistant hit an unexpected problem. Please try again." }, fallback); }
  return reply({ error: message }, fallback);
}

async function verifyWithOpenAi(key: string, model: string) {
  let res: Response;
  try { res = await fetch(`${openAiBase()}/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000), cache: "no-store" }); }
  catch { throw new ApiError("Could not reach OpenAI to check the key. Check the connection and try again.", 502); }
  if (res.ok || res.status === 429 || res.status >= 500) return; // rate limits and outages do not prove the key is wrong
  throw new ApiError(describeOpenAiError(res.status, await res.json().catch(() => null), model), 400);
}

// Best-effort brake (per server instance) so a runaway loop cannot burn through someone's OpenAI credit.
const recent = new Map<string, number[]>();
function tooMany(userId: string) {
  const now = Date.now();
  if (recent.size > 500) for (const [id, hits] of recent) if (!hits.some(t => now - t < 300_000)) recent.delete(id);
  const hits = (recent.get(userId) ?? []).filter(t => now - t < 300_000);
  if (hits.length >= 25) { recent.set(userId, hits); return true; }
  hits.push(now); recent.set(userId, hits);
  return false;
}

export async function GET(request: Request) {
  if (!supabaseConfigured()) return reply({ error: "Supabase is not configured." }, 503);
  try {
    const user = await authenticatedUser(request);
    const stored = await readAssistantConfig(user.id);
    const base = { encryptionReady: encryptionReady() };
    if (!stored) return reply({ ...base, configured: false, model: DEFAULT_MODEL, share: true });
    if ("unreadable" in stored) return reply({ ...base, configured: true, unreadable: true, model: DEFAULT_MODEL, share: true });
    return reply({ ...base, configured: true, hint: keyHint(stored.config.key), model: stored.config.model, share: stored.config.share });
  } catch (error) { return failure(error, 401); }
}

export async function PUT(request: Request) {
  if (!supabaseConfigured()) return reply({ error: "Supabase is not configured." }, 503);
  try {
    const user = await authenticatedUser(request);
    const body = (await request.json().catch(() => ({}))) as { apiKey?: unknown; model?: unknown; share?: unknown };
    const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : "";
    if (model && !/^[\w.:/-]{1,80}$/.test(model)) throw new ApiError("Enter a valid model name, for example gpt-4o-mini.", 400);
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (!encryptionReady()) throw new ApiError("Set API_KEY_ENCRYPTION_SECRET in Vercel (at least 24 random characters) to save your API keys securely.", 400);
    const stored = await readAssistantConfig(user.id);
    let config: AssistantConfig;
    if (apiKey) {
      if (apiKey.length < 20 || apiKey.length > 300 || /\s/.test(apiKey)) throw new ApiError("That does not look like an OpenAI API key (they start with sk-). Paste the whole key without spaces.", 400);
      const chosen = model || (stored && "config" in stored ? stored.config.model : DEFAULT_MODEL);
      await verifyWithOpenAi(apiKey, chosen);
      config = { key: apiKey, model: chosen, share: typeof body.share === "boolean" ? body.share : stored && "config" in stored ? stored.config.share : true };
    } else {
      if (!stored || "unreadable" in stored) throw new ApiError("Enter your OpenAI API key first.", 400);
      if (model && model !== stored.config.model) await verifyWithOpenAi(stored.config.key, model);
      config = { key: stored.config.key, model: model || stored.config.model, share: typeof body.share === "boolean" ? body.share : stored.config.share };
    }
    await saveAssistantConfig(user.id, config);
    return reply({ ok: true, configured: true, hint: keyHint(config.key), model: config.model, share: config.share });
  } catch (error) { return failure(error, 400); }
}

export async function DELETE(request: Request) {
  if (!supabaseConfigured()) return reply({ error: "Supabase is not configured." }, 503);
  try {
    const user = await authenticatedUser(request);
    await deleteAssistantConfig(user.id);
    return reply({ ok: true, configured: false });
  } catch (error) { return failure(error, 400); }
}

type Msg = { role: "user" | "assistant"; content: string };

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
    if (tooMany(user.id)) throw new ApiError("You are sending messages very quickly. Wait a few minutes and try again.", 429);
    const today = typeof body?.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);
    const currency = typeof body?.currency === "string" && /^[A-Z]{3}$/.test(body.currency) ? body.currency : "USD";

    const stored = await readAssistantConfig(user.id);
    if (!stored) throw new ApiError("Add your OpenAI API key in Settings → AI assistant to start chatting.", 400);
    if ("unreadable" in stored) throw new ApiError("The saved API key can no longer be read (the encryption secret changed). Enter it again in Settings → AI assistant.", 400);
    const { key, model, share } = stored.config;
    const data = share ? await loadFinanceForAssistant(user.id) : null;
    const system = buildSystemPrompt({ data, today, currency });

    let upstream: Response;
    try {
      upstream = await fetch(`${openAiBase()}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, stream: true, messages: [{ role: "system", content: system }, ...history] }),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(55_000)]),
        cache: "no-store",
      });
    } catch { throw new ApiError("Could not reach OpenAI. Check the connection and try again.", 502); }
    if (!upstream.ok || !upstream.body) {
      const detail = await upstream.json().catch(() => null);
      // Never pass OpenAI's 401 through: the app would read it as "you are signed out of dailywise".
      throw new ApiError(describeOpenAiError(upstream.status, detail, model), upstream.status === 401 ? 400 : 502);
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let buffer = "";
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const raw of lines) {
              const line = raw.trim();
              if (!line.startsWith("data:")) continue;
              const payload = line.slice(5).trim();
              if (payload === "[DONE]") continue;
              try { const delta = JSON.parse(payload)?.choices?.[0]?.delta?.content; if (typeof delta === "string" && delta) controller.enqueue(encoder.encode(delta)); }
              catch { /* ignore keep-alive or partial frames */ }
            }
          }
        } catch { controller.enqueue(encoder.encode("\n\n⚠️ The connection to OpenAI was interrupted. Please try again.")); }
        finally { controller.close(); }
      },
      cancel() { void reader.cancel().catch(() => undefined); },
    });
    return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
  } catch (error) { return failure(error, 500); }
}
