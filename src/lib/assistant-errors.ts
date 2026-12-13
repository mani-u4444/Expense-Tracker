/** Turns an OpenAI error response into a sentence a person can act on. */
export function describeOpenAiError(status: number, body: unknown, model?: string) {
  const err = (body as { error?: { message?: string; code?: string; type?: string } } | null)?.error;
  const code = err?.code || err?.type || "";
  if (status === 401) return "OpenAI rejected the API key. Check that you pasted the whole key and that it has not been revoked.";
  if (status === 404 || code === "model_not_found") return `OpenAI does not offer the model “${model ?? "?"}” for this key. Pick another model in Settings → AI assistant.`;
  if (status === 403) return "This API key is not allowed to use that model or project. Check the key's permissions on platform.openai.com.";
  if (status === 429 && /quota|billing|credit/i.test(`${code} ${err?.message ?? ""}`)) return "Your OpenAI account has no credit left (insufficient quota). Add billing or credit on platform.openai.com and try again.";
  if (status === 429) return "OpenAI is rate-limiting this key right now. Wait a moment and try again.";
  if (status === 400 && /context|too long|maximum/i.test(err?.message ?? "")) return "That conversation is too long for the model. Clear the chat and ask again.";
  if (status >= 500) return "OpenAI is having problems right now. Try again in a minute.";
  return err?.message ? `OpenAI error: ${err.message.slice(0, 200)}` : `OpenAI returned an error (${status}).`;
}
