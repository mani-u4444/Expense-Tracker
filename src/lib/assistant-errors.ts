/** A failure whose message is safe and useful to show to the user, with the HTTP status to answer with. */
export class ApiError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export type ErrorInfo = { message: string; code: string };
const str = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

/**
 * Pulls a message and code out of the error bodies the different providers send:
 *   OpenAI/Groq/Together/DeepSeek  {"error":{"message","type","code"}}
 *   OpenRouter                     {"error":{"message","code":401}}
 *   Gemini                         [{"error":{"code":400,"message","status":"INVALID_ARGUMENT"}}]
 *   xAI                            {"code":"invalid-argument","error":"Incorrect API key …"}
 *   Mistral                        {"detail":"Invalid API Key"}
 *   Cerebras                       {"message":"Wrong API Key","code":"wrong_api_key"}
 *   Anthropic                      {"type":"error","error":{"type":"authentication_error","message"}}
 */
export function extractErrorInfo(body: unknown): ErrorInfo {
  const first = Array.isArray(body) ? body[0] : body;
  const o = (first && typeof first === "object" ? first : {}) as Record<string, unknown>;
  const err = o.error;
  let message = "";
  let code = "";
  if (typeof err === "string") message = err;
  else if (err && typeof err === "object") {
    const e = err as Record<string, unknown>;
    message = str(e.message);
    code = str(e.code) || str(e.type) || str(e.status);
  }
  if (!message) {
    const detail = o.detail;
    message = str(o.message) || (typeof detail === "string" ? detail : Array.isArray(detail) ? str((detail[0] as Record<string, unknown> | undefined)?.msg) : "");
  }
  if (!code) code = str(o.code) || str(o.type);
  return { message: message.slice(0, 300), code };
}

const BAD_KEY = /(valid|invalid|incorrect|wrong|bad|missing)[\s_-]{0,3}api[\s_-]?key|api[\s_-]?key[\s_-]{0,12}(not valid|invalid|incorrect|expired)|invalid_api_key|wrong_api_key|authentication|unauthori[sz]ed/i;

/** Providers disagree on how to say "bad key": 401 mostly, but Gemini and xAI answer 400. */
export function isBadKey(status: number, info: ErrorInfo) {
  return status === 401 || ((status === 400 || status === 403) && BAD_KEY.test(`${info.code} ${info.message}`));
}

export function describeProviderError(label: string, status: number, body: unknown, model?: string, custom = false): string {
  const info = extractErrorInfo(body);
  const text = `${info.code} ${info.message}`;
  if (isBadKey(status, info)) return `${label} rejected the API key. Check that you pasted the whole key for ${label} and that it has not been revoked.`;
  if (status === 402) return `${label} says this account has no credit left. Add credit (or choose a free model) and try again.`;
  if (status === 403) return `This ${label} key is not allowed to use that model or project. Check the key's permissions with ${label}.`;
  if (status === 429 && /quota|billing|credit|resource_exhausted/i.test(text)) return `Your ${label} account is out of quota or credit (or hit a free-tier limit). Wait a minute and try again, or add credit / check the plan and billing with ${label}.`;
  if (status === 429) return `${label} is rate-limiting this key right now. Wait a moment and try again.`;
  if (status === 404 || /model[^.]{0,40}(not found|does not exist|not supported|unknown|unavailable)|no endpoints found|not_found/i.test(text)) {
    return `${label} could not find the model “${model ?? "?"}”. Pick another model in Settings → AI assistant (use “Load models” to see what is available)${custom ? ", and check the base URL" : ""}.`;
  }
  if (status === 400 && /context|too long|maximum|token limit/i.test(text)) return "That conversation is too long for the model. Clear the chat and ask again.";
  if (status >= 500) return `${label} is having problems right now. Try again in a minute.`;
  return info.message ? `${label} error: ${info.message.slice(0, 200)}` : `${label} returned an error (${status}).`;
}
