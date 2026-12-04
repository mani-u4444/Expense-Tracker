-- Run this once in Supabase Dashboard → SQL Editor before deploying.
-- The Next.js API uses the Supabase transaction pooler and verifies every
-- bearer token with Supabase Auth before accessing these tables with Drizzle.

create table if not exists public.finance_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  entity text not null,
  record_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, entity, record_id)
);

create table if not exists public.user_api_keys (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  encrypted_key text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

alter table public.finance_records enable row level security;
alter table public.user_api_keys enable row level security;

drop policy if exists "finance_records_owner" on public.finance_records;
create policy "finance_records_owner" on public.finance_records
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- API keys are only read/written by the authenticated Next.js server route.
-- No PostgREST policy is granted for this table; even users cannot fetch ciphertext directly.
revoke all on public.user_api_keys from anon, authenticated;

-- Push subscriptions and preferences are only accessed through authenticated
-- Next.js routes. Keep push endpoints and encryption keys out of PostgREST.
create table if not exists public.push_subscriptions (
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  recurring_enabled boolean not null default true,
  digest_enabled boolean not null default true,
  show_amounts boolean not null default true,
  reminder_days_before integer not null default 1,
  currency text not null default 'USD',
  time_zone text not null default 'UTC',
  updated_at timestamptz not null default now()
);
alter table public.notification_preferences add column if not exists show_amounts boolean not null default true;
create table if not exists public.notification_dispatches (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  target_key text not null,
  sent_date text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, target_key, sent_date)
);
alter table public.push_subscriptions enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_dispatches enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
revoke all on public.notification_preferences from anon, authenticated;
revoke all on public.notification_dispatches from anon, authenticated;
