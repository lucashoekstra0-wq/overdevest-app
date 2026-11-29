-- =====================================================================
--  Overdevest App – database (Supabase / PostgreSQL)
--  Plak dit hele bestand in Supabase > SQL Editor en klik op "Run".
--  Pas eerst de twee regels onder "INSTELLINGEN" aan.
-- =====================================================================

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------
--  Instellingen
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  key   text primary key,
  value jsonb not null
);

insert into public.settings (key, value) values
  -- INSTELLINGEN: alleen e-mailadressen met dit domein mogen inloggen
  ('allowed_domain', '"overdevestadviseurs.nl"'),
  -- INSTELLINGEN: deze adressen worden automatisch beheerder (Lucas en Dennis)
  ('admin_emails',   '["lucas@overdevestadviseurs.nl", "dennis@overdevestadviseurs.nl"]'),
  ('lunch_deadline', '"11:30"'),
  ('roulette_time',  '"10:30"'),
  ('snack_day',      '5'),
  ('tv_key',         to_jsonb(substr(md5(random()::text || clock_timestamp()::text), 1, 24))),
  ('linkedin_url',   '""'),
  ('instagram_url',  '""')
on conflict (key) do nothing;

create or replace function public.setting(k text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from public.settings where key = k
$$;

create or replace function public.now_nl() returns timestamp
language sql stable as $$ select (now() at time zone 'Europe/Amsterdam') $$;

create or replace function public.today_nl() returns date
language sql stable as $$ select (now() at time zone 'Europe/Amsterdam')::date $$;

create or replace function public.week_code(d date default null) returns text
language sql stable as $$ select to_char(coalesce(d, public.today_nl()), 'IYYY-"W"IW') $$;

-- ---------------------------------------------------------------------
--  Profielen
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users on delete cascade,
  email         text not null unique,
  full_name     text not null default '',
  is_admin      boolean not null default false,
  active        boolean not null default true,
  in_roulette   boolean not null default true,
  show_birthday boolean not null default true,
  notify        jsonb not null default '{"lunch":true,"social":true,"verjaardag":true,"werknemer":true}',
  created_at    timestamptz not null default now()
);

-- Verjaardag apart, zodat collega's alleen zien wat iemand wil delen
create table if not exists public.private_profiles (
  user_id  uuid primary key references public.profiles on delete cascade,
  birthday date
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

-- Ingelogd én actief account
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select active from public.profiles where id = auth.uid()), false)
$$;

-- Nieuwe gebruiker: domein controleren en profiel aanmaken
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  dom    text := public.setting('allowed_domain') #>> '{}';
  admins jsonb := coalesce(public.setting('admin_emails'), '[]');
  local  text := split_part(new.email, '@', 1);
  nm     text;
begin
  if dom is not null and dom <> '' and lower(split_part(new.email, '@', 2)) <> lower(dom) then
    raise exception 'Alleen e-mailadressen van @% hebben toegang', dom;
  end if;
  nm := initcap(replace(replace(local, '.', ' '), '-', ' '));
  -- Nieuwe accounts wachten op goedkeuring door een beheerder (behalve de beheerders zelf)
  insert into public.profiles (id, email, full_name, is_admin, active)
  values (new.id, lower(new.email), nm, admins ? lower(new.email), admins ? lower(new.email))
  on conflict (id) do nothing;
  insert into public.private_profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Gewone medewerkers mogen hun eigen rechten niet aanpassen
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    new.is_admin    := old.is_admin;
    new.active      := old.active;
    new.in_roulette := old.in_roulette;
    new.email       := old.email;
  end if;
  return new;
end $$;

drop trigger if exists guard_profile on public.profiles;
create trigger guard_profile before update on public.profiles
  for each row execute function public.guard_profile();

-- ---------------------------------------------------------------------
--  Aanwezigheid
-- ---------------------------------------------------------------------
create table if not exists public.presence (
  user_id uuid not null references public.profiles on delete cascade default auth.uid(),
  day     date not null default public.today_nl(),
  status  text not null check (status in ('kantoor', 'thuis', 'vrij')),
  primary key (user_id, day)
);

-- ---------------------------------------------------------------------
--  Lunch, snacks en boodschappen
-- ---------------------------------------------------------------------
create table if not exists public.snacks (
  id     bigint generated always as identity primary key,
  name   text not null,
  active boolean not null default true,
  sort   int not null default 0
);

create table if not exists public.lunch_orders (
  user_id    uuid not null references public.profiles on delete cascade default auth.uid(),
  day        date not null,
  joins      boolean not null default true,
  items      jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

create or replace function public.lunch_open(d date) returns boolean
language sql stable as $$
  select d > public.today_nl()
      or (d = public.today_nl()
          and public.now_nl()::time < (public.setting('lunch_deadline') #>> '{}')::time)
$$;

create table if not exists public.duties (
  day     date not null,
  kind    text not null check (kind in ('tafel', 'airfryer')),
  user_id uuid not null references public.profiles on delete cascade,
  done    boolean not null default false,
  primary key (day, kind)
);

-- Lunchroulette: eerlijk loten onder wie op kantoor is (vanaf roulette_time)
create or replace function public.assign_duty(d date, k text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  select user_id into uid from public.duties where day = d and kind = k;
  if found then return uid; end if;
  if auth.uid() is null then return null; end if;
  if d <> public.today_nl() then return null; end if;
  if extract(isodow from d) > 5 then return null; end if;
  if k = 'airfryer' and extract(isodow from d) <> (public.setting('snack_day') #>> '{}')::int then
    return null;
  end if;
  if public.now_nl()::time < (public.setting('roulette_time') #>> '{}')::time and not public.is_admin() then
    return null;
  end if;

  select p.id into uid
  from public.profiles p
  where p.active and p.in_roulette
    and (exists (select 1 from public.presence pr where pr.user_id = p.id and pr.day = d and pr.status = 'kantoor')
         or exists (select 1 from public.lunch_orders lo where lo.user_id = p.id and lo.day = d and lo.joins))
    and not exists (select 1 from public.presence pr where pr.user_id = p.id and pr.day = d and pr.status <> 'kantoor')
  order by (select count(*) from public.duties x where x.user_id = p.id and x.kind = k), random()
  limit 1;

  if uid is null then return null; end if;
  insert into public.duties (day, kind, user_id) values (d, k, uid) on conflict do nothing;
  select user_id into uid from public.duties where day = d and kind = k;
  return uid;
end $$;

create table if not exists public.shopping_items (
  id         bigint generated always as identity primary key,
  name       text not null,
  status     text not null default 'op' check (status in ('bijna', 'op', 'gekocht')),
  added_by   uuid references public.profiles on delete set null default auth.uid(),
  bought_by  uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  bought_at  timestamptz
);

-- ---------------------------------------------------------------------
--  Social
-- ---------------------------------------------------------------------
create table if not exists public.posts (
  id         bigint generated always as identity primary key,
  author     uuid not null references public.profiles on delete cascade default auth.uid(),
  category   text not null default 'algemeen'
             check (category in ('algemeen', 'projecten', 'kantoor', 'activiteiten', 'foto')),
  body       text not null default '',
  image_path text,
  pinned     boolean not null default false,
  created_at timestamptz not null default now()
);

-- Categorieën: 'algemeen' en 'foto' bestaan nog voor oude berichten; 'mededeling' is alleen voor de directie
alter table public.posts drop constraint if exists posts_category_check;
alter table public.posts add constraint posts_category_check
  check (category in ('algemeen', 'projecten', 'kantoor', 'activiteiten', 'foto', 'mededeling'));
alter table public.posts alter column category set default 'kantoor';

create or replace function public.guard_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if new.category = 'mededeling' and (tg_op = 'INSERT' or old.category is distinct from 'mededeling') then
    raise exception 'Alleen de directie kan een mededeling plaatsen';
  end if;
  if tg_op = 'UPDATE' and new.pinned is distinct from old.pinned then
    new.pinned := old.pinned;
  end if;
  return new;
end $$;
drop trigger if exists guard_post on public.posts;
create trigger guard_post before insert or update on public.posts
  for each row execute function public.guard_post();

create table if not exists public.likes (
  post_id bigint not null references public.posts on delete cascade,
  user_id uuid not null references public.profiles on delete cascade default auth.uid(),
  primary key (post_id, user_id)
);

create table if not exists public.comments (
  id         bigint generated always as identity primary key,
  post_id    bigint not null references public.posts on delete cascade,
  author     uuid not null references public.profiles on delete cascade default auth.uid(),
  body       text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.social_highlights (
  id         bigint generated always as identity primary key,
  platform   text not null check (platform in ('linkedin', 'instagram')),
  url        text not null default '',
  body       text not null default '',
  image_url  text not null default '',
  posted_on  date not null default public.today_nl(),
  created_at timestamptz not null default now()
);
-- Automatisch opgehaalde posts krijgen een eigen kenmerk, zodat ze maar één keer binnenkomen
alter table public.social_highlights add column if not exists external_id text;
do $$ begin
  alter table public.social_highlights add constraint social_highlights_external_id_key unique (external_id);
exception when duplicate_object or duplicate_table then null; end $$;

-- Feed-links voor automatisch ophalen (Instagram via Behold, LinkedIn via RSS.app); leeg = uit
insert into public.settings (key, value) values
  ('instagram_feed', '""'), ('linkedin_feed', '""'), ('social_sync', '{}')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
--  Werknemer van de week
-- ---------------------------------------------------------------------
create table if not exists public.nominations (
  id         bigint generated always as identity primary key,
  week       text not null default public.week_code(),
  nominator  uuid not null references public.profiles on delete cascade default auth.uid(),
  nominee    uuid not null references public.profiles on delete cascade,
  reason     text not null default '',
  created_at timestamptz not null default now(),
  unique (week, nominator),
  check (nominator <> nominee)
);

-- Een ronde loopt van vrijdag 17:00 tot vrijdag 17:00 (Nederlandse tijd).
-- De code van een ronde is de datum van de vrijdag waarop hij eindigt, bijv. '2026-12-04'.
create or replace function public.round_code(ts timestamptz default null) returns text
language sql stable as $$
  select to_char(case when l < date_trunc('week', l) + interval '4 days 17 hours'
                      then date_trunc('week', l) + interval '4 days'
                      else date_trunc('week', l) + interval '11 days' end, 'YYYY-MM-DD')
  from (select coalesce(ts, now()) at time zone 'Europe/Amsterdam' as l) x
$$;

-- Nominaties tellen per ronde (en zijn elk 1 punt waard)
alter table public.nominations alter column week set default public.round_code();

-- Punten die een beheerder geeft (afval weggebracht, vaatwasser, enz.)
create table if not exists public.points (
  id         bigint generated always as identity primary key,
  round      text not null default public.round_code(),
  user_id    uuid not null references public.profiles on delete cascade,
  amount     int  not null check (amount between -20 and 50 and amount <> 0),
  reason     text not null default '' check (length(reason) <= 120),
  awarded_by uuid not null references public.profiles on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists points_round on public.points (round);

-- Darts: wie won van wie
create table if not exists public.darts_games (
  id         bigint generated always as identity primary key,
  round      text not null default public.round_code(),
  winner     uuid not null references public.profiles on delete cascade,
  losers     uuid[] not null check (cardinality(losers) between 1 and 7),
  created_by uuid not null references public.profiles on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  check (not (winner = any(losers)))
);
create index if not exists darts_round on public.darts_games (round);

-- Stand van een ronde: punten van beheerders + 1 punt per nominatie
create or replace function public.round_scores(r text)
returns table (user_id uuid, name text, points bigint, tasks bigint, nominations bigint)
language sql stable set search_path = public as $$
  with s as (
    select p.user_id as uid, p.amount as pts, 1 as task, 0 as nom from public.points p where p.round = r
    union all
    select n.nominee, 1, 0, 1 from public.nominations n where n.week = r)
  select s.uid, pr.full_name, sum(s.pts), sum(s.task), sum(s.nom)
  from s join public.profiles pr on pr.id = s.uid
  where pr.active
  group by s.uid, pr.full_name
  having sum(s.pts) > 0
  order by sum(s.pts) desc, sum(s.nom) desc, pr.full_name
$$;

-- Darts-stand van een ronde: meeste winstpartijen, daarna hoogste winstpercentage
create or replace function public.round_darts(r text)
returns table (user_id uuid, name text, wins bigint, played bigint)
language sql stable set search_path = public as $$
  with s as (
    select g.winner as uid, 1 as w from public.darts_games g where g.round = r
    union all
    select unnest(g.losers), 0 from public.darts_games g where g.round = r)
  select s.uid, pr.full_name, sum(s.w), count(*)
  from s join public.profiles pr on pr.id = s.uid
  group by s.uid, pr.full_name
  order by sum(s.w) desc, sum(s.w)::numeric / count(*) desc, pr.full_name
$$;

-- ---------------------------------------------------------------------
--  Ruimtes, reserveringen en koffie
-- ---------------------------------------------------------------------
create table if not exists public.rooms (
  id       bigint generated always as identity primary key,
  name     text not null,
  capacity int not null default 4,
  features text not null default '',
  sort     int not null default 0,
  active   boolean not null default true
);

create table if not exists public.bookings (
  id         bigint generated always as identity primary key,
  room_id    bigint not null references public.rooms on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade default auth.uid(),
  title      text not null default 'Overleg',
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  constraint geen_dubbele_boeking exclude using gist (
    room_id with =, tstzrange(starts_at, ends_at) with &&
  )
);

create table if not exists public.coffee_requests (
  id         bigint generated always as identity primary key,
  room_id    bigint references public.rooms on delete set null,
  requester  uuid not null references public.profiles on delete cascade default auth.uid(),
  items      jsonb not null default '{}',
  note       text not null default '',
  status     text not null default 'nieuw'
             check (status in ('nieuw', 'geaccepteerd', 'onderweg', 'gebracht', 'geannuleerd')),
  handler    uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Status van een koffieverzoek veilig doorzetten (voorkomt dubbel uitvoeren)
create or replace function public.coffee_advance(req bigint, new_status text) returns text
language plpgsql security definer set search_path = public as $$
declare r public.coffee_requests;
begin
  select * into r from public.coffee_requests where id = req for update;
  if not found then raise exception 'Verzoek bestaat niet'; end if;

  if new_status = 'geaccepteerd' then
    if r.status <> 'nieuw' then raise exception 'Iemand anders heeft dit verzoek al opgepakt'; end if;
    update public.coffee_requests set status = 'geaccepteerd', handler = auth.uid(), updated_at = now() where id = req;
  elsif new_status in ('onderweg', 'gebracht') then
    if r.handler is distinct from auth.uid() then raise exception 'Alleen wie het verzoek oppakte kan dit doen'; end if;
    update public.coffee_requests set status = new_status, updated_at = now() where id = req;
  elsif new_status = 'geannuleerd' then
    if r.requester is distinct from auth.uid() and not public.is_admin() then raise exception 'Niet toegestaan'; end if;
    update public.coffee_requests set status = 'geannuleerd', updated_at = now() where id = req;
  else
    raise exception 'Onbekende status';
  end if;
  return new_status;
end $$;

-- ---------------------------------------------------------------------
--  Activiteiten en polls
-- ---------------------------------------------------------------------
create table if not exists public.activities (
  id          bigint generated always as identity primary key,
  title       text not null,
  description text not null default '',
  location    text not null default '',
  starts_at   timestamptz not null,
  created_by  uuid references public.profiles on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create table if not exists public.rsvps (
  activity_id bigint not null references public.activities on delete cascade,
  user_id     uuid not null references public.profiles on delete cascade default auth.uid(),
  answer      text not null check (answer in ('ja', 'misschien', 'nee')),
  primary key (activity_id, user_id)
);

create table if not exists public.polls (
  id         bigint generated always as identity primary key,
  question   text not null,
  closes_at  timestamptz,
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.poll_options (
  id      bigint generated always as identity primary key,
  poll_id bigint not null references public.polls on delete cascade,
  label   text not null,
  sort    int not null default 0
);

create table if not exists public.poll_votes (
  poll_id   bigint not null references public.polls on delete cascade,
  user_id   uuid not null references public.profiles on delete cascade default auth.uid(),
  option_id bigint not null references public.poll_options on delete cascade,
  primary key (poll_id, user_id)
);

-- ---------------------------------------------------------------------
--  Verjaardagen (alleen wie dat wil)
-- ---------------------------------------------------------------------
-- Eerstvolgende verjaardag (29 februari valt in gewone jaren op 28 februari)
create or replace function public.next_birthday(b date) returns date
language sql stable as $$
  select case when x < public.today_nl() then (b + make_interval(years => (extract(year from public.today_nl()) - extract(year from b))::int + 1))::date
              else x end
  from (select (b + make_interval(years => (extract(year from public.today_nl()) - extract(year from b))::int))::date as x) s
$$;

create or replace function public.upcoming_birthdays(days int default 14)
returns table (user_id uuid, full_name text, birthday date)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, public.next_birthday(pp.birthday)
  from public.profiles p join public.private_profiles pp on pp.user_id = p.id
  where public.is_member() and p.active and p.show_birthday and pp.birthday is not null
    and public.next_birthday(pp.birthday) <= public.today_nl() + days
  order by 3
$$;

-- ---------------------------------------------------------------------
--  Beveiliging (Row Level Security)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['settings','profiles','private_profiles','presence','snacks','lunch_orders',
    'duties','shopping_items','posts','likes','comments','social_highlights','nominations','rooms',
    'bookings','coffee_requests','activities','rsvps','polls','poll_options','poll_votes']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

drop policy if exists "lezen" on public.settings;
create policy "lezen" on public.settings for select to authenticated using (public.is_member() and key <> 'tv_key' or public.is_admin());
drop policy if exists "beheer" on public.settings;
create policy "beheer" on public.settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "lezen" on public.profiles;
create policy "lezen" on public.profiles for select to authenticated using (public.is_member() or id = auth.uid());
drop policy if exists "eigen of beheer" on public.profiles;
create policy "eigen of beheer" on public.profiles for update to authenticated using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

drop policy if exists "eigen" on public.private_profiles;
create policy "eigen" on public.private_profiles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Tabellen waar iedereen leest en eigen rijen schrijft
do $$
declare r record;
begin
  for r in select * from (values
      ('presence', 'user_id'), ('likes', 'user_id'), ('rsvps', 'user_id'), ('poll_votes', 'user_id')
    ) as v(tbl, col)
  loop
    execute format('drop policy if exists "lezen" on public.%I', r.tbl);
    execute format('create policy "lezen" on public.%I for select to authenticated using (public.is_member())', r.tbl);
    execute format('drop policy if exists "eigen" on public.%I', r.tbl);
    execute format('create policy "eigen" on public.%I for all to authenticated using (%I = auth.uid()) with check (%I = auth.uid() and public.is_member())', r.tbl, r.col, r.col);
  end loop;
end $$;

-- Lunchbestellingen: alleen eigen bestelling en alleen tot de sluitingstijd
drop policy if exists "lezen" on public.lunch_orders;
create policy "lezen" on public.lunch_orders for select to authenticated using (public.is_member());
drop policy if exists "eigen tot sluiting" on public.lunch_orders;
create policy "eigen tot sluiting" on public.lunch_orders for all to authenticated
  using (user_id = auth.uid() and public.lunch_open(day))
  with check (user_id = auth.uid() and public.lunch_open(day) and public.is_member());

-- Alleen-lezen voor iedereen, beheer voor admins
do $$
declare t text;
begin
  foreach t in array array['snacks', 'rooms', 'social_highlights'] loop
    execute format('drop policy if exists "lezen" on public.%I', t);
    execute format('create policy "lezen" on public.%I for select to authenticated using (public.is_member())', t);
    execute format('drop policy if exists "beheer" on public.%I', t);
    execute format('create policy "beheer" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- Taken: lezen; de aangewezen collega (of beheer) mag afvinken of overdragen
drop policy if exists "lezen" on public.duties;
create policy "lezen" on public.duties for select to authenticated using (public.is_member());
drop policy if exists "toegewezen of beheer" on public.duties;
create policy "toegewezen of beheer" on public.duties for update to authenticated
  using (user_id = auth.uid() or public.is_admin()) with check (public.is_member());
drop policy if exists "beheer" on public.duties;
create policy "beheer" on public.duties for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Boodschappen: iedereen mag toevoegen en afvinken
drop policy if exists "iedereen" on public.shopping_items;
create policy "iedereen" on public.shopping_items for select to authenticated using (public.is_member());
drop policy if exists "toevoegen" on public.shopping_items;
create policy "toevoegen" on public.shopping_items for insert to authenticated with check (public.is_member());
drop policy if exists "bijwerken" on public.shopping_items;
create policy "bijwerken" on public.shopping_items for update to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists "verwijderen" on public.shopping_items;
create policy "verwijderen" on public.shopping_items for delete to authenticated using (added_by = auth.uid() or public.is_admin());

-- Berichten, reacties, activiteiten, polls, reserveringen: eigen of beheer
do $$
declare r record;
begin
  for r in select * from (values
      ('posts', 'author'), ('comments', 'author'), ('activities', 'created_by'),
      ('polls', 'created_by'), ('bookings', 'user_id')
    ) as v(tbl, col)
  loop
    execute format('drop policy if exists "lezen" on public.%I', r.tbl);
    execute format('create policy "lezen" on public.%I for select to authenticated using (public.is_member())', r.tbl);
    execute format('drop policy if exists "plaatsen" on public.%I', r.tbl);
    execute format('create policy "plaatsen" on public.%I for insert to authenticated with check (%I = auth.uid() and public.is_member())', r.tbl, r.col);
    execute format('drop policy if exists "wijzigen" on public.%I', r.tbl);
    execute format('create policy "wijzigen" on public.%I for update to authenticated using (%I = auth.uid() or public.is_admin()) with check (%I = auth.uid() or public.is_admin())', r.tbl, r.col, r.col);
    execute format('drop policy if exists "verwijderen" on public.%I', r.tbl);
    execute format('create policy "verwijderen" on public.%I for delete to authenticated using (%I = auth.uid() or public.is_admin())', r.tbl, r.col);
  end loop;
end $$;

drop policy if exists "lezen" on public.poll_options;
create policy "lezen" on public.poll_options for select to authenticated using (public.is_member());
drop policy if exists "maker" on public.poll_options;
create policy "maker" on public.poll_options for all to authenticated
  using (exists (select 1 from public.polls p where p.id = poll_id and (p.created_by = auth.uid() or public.is_admin())))
  with check (exists (select 1 from public.polls p where p.id = poll_id and (p.created_by = auth.uid() or public.is_admin())));

-- Nominaties: eigen nominatie, alleen in de lopende week
drop policy if exists "lezen" on public.nominations;
create policy "lezen" on public.nominations for select to authenticated using (public.is_member());
drop policy if exists "eigen deze week" on public.nominations;
create policy "eigen deze week" on public.nominations for all to authenticated
  using (nominator = auth.uid() and week = public.round_code())
  with check (nominator = auth.uid() and week = public.round_code() and public.is_member());
drop policy if exists "beheer" on public.nominations;
create policy "beheer" on public.nominations for delete to authenticated using (public.is_admin());

-- Punten: iedereen leest, alleen beheerders geven (niet aan zichzelf) of halen weg
alter table public.points enable row level security;
drop policy if exists "lezen" on public.points;
create policy "lezen" on public.points for select to authenticated using (public.is_member());
drop policy if exists "geven" on public.points;
create policy "geven" on public.points for insert to authenticated
  with check (public.is_admin() and awarded_by = auth.uid() and user_id <> auth.uid() and round = public.round_code());
drop policy if exists "weghalen" on public.points;
create policy "weghalen" on public.points for delete to authenticated using (public.is_admin());

-- Darts: iedereen leest en registreert; eigen invoer (of beheerder) mag weg in de lopende ronde
alter table public.darts_games enable row level security;
drop policy if exists "lezen" on public.darts_games;
create policy "lezen" on public.darts_games for select to authenticated using (public.is_member());
drop policy if exists "registreren" on public.darts_games;
create policy "registreren" on public.darts_games for insert to authenticated
  with check (public.is_member() and created_by = auth.uid() and round = public.round_code());
drop policy if exists "weghalen" on public.darts_games;
create policy "weghalen" on public.darts_games for delete to authenticated
  using (public.is_admin() or (created_by = auth.uid() and round = public.round_code()));

-- Koffie: lezen en aanvragen; status alleen via coffee_advance()
drop policy if exists "lezen" on public.coffee_requests;
create policy "lezen" on public.coffee_requests for select to authenticated using (public.is_member());
drop policy if exists "aanvragen" on public.coffee_requests;
create policy "aanvragen" on public.coffee_requests for insert to authenticated
  with check (requester = auth.uid() and status = 'nieuw' and handler is null and public.is_member());

-- ---------------------------------------------------------------------
--  TV-scherm: één functie die alles teruggeeft, beveiligd met tv_key
-- ---------------------------------------------------------------------
create or replace function public.tv_feed(k text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d   date := public.today_nl();
  res jsonb;
begin
  if k is null or k <> (public.setting('tv_key') #>> '{}') then
    raise exception 'Ongeldige TV-sleutel';
  end if;

  select jsonb_build_object(
    'today', d,
    'snack_day', extract(isodow from d) = (public.setting('snack_day') #>> '{}')::int,
    'lunch_deadline', public.setting('lunch_deadline') #>> '{}',
    'lunch_count', (select count(*) from public.lunch_orders where day = d and joins),
    'snack_totals', (select coalesce(jsonb_object_agg(s.name, t.qty), '{}') from (
        select key::bigint as sid, sum(value::int) as qty
        from public.lunch_orders lo, jsonb_each_text(lo.items)
        where lo.day = d and lo.joins group by key) t join public.snacks s on s.id = t.sid where t.qty > 0),
    'duties', (select coalesce(jsonb_object_agg(du.kind, p.full_name), '{}')
               from public.duties du join public.profiles p on p.id = du.user_id where du.day = d),
    -- Van wie de beurt is overgenomen (alleen als dat zo is)
    'duties_from', (select coalesce(jsonb_object_agg(du.kind, o.full_name), '{}')
               from public.duties du join public.profiles o on o.id = du.original_user
               where du.day = d and du.original_user is not null and du.original_user <> du.user_id),
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object(
                'name', r.name,
                'busy_until', (select b.ends_at from public.bookings b where b.room_id = r.id
                               and now() between b.starts_at and b.ends_at limit 1),
                'busy_title', (select b.title from public.bookings b where b.room_id = r.id
                               and now() between b.starts_at and b.ends_at limit 1),
                'next_start', (select min(b.starts_at) from public.bookings b where b.room_id = r.id
                               and b.starts_at > now() and (b.starts_at at time zone 'Europe/Amsterdam')::date = d),
                -- Alle reserveringen van vandaag die nog niet voorbij zijn
                'today', (select coalesce(jsonb_agg(jsonb_build_object('start', b.starts_at, 'end', b.ends_at, 'title', b.title,
                            'who', split_part(coalesce(p.full_name, ''), ' ', 1)) order by b.starts_at), '[]')
                          from public.bookings b left join public.profiles p on p.id = b.user_id
                          where b.room_id = r.id and b.ends_at > now()
                            and (b.starts_at at time zone 'Europe/Amsterdam')::date = d)
              ) order by r.sort, r.id), '[]') from public.rooms r where r.active),
    'agenda', (select coalesce(jsonb_agg(jsonb_build_object('time', a.starts_at, 'title', a.title, 'location', a.location,
                 'going', (select count(*) from public.rsvps v where v.activity_id = a.id and v.answer = 'ja'))
               order by a.starts_at), '[]')
               from public.activities a where (a.starts_at at time zone 'Europe/Amsterdam')::date = d),
    'next_activity', (select jsonb_build_object('time', a.starts_at, 'title', a.title, 'location', a.location,
                 'going', (select count(*) from public.rsvps v where v.activity_id = a.id and v.answer = 'ja'))
               from public.activities a where a.starts_at > now() order by a.starts_at limit 1),
    'ranking', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'points', x.points)), '[]')
                from (select * from public.round_scores(public.round_code()) limit 5) x),
    'last_winner', (select jsonb_build_object('name', x.name, 'points', x.points)
                    from public.round_scores(public.round_code(now() - interval '7 days')) x limit 1),
    'darts_champ', (select jsonb_build_object('name', x.name, 'wins', x.wins, 'played', x.played)
                    from public.round_darts(public.round_code(now() - interval '7 days')) x where x.wins > 0 limit 1),
    'darts_leader', (select jsonb_build_object('name', x.name, 'wins', x.wins, 'played', x.played)
                    from public.round_darts(public.round_code()) x where x.wins > 0 limit 1),
    'birthdays', (select coalesce(jsonb_agg(jsonb_build_object('name', p.full_name, 'date', public.next_birthday(pp.birthday))
                   order by public.next_birthday(pp.birthday)), '[]')
                   from public.private_profiles pp join public.profiles p on p.id = pp.user_id
                   where pp.birthday is not null and p.active and p.show_birthday
                     and public.next_birthday(pp.birthday) <= d + 2),
    -- LinkedIn/Instagram van de laatste 2 maanden (nieuwste eerst)
    'social', (select coalesce(jsonb_agg(h), '[]') from (
                 select platform, url, body, image_url, posted_on
                 from public.social_highlights where posted_on > d - 61
                 order by posted_on desc, id desc limit 6) h),
    -- Berichten uit de app (Social) van de laatste 14 dagen, voor het midden van de TV
    'posts', (select coalesce(jsonb_agg(x), '[]') from (
                 select split_part(p.full_name, ' ', 1) as name, po.category, po.body, po.image_path, po.created_at,
                        (select count(*) from public.likes l where l.post_id = po.id) as likes
                 from public.posts po join public.profiles p on p.id = po.author
                 where po.created_at > now() - interval '14 days' and (po.image_path is not null or length(po.body) > 0)
                 order by (po.category = 'mededeling') desc, po.pinned desc, po.created_at desc limit 6) x),
    -- Komende 7 dagen: activiteiten en verjaardagen
    'week', (select coalesce(jsonb_agg(x order by x.at), '[]') from (
                 select a.starts_at as at, 'activiteit' as kind, a.title, a.location,
                        (select count(*) from public.rsvps v where v.activity_id = a.id and v.answer = 'ja') as going
                 from public.activities a
                 where a.starts_at > now() and (a.starts_at at time zone 'Europe/Amsterdam')::date < d + 7
                 union all
                 select public.next_birthday(pp.birthday)::timestamp at time zone 'Europe/Amsterdam', 'verjaardag', p.full_name, '', 0
                 from public.private_profiles pp join public.profiles p on p.id = pp.user_id
                 where pp.birthday is not null and p.active and p.show_birthday
                   and public.next_birthday(pp.birthday) < d + 7) x),
    -- Open polls met de stand
    'polls', (select coalesce(jsonb_agg(x), '[]') from (
                 select po.question, po.closes_at,
                   (select count(*) from public.poll_votes v where v.poll_id = po.id) as votes,
                   (select coalesce(jsonb_agg(jsonb_build_object('label', o.label,
                       'votes', (select count(*) from public.poll_votes v where v.option_id = o.id)) order by o.sort, o.id), '[]')
                    from public.poll_options o where o.poll_id = po.id) as options
                 from public.polls po where po.closes_at is null or po.closes_at > now()
                 order by po.created_at desc limit 2) x),
    'darts_ranking', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'wins', x.wins, 'played', x.played)), '[]')
                from (select * from public.round_darts(public.round_code()) limit 4) x),
    'weather', public.setting('weather')
  ) into res;
  return res;
end $$;

grant execute on function public.tv_feed(text) to anon, authenticated;

-- ---------------------------------------------------------------------
--  Foto-opslag (privé, alleen voor ingelogde collega's)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;
    insert into storage.buckets (id, name, public) values ('public-media', 'public-media', true) on conflict (id) do nothing;

    drop policy if exists "fotos lezen" on storage.objects;
    create policy "fotos lezen" on storage.objects for select to authenticated
      using (bucket_id = 'photos' and public.is_member());
    drop policy if exists "fotos uploaden" on storage.objects;
    create policy "fotos uploaden" on storage.objects for insert to authenticated
      with check (bucket_id = 'photos' and public.is_member() and owner = auth.uid());
    drop policy if exists "fotos verwijderen" on storage.objects;
    create policy "fotos verwijderen" on storage.objects for delete to authenticated
      using (bucket_id in ('photos', 'public-media') and (owner = auth.uid() or public.is_admin()));
    drop policy if exists "media beheer" on storage.objects;
    create policy "media beheer" on storage.objects for insert to authenticated
      with check (bucket_id = 'public-media' and public.is_admin());
  end if;
end $$;

-- ---------------------------------------------------------------------
--  Live updates (koffieverzoeken, berichten, taken)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.coffee_requests; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.posts; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.duties; exception when duplicate_object then null; end;
  end if;
end $$;

-- =====================================================================
--  Versie 1.4: automatische roulette, overnemen, puntwaardes, ideeënbox,
--  voorwaarden, wachtwoord-reset, pushmeldingen en een rijker TV-scherm
-- =====================================================================
insert into public.settings (key, value) values
  -- Punten die de app zelf geeft (beheerders passen dit aan in Beheer > Punten)
  ('point_values', '{"beurt": 1, "overnemen": 3, "koffie": 1, "koffie_max_dag": 3}'),
  -- Snelknoppen voor beheerders bij "Punten geven"
  ('point_tasks', '[["Afval weggebracht", 5], ["Vaatwasser in- of uitgeruimd", 3], ["Keuken opgeruimd", 3], ["Boodschappen gehaald", 3], ["Koffie of thee rondgebracht", 2], ["Collega uit de brand geholpen", 3], ["Planten water gegeven", 1]]'),
  -- Plaats voor het weer op de TV: {"name": "...", "lat": .., "lon": ..}
  ('weather', '{}'),
  -- Adres van de functie "push" (leeg = geen pushmeldingen) en de openbare VAPID-sleutel
  ('push_url', '""'),
  ('vapid_public', '""'),
  -- Installatie Radar op de TV (onder het NOS-nieuws); aan te passen in Beheer > TV-scherm
  ('radar_feeds', '[{"name": "Installatie.nl", "url": "https://www.installatie.nl/feed/"}, {"name": "TVVL", "url": "https://tvvl.nl/feed/"}, {"name": "Installatie & Bouw", "url": "https://installatieenbouw.nl/feed/"}, {"name": "IPLO", "url": "https://iplo.nl/nieuws/?rss=true"}]')
on conflict (key) do nothing;

create or replace function public.pv(k text) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((public.setting('point_values') ->> k)::int, 0)
$$;

-- Profiel: voorwaarden geaccepteerd en "kies een nieuw wachtwoord"
alter table public.profiles add column if not exists terms_at timestamptz;
alter table public.profiles add column if not exists must_reset boolean not null default false;

create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    new.is_admin    := old.is_admin;
    new.active      := old.active;
    new.in_roulette := old.in_roulette;
    new.email       := old.email;
    -- zelf mag je "nieuw wachtwoord kiezen" alleen uitzetten
    new.must_reset  := old.must_reset and new.must_reset;
  end if;
  return new;
end $$;

-- Automatische punten (awarded_by leeg = door de app gegeven); ref voorkomt dubbel geven
alter table public.points alter column awarded_by drop not null;
alter table public.points add column if not exists ref text;
do $$ begin
  alter table public.points add constraint points_ref_key unique (ref);
exception when duplicate_object or duplicate_table then null; end $$;

create or replace function public.award_auto(uid uuid, amt int, why text, r text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if uid is null or coalesce(amt, 0) = 0 then return; end if;
  insert into public.points (user_id, amount, reason, awarded_by, ref)
  values (uid, greatest(-20, least(50, amt)), left(why, 120), null, r)
  on conflict (ref) do nothing;
end $$;

-- ---------------------------------------------------------------------
--  Lunchroulette: eerlijk (wie het langst niet aan de beurt was eerst),
--  automatisch op werkdagen en met de mogelijkheid om over te nemen
-- ---------------------------------------------------------------------
alter table public.duties add column if not exists original_user uuid references public.profiles on delete set null;

create or replace function public.pick_duty(d date, k text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  select user_id into uid from public.duties where day = d and kind = k;
  if found then return uid; end if;
  if extract(isodow from d) > 5 then return null; end if;
  if k = 'airfryer' and extract(isodow from d) <> (public.setting('snack_day') #>> '{}')::int then return null; end if;

  select p.id into uid
  from public.profiles p
  where p.active and p.in_roulette
    and (exists (select 1 from public.presence pr where pr.user_id = p.id and pr.day = d and pr.status = 'kantoor')
         or exists (select 1 from public.lunch_orders lo where lo.user_id = p.id and lo.day = d and lo.joins))
    and not exists (select 1 from public.presence pr where pr.user_id = p.id and pr.day = d and pr.status <> 'kantoor')
  order by (select count(*) from public.duties x where x.user_id = p.id and x.kind = k and x.day > d - 90),
           (select max(x.day) from public.duties x where x.user_id = p.id and x.kind = k) nulls first,
           random()
  limit 1;

  if uid is null then return null; end if;
  insert into public.duties (day, kind, user_id) values (d, k, uid) on conflict do nothing;
  select user_id into uid from public.duties where day = d and kind = k;
  return uid;
end $$;

create or replace function public.assign_duty(d date, k text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  select user_id into uid from public.duties where day = d and kind = k;
  if found then return uid; end if;
  if auth.uid() is null or d <> public.today_nl() then return null; end if;
  if public.now_nl()::time < (public.setting('roulette_time') #>> '{}')::time and not public.is_admin() then return null; end if;
  return public.pick_duty(d, k);
end $$;

-- Draait elke 10 minuten op werkdagen (pg_cron, zie supabase/v14-setup.sql); loot vanaf de roulettetijd
create or replace function public.run_roulette() returns void
language plpgsql security definer set search_path = public as $$
begin
  if extract(isodow from public.today_nl()) > 5 then return; end if;
  if public.now_nl()::time < (public.setting('roulette_time') #>> '{}')::time then return; end if;
  perform public.pick_duty(public.today_nl(), 'tafel');
  perform public.pick_duty(public.today_nl(), 'airfryer');
end $$;

-- Iemands beurt overnemen
create or replace function public.take_over_duty(d date, k text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.duties;
begin
  if not public.is_member() then raise exception 'Niet toegestaan'; end if;
  select * into r from public.duties where day = d and kind = k for update;
  if not found then raise exception 'Er is nog niemand geloot'; end if;
  if r.done then raise exception 'Deze taak is al gedaan'; end if;
  if r.user_id = auth.uid() then raise exception 'Dit is al jouw beurt'; end if;
  update public.duties set user_id = auth.uid() where day = d and kind = k;
end $$;

-- Wie de beurt van iemand anders krijgt (overnemen of overdragen), onthouden we
create or replace function public.guard_duty() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is distinct from old.user_id then
    new.original_user := coalesce(old.original_user, old.user_id);
    if new.original_user = new.user_id then new.original_user := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_duty on public.duties;
create trigger guard_duty before update on public.duties for each row execute function public.guard_duty();

-- Punten zodra een taak gedaan is (plus bonus voor overnemen)
create or replace function public.duty_points() returns trigger
language plpgsql security definer set search_path = public as $$
declare label text := case new.kind when 'tafel' then 'Lunchtafel gedekt' else 'Airfryer gedaan' end;
begin
  if new.done and not old.done then
    perform public.award_auto(new.user_id, public.pv('beurt'), label, 'beurt:' || new.day || ':' || new.kind);
    if new.original_user is not null and new.original_user <> new.user_id then
      perform public.award_auto(new.user_id, public.pv('overnemen'),
        'Beurt overgenomen van ' || coalesce((select split_part(full_name, ' ', 1) from public.profiles where id = new.original_user), 'collega'),
        'overnemen:' || new.day || ':' || new.kind);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists duty_points on public.duties;
create trigger duty_points after update on public.duties for each row execute function public.duty_points();

-- Koffie: punten voor wie het brengt (niet voor je eigen verzoek, maximaal een paar per dag)
create or replace function public.coffee_advance(req bigint, new_status text) returns text
language plpgsql security definer set search_path = public as $$
declare r public.coffee_requests;
begin
  select * into r from public.coffee_requests where id = req for update;
  if not found then raise exception 'Verzoek bestaat niet'; end if;

  if new_status = 'geaccepteerd' then
    if r.status <> 'nieuw' then raise exception 'Iemand anders heeft dit verzoek al opgepakt'; end if;
    update public.coffee_requests set status = 'geaccepteerd', handler = auth.uid(), updated_at = now() where id = req;
  elsif new_status in ('onderweg', 'gebracht') then
    if r.handler is distinct from auth.uid() then raise exception 'Alleen wie het verzoek oppakte kan dit doen'; end if;
    update public.coffee_requests set status = new_status, updated_at = now() where id = req;
    if new_status = 'gebracht' and r.handler <> r.requester
       and (select count(*) from public.points p where p.user_id = r.handler and p.ref like 'koffie:%'
            and (p.created_at at time zone 'Europe/Amsterdam')::date = public.today_nl()) < public.pv('koffie_max_dag') then
      perform public.award_auto(r.handler, public.pv('koffie'), 'Koffie gebracht', 'koffie:' || req);
    end if;
  elsif new_status = 'geannuleerd' then
    if r.requester is distinct from auth.uid() and not public.is_admin() then raise exception 'Niet toegestaan'; end if;
    update public.coffee_requests set status = 'geannuleerd', updated_at = now() where id = req;
  else
    raise exception 'Onbekende status';
  end if;
  return new_status;
end $$;

-- ---------------------------------------------------------------------
--  Ideeënbox (alleen de directie leest mee; je ziet je eigen ideeën).
--  De directie kan een idee voorleggen: dan ziet iedereen het (zonder naam) en kan stemmen.
-- ---------------------------------------------------------------------
create table if not exists public.ideas (
  id         bigint generated always as identity primary key,
  author     uuid not null references public.profiles on delete cascade default auth.uid(),
  body       text not null check (length(trim(body)) between 3 and 1000),
  status     text not null default 'nieuw' check (status in ('nieuw', 'bekeken', 'gepland', 'gedaan', 'niet')),
  created_at timestamptz not null default now()
);
alter table public.ideas enable row level security;
drop policy if exists "lezen" on public.ideas;
alter table public.ideas add column if not exists open boolean not null default false;
alter table public.ideas add column if not exists opened_at timestamptz;
create policy "lezen" on public.ideas for select to authenticated using (author = auth.uid() or public.is_admin() or (open and public.is_member()));
drop policy if exists "delen" on public.ideas;
create policy "delen" on public.ideas for insert to authenticated with check (author = auth.uid() and status = 'nieuw' and not open and public.is_member());
drop policy if exists "beheer" on public.ideas;
create policy "beheer" on public.ideas for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "weghalen" on public.ideas;
create policy "weghalen" on public.ideas for delete to authenticated using (author = auth.uid() or public.is_admin());

-- Stemmen op voorgelegde ideeën: één stem per persoon per idee
create table if not exists public.idea_votes (
  idea_id    bigint not null references public.ideas on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (idea_id, user_id)
);
alter table public.idea_votes enable row level security;
drop policy if exists "lezen" on public.idea_votes;
create policy "lezen" on public.idea_votes for select to authenticated using (public.is_member());
drop policy if exists "stemmen" on public.idea_votes;
create policy "stemmen" on public.idea_votes for insert to authenticated with check (
  user_id = auth.uid() and public.is_member()
  and exists (select 1 from public.ideas i where i.id = idea_id and i.open));
drop policy if exists "intrekken" on public.idea_votes;
create policy "intrekken" on public.idea_votes for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------
--  Pushmeldingen
-- ---------------------------------------------------------------------
create table if not exists public.push_subs (
  endpoint   text primary key,
  user_id    uuid not null references public.profiles on delete cascade default auth.uid(),
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "eigen" on public.push_subs;
create policy "eigen" on public.push_subs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Alleen voor de server (geen regels = de app kan er niet bij)
create table if not exists public.app_secrets (key text primary key, value jsonb not null);
alter table public.app_secrets enable row level security;
create table if not exists public.push_log (key text primary key, created_at timestamptz not null default now());
alter table public.push_log enable row level security;

-- Seintje naar de functie "push" bij nieuwe gebeurtenissen
create or replace function public.push_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  url text;
  rid text;
begin
  -- Alles in een vangnet: meldingen mogen het opslaan nooit blokkeren
  begin
    url := public.setting('push_url') #>> '{}';
    if url is null or url = '' then return null; end if;
    -- via to_jsonb, want niet elke tabel heeft dezelfde kolommen
    rid := case tg_table_name
      when 'duties' then (to_jsonb(new) ->> 'day') || '|' || (to_jsonb(new) ->> 'kind')
      else (to_jsonb(new) ->> 'id') end;
    perform net.http_post(url := url, headers := '{"Content-Type": "application/json"}'::jsonb,
      body := jsonb_build_object('table', tg_table_name, 'op', tg_op, 'id', rid));
  exception when others then null;
  end;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['coffee_requests', 'duties', 'activities', 'polls', 'points', 'profiles', 'ideas'] loop
    execute format('drop trigger if exists push_event on public.%I', t);
  end loop;
end $$;
create trigger push_event after insert or update of status on public.coffee_requests for each row execute function public.push_event();
create trigger push_event after insert or update of user_id on public.duties for each row execute function public.push_event();
create trigger push_event after insert on public.activities for each row execute function public.push_event();
create trigger push_event after insert on public.polls for each row execute function public.push_event();
create trigger push_event after insert on public.points for each row execute function public.push_event();
create trigger push_event after insert on public.profiles for each row execute function public.push_event();
create trigger push_event after insert or update of open on public.ideas for each row execute function public.push_event();

-- ---------------------------------------------------------------------
--  TV: foto's bij berichten van de laatste 30 dagen mogen zonder inloggen getoond worden
-- ---------------------------------------------------------------------
create or replace function public.is_tv_photo(path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.posts where image_path = path and created_at > now() - interval '30 days')
$$;
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    drop policy if exists "tv projectfotos" on storage.objects;
    create policy "tv projectfotos" on storage.objects for select to anon
      using (bucket_id = 'photos' and public.is_tv_photo(name));
  end if;
end $$;

-- ---------------------------------------------------------------------
--  Startgegevens
-- ---------------------------------------------------------------------
insert into public.snacks (name, sort)
select * from (values ('Kroket', 1), ('Frikandel', 2), ('Kaassoufflé', 3), ('Bamischijf', 4)) v(name, sort)
where not exists (select 1 from public.snacks);

insert into public.rooms (name, capacity, features, sort)
select * from (values
  ('Vergaderruimte 1', 8, 'scherm', 1),
  ('Vergaderruimte 2', 8, 'scherm en whiteboard', 2),
  ('Directiekamer', 6, 'scherm', 3),
  ('Teams-ruimte', 1, 'Teams-scherm en camera', 4)) v(name, capacity, features, sort)
where not exists (select 1 from public.rooms);

-- ---------------------------------------------------------------------
--  Toegangsrechten voor de app (de regels hierboven bepalen wat elke
--  gebruiker per rij mag). Nodig omdat nieuwe Supabase-projecten deze
--  rechten niet altijd automatisch geven.
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
grant execute on function public.tv_feed(text) to anon;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;

-- De beheerrol (gebruikt door Edge Functions zoals social-sync) mag alles; de app-gebruikers niet
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Interne functies: niet aan te roepen vanuit de app
revoke execute on function public.award_auto(uuid, int, text, text) from public, anon, authenticated;
revoke execute on function public.pick_duty(date, text) from public, anon, authenticated;
revoke execute on function public.run_roulette() from public, anon, authenticated;
revoke execute on function public.push_event() from public, anon, authenticated;
revoke all on public.app_secrets, public.push_log from anon, authenticated;
