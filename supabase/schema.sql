-- Anki+ : schéma Supabase. À exécuter UNE fois dans « SQL Editor » (bouton Run).
--
-- Une seule table `records` contient tout (paquets, notes, cartes, historique, images, réglages) :
-- un enregistrement = (kind, id) + son contenu JSON. Le serveur numérote chaque écriture (`seq`) pour que
-- chaque appareil sache « ce qui a changé depuis la dernière fois ».

create sequence if not exists public.records_seq;

create table if not exists public.records (
  user_id           uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  kind              text        not null check (kind in ('decks', 'notes', 'cards', 'reviews', 'images', 'settings')),
  id                text        not null,
  data              jsonb,
  deleted           boolean     not null default false,
  -- Horloge de l'appareil au moment de la modification : sert à départager deux versions (la plus récente gagne).
  client_updated_at bigint      not null,
  seq               bigint      not null default nextval('public.records_seq'),
  updated_at        timestamptz not null default now(),
  primary key (user_id, kind, id)
);

create index if not exists records_user_seq_idx on public.records (user_id, seq);

-- Sécurité : chacun ne voit et ne modifie que ses propres lignes.
alter table public.records enable row level security;

drop policy if exists "records_select_own" on public.records;
drop policy if exists "records_insert_own" on public.records;
drop policy if exists "records_update_own" on public.records;
drop policy if exists "records_delete_own" on public.records;

create policy "records_select_own" on public.records for select using (user_id = auth.uid());
create policy "records_insert_own" on public.records for insert with check (user_id = auth.uid());
create policy "records_update_own" on public.records for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "records_delete_own" on public.records for delete using (user_id = auth.uid());

-- Numérotation de chaque écriture ; une version plus ancienne que celle du serveur est ignorée.
create or replace function public.records_before_write() returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and new.client_updated_at < old.client_updated_at then
    return null; -- ignoré : le serveur a déjà une version plus récente
  end if;
  new.seq := nextval('public.records_seq');
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists records_before_write on public.records;
create trigger records_before_write
  before insert or update on public.records
  for each row execute function public.records_before_write();

grant select, insert, update, delete on public.records to authenticated;
grant usage, select on sequence public.records_seq to authenticated;
