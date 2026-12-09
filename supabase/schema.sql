-- Finance: синхронизация. Выполнить один раз: Supabase → SQL Editor → New query → вставить → Run.
-- Данные зашифрованы на телефоне; здесь хранится только шифротекст. Каждый видит только свои строки (RLS).

create sequence if not exists public.records_seq;

create table if not exists public.records (
  user_id    uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  tbl        text    not null,               -- таблица приложения: wallets, transactions, …
  id         text    not null,               -- id записи в приложении
  data       text,                           -- AES-GCM шифротекст (null, если запись удалена)
  deleted    boolean not null default false,
  seq        bigint  not null default nextval('public.records_seq'), -- номер изменения: телефон забирает всё после своего курсора
  updated_at timestamptz not null default now(),
  primary key (user_id, tbl, id)
);
create index if not exists records_user_seq on public.records (user_id, seq);

-- каждое изменение получает новый номер, чтобы другие устройства его забрали
create or replace function public.records_touch() returns trigger language plpgsql as $$
begin
  new.seq := nextval('public.records_seq');
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records for each row execute function public.records_touch();

-- соль и проверочная строка для пароля шифрования (сам пароль сюда не попадает)
create table if not exists public.vault (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  salt       text not null,
  iter       int  not null,
  "check"    text not null,
  created_at timestamptz not null default now()
);

alter table public.records enable row level security;
alter table public.vault   enable row level security;

drop policy if exists "own records" on public.records;
create policy "own records" on public.records for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own vault read" on public.vault;
create policy "own vault read" on public.vault for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "own vault create" on public.vault;
create policy "own vault create" on public.vault for insert to authenticated with check ((select auth.uid()) = user_id);
-- vault нельзя изменить или удалить из приложения: иначе можно потерять доступ к данным

grant select, insert, update, delete on public.records to authenticated;
grant select, insert on public.vault to authenticated;
grant usage on sequence public.records_seq to authenticated;
