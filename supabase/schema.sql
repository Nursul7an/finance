-- Finance: облачная копия данных. Выполнить один раз: Supabase → SQL Editor → New query → вставить → Run.
-- Рабочая база — на телефоне; сюда приложение копирует каждую запись (jsonb). Каждый видит только свои строки (RLS).
-- Ключ Claude API сюда не попадает.

create sequence if not exists public.records_seq;

create table if not exists public.records (
  user_id    uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  tbl        text    not null,               -- таблица приложения: wallets, transactions, …
  id         text    not null,               -- id записи в приложении
  data       jsonb,                          -- запись целиком (null, если удалена)
  deleted    boolean not null default false,
  seq        bigint  not null default nextval('public.records_seq'), -- номер изменения: телефон забирает всё после своего курсора
  updated_at timestamptz not null default now(),
  primary key (user_id, tbl, id)
);
create index if not exists records_user_seq on public.records (user_id, seq);
create index if not exists records_user_tbl on public.records (user_id, tbl) where not deleted;

-- каждое изменение получает новый номер, чтобы другие устройства его забрали
create or replace function public.records_touch() returns trigger language plpgsql as $$
begin
  new.seq := nextval('public.records_seq');
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records for each row execute function public.records_touch();

alter table public.records enable row level security;
drop policy if exists "own records" on public.records;
create policy "own records" on public.records for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.records to authenticated;
grant usage on sequence public.records_seq to authenticated;

-- ───────────── Удобные представления для просмотра и отчётов (суммы в сомах/долларах, не в тыйынах)
-- security_invoker: представления подчиняются тем же правилам RLS — каждый видит только своё.

create or replace view public.v_wallets with (security_invoker = true) as
select user_id, (data->>'id')::bigint as id, data->>'name' as name, data->>'kind' as kind, data->>'currency' as currency,
       data->>'scope' as scope, (data->>'businessId')::bigint as business_id, data->>'structure' as structure,
       (data->>'liquid')::boolean as liquid, round((data->>'opening')::numeric / 100, 2) as opening, coalesce((data->>'archived')::boolean, false) as archived
from public.records where tbl = 'wallets' and not deleted;

create or replace view public.v_transactions with (security_invoker = true) as
select r.user_id, (r.data->>'id')::bigint as id, (r.data->>'date')::date as date, r.data->>'type' as type,
       round((r.data->>'amount')::numeric / 100, 2) as amount, r.data->>'currency' as currency, r.data->>'scope' as scope,
       c.data->>'name' as category, b.data->>'name' as business, w.data->>'name' as wallet,
       r.data->>'incomeKind' as income_kind, r.data->>'note' as note, r.data->>'source' as source
from public.records r
left join public.records c on c.user_id = r.user_id and c.tbl = 'categories' and c.id = r.data->>'categoryId'
left join public.records b on b.user_id = r.user_id and b.tbl = 'businesses' and b.id = r.data->>'businessId'
left join public.records w on w.user_id = r.user_id and w.tbl = 'wallets' and w.id = r.data->>'walletId'
where r.tbl = 'transactions' and not r.deleted;

create or replace view public.v_assets with (security_invoker = true) as
select user_id, (data->>'id')::bigint as id, data->>'name' as name, data->>'kind' as kind, round((data->>'value')::numeric / 100, 2) as value,
       data->>'currency' as currency, (data->>'valuedAt')::date as valued_at, coalesce((data->>'personalUse')::boolean, false) as personal_use,
       (data->>'depreciation')::numeric as depreciation, data->>'scope' as scope, coalesce((data->>'sold')::boolean, false) as sold
from public.records where tbl = 'assets' and not deleted;

create or replace view public.v_debts with (security_invoker = true) as
select user_id, (data->>'id')::bigint as id, data->>'direction' as direction, data->>'counterparty' as counterparty,
       round((data->>'amount')::numeric / 100, 2) as amount, data->>'currency' as currency, (data->>'dueDate')::date as due_date,
       coalesce(data->>'scope', 'personal') as scope, data->>'purpose' as note, coalesce((data->>'closed')::boolean, false) as closed
from public.records where tbl = 'debts' and not deleted;

create or replace view public.v_businesses with (security_invoker = true) as
select user_id, (data->>'id')::bigint as id, data->>'name' as name, data->>'activity' as activity, coalesce(data->>'role', 'active') as role,
       round((data->>'invested')::numeric / 100, 2) as invested, data->>'currency' as currency, data->>'startedAt' as started_at, data->>'status' as status
from public.records where tbl = 'businesses' and not deleted;

grant select on public.v_wallets, public.v_transactions, public.v_assets, public.v_debts, public.v_businesses to authenticated;
