-- Supabase SQL Editor'de bir kez çalıştırın.
create extension if not exists pgcrypto;

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 90),
  category text not null check (category in ('Tartışma','Oyun','Tanışma','Anket','İtiraf')),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 24),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

alter table public.rooms enable row level security;
alter table public.messages enable row level security;

-- Herkes aktif odaları okuyabilir. Oda ekleme/değiştirme sadece admin rolündedir.
create policy "Public can read active rooms" on public.rooms
for select to anon, authenticated using (is_active = true);

create policy "Admins manage rooms" on public.rooms
for all to authenticated
using ((auth.jwt()->'app_metadata'->>'role') = 'admin')
with check ((auth.jwt()->'app_metadata'->>'role') = 'admin');

-- Anonim oturum açmış kullanıcılar mesajları okuyabilir ve kendi adına yazabilir.
create policy "Signed in users read messages" on public.messages
for select to authenticated using (true);

create policy "Users insert own messages" on public.messages
for insert to authenticated
with check (auth.uid() = user_id);

-- Realtime yayınlarına tabloları ekle.
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
when others then
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='messages') then raise; end if;
end $$;

-- Örnek odalar
insert into public.rooms(title,category,description) values
('Yapay zekâ insanlığı ileri mi götürüyor?','Tartışma','Geleceği birlikte tartışalım.'),
('Bir dakikada cevap ver!','Oyun','Hızlı sorular, hızlı cevaplar.'),
('Gece kuşları burada mı?','Tanışma','Yeni insanlarla tanış, sohbet et.'),
('Sence mutluluk nedir?','Tartışma','Herkesin farklı bir cevabı var.'),
('Hangisini seçerdin?','Anket','İki seçenek, tek karar.'),
('Kimseye anlatamadıkların','İtiraf','Yargılamadan dinliyoruz.')
on conflict do nothing;