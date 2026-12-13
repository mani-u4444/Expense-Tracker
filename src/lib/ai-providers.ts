/**
 * The AI providers the assistant can use. Shared by the browser (labels, links, suggestions) and the server (endpoints).
 * Every provider is spoken to through the OpenAI-style "chat completions" API, which all of these offer.
 * Model names change often, so the defaults and suggestions below are only starting points: the Settings screen can
 * load each provider's real model list, and saving a key checks the model name against that list.
 */
export type ProviderId = "openai" | "openrouter" | "gemini" | "groq" | "mistral" | "deepseek" | "xai" | "together" | "anthropic" | "custom";

export type ProviderPreset = {
  id: ProviderId;
  label: string;
  /** Base URL of the OpenAI-compatible API ("" for a custom provider, where the user supplies it). */
  baseUrl: string;
  keyUrl: string;
  /** Prefix every key of this provider starts with ("" when keys have no reliable prefix). */
  keyPrefix: string;
  defaultModel: string;
  models: string[];
  hint: string;
  /** When true, a model that is missing from the provider's own model list is rejected at save time. */
  listIsAuthoritative: boolean;
};

export const PROVIDERS: ProviderPreset[] = [
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", keyUrl: "https://platform.openai.com/api-keys", keyPrefix: "", defaultModel: "gpt-4o-mini", models: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o", "gpt-4.1"], hint: "The ChatGPT API. Pay-as-you-go credit on platform.openai.com.", listIsAuthoritative: true },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys", keyPrefix: "sk-or-", defaultModel: "openai/gpt-4o-mini", models: ["openai/gpt-4o-mini", "google/gemini-3.8-flash", "meta-llama/llama-3.3-70b-instruct", "deepseek/deepseek-chat", "openrouter/auto"], hint: "One key for hundreds of models from many labs, including free ones (names ending in :free). Keys start with sk-or-.", listIsAuthoritative: true },
  { id: "gemini", label: "Google AI Studio (Gemini)", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyUrl: "https://aistudio.google.com/apikey", keyPrefix: "AIza", defaultModel: "gemini-3.8-flash", models: ["gemini-3.8-flash", "gemini-3.7-flash"], hint: "Gemini models with a free tier. Create the key in Google AI Studio; keys start with AIza.", listIsAuthoritative: true },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1", keyUrl: "https://console.groq.com/keys", keyPrefix: "gsk_", defaultModel: "llama-3.3-70b-versatile", models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"], hint: "Very fast open models with a free tier. Keys start with gsk_.", listIsAuthoritative: true },
  { id: "mistral", label: "Mistral", baseUrl: "https://api.mistral.ai/v1", keyUrl: "https://console.mistral.ai/api-keys", keyPrefix: "", defaultModel: "mistral-small-latest", models: ["mistral-small-latest", "mistral-medium-latest", "mistral-large-latest"], hint: "Mistral's own models, hosted in Europe.", listIsAuthoritative: true },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com", keyUrl: "https://platform.deepseek.com/api_keys", keyPrefix: "", defaultModel: "deepseek-chat", models: ["deepseek-chat", "deepseek-reasoner"], hint: "Low-cost general and reasoning models.", listIsAuthoritative: true },
  { id: "xai", label: "xAI (Grok)", baseUrl: "https://api.x.ai/v1", keyUrl: "https://console.x.ai", keyPrefix: "xai-", defaultModel: "grok-4.3", models: ["grok-4.3", "grok-4.20"], hint: "Grok models. Keys start with xai-.", listIsAuthoritative: true },
  { id: "together", label: "Together AI", baseUrl: "https://api.together.xyz/v1", keyUrl: "https://api.together.ai/settings/api-keys", keyPrefix: "", defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo", models: ["meta-llama/Llama-3.3-70B-Instruct-Turbo"], hint: "Many open-source models behind one key.", listIsAuthoritative: true },
  { id: "anthropic", label: "Anthropic (Claude)", baseUrl: "https://api.anthropic.com/v1", keyUrl: "https://console.anthropic.com/settings/keys", keyPrefix: "sk-ant-", defaultModel: "claude-haiku-5-5", models: ["claude-haiku-5-5"], hint: "Claude through Anthropic's OpenAI-compatible layer. Keys start with sk-ant-.", listIsAuthoritative: true },
  { id: "custom", label: "Custom (OpenAI-compatible)", baseUrl: "", keyUrl: "", keyPrefix: "", defaultModel: "", models: [], hint: "Any service that speaks the OpenAI chat-completions API (Fireworks, Cerebras, Perplexity, a company gateway, …). It must be reachable over public https.", listIsAuthoritative: false },
];

export const PROVIDER_IDS = PROVIDERS.map(p => p.id);
export const isProviderId = (value: unknown): value is ProviderId => typeof value === "string" && (PROVIDER_IDS as string[]).includes(value);
export const providerById = (id: ProviderId): ProviderPreset => PROVIDERS.find(p => p.id === id) ?? PROVIDERS[0];

/** Row name in `user_api_keys`. OpenAI keeps its original name so keys saved by earlier versions are still found. */
export const rowName = (id: ProviderId) => (id === "openai" ? "openai" : `ai:${id}`);
/** Row that records which provider is in use and whether data is shared. */
export const ACTIVE_ROW = "ai:active";

/** Models are sometimes listed as "models/gemini-…" and sometimes as "gemini-…". */
export const normalizeModelId = (id: string) => id.replace(/^models\//, "");

/** Which provider a key obviously belongs to, going by its prefix. */
export function detectKeyOwner(key: string): ProviderId | null {
  if (key.startsWith("sk-or-")) return "openrouter";
  if (key.startsWith("sk-ant-")) return "anthropic";
  if (key.startsWith("gsk_")) return "groq";
  if (key.startsWith("AIza")) return "gemini";
  if (key.startsWith("xai-")) return "xai";
  return null;
}

/** Catches the commonest mistake before any network call: a key pasted under the wrong provider. */
export function keyMismatchMessage(selected: ProviderId, key: string, opts: { skipPrefix?: boolean } = {}): string | null {
  if (selected === "custom") return null;
  const owner = detectKeyOwner(key);
  const preset = providerById(selected);
  if (owner && owner !== selected) {
    const other = providerById(owner).label;
    return `That looks like a key for ${other}, but ${preset.label} is selected. Choose ${other} in the provider list, or paste the right key.`;
  }
  if (!opts.skipPrefix && preset.keyPrefix && ["openrouter", "gemini", "groq", "xai", "anthropic"].includes(selected) && !key.startsWith(preset.keyPrefix)) {
    return `${preset.label} keys start with ${preset.keyPrefix}. Check that you copied the right key.`;
  }
  return null;
}
