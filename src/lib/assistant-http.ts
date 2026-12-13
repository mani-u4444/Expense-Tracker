import "server-only";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { Readable } from "node:stream";

/**
 * Safe outbound HTTP for user-supplied ("custom") AI endpoints.
 *
 * A user can type any base URL, and the server then calls it. Without protection that would let a signed-in user make
 * the server probe internal addresses (cloud metadata, databases, other services). So custom endpoints must be public
 * https hosts; the address is checked again at connect time (which also defeats DNS tricks); redirects are refused.
 * Built-in providers use fixed, trusted URLs and do not go through here.
 */
export class BlockedUrlError extends Error {}

/** Self-hosted / local development only. Never honoured on Vercel. */
export const allowPrivateHosts = (env: NodeJS.ProcessEnv = process.env) => env.ASSISTANT_ALLOW_PRIVATE_HOSTS === "true" && !env.VERCEL;

/* ---------- addresses ---------- */

function ipv4Bytes(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const bytes = m.slice(1).map(Number);
  return bytes.every(n => n <= 255) ? bytes : null;
}

function isPrivateV4(b: number[]) {
  const [a, c, d] = b;
  return a === 0 || a === 10 || a === 127 || (a === 100 && c >= 64 && c <= 127) || (a === 169 && c === 254) || (a === 172 && c >= 16 && c <= 31) || (a === 192 && c === 0 && d <= 2) || (a === 192 && c === 168) || (a === 198 && (c === 18 || c === 19)) || (a === 198 && c === 51 && d === 100) || (a === 203 && c === 0 && d === 113) || a >= 224;
}

function ipv6Bytes(input: string): number[] | null {
  let s = input.split("%")[0].toLowerCase();
  const dotted = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s);
  if (dotted) {
    const v4 = ipv4Bytes(dotted[1]);
    if (!v4) return null;
    s = `${s.slice(0, -dotted[1].length)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  let groups: string[];
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  } else groups = head;
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    bytes.push(n >> 8, n & 255);
  }
  return bytes;
}

/** True for loopback, private, link-local, carrier-grade NAT, multicast, reserved and unparseable addresses. */
export function isPrivateAddress(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "");
  const v4 = ipv4Bytes(clean);
  if (v4) return isPrivateV4(v4);
  const b = ipv6Bytes(clean);
  if (!b) return true;
  const zeros = (from: number, to: number) => b.slice(from, to).every(x => x === 0);
  if (zeros(0, 15) && b[15] <= 1) return true; // :: and ::1
  if (zeros(0, 10) && b[10] === 0xff && b[11] === 0xff) return isPrivateV4(b.slice(12)); // ::ffff:a.b.c.d
  if (zeros(0, 12)) return isPrivateV4(b.slice(12)); // ::a.b.c.d
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zeros(4, 12)) return isPrivateV4(b.slice(12)); // NAT64
  if (b[0] === 0x20 && b[1] === 0x02) return isPrivateV4(b.slice(2, 6)); // 6to4
  if (b[0] === 0x20 && b[1] === 0x01 && (b[2] === 0x00 || (b[2] === 0x0d && b[3] === 0xb8))) return true; // Teredo, documentation
  if ((b[0] & 0xfe) === 0xfc) return true; // unique local fc00::/7
  if (b[0] === 0xfe && (b[1] & 0xc0) >= 0x80) return true; // link-local fe80::/10 and site-local fec0::/10
  if (b[0] === 0xff) return true; // multicast
  if (b[0] === 0x01 && b[1] === 0x00 && zeros(2, 8)) return true; // discard 100::/64
  return false;
}

function blockedHostReason(host: string): string | null {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (net.isIP(h)) return isPrivateAddress(h) ? "That address is private or internal. Use the provider's public https address." : null;
  if (h === "localhost" || /\.(localhost|local|internal|lan|home|home\.arpa|intranet|corp|private)$/.test(h)) return "That host name is local or internal. Use the provider's public https address.";
  if (!h.includes(".")) return "Enter a full host name such as api.example.com.";
  return null;
}

/** Validates and normalises a custom provider base URL. Throws BlockedUrlError with a message fit for the user. */
export function validateBaseUrl(raw: string, allowPrivate = false): string {
  const text = raw.trim();
  if (!text || text.length > 200 || /\s/.test(text)) throw new BlockedUrlError("Enter the provider's base URL, for example https://api.example.com/v1.");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new BlockedUrlError("That is not a valid URL. Use a full address such as https://api.example.com/v1.");
  }
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:")) throw new BlockedUrlError("The base URL must start with https://.");
  if (url.username || url.password) throw new BlockedUrlError("Remove the user name and password from the URL. Put the key in the API key field.");
  if (url.search || url.hash) throw new BlockedUrlError("Remove the ? and # parts from the base URL.");
  if (!allowPrivate) {
    const why = blockedHostReason(url.hostname.replace(/^\[|\]$/g, ""));
    if (why) throw new BlockedUrlError(why);
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** A DNS lookup that refuses to connect to private addresses, evaluated at connect time. */
export function guardedLookup(allowPrivate: boolean, resolve: typeof dns.lookup = dns.lookup): net.LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return (callback as (e: Error | null) => void)(err);
      const list = addresses as dns.LookupAddress[];
      if (!allowPrivate && list.some(a => isPrivateAddress(a.address))) {
        return (callback as (e: Error | null) => void)(new BlockedUrlError("That host resolves to a private or internal address, which is not allowed."));
      }
      if (options.all) (callback as (e: null, a: dns.LookupAddress[]) => void)(null, list);
      else (callback as (e: null, a: string, f: number) => void)(null, list[0].address, list[0].family);
    });
  };
}

/* ---------- request ---------- */

export type SafeInit = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal };

export function safeFetch(rawUrl: string, init: SafeInit = {}, allowPrivate = allowPrivateHosts()): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return reject(new BlockedUrlError("That is not a valid URL."));
    }
    const secure = url.protocol === "https:";
    if (!secure && !(allowPrivate && url.protocol === "http:")) return reject(new BlockedUrlError("The base URL must start with https://."));
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!allowPrivate) {
      const why = blockedHostReason(host);
      if (why) return reject(new BlockedUrlError(why));
    }
    const signal = init.signal ?? AbortSignal.timeout(60_000);
    if (signal.aborted) return reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
    const body = init.body;
    const headers: Record<string, string | number> = { ...init.headers, "accept-encoding": "identity" };
    if (body !== undefined) headers["content-length"] = Buffer.byteLength(body);
    const req = (secure ? https : http).request(
      { protocol: url.protocol, hostname: host, port: url.port || undefined, path: `${url.pathname}${url.search}`, method: init.method ?? "GET", headers, agent: false, lookup: net.isIP(host) ? undefined : guardedLookup(allowPrivate) },
      res => {
        const status = res.statusCode ?? 502;
        if (status >= 300 && status < 400) {
          res.resume();
          return reject(new BlockedUrlError("The endpoint redirected the request. Use its final address as the base URL."));
        }
        const out = new Headers();
        for (const [name, value] of Object.entries(res.headers)) {
          if (Array.isArray(value)) value.forEach(v => out.append(name, v));
          else if (value !== undefined) out.set(name, String(value));
        }
        if (status < 200 || status === 204 || status === 205 || status > 599) {
          res.resume();
          return resolve(new Response(null, { status: status > 599 || status < 200 ? 502 : status, headers: out }));
        }
        resolve(new Response(Readable.toWeb(res) as unknown as ReadableStream, { status, headers: out }));
      },
    );
    const onAbort = () => req.destroy(Object.assign(new Error("aborted"), { name: "AbortError" }));
    signal.addEventListener("abort", onAbort, { once: true });
    req.on("close", () => signal.removeEventListener("abort", onAbort));
    req.on("error", reject);
    req.end(body);
  });
}

/** Turns a network failure into a sentence a person can act on. */
export function describeNetworkError(error: unknown, label: string): string {
  if (error instanceof BlockedUrlError) return error.message;
  const e = error as { name?: string; code?: string; cause?: { code?: string } } | null;
  const code = e?.code ?? e?.cause?.code ?? "";
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return `${label} took too long to respond. Try again in a moment.`;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return `Could not find ${label}'s server. Check the base URL.`;
  if (code === "ECONNREFUSED") return `${label}'s server refused the connection. Check the base URL and port.`;
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|TLS_CERT/i.test(code)) return `Could not verify ${label}'s TLS certificate, so the connection was refused.`;
  return `Could not reach ${label}. Check the connection and try again.`;
}
