create table if not exists profiles (
    clerk_user_id text primary key,
    display_name  text not null default '',
    avatar        text,
    plan          text not null default 'free' check (plan in ('free','pro')),
    created_at    timestamptz not null default now()
);
create table if not exists settings (
    user_id       text primary key references profiles(clerk_user_id) on delete cascade,
    appearance    jsonb not null,
    notifications jsonb not null,
    privacy       jsonb not null,
    updated_at    timestamptz not null default now()
);
create table if not exists usage_daily (
    user_id        text not null references profiles(clerk_user_id) on delete cascade,
    date           date not null,
    runs           int not null default 0,
    ai_calls       int not null default 0,
    active_minutes int not null default 0,
    primary key (user_id, date)
);

-- language sql doesn't allow multiple statements ending in a non-returning
-- one (the trailing `insert` must be the function's sole/final statement),
-- so the self-healing profiles insert needs plpgsql instead.
create or replace function increment_usage(
    p_user_id text, p_date date, p_runs int, p_ai_calls int, p_active_minutes int
) returns void language plpgsql set search_path = public as $$
begin
    -- A Clerk user who never hit GET /api/profile has no profiles row yet;
    -- usage_daily.user_id FK-references profiles(clerk_user_id), so heal it
    -- here before the insert below can violate that FK.
    insert into profiles (clerk_user_id) values (p_user_id) on conflict (clerk_user_id) do nothing;

    insert into usage_daily (user_id, date, runs, ai_calls, active_minutes)
    values (p_user_id, p_date, p_runs, p_ai_calls, p_active_minutes)
    on conflict (user_id, date) do update set
        runs = usage_daily.runs + excluded.runs,
        ai_calls = usage_daily.ai_calls + excluded.ai_calls,
        active_minutes = usage_daily.active_minutes + excluded.active_minutes;
end;
$$;

-- The server uses the service-role key (bypasses RLS); nothing else should
-- reach these tables through PostgREST's default anon/authenticated grants.
alter table profiles enable row level security;
alter table settings enable row level security;
alter table usage_daily enable row level security;
revoke execute on function increment_usage(text, date, int, int, int) from anon, authenticated;
