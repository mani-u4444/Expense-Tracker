import { NextResponse } from "next/server";
import { authenticatedUser, supabaseConfigured } from "@/lib/supabase-server";
import { ApiError, describeProviderError, isBadKey, extractErrorInfo } from "@/lib/assistant-errors";
import { rateLimited } from "@/lib/assistant-limit";
import { listModelIds, resolveEndpoint } from "@/lib/assistant-provider";
import { readAssistantState } from "@/lib/assistant-store";
import { isProviderId, providerById } from "@/lib/ai-providers";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST { provider, apiKey?, baseUrl? } -> { models: string[] }
 * Lists the models a provider offers so the Settings screen can show real, current names. Uses the key typed in the form
 * or, if none, the one saved for that provider. The key is only ever sent to the provider.
 */
export async function POST(request: Request) {
  if (!supabaseConfigured()) return NextResponse.json({ error: "Account service is not available." }, { status: 503 });
  try {
    const user = await authenticatedUser(request);
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    if (!isProviderId(body.provider)) throw new ApiError("Choose one of the listed providers.", 400);
    const id = body.provider;
    const preset = providerById(id);
    if (rateLimited("models", user.id, 20)) throw new ApiError("You are loading model lists very quickly. Wait a few minutes and try again.", 429);

    const state = await readAssistantState(user.id);
    const stored = state.entries[id];
    const saved = stored && "entry" in stored ? stored.entry : null;
    const typedKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    const key = typedKey || saved?.key || "";
    // OpenRouter's catalogue is public; every other provider needs a key to list models.
    if (!key && id !== "openrouter") throw new ApiError(`Enter your ${preset.label} API key first, then load the models.`, 400);
    const baseUrl = id === "custom" ? (typeof body.baseUrl === "string" && body.baseUrl.trim()) || saved?.baseUrl || "" : undefined;
    const endpoint = resolveEndpoint(id, { key, baseUrl }, new URL(request.url).origin);

    const result = await listModelIds(endpoint);
    if (!result.ok) {
      const info = extractErrorInfo(result.body);
      throw new ApiError(isBadKey(result.status, info) ? describeProviderError(endpoint.label, 401, result.body) : `${endpoint.label} would not list its models (${result.status}). You can still type a model name.`, isBadKey(result.status, info) ? 400 : 502);
    }
    const models = (result.ids ?? []).sort((a, b) => a.localeCompare(b)).slice(0, 800);
    return NextResponse.json({ models });
  } catch (error) {
    if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status });
    const message = error instanceof Error ? error.message : "Could not load the models.";
    if (/^(Please sign in|Sign in to your|Your session has expired)/.test(message)) return NextResponse.json({ error: message }, { status: 401 });
    console.error("[assistant/models]", error);
    return NextResponse.json({ error: "Could not load the models. Please try again." }, { status: 500 });
  }
}
