# Upgrade notes: jar transfers, Chit Intelligence and the AI assistant

Branch: `feature/jar-transfers-chit-intelligence-ai-assistant` (based on `main` @ `663a120`). Nothing was pushed or deployed.

## What this adds (all additive)

| Feature | Where | How it is stored |
| --- | --- | --- |
| **Jar-to-jar transfers** | Money jars -> *Transfer*; *Recent transfers* panel with *Reverse* | new entity `jarTransfers` in `finance_records` |
| **Choose Yes/No when a jar's account changes** | the existing jar edit form -> Mapped account | an `accountMove` record in `jarTransfers` (only on *Yes*) |
| **Chit Intelligence** | each chit card ("advice" strip) and Investments -> *Chit calculator* | entities `chitPlans`, `chitAuctions` in `finance_records` |
| **AI assistant** (OpenAI, OpenRouter, Google AI Studio/Gemini, Groq, Mistral, DeepSeek, xAI, Together, Anthropic, or any OpenAI-compatible service) | chat panel on Home; provider, key, model and privacy in Settings -> *AI assistant* | encrypted rows in `user_api_keys`: `openai` (unchanged name), `ai:<provider>` per extra provider, and `ai:active` (which one is in use) |

Same-account transfers change only jar balances; cross-account transfers also move cash between the two accounts. Transfers and account moves are never income or spending. With no `jarTransfers` records every balance function returns exactly what it did before.

## Database: no migration is required

* `supabase/schema.sql` and `src/db/*` are **unchanged**. `finance_records.entity` is free text, so the three new entity names need no schema change.
* Provider keys reuse `user_api_keys` and the existing `API_KEY_ENCRYPTION_SECRET` (AES-256-GCM, same format as the Finnhub/Twelve Data keys). The encrypted value is a small JSON document `{key, model, share}`.
* Row Level Security and the `finance_records_owner` policy are untouched. Every new query is scoped to the user verified from the Supabase bearer token.
* Verified: `supabase/schema.sql` applies cleanly twice (idempotent) and the Drizzle schema matches it column for column.
* Nothing in this branch writes to, truncates or resets production data, and there is no reset/seed endpoint.

## Environment variables

No new required variable. Existing ones keep working: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_DATABASE_URL`, `API_KEY_ENCRYPTION_SECRET`, `CRON_SECRET`, `VAPID_*`, `FINNHUB_API_KEY`, `TWELVEDATA_API_KEY`.
`API_KEY_ENCRYPTION_SECRET` must be set (>= 24 characters) for users to save an AI key, exactly as for the market-price keys.
Optional and new (all unset by default): `ASSISTANT_<PROVIDER>_BASE_URL` (e.g. `ASSISTANT_OPENROUTER_BASE_URL`) and `OPENAI_BASE_URL` point a built-in provider at your own proxy/gateway; `ASSISTANT_ALLOW_PRIVATE_HOSTS=true` lets *Custom* providers use http/private addresses for self-hosting (**ignored on Vercel**). There is deliberately **no** shared AI key, so open sign-ups can never spend your credit.

## API

| Route | Change |
| --- | --- |
| `/api/data` | contract unchanged. Validates the 3 new entities; blocks deleting a jar/account that has transfers; transfers can be created and reversed, not edited. |
| `/api/assistant` | **new**. `GET` status (providers with a saved key, the one in use; never a key), `PUT {provider?, apiKey?, model?, share?, baseUrl?}` save a key / switch provider / change model (the key and model are verified with the provider first), `DELETE {provider?}`, `POST` chat (streams plain text). A request without `provider` means OpenAI, as in the previous release. Bearer token verified server-side. |
| `/api/assistant/models` | **new**. `POST {provider, apiKey?, baseUrl?}` lists the models a provider offers so Settings can show real, current names. Rate limited (20 per 5 minutes per user). |
| `/api/keys`, `/api/quotes`, `/api/import`, `/api/notifications*`, `/api/cron/*`, `/api/health` | not modified (see "Behaviour to be aware of" for import). `/api/reset` does not exist in this repository. |

## Deploying safely (Vercel)

1. Review the branch (`git diff main...feature/jar-transfers-chit-intelligence-ai-assistant`). Do **not** merge to `main` yet.
2. Push the branch (not `main`). Vercel creates a **Preview** deployment for it. Check that Preview has the same variables as Production (it must have the Supabase variables and `API_KEY_ENCRYPTION_SECRET`).
3. On the Preview URL, sign in with a **test account**, not your real one, and try: a jar transfer and its reversal; changing a jar's account with Yes and with No; Investments -> Chit calculator and a chit card's advice; Settings -> AI assistant (paste a key) and ask a question on Home. Check the mobile layout and dark mode (these were never viewed in a real browser; see below).
4. Then sign in with your real account on Preview and confirm your existing records, balances and exports look identical. The Preview shares your production database, so only do read-only checks until you are satisfied.
5. Take a Supabase backup (Database -> Backups, or `pg_dump`) before merging.
6. Merge to `main`; Vercel deploys. **Rollback:** Vercel -> Deployments -> promote the previous deployment (no database rollback is needed because no schema changed). Records created with the new features stay in `finance_records` and are ignored by older code.

## Behaviour to be aware of

* Excel import replaces all of the signed-in user's data (existing behaviour). The workbook now also carries three new sheets (`JarTransfers`, `ChitPlans`, `ChitAuctions`). Importing an **older** workbook therefore clears transfers, chit plans and auction results as part of "replace".
* Deleting a chit investment leaves its `chitPlans`/`chitAuctions` rows behind (harmless; they are ignored).
* Changing a jar's account with *Yes* makes two requests (move record, then the jar update). If the second fails the app removes the move record again; if the browser is closed in between, the move can be undone from *Recent transfers*.
* The assistant needs a signed-in workspace. In demo mode (not signed in) the panel only explains that.
* If `API_KEY_ENCRYPTION_SECRET` is ever changed, saved AI keys become unreadable and users are asked to re-enter them (same as the market-price keys).
* **Several providers per user.** Each user can keep a key for every provider and switch between them in Settings; one is "in use". Keys saved by the previous release (the `openai` row) are read as OpenAI with no migration. Rolling back to the previous deployment keeps working for OpenAI users; keys for other providers are simply ignored by the old code.
* **Custom providers.** The base URL is typed by the user and called from your server, so it is restricted: public `https` only, no credentials or query in the URL, private/loopback/link-local/metadata addresses are refused (checked again at connect time, which also defeats DNS tricks), redirects are not followed. The built-in providers use fixed addresses.
* **Model names change often.** The built-in defaults are only starting points. Saving checks the model against the provider's own list (and suggests real ones), and *Load models* shows the current list.
* `package-lock.json` is new: the original repository had none, so Vercel used to resolve version ranges at build time. The lock pins what resolved on the day it was generated (for example `@supabase/supabase-js` 2.120.0, `next` 16.4.2).


---

# Release 3: themes, section icons, multi-select featured balance, floating chatbot, simpler Add transaction

Same branch (`feature/jar-transfers-chit-intelligence-ai-assistant`). Nothing was pushed or deployed.

## Storage and database: still no migration

* Four **optional** columns were added to the existing `homeSettings` record, which lives in `finance_records` like everything else: `sourceIds` (JSON list of the chosen accounts/jars), `theme`, `accent` (custom colour), `navIcons` (JSON map of section -> icon). `supabase/schema.sql` and `src/db/*` are unchanged.
* Older rows and older Excel workbooks simply have them empty; the workbook gains four columns on the *HomeSettings* sheet.
* `/api/data` validates the new fields server-side (known theme id, `#rrggbb` accent only for the custom theme, section ids and icon names from a whitelist, every selected account/jar must exist, `sourceId` must equal the first of `sourceIds`). Other routes are untouched.
* Light/dark is **per device** (localStorage), the colour theme and icons are **per account**.

## Behaviour to be aware of

* **Rolling back / old app versions:** an older version of the app does not know the new fields; saving the home screen with it clears the theme, icons and multi-selection (everything else is untouched). A single-account/jar featured balance keeps working because `sourceId` is still written.
* **Browser support:** the theme uses `color-mix()` (Chrome/Edge 111+, Safari 16.2+, Firefox 113+), `:where()`, `:has()` and `inert`. On an older browser the app simply stays in the Classic colours.
* **Classic is unchanged.** Theme rules apply only when a non-Classic theme is active. The one visible difference in Classic: the Home cash-flow chart line now uses the accent variable (#7466eb) instead of #7767ed, a 1-2% shade change.
* **Add transaction:** amounts are stored as text like before (`"28"`). New transactions preselect the jar of your most recent transaction and your most-used category. The old *"What is this transaction?"* dropdown became chips with the same options and the same validation. Save/Cancel stay on screen (sticky footer) and wrap on phones.
* **Pre-existing bug fixed:** the demo data stamped every sample transaction with the current millisecond, so the order of same-day rows could differ between the server-rendered page and the browser, giving an intermittent React hydration error (about 1 load in 10 on days before the 20th). Sample transactions now carry fixed, increasing timestamps (same visible order).
* **Chatbot button:** only on the Home screen. It is hidden when you leave Home; your conversation is kept for the tab.

## New files / changed files

New: `src/lib/calc-expression.ts`, `themes.json`, `themes.ts`, `featured.ts`, `nav-icons.ts`, `tx-defaults.ts`; `src/app/amount-field.tsx`, `transaction-form.tsx`, `theme-settings.tsx`, `nav-icon-settings.tsx`, `use-theme.ts`, `themes.css` (generated), `scripts/gen-theme-css.mjs`.
Changed: `page.tsx`, `home-editor.tsx`, `assistant-chat.tsx`, `icon-picker.tsx` (optional compact mode), `layout.tsx` (theme stylesheet + pre-paint script), `api/data/route.ts` (validation), `finance.ts`, `new-features.css`, three chart colours in `finance-features.tsx`, `jar-workspace.tsx`, `chit-funds.tsx`.
Environment variables: none added.
