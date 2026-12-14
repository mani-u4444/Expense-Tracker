# Multi-Broker Stock Portfolio Integration & Real-Time P&L

This enhancement adds **read-only** multi-broker Indian stock portfolio tracking to the existing **Investments** section (`My assets` / `Broker portfolio & live P&L`).

## 1. Zero Database or Infrastructure Changes

* **No database migrations.** `src/db/schema.ts`, `src/db/index.ts`, `supabase/schema.sql`, and `drizzle.config.json` are untouched.
* **Encrypted server-only persistence** reuses the existing `user_api_keys` table (the exact same AES-256-GCM pattern used by `src/lib/quote-keys.ts` and `src/lib/assistant-store.ts`):
  * `provider = "broker:conn:<brokerId>:<accountKey>"` — encrypted connection metadata and tokens.
  * `provider = "broker:snap:<brokerId>:<accountKey>"` — encrypted normalized portfolio snapshot + daily portfolio value history.
* `user_api_keys` already has RLS enabled and `REVOKE ALL FROM anon, authenticated`, so neither ciphertext nor plaintext is exposed via PostgREST. Every query is scoped to the verified Supabase user ID.
* **No new environment variables required.** Reuses `API_KEY_ENCRYPTION_SECRET` (must be ≥ 24 random characters). Users supply their own personal broker app credentials in the **Connect Broker Account** modal.
* **No new npm packages.** Uses existing `jose`, `recharts`, `lucide-react`, `drizzle-orm`, and Node `crypto`.
* **No existing API routes modified.** All new endpoints are isolated under `/api/brokers/**`.

## 2. Supported Brokers & Redirect URIs

Register the matching redirect URI in each broker's developer console (replace `<YOUR_ORIGIN>` with your deployed Vercel URL, e.g. `https://your-app.vercel.app`):

| Broker | Auth Flow | Redirect URI | MF & SIP | Live Prices |
| --- | --- | --- | --- | --- |
| **Upstox** (v2/v3) | OAuth 2.0 or Access/Analytics Token | `<YOUR_ORIGIN>/api/brokers/callback/upstox` | Yes | Direct browser WebSocket (V3 single-use authorized URI, protobuf `ltpc`) |
| **Zerodha Kite** (v3) | OAuth 2.0 (SHA-256 checksum) | `<YOUR_ORIGIN>/api/brokers/callback/zerodha` | Yes (Coin) | Server-side throttled OHLC quotes (30s during market hours) |
| **Angel One SmartAPI** | Publisher OAuth or ephemeral MPIN+TOTP | `<YOUR_ORIGIN>/api/brokers/callback/angelone` | No* | Server-side throttled OHLC quotes |
| **FYERS** (v3) | OAuth 2.0 (SHA-256 `appIdHash`) | `<YOUR_ORIGIN>/api/brokers/callback/fyers` | No* | Server-side throttled quotes |
| **DhanHQ** (v2) | Personal Access Token + Client ID (Live/Sandbox) | *(not required)* | No* | Server-side throttled OHLC quotes (requires Dhan Data API plan) |

\* For brokers without official mutual fund APIs (Angel One, FYERS, Dhan), track schemes under **Investments → My assets** using their **MFAPI.in** scheme code for automatic daily NAV updates.

## 3. Security & Compliance

* **Read-only:** No order placement, modification, or cancellation endpoints are implemented.
* **Secrets never reach the browser:** `apiSecret`, `accessToken`, `refreshToken`, and `feedToken` are stripped by `toPublicConnection()` before any JSON response.
* **No passwords/OTPs stored:** Angel One's optional MPIN + 6-digit TOTP inputs are exchanged once for a session JWT over HTTPS and immediately discarded.
* **CSRF-protected OAuth:** `POST /api/brokers` issues a 10-minute HS256-signed `state` JWT (via `jose`) bound to `{ uid, brokerId, accountKey, nonce }` and sets a matching `HttpOnly; SameSite=Lax` cookie verified on callback.
* **Rate-limited:** `/api/brokers`, `/sync`, `/quotes`, `/history`, and `/stream` reuse `src/lib/assistant-limit.ts`.
* **No unnecessary polling:** Live updates are strictly opt-in, pause when the browser tab is hidden, and pause automatically outside NSE/BSE cash hours (09:15–15:30 IST, Mon–Fri) for quote-refresh brokers.

## 4. Known Platform / Broker Limitations (No Backend Change Needed)

1. **Sub-second WebSocket on Zerodha / Angel One / FYERS / Dhan:** Unlike Upstox V3 (which issues a single-use `authorized_redirect_uri` without embedding your access token), these four brokers require passing your `access_token` / `feed_token` in the WebSocket handshake. Exposing that token to the browser would violate security requirements, and Vercel serverless functions cannot hold persistent outbound WebSockets. Therefore they use throttled server-side REST quotes (30s, market hours only). If you later want sub-second streaming for those four brokers, add a separate persistent relay service (e.g., Fly.io/Railway) — **not** implemented here to keep the deployed infrastructure untouched.
2. **Historical trade book:** Most Indian broker APIs only return **same-day** orders and trades via REST. `dailywise` preserves previously synced executed trades across syncs (deduplicated, capped at 500 per account) to build multi-day history over time.
3. **Daily token expiry:** Per SEBI/exchange rules, standard OAuth tokens expire daily (Upstox 03:30 IST, Zerodha 06:00 IST, FYERS 06:30 IST, Angel One midnight IST). Expired accounts are flagged `token_expired` with a one-click **Re-authorize** button while keeping the last synced snapshot readable.
4. **Sector data:** None of the 5 holdings endpoints return sector classification directly; common NSE/BSE symbols are mapped client-side and clearly marked as estimated (`Unclassified` otherwise).
