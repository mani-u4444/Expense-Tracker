# Integration notes — landing page, profile, grouped settings, flexible schedules, modern notifications

Everything below is **additive**. No existing table, column, RLS policy, API route or environment
variable was removed or renamed, and no production data is touched by this release.

## 1. New features

| Feature | Where | Storage |
| --- | --- | --- |
| Welcome / landing page (demo, sign-in, sign-up, Google, forgot password) | First visit & after logout | `localStorage["dailywise-entry"] = "demo"` remembers the demo choice; Supabase session remembers signed-in users |
| Auth-aware navigation | `page.tsx` entry gate | Authenticated users skip the landing page; logout / exit-demo returns to it; browser refresh keeps the session |
| Profile menu (avatar dropdown: My Profile, Settings, Log out / Exit demo) | Top bar | — |
| My Profile page (photo, full name, phone; email read-only) | Profile view + Settings → Account & profile | Supabase Auth `user_metadata` (`full_name`, `phone`, `avatar_url`) — **no database migration** |
| Settings reorganised into named categories with a sidebar (desktop) / pill nav (mobile) | Settings view | — |
| Recurring payments on any schedule: weekly, fortnightly, monthly, every 3 months, every 4 months, every N days, half-yearly, yearly | Recurring payments page, add/edit form (schedule picker + live preview of next due dates) | two new keys inside the existing `recurring` payload: `frequency`, `intervalDays` — jsonb payload, **no schema change** |
| Modern toast notifications (stacked, glass, progress bar, pause on hover, success/error/info tones) | Whole app, replaces the single toast bar | — |
| Modernised push-notification panel (hero status card, enable/disable/test, facts) | Settings → Notifications | — |
| About & support panel (version, stack, status link) | Settings → About & support | — |

## 2. Database changes: NONE required

* `recurring.frequency` / `recurring.intervalDays` live inside the existing `finance_records.payload`
  jsonb column. Rows saved before this release simply have no `frequency` key and are treated as
  monthly — identical behaviour to before.
* Profile fields live in Supabase Auth `user_metadata`, not in app tables.
* `supabase/schema.sql` and `src/db/schema.ts` are unchanged; RLS policies are untouched; every
  query remains scoped to the authenticated user id.
* Excel export gains two trailing Recurring columns (`frequency`, `intervalDays`). Old workbooks
  still import cleanly (missing columns become empty strings).

## 3. Environment variables: NONE new

Existing variables keep working unchanged: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_DATABASE_URL` (falls back to `DATABASE_URL`), `API_KEY_ENCRYPTION_SECRET`, `CRON_SECRET`,
`VAPID_*`, `FINNHUB_API_KEY`, `TWELVEDATA_API_KEY`, assistant `*_BASE_URL` overrides.

## 4. API compatibility

| Route | Change |
| --- | --- |
| `/api/data` | Contract unchanged. Recurring validation now accepts `frequency`/`intervalDays` (monthly records validated exactly as before). Duplicate-payment guard is schedule-aware: monthly = one record per month (unchanged), other schedules = one record per due date. |
| `/api/import`, `/api/keys`, `/api/quotes`, `/api/assistant*`, `/api/notifications*`, `/api/cron/*`, `/api/health` | untouched |
| Notification planner (cron) | plans per **due date** from the same occurrence engine, so every schedule gets due-day / advance / overdue alerts. Message text now includes the schedule label. |

## 5. Files

**New:** `src/lib/recurrence.ts`, `src/app/toast.tsx`, `src/app/toasts.css`,
`src/app/settings-groups.tsx`, `src/app/settings-groups.css`, `src/app/recurrence.css`,
`src/app/landing.tsx`, `src/app/landing.css`, `src/app/profile-menu.tsx`, `src/app/profile-settings.tsx`,
`src/app/profile.css`, `src/app/about-settings.tsx`, `docs/INTEGRATION_NOTES.md`

**Modified:** `src/app/page.tsx`, `src/app/finance-features.tsx`, `src/app/notification-settings.tsx`,
`src/app/globals.css`, `src/app/notifications.css`, `src/app/api/data/route.ts`,
`src/lib/ledger.ts`, `src/lib/finance.ts`, `src/lib/notification-planner.ts`,
`src/lib/assistant-context.ts`

**Intentionally untouched:** `supabase/schema.sql`, `src/db/*`, all other API routes, `public/sw.js`,
`public/manifest.webmanifest`, `vercel.json`, assistant stack, market/quotes stack, chit funds,
investment sales, jar transfers, liabilities, reports, budgets, goals, imports/exports logic.

## 6. Validation results (run in this workspace)

* `npm ci` equivalent install — OK
* `npx tsc --noEmit` — 0 errors
* `npx next typegen` — OK
* `npm run lint` — 0 errors, 0 warnings
* `npm run build` — OK (all 13 routes)
* Production smoke (`build_and_start` + `/api/health`) — OK

## 7. Behaviour to be aware of

* Marking a non-monthly payment paid records the expense **on that due date**; the duplicate guard
  therefore blocks a second record for the same date (monthly keeps its per-month guard).
* A payment with no due date in the viewed month shows its next upcoming date instead.
* Avatar photos are resized to 96×96 JPEG (~10 KB) before being stored in user metadata.
* Demo and cloud workspaces stay separate: demo choice is a localStorage flag; cloud data requires a
  Supabase session. Logging out or exiting demo always returns to the landing page.
* If Supabase env vars are absent the landing page offers the demo path and explains that cloud
  sign-in is not configured — nothing crashes.

## 8. Deploying safely (Vercel)

1. Review the diff on a feature branch; do **not** push straight to `main`.
2. Push the branch → Vercel creates a Preview deployment. Confirm Preview has the same env vars as
   Production (Supabase trio, `API_KEY_ENCRYPTION_SECRET`, `CRON_SECRET`, `VAPID_*`).
3. On Preview, with a **test account**: open the landing page, try demo, sign in/out, Google (if
   enabled), forgot password; edit the profile (photo, name, phone); open every settings category;
   create weekly / every-3-months / every-N-days payments and mark one paid; enable notifications.
4. Sign in with your real account on Preview and verify existing records, balances and exports look
   identical (read-only checks — Preview shares the production database).
5. Take a Supabase backup (Database → Backups) before merging.
6. Merge to `main`. Rollback = promote the previous Vercel deployment; no database rollback is
   needed because the schema never changed.
