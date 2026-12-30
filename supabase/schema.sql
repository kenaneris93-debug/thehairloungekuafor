-- The Hair Lounge: veritabanı şeması
-- Supabase > SQL Editor içinde bir kez çalıştırılır.
-- Saat dilimi: Europe/Istanbul. Tarih ve saatler salonun yerel saatidir.


-- ---------- Tablolar ----------

create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  addr text not null default '',
  phone text not null default '',
  phone2 text not null default '',
  pn1 text not null default '',
  pn2 text not null default '',
  ig text not null default '',
  map_url text not null default '',
  review_link text not null default '',
  msg_tpl text not null default '',
  -- 7 eleman, Pazartesi..Pazar: {"open":true,"s":"09:00","e":"21:00"}
  hours jsonb not null default '[]'
);
-- Google Analytics 4 ölçüm kimliği (G-XXXXXXX). Boşsa ölçüm yapılmaz.
alter table public.settings add column if not exists ga_id text not null default '';
alter table public.settings drop constraint if exists settings_ga_id_check;
alter table public.settings add constraint settings_ga_id_check check (ga_id = '' or ga_id ~ '^G-[A-Z0-9]{4,15}$');

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  price int not null default 0 check (price >= 0),
  price_max int check (price_max is null or price_max >= price),
  duration int not null default 30 check (duration between 5 and 600),
  note text not null default '',
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  title text not null default 'Berber',
  start_time time not null default '09:00',
  end_time time not null default '21:00',
  off_day int not null default -1 check (off_day between -1 and 6), -- 0=Pazartesi .. 6=Pazar, -1=yok
  email text,
  user_id uuid unique,
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists public.admins (
  user_id uuid primary key
);

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null check (length(customer_name) between 2 and 80),
  phone text not null check (phone = '' or length(regexp_replace(phone, '\D', '', 'g')) between 10 and 13),
  service_id uuid references public.services(id) on delete set null,
  service_name text not null,
  staff_id uuid not null references public.staff(id),
  day date not null,
  at time not null,
  duration int not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  consent boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists appointments_day on public.appointments(day, staff_id);

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),
  appointment_id uuid references public.appointments(id) on delete set null,
  customer_name text not null check (length(customer_name) between 1 and 80),
  phone text not null default '',
  consent boolean not null default false,
  status text not null default 'open' check (status in ('open','closed')),
  pay text check (pay in ('Kart','Nakit')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid
);
create index if not exists tickets_closed on public.tickets(closed_at);
-- Bir randevudan en fazla bir adisyon
create unique index if not exists tickets_one_per_appt on public.tickets(appointment_id) where appointment_id is not null;

create table if not exists public.ticket_items (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  service_name text not null,
  list_price int not null check (list_price >= 0),
  price int not null check (price >= 0)
);

-- ---------- Yardımcı fonksiyonlar ----------

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

create or replace function public.my_staff_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from staff where user_id = auth.uid() and active;
$$;

-- Giriş yapan çalışan, yönetimin girdiği e-posta adresiyle eşleşen çalışan kaydına bağlanır.
create or replace function public.claim_staff() returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; em text;
begin
  if auth.uid() is null then return null; end if;
  select id into sid from staff where user_id = auth.uid();
  if sid is not null then return sid; end if;
  select lower(email) into em from auth.users where id = auth.uid();
  update staff set user_id = auth.uid()
    where id = (select id from staff where lower(email) = em and user_id is null and active limit 1)
    returning id into sid;
  return sid;
end $$;

create or replace function public.salon_today() returns date
language sql stable as $$ select (now() at time zone 'Europe/Istanbul')::date $$;

create or replace function public.salon_now_min() returns int
language sql stable as $$
  select extract(hour from (now() at time zone 'Europe/Istanbul'))::int * 60
       + extract(minute from (now() at time zone 'Europe/Istanbul'))::int
$$;

-- Tarih aralığındaki dolu saatler (isim veya telefon içermez). Herkese açık.
create or replace function public.busy_slots(d1 date, d2 date)
returns table(day date, staff_id uuid, at time, duration int)
language sql stable security definer set search_path = public as $$
  select day, staff_id, at, duration from appointments
  where day between d1 and least(d2, d1 + 40) and status = 'approved';
$$;

-- Yönetim: ciro raporu (çalışan bazında). Salon toplamı satırların toplamıdır.
create or replace function public.revenue_report(p_from timestamptz, p_to timestamptz default now() + interval '1 day')
returns table(staff_id uuid, tickets int, total int, card int, list_total int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    select t.staff_id, count(distinct t.id)::int,
      coalesce(sum(i.price), 0)::int,
      coalesce(sum(i.price) filter (where t.pay = 'Kart'), 0)::int,
      coalesce(sum(i.list_price), 0)::int
    from tickets t join ticket_items i on i.ticket_id = t.id
    where t.status = 'closed' and t.closed_at >= p_from and t.closed_at < p_to
    group by t.staff_id;
end $$;

-- ---------- Müşteriler (telefon numarasının son 10 hanesi müşteri anahtarıdır) ----------
create or replace function public.phone_key(p text) returns text language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10), '')
$$;

create or replace function public.customer_list(p_q text default '')
returns table(key text, name text, phone text, visits int, total int, last_visit timestamptz, next_appt date, appts int, consent boolean)
language plpgsql stable security definer set search_path = public as $$
declare q text := lower(trim(coalesce(p_q, '')));
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
  with ev as (
    select phone_key(t.phone) k, t.customer_name nm, t.phone ph, t.consent cs, coalesce(t.closed_at, t.opened_at) ts,
           1 v, (select coalesce(sum(i.price), 0) from ticket_items i where i.ticket_id = t.id)::int amt, null::date nx, 0 ap
      from tickets t where t.status = 'closed'
    union all
    select phone_key(a.phone), a.customer_name, a.phone, a.consent, a.created_at, 0, 0,
           case when a.day >= salon_today() and a.status in ('approved','pending') then a.day end,
           case when a.status in ('approved','pending') then 1 else 0 end
      from appointments a
  )
  select ev.k,
    (array_agg(ev.nm order by ev.ts desc))[1],
    (array_agg(ev.ph order by ev.ts desc))[1],
    sum(ev.v)::int, sum(ev.amt)::int,
    max(ev.ts) filter (where ev.v = 1),
    min(ev.nx), sum(ev.ap)::int,
    (array_agg(ev.cs order by ev.ts desc))[1]
  from ev where ev.k is not null
  group by ev.k
  having q = '' or bool_or(lower(ev.nm) like '%' || q || '%') or ev.k like '%' || regexp_replace(q, '\D', '', 'g') || '%' and regexp_replace(q, '\D', '', 'g') <> ''
  order by max(ev.ts) desc
  limit 300;
end $$;

-- Form yazarken müşteri önerisi (yönetim ve çalışanlar). En az 2 karakter, en fazla 8 sonuç.
create or replace function public.customer_suggest(p_q text)
returns table(key text, name text, phone text, consent boolean, visits int, last_visit timestamptz, last_service_id uuid, last_service text, last_staff_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare q text := lower(trim(coalesce(p_q, ''))); qd text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  if not is_admin() and my_staff_id() is null then raise exception 'Yetki yok'; end if;
  if length(q) < 2 then return; end if;
  return query
  with ev as (
    select phone_key(t.phone) k, t.customer_name nm, t.phone ph, t.consent cs, coalesce(t.closed_at, t.opened_at) ts,
           case when t.status = 'closed' then 1 else 0 end v, null::uuid sid,
           (select i.service_name from ticket_items i where i.ticket_id = t.id limit 1) sn, t.staff_id st
      from tickets t
    union all
    select phone_key(a.phone), a.customer_name, a.phone, a.consent, a.created_at, 0, a.service_id, a.service_name, a.staff_id
      from appointments a where a.status <> 'rejected'
  ), m as (
    select ev.k from ev where ev.k is not null and ev.nm <> 'Silinmiş müşteri'
    group by ev.k
    having bool_or(lower(ev.nm) like '%' || q || '%') or (length(qd) >= 3 and ev.k like '%' || qd || '%')
  )
  select ev.k,
    (array_agg(ev.nm order by ev.ts desc))[1], (array_agg(ev.ph order by ev.ts desc))[1], (array_agg(ev.cs order by ev.ts desc))[1],
    sum(ev.v)::int, max(ev.ts),
    (array_agg(ev.sid order by ev.ts desc) filter (where ev.sid is not null))[1],
    (array_agg(ev.sn order by ev.ts desc) filter (where ev.sn is not null))[1],
    (array_agg(ev.st order by ev.ts desc) filter (where ev.st is not null))[1]
  from ev join m on m.k = ev.k
  group by ev.k
  order by max(ev.ts) desc
  limit 8;
end $$;

create or replace function public.customer_history(p_key text)
returns table(kind text, ts timestamptz, day date, detail text, staff_id uuid, amount int, status text, pay text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    select 'adisyon', coalesce(t.closed_at, t.opened_at), null::date,
      (select string_agg(i.service_name, ', ') from ticket_items i where i.ticket_id = t.id),
      t.staff_id, (select coalesce(sum(i.price), 0) from ticket_items i where i.ticket_id = t.id)::int, t.status, t.pay
    from tickets t where phone_key(t.phone) = p_key
    union all
    select 'randevu', a.created_at, a.day, a.service_name || ' · ' || to_char(a.at, 'HH24:MI'), a.staff_id, null, a.status, null
    from appointments a where phone_key(a.phone) = p_key
    order by 2 desc;
end $$;

-- KVKK silme talebi: kişisel veriler anonimleştirilir, ciro kayıtları (tutarlar) korunur.
create or replace function public.forget_customer(p_key text) returns int
language plpgsql security definer set search_path = public as $$
declare n int; m int;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_key is null or length(p_key) < 10 then raise exception 'Geçersiz müşteri'; end if;
  update appointments set status = 'cancelled' where phone_key(phone) = p_key and status in ('pending','approved') and day >= salon_today();
  update appointments set customer_name = 'Silinmiş müşteri', phone = '', consent = false where phone_key(phone) = p_key;
  get diagnostics n = row_count;
  update tickets set customer_name = 'Silinmiş müşteri', phone = '', consent = false where phone_key(phone) = p_key;
  get diagnostics m = row_count;
  delete from customer_notes where key = p_key;
  return n + m;
end $$;

-- Bir çalışanın verilen gün ve saatte müsait olup olmadığı.
create or replace function public.slot_ok(sid uuid, d date, t time, dur int, ignore_id uuid default null)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare h jsonb; wd int; st staff; a int; b int; m int;
begin
  wd := (extract(isodow from d)::int) - 1;
  select hours -> wd into h from settings where id = 1;
  if h is null or not coalesce((h->>'open')::boolean, false) then return false; end if;
  select * into st from staff where id = sid and active;
  if not found or st.off_day = wd then return false; end if;
  a := greatest(extract(epoch from (h->>'s')::time)::int / 60, extract(epoch from st.start_time)::int / 60);
  b := least(extract(epoch from (h->>'e')::time)::int / 60, extract(epoch from st.end_time)::int / 60);
  m := extract(epoch from t)::int / 60;
  if m < a or m + dur > b then return false; end if;
  return not exists (
    select 1 from appointments x
    where x.staff_id = sid and x.day = d and x.status = 'approved'
      and (ignore_id is null or x.id <> ignore_id)
      and m < extract(epoch from x.at)::int / 60 + x.duration
      and extract(epoch from x.at)::int / 60 < m + dur);
end $$;

-- Müşterinin randevu talebi. Onay bekler, takvime girmez.
create or replace function public.request_appointment(
  p_name text, p_phone text, p_service uuid, p_staff uuid, p_day date, p_at time, p_consent boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare sv services; sid uuid; new_id uuid; pend int;
begin
  select * into sv from services where id = p_service and active;
  if not found then raise exception 'Hizmet bulunamadı'; end if;
  if p_day < salon_today() or p_day > salon_today() + 30 then raise exception 'Geçersiz tarih'; end if;
  if p_day = salon_today() and extract(epoch from p_at)::int / 60 <= salon_now_min() + 30 then
    raise exception 'Bu saat geçti'; end if;
  if extract(minute from p_at)::int % 30 <> 0 then raise exception 'Geçersiz saat'; end if;
  -- aynı telefondan çok sayıda bekleyen talep engellenir
  select count(*) into pend from appointments
    where regexp_replace(phone, '\D', '', 'g') = regexp_replace(p_phone, '\D', '', 'g') and status = 'pending';
  if pend >= 3 then raise exception 'Bu numarayla bekleyen çok fazla talep var'; end if;
  if p_staff is not null then
    if not slot_ok(p_staff, p_day, p_at, sv.duration) then raise exception 'Seçilen saat dolu'; end if;
    sid := p_staff;
  else
    select id into sid from staff where active and slot_ok(id, p_day, p_at, sv.duration) order by sort, name limit 1;
    if sid is null then raise exception 'Seçilen saat dolu'; end if;
  end if;
  insert into appointments(customer_name, phone, service_id, service_name, staff_id, day, at, duration, consent)
    values (trim(p_name), trim(p_phone), sv.id, sv.name, sid, p_day, p_at, sv.duration, coalesce(p_consent, false))
    returning id into new_id;
  return new_id;
end $$;

-- Yönetim: randevu onayı (çakışma kontrolüyle).
create or replace function public.approve_appointment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ap appointments;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  select * into ap from appointments where id = p_id for update;
  if not found or ap.status <> 'pending' then raise exception 'Talep bulunamadı'; end if;
  if exists (select 1 from appointments x where x.staff_id = ap.staff_id and x.day = ap.day and x.status = 'approved'
      and x.id <> ap.id
      and extract(epoch from ap.at)::int / 60 < extract(epoch from x.at)::int / 60 + x.duration
      and extract(epoch from x.at)::int / 60 < extract(epoch from ap.at)::int / 60 + ap.duration) then
    raise exception 'Bu saatte onaylı başka randevu var';
  end if;
  update appointments set status = 'approved' where id = p_id;
end $$;

-- Takvimden randevu ekleme veya düzenleme. p_id boşsa yeni, onaylı randevu açılır.
-- Yönetim herkesin, çalışan yalnızca kendi randevusunu yazar. Mesai dışı saatlere izin verilir;
-- aynı berberin onaylı randevusuyla çakışma engellenir.
create or replace function public.save_appointment(
  p_id uuid, p_name text, p_phone text, p_service uuid, p_staff uuid, p_day date, p_at time, p_consent boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare sv services; m int; new_id uuid; adm boolean := is_admin(); me uuid := my_staff_id();
begin
  if not adm then
    if me is null then raise exception 'Yetki yok'; end if;
    if p_staff is distinct from me then raise exception 'Sadece kendi takviminize randevu yazabilirsiniz'; end if;
    if p_id is not null and not exists (select 1 from appointments where id = p_id and staff_id = me) then
      raise exception 'Bu randevu size ait değil'; end if;
  end if;
  select * into sv from services where id = p_service;
  if not found then raise exception 'Hizmet bulunamadı'; end if;
  if not exists (select 1 from staff where id = p_staff and active) then raise exception 'Berber bulunamadı'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Müşteri adı eksik'; end if;
  m := extract(epoch from p_at)::int / 60;
  if exists (select 1 from appointments x where x.staff_id = p_staff and x.day = p_day and x.status = 'approved'
      and (p_id is null or x.id <> p_id)
      and m < extract(epoch from x.at)::int / 60 + x.duration
      and extract(epoch from x.at)::int / 60 < m + sv.duration) then
    raise exception 'Bu berberin o saatte başka randevusu var';
  end if;
  if p_id is null then
    insert into appointments(customer_name, phone, service_id, service_name, staff_id, day, at, duration, status, consent)
      values (trim(p_name), trim(coalesce(p_phone, '')), sv.id, sv.name, p_staff, p_day, p_at, sv.duration, 'approved', coalesce(p_consent, false))
      returning id into new_id;
    return new_id;
  end if;
  update appointments set customer_name = trim(p_name), phone = trim(coalesce(p_phone, '')), service_id = sv.id,
      service_name = sv.name, staff_id = p_staff, day = p_day, at = p_at, duration = sv.duration, consent = coalesce(p_consent, false)
    where id = p_id and status in ('pending', 'approved');
  if not found then raise exception 'Randevu bulunamadı'; end if;
  return p_id;
end $$;

-- Randevuyu takvimden silme (iptal). Kayıt raporlar için saklanır, saat boşa çıkar.
create or replace function public.cancel_appointment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() and not exists (select 1 from appointments where id = p_id and staff_id = my_staff_id()) then
    raise exception 'Yetki yok'; end if;
  update appointments set status = 'cancelled' where id = p_id and status in ('pending', 'approved');
  if not found then raise exception 'Randevu bulunamadı'; end if;
end $$;

-- Yönetim: randevudan tek adımda adisyon aç + kapat. Ciro randevunun berberine yazılır.
create or replace function public.checkout_appointment(p_id uuid, p_pay text, p_price int) returns uuid
language plpgsql security definer set search_path = public as $$
declare a appointments; lp int; tid uuid;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Kart','Nakit') then raise exception 'Ödeme şekli geçersiz'; end if;
  if p_price is null or p_price < 0 then raise exception 'Fiyat geçersiz'; end if;
  select * into a from appointments where id = p_id for update;
  if not found or a.status <> 'approved' then raise exception 'Onaylı randevu bulunamadı'; end if;
  if a.staff_id is null then raise exception 'Randevunun berberi yok'; end if;
  if exists (select 1 from tickets where appointment_id = p_id) then raise exception 'Bu randevunun adisyonu zaten var'; end if;
  select price into lp from services where id = a.service_id;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent, status, pay, closed_at, closed_by)
    values (a.staff_id, a.id, a.customer_name, a.phone, a.consent, 'closed', p_pay, now(), auth.uid())
    returning id into tid;
  insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, a.service_name, coalesce(lp, p_price), p_price);
  return tid;
end $$;

-- Yönetim: adisyon kapatma. p_prices: [{"id":"<kalem id>","price":1000}, ...]
create or replace function public.close_ticket(p_id uuid, p_pay text, p_prices jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare x jsonb;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Kart','Nakit') then raise exception 'Ödeme şekli geçersiz'; end if;
  perform 1 from tickets where id = p_id and status = 'open' for update;
  if not found then raise exception 'Açık adisyon bulunamadı'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) loop
    update ticket_items set price = greatest(0, (x->>'price')::int)
      where id = (x->>'id')::uuid and ticket_id = p_id;
  end loop;
  update tickets set status = 'closed', pay = p_pay, closed_at = now(), closed_by = auth.uid() where id = p_id;
end $$;

-- Çalışan: adisyon açma. p_items: [{"service_id":"...","price":1500}, ...]
-- Fiyat aralığı olan hizmette fiyat aralık içinde olmalı; diğerlerinde liste fiyatı kullanılır.
-- Çalışan kendi adına açar; yönetici p_staff ile istediği berber adına açabilir.
drop function if exists public.open_ticket(text, text, boolean, jsonb, uuid);
create or replace function public.open_ticket(p_name text, p_phone text, p_consent boolean, p_items jsonb, p_appointment uuid default null, p_staff uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; tid uuid; x jsonb; sv services; pr int;
begin
  if p_staff is not null and is_admin() then
    select id into sid from staff where id = p_staff and active;
    if sid is null then raise exception 'Berber bulunamadı'; end if;
  else
    sid := my_staff_id();
  end if;
  if sid is null then raise exception 'Çalışan hesabı bulunamadı'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Müşteri adı gerekli'; end if;
  if p_appointment is not null and exists (select 1 from tickets where appointment_id = p_appointment) then
    raise exception 'Bu randevunun adisyonu zaten açılmış'; end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'En az bir hizmet seçin'; end if;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent)
    values (sid, p_appointment, trim(p_name), trim(coalesce(p_phone, '')), coalesce(p_consent, false))
    returning id into tid;
  for x in select * from jsonb_array_elements(p_items) loop
    select * into sv from services where id = (x->>'service_id')::uuid;
    if not found then raise exception 'Hizmet bulunamadı'; end if;
    pr := coalesce((x->>'price')::int, sv.price);
    if sv.price_max is null then pr := sv.price;
    elsif pr < sv.price or pr > sv.price_max then raise exception '% fiyatı aralık dışında', sv.name; end if;
    insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, sv.name, pr, pr);
  end loop;
  return tid;
end $$;

-- ---------- Satır düzeyi güvenlik (RLS) ----------

alter table public.settings enable row level security;
alter table public.services enable row level security;
alter table public.staff enable row level security;
alter table public.admins enable row level security;
alter table public.appointments enable row level security;
alter table public.tickets enable row level security;
alter table public.ticket_items enable row level security;

drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select using (true);
drop policy if exists settings_admin on public.settings;
create policy settings_admin on public.settings for update using (is_admin()) with check (is_admin());

drop policy if exists services_read on public.services;
create policy services_read on public.services for select using (true);
drop policy if exists services_admin on public.services;
create policy services_admin on public.services for all using (is_admin()) with check (is_admin());

drop policy if exists staff_read on public.staff;
create policy staff_read on public.staff for select using (true);
drop policy if exists staff_admin on public.staff;
create policy staff_admin on public.staff for all using (is_admin()) with check (is_admin());

drop policy if exists admins_self on public.admins;
create policy admins_self on public.admins for select using (user_id = auth.uid());

drop policy if exists appt_read on public.appointments;
create policy appt_read on public.appointments for select
  using (is_admin() or (staff_id = my_staff_id() and status = 'approved'));
drop policy if exists appt_admin on public.appointments;
create policy appt_admin on public.appointments for update using (is_admin()) with check (is_admin());

drop policy if exists tickets_read on public.tickets;
create policy tickets_read on public.tickets for select using (is_admin() or staff_id = my_staff_id());
drop policy if exists tickets_admin on public.tickets;
create policy tickets_admin on public.tickets for delete using (is_admin());

drop policy if exists items_read on public.ticket_items;
create policy items_read on public.ticket_items for select
  using (exists (select 1 from tickets t where t.id = ticket_id and (is_admin() or t.staff_id = my_staff_id())));

-- staff.email ve staff.user_id herkese açık okunmasın
revoke select on public.staff from anon, authenticated;
grant select (id, name, title, start_time, end_time, off_day, sort, active) on public.staff to anon, authenticated;
grant select (email, user_id) on public.staff to authenticated;

-- Fonksiyon yetkileri
revoke execute on function public.approve_appointment(uuid), public.close_ticket(uuid, text, jsonb),
  public.revenue_report(timestamptz, timestamptz),
  public.open_ticket(text, text, boolean, jsonb, uuid, uuid), public.claim_staff(),
  public.save_appointment(uuid, text, text, uuid, uuid, date, time, boolean), public.cancel_appointment(uuid),
  public.checkout_appointment(uuid, text, int), public.customer_list(text), public.customer_history(text), public.forget_customer(text), public.customer_suggest(text) from public, anon;
grant execute on function public.approve_appointment(uuid), public.close_ticket(uuid, text, jsonb),
  public.revenue_report(timestamptz, timestamptz),
  public.open_ticket(text, text, boolean, jsonb, uuid, uuid), public.claim_staff(),
  public.save_appointment(uuid, text, text, uuid, uuid, date, time, boolean), public.cancel_appointment(uuid),
  public.checkout_appointment(uuid, text, int), public.customer_list(text), public.customer_history(text), public.forget_customer(text), public.customer_suggest(text) to authenticated;
grant execute on function public.busy_slots(date, date), public.request_appointment(text, text, uuid, uuid, date, time, boolean)
  to anon, authenticated;

-- ---------- Başlangıç verisi ----------

insert into public.settings (id, addr, phone, phone2, pn1, pn2, map_url, review_link, msg_tpl, hours) values (1,
  'Yeni Mah. Abdulhalik Renda Cad. No: 42/E, Pendik / İstanbul',
  '0534 861 48 41', '0537 604 67 52', 'Kenan Eriş', 'Gökhan Öztokcan',
  'https://www.google.com/maps?cid=12802978503614268283',
  'https://www.google.com/maps/place/The+Hair+Lounge+Bay+Kuaf%C3%B6r/@40.881305,29.2204543,15z/data=!4m8!3m7!1s0x14cac3f514b13f7f:0xb1ad511daee4037b!8m2!3d40.88081!4d29.2273008!9m1!1b1!16s%2Fg%2F11p775nvv7',
  'Merhaba {ad}, bugün The Hair Lounge''u tercih ettiğiniz için teşekkür ederiz. Memnun kaldıysanız Google''da yorum bırakır mısınız? {link}',
  '[{"open":true,"s":"09:00","e":"21:00"},{"open":true,"s":"09:00","e":"21:00"},{"open":true,"s":"09:00","e":"21:00"},
    {"open":true,"s":"09:00","e":"21:00"},{"open":true,"s":"09:00","e":"21:00"},{"open":true,"s":"09:00","e":"21:00"},
    {"open":false,"s":"09:00","e":"21:00"}]')
on conflict (id) do nothing;

insert into public.services (name, price, price_max, duration, note, sort)
select * from (values
  ('Saç kesimi', 1200, null::int, 45, '', 1),
  ('Sakal kesimi', 500, null, 30, '', 2),
  ('Saç + sakal kesimi', 1500, null, 60, '', 3),
  ('Kaş alımı', 500, null, 15, '', 4),
  ('Fön', 500, null, 20, '', 5),
  ('Cilt bakımı', 1500, null, 45, '', 6),
  ('Yeni nesil perma', 4000, 8000, 120, 'Fiyat saç boyu ve yoğunluğuna göre belirlenir', 7),
  ('Keratin bakımı', 2500, 5000, 120, 'Fiyat saç boyu ve yoğunluğuna göre belirlenir', 8),
  ('Çocuk kesimi', 800, null, 30, '', 9),
  ('Beyaz kapama', 1500, null, 45, '', 10)
) v where not exists (select 1 from public.services);

-- ---------- Müşteriye WhatsApp mesajı: yalnızca yönetim panelinden (salon hattı) ----------
-- wa_sent: müşteriye en son giden mesaj ('ok' = randevu bilgisi, 'iptal' = iptal bilgisi)
alter table public.appointments add column if not exists wa_sent text check (wa_sent in ('ok', 'iptal'));

-- Gün, saat, berber veya hizmet değişirse müşteriye yeni bilgi mesajı gerekir
create or replace function public.appt_wa_reset() returns trigger language plpgsql as $$
begin
  if new.wa_sent = 'ok' and (new.day is distinct from old.day or new.at is distinct from old.at
      or new.staff_id is distinct from old.staff_id or new.service_id is distinct from old.service_id) then
    new.wa_sent := null;
  end if;
  return new;
end $$;
drop trigger if exists appt_wa_reset on public.appointments;
create trigger appt_wa_reset before update of day, at, staff_id, service_id on public.appointments
  for each row execute function public.appt_wa_reset();

create or replace function public.mark_wa(p_id uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_kind not in ('ok', 'iptal') then raise exception 'Geçersiz mesaj türü'; end if;
  update appointments set wa_sent = p_kind where id = p_id;
end $$;
revoke execute on function public.mark_wa(uuid, text) from public, anon;
grant execute on function public.mark_wa(uuid, text) to authenticated;

-- =====================================================================
-- Kasa: giderler, gün kapanışı, haftalık kapanış raporu
-- =====================================================================
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  day date not null default salon_today(),
  amount int not null check (amount > 0),
  category text not null check (category in ('Kira','Malzeme','Fatura','Maaş ve prim','Mutfak','Diğer')),
  note text not null default '' check (length(note) <= 200),
  pay text not null default 'Nakit' check (pay in ('Nakit','Kart')),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists expenses_day on public.expenses(day);

create table if not exists public.day_closings (
  day date primary key,
  closed_at timestamptz not null default now(),
  closed_by uuid,
  totals jsonb not null
);

alter table public.expenses enable row level security;
alter table public.day_closings enable row level security;
drop policy if exists expenses_admin on public.expenses;
create policy expenses_admin on public.expenses for all using (is_admin()) with check (is_admin());
drop policy if exists closings_read on public.day_closings;
create policy closings_read on public.day_closings for select using (is_admin());

create or replace function public.day_closed(p_day date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from day_closings where day = p_day);
$$;

-- Kapatılmış güne gider eklenemez, silinemez, değiştirilemez
create or replace function public.expenses_lock() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' and day_closed(old.day) then raise exception 'Bu gün kapatıldı; gideri değiştirmek için önce günü yeniden açın'; end if;
  if tg_op <> 'DELETE' and day_closed(new.day) then raise exception 'Bu gün kapatıldı; gider eklemek için önce günü yeniden açın'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists expenses_lock on public.expenses;
create trigger expenses_lock before insert or update or delete on public.expenses for each row execute function public.expenses_lock();

-- Kapatılmış güne adisyon kapatılamaz (closed_at o güne düşen adisyon)
create or replace function public.tickets_lock() returns trigger language plpgsql as $$
begin
  if new.status = 'closed' and (old.status is distinct from 'closed')
     and day_closed((coalesce(new.closed_at, now()) at time zone 'Europe/Istanbul')::date) then
    raise exception 'Bugün kapatıldı; adisyon kapatmak için önce günü yeniden açın';
  end if;
  return new;
end $$;
drop trigger if exists tickets_lock on public.tickets;
create trigger tickets_lock before insert or update of status on public.tickets for each row execute function public.tickets_lock();

-- Dönem raporu: ciro, berber cirosu, giderler, kalan. Tarihler salon saatine göre, iki uç dahil.
create or replace function public.period_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; rev jsonb; st jsonb; ex jsonb; cats jsonb; open_n int;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Yetki yok'; end if;
  select jsonb_build_object(
      'total', coalesce(sum(i.price), 0), 'card', coalesce(sum(i.price) filter (where t.pay = 'Kart'), 0),
      'list_total', coalesce(sum(i.list_price), 0), 'tickets', count(distinct t.id))
    into rev
    from tickets t join ticket_items i on i.ticket_id = t.id
    where t.status = 'closed' and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to;
  select coalesce(jsonb_agg(x order by x.total desc, x.name), '[]') into st from (
    select s.id, s.name, coalesce(sum(i.price), 0)::int total, count(distinct t.id)::int tickets,
           coalesce(sum(i.price) filter (where t.pay = 'Kart'), 0)::int card
    from staff s
    left join tickets t on t.staff_id = s.id and t.status = 'closed'
      and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to
    left join ticket_items i on i.ticket_id = t.id
    group by s.id, s.name, s.active
    having s.active or count(t.id) > 0) x;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0))
    into ex from expenses where day between p_from and p_to;
  select coalesce(jsonb_agg(jsonb_build_object('category', category, 'total', tot) order by tot desc), '[]') into cats
    from (select category, sum(amount)::int tot from expenses where day between p_from and p_to group by category) c;
  select count(*) into open_n from tickets where status = 'open';
  r := jsonb_build_object('from', p_from, 'to', p_to,
    'total', (rev->>'total')::int, 'card', (rev->>'card')::int, 'cash', (rev->>'total')::int - (rev->>'card')::int,
    'list_total', (rev->>'list_total')::int, 'tickets', (rev->>'tickets')::int, 'staff', st,
    'exp_total', (ex->>'total')::int, 'exp_card', (ex->>'card')::int, 'exp_cash', (ex->>'total')::int - (ex->>'card')::int,
    'exp_by_cat', cats, 'net', (rev->>'total')::int - (ex->>'total')::int,
    'cash_net', ((rev->>'total')::int - (rev->>'card')::int) - ((ex->>'total')::int - (ex->>'card')::int),
    'open_tickets', open_n);
  return r;
end $$;

-- Haftalık kapanış: Pazartesi–Cumartesi (Pazar kapalı; olursa haftaya dahil edilir) ve önceki hafta karşılaştırması
create or replace function public.week_report(p_monday date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m date := coalesce(p_monday, date_trunc('week', salon_today())::date); cur jsonb; prev jsonb;
begin
  cur := period_report(m, m + 6);
  prev := period_report(m - 7, m - 1);
  return cur || jsonb_build_object('prev_total', prev->'total', 'prev_net', prev->'net');
end $$;

-- Günü kapat: açık adisyon kalmamalı; özet saklanır, o güne kayıt eklenemez
create or replace function public.close_day(p_day date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d date := coalesce(p_day, salon_today()); n int; r jsonb;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if d > salon_today() then raise exception 'İleri bir tarih kapatılamaz'; end if;
  if day_closed(d) then raise exception 'Bu gün zaten kapatıldı'; end if;
  select count(*) into n from tickets where status = 'open';
  if n > 0 then raise exception 'Açık adisyon var (%). Önce kapatın veya silin.', n; end if;
  r := period_report(d, d);
  insert into day_closings(day, closed_by, totals) values (d, auth.uid(), r);
  return r;
end $$;

create or replace function public.reopen_day(p_day date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  delete from day_closings where day = p_day;
end $$;

-- =====================================================================
-- Müşteri notu (telefon anahtarına bağlı): yönetim ve berberler görür/yazar
-- =====================================================================
create table if not exists public.customer_notes (
  key text primary key,
  note text not null check (length(note) <= 500),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.customer_notes enable row level security;

create or replace function public.get_note(p_phone text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() and my_staff_id() is null then raise exception 'Yetki yok'; end if;
  return (select note from customer_notes where key = phone_key(p_phone));
end $$;

create or replace function public.save_note(p_phone text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := phone_key(p_phone);
begin
  if not is_admin() and my_staff_id() is null then raise exception 'Yetki yok'; end if;
  if k is null then raise exception 'Telefon numarası gerekli'; end if;
  if coalesce(trim(p_note), '') = '' then delete from customer_notes where key = k; return; end if;
  insert into customer_notes(key, note, updated_by) values (k, left(trim(p_note), 500), auth.uid())
  on conflict (key) do update set note = excluded.note, updated_at = now(), updated_by = auth.uid();
end $$;

-- =====================================================================
-- Özel kapalı günler (bayram, izin): siteden o güne randevu alınmaz
-- =====================================================================
alter table public.settings add column if not exists closed_days jsonb not null default '[]';

create or replace function public.closed_day_guard() returns trigger language plpgsql as $$
begin
  if new.status = 'pending' and exists (select 1 from settings, jsonb_array_elements_text(closed_days) x where x = new.day::text) then
    raise exception 'Salon bu gün kapalı';
  end if;
  return new;
end $$;
drop trigger if exists closed_day_guard on public.appointments;
create trigger closed_day_guard before insert on public.appointments for each row execute function public.closed_day_guard();

revoke execute on function public.period_report(date, date), public.week_report(date), public.close_day(date), public.reopen_day(date),
  public.get_note(text), public.save_note(text, text), public.day_closed(date) from public, anon;
grant execute on function public.period_report(date, date), public.week_report(date), public.close_day(date), public.reopen_day(date),
  public.get_note(text), public.save_note(text, text), public.day_closed(date) to authenticated;

-- ---------- Gelmedi işareti ve iptal kaydı ----------
alter table public.appointments drop constraint if exists appointments_status_check;
alter table public.appointments add constraint appointments_status_check
  check (status in ('pending','approved','rejected','cancelled','noshow'));
alter table public.appointments add column if not exists cancelled_at timestamptz;
alter table public.appointments add column if not exists cancelled_by uuid;

-- İptal edilen randevuya zaman ve iptal eden kullanıcı yazılır (müşteri/sistem için boş kalır).
create or replace function public.appt_cancel_stamp() returns trigger language plpgsql as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    new.cancelled_at := now(); new.cancelled_by := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists appt_cancel_stamp on public.appointments;
create trigger appt_cancel_stamp before update of status on public.appointments
  for each row execute function public.appt_cancel_stamp();

-- Çalışan kendi gelmeyen randevularını da görür
drop policy if exists appt_read on public.appointments;
create policy appt_read on public.appointments for select
  using (is_admin() or (staff_id = my_staff_id() and status in ('approved','noshow')));

-- Gelmedi işaretle (p_on=true) ya da geri al (p_on=false). Yönetim herkesin, çalışan kendi randevusunu.
create or replace function public.set_noshow(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments;
begin
  select * into a from appointments where id = p_id for update;
  if not found then raise exception 'Randevu bulunamadı'; end if;
  if not is_admin() and a.staff_id is distinct from my_staff_id() then raise exception 'Yetki yok'; end if;
  if p_on then
    if a.status <> 'approved' then raise exception 'Sadece onaylı randevu gelmedi olarak işaretlenir'; end if;
    if a.day > salon_today() then raise exception 'İleri tarihli randevu gelmedi olarak işaretlenemez'; end if;
    if exists (select 1 from tickets where appointment_id = p_id) then raise exception 'Bu randevunun adisyonu var, müşteri gelmiş'; end if;
    update appointments set status = 'noshow' where id = p_id;
  else
    if a.status <> 'noshow' then raise exception 'Randevu gelmedi olarak işaretli değil'; end if;
    update appointments set status = 'approved' where id = p_id;
  end if;
end $$;

-- Gelmediği randevusu olan müşteriler: telefon anahtarı ve sayı
create or replace function public.noshow_counts() returns table(key text, n int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() and my_staff_id() is null then raise exception 'Yetki yok'; end if;
  return query select phone_key(a.phone), count(*)::int from appointments a
    where a.status = 'noshow' and phone_key(a.phone) is not null group by 1;
end $$;

revoke execute on function public.set_noshow(uuid, boolean), public.noshow_counts() from public, anon;
grant execute on function public.set_noshow(uuid, boolean), public.noshow_counts() to authenticated;

-- Müşteri listesine gelmedi sayısı (dönüş tipi değiştiği için önce silinir)
drop function if exists public.customer_list(text);
create or replace function public.customer_list(p_q text default '')
returns table(key text, name text, phone text, visits int, total int, last_visit timestamptz, next_appt date, appts int, consent boolean, noshows int)
language plpgsql stable security definer set search_path = public as $$
declare q text := lower(trim(coalesce(p_q, '')));
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
  with ev as (
    select phone_key(t.phone) k, t.customer_name nm, t.phone ph, t.consent cs, coalesce(t.closed_at, t.opened_at) ts,
           1 v, (select coalesce(sum(i.price), 0) from ticket_items i where i.ticket_id = t.id)::int amt, null::date nx, 0 ap, 0 ns
      from tickets t where t.status = 'closed'
    union all
    select phone_key(a.phone), a.customer_name, a.phone, a.consent, a.created_at, 0, 0,
           case when a.day >= salon_today() and a.status in ('approved','pending') then a.day end,
           case when a.status in ('approved','pending') then 1 else 0 end,
           case when a.status = 'noshow' then 1 else 0 end
      from appointments a
  )
  select ev.k,
    (array_agg(ev.nm order by ev.ts desc))[1],
    (array_agg(ev.ph order by ev.ts desc))[1],
    sum(ev.v)::int, sum(ev.amt)::int,
    max(ev.ts) filter (where ev.v = 1),
    min(ev.nx), sum(ev.ap)::int,
    (array_agg(ev.cs order by ev.ts desc))[1],
    sum(ev.ns)::int
  from ev where ev.k is not null
  group by ev.k
  having q = '' or bool_or(lower(ev.nm) like '%' || q || '%') or ev.k like '%' || regexp_replace(q, '\D', '', 'g') || '%' and regexp_replace(q, '\D', '', 'g') <> ''
  order by max(ev.ts) desc
  limit 1000;
end $$;

revoke execute on function public.customer_list(text) from public, anon;
grant execute on function public.customer_list(text) to authenticated;

-- ---------- Borç (müşteri sonra öder) ----------
-- Adisyon "Borç" ile kapatılır: ciroya ve berbere o gün yazılır, kasaya girmez.
-- Müşteri ödediğinde debt_payments'a Nakit/Kart tahsilat yazılır; o günün kasasına girer.
alter table public.tickets drop constraint if exists tickets_pay_check;
alter table public.tickets add constraint tickets_pay_check check (pay in ('Kart','Nakit','Borç'));

create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  amount int not null check (amount > 0),
  pay text not null check (pay in ('Nakit','Kart')),
  paid_at timestamptz not null default now(),
  paid_by uuid default auth.uid()
);
alter table public.debt_payments enable row level security;
drop policy if exists debt_payments_admin on public.debt_payments;
create policy debt_payments_admin on public.debt_payments for select using (is_admin());

create or replace function public.debt_payments_lock() returns trigger language plpgsql as $$
begin
  if day_closed((new.paid_at at time zone 'Europe/Istanbul')::date) then
    raise exception 'Bugün kapatıldı; tahsilat için önce günü yeniden açın'; end if;
  return new;
end $$;
drop trigger if exists debt_payments_lock on public.debt_payments;
create trigger debt_payments_lock before insert on public.debt_payments for each row execute function public.debt_payments_lock();

-- Borç adisyonunda telefon zorunlu (borç telefona bağlanır)
create or replace function public.tickets_debt_phone() returns trigger language plpgsql as $$
begin
  if new.pay = 'Borç' and phone_key(new.phone) is null then
    raise exception 'Borç yazmak için müşterinin telefon numarası gerekli'; end if;
  return new;
end $$;
drop trigger if exists tickets_debt_phone on public.tickets;
create trigger tickets_debt_phone before insert or update of pay on public.tickets for each row execute function public.tickets_debt_phone();

-- Kalan borçlar (telefon anahtarına göre)
create schema if not exists private;
create or replace function private.debt_balances() returns table(key text, name text, phone text, debt int, tickets int, since timestamptz)
language sql stable security definer set search_path = public as $$
  with b as (
    select phone_key(t.phone) k, t.customer_name nm, t.phone ph, t.closed_at ts,
           (select coalesce(sum(i.price), 0) from ticket_items i where i.ticket_id = t.id)::int amt
      from tickets t where t.status = 'closed' and t.pay = 'Borç'
  ), g as (
    select k, (array_agg(nm order by ts desc))[1] nm, (array_agg(ph order by ts desc))[1] ph,
           sum(amt)::int given, count(*)::int n, min(ts) first_ts from b where k is not null group by k
  ), p as (select key k, sum(amount)::int paid from debt_payments group by key)
  select g.k, g.nm, g.ph, g.given - coalesce(p.paid, 0), g.n, g.first_ts
    from g left join p on p.k = g.k where g.given - coalesce(p.paid, 0) > 0
$$;
revoke all on function private.debt_balances() from public, anon, authenticated;

-- Yönetim: borçlu listesi
create or replace function public.debt_list() returns table(key text, name text, phone text, debt int, tickets int, since timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query select * from private.debt_balances() order by 6;
end $$;

-- Kırmızı işaret için: borçlu müşterilerin anahtarları (tutar yalnızca yönetime)
create or replace function public.debt_keys() returns table(key text, debt int)
language plpgsql stable security definer set search_path = public as $$
declare adm boolean := is_admin();
begin
  if not adm and my_staff_id() is null then raise exception 'Yetki yok'; end if;
  return query select b.key, case when adm then b.debt end from private.debt_balances() b;
end $$;

-- Yönetim: borç tahsil et (tamamı ya da bir kısmı)
create or replace function public.pay_debt(p_key text, p_amount int, p_pay text) returns int
language plpgsql security definer set search_path = public as $$
declare bal int;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Nakit','Kart') then raise exception 'Ödeme şekli geçersiz'; end if;
  select debt into bal from private.debt_balances() where key = p_key;
  if bal is null then raise exception 'Bu müşterinin borcu yok'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Tutar girin'; end if;
  if p_amount > bal then raise exception 'Tutar borçtan fazla (borç %)', bal; end if;
  insert into debt_payments(key, amount, pay) values (p_key, p_amount, p_pay);
  return bal - p_amount;
end $$;

-- Adisyon kapatma ve randevudan kapatma Borç'u da kabul eder
create or replace function public.close_ticket(p_id uuid, p_pay text, p_prices jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare x jsonb;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Kart','Nakit','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  perform 1 from tickets where id = p_id and status = 'open' for update;
  if not found then raise exception 'Açık adisyon bulunamadı'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) loop
    update ticket_items set price = greatest(0, (x->>'price')::int)
      where id = (x->>'id')::uuid and ticket_id = p_id;
  end loop;
  update tickets set status = 'closed', pay = p_pay, closed_at = now(), closed_by = auth.uid() where id = p_id;
end $$;

create or replace function public.checkout_appointment(p_id uuid, p_pay text, p_price int) returns uuid
language plpgsql security definer set search_path = public as $$
declare a appointments; lp int; tid uuid;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Kart','Nakit','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  if p_price is null or p_price < 0 then raise exception 'Fiyat geçersiz'; end if;
  select * into a from appointments where id = p_id for update;
  if not found or a.status <> 'approved' then raise exception 'Onaylı randevu bulunamadı'; end if;
  if a.staff_id is null then raise exception 'Randevunun berberi yok'; end if;
  if exists (select 1 from tickets where appointment_id = p_id) then raise exception 'Bu randevunun adisyonu zaten var'; end if;
  select price into lp from services where id = a.service_id;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent, status, pay, closed_at, closed_by)
    values (a.staff_id, a.id, a.customer_name, a.phone, a.consent, 'closed', p_pay, now(), auth.uid())
    returning id into tid;
  insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, a.service_name, coalesce(lp, p_price), p_price);
  return tid;
end $$;

-- Ciro raporuna borç sütunu (dönüş tipi değiştiği için önce silinir)
drop function if exists public.revenue_report(timestamptz, timestamptz);
create or replace function public.revenue_report(p_from timestamptz, p_to timestamptz default now() + interval '1 day')
returns table(staff_id uuid, tickets int, total int, card int, list_total int, debt int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    select t.staff_id, count(distinct t.id)::int,
      coalesce(sum(i.price), 0)::int,
      coalesce(sum(i.price) filter (where t.pay = 'Kart'), 0)::int,
      coalesce(sum(i.list_price), 0)::int,
      coalesce(sum(i.price) filter (where t.pay = 'Borç'), 0)::int
    from tickets t join ticket_items i on i.ticket_id = t.id
    where t.status = 'closed' and t.closed_at >= p_from and t.closed_at < p_to
    group by t.staff_id;
end $$;

-- Dönem raporu: kasa = nakit/kart adisyonlar + borç tahsilatları; borç yazılan ciroda sayılır, kasada sayılmaz
create or replace function public.period_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; rev jsonb; st jsonb; ex jsonb; cats jsonb; dp jsonb; open_n int; debt_open int;
  cash int; card int;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Yetki yok'; end if;
  select jsonb_build_object(
      'total', coalesce(sum(i.price), 0), 'card', coalesce(sum(i.price) filter (where t.pay = 'Kart'), 0),
      'cash', coalesce(sum(i.price) filter (where t.pay = 'Nakit'), 0), 'debt', coalesce(sum(i.price) filter (where t.pay = 'Borç'), 0),
      'list_total', coalesce(sum(i.list_price), 0), 'tickets', count(distinct t.id))
    into rev
    from tickets t join ticket_items i on i.ticket_id = t.id
    where t.status = 'closed' and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to;
  select jsonb_build_object('cash', coalesce(sum(amount) filter (where pay = 'Nakit'), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0))
    into dp from debt_payments where (paid_at at time zone 'Europe/Istanbul')::date between p_from and p_to;
  select coalesce(jsonb_agg(x order by x.total desc, x.name), '[]') into st from (
    select s.id, s.name, coalesce(sum(i.price), 0)::int total, count(distinct t.id)::int tickets,
           coalesce(sum(i.price) filter (where t.pay = 'Kart'), 0)::int card
    from staff s
    left join tickets t on t.staff_id = s.id and t.status = 'closed'
      and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to
    left join ticket_items i on i.ticket_id = t.id
    group by s.id, s.name, s.active
    having s.active or count(t.id) > 0) x;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0))
    into ex from expenses where day between p_from and p_to;
  select coalesce(jsonb_agg(jsonb_build_object('category', category, 'total', tot) order by tot desc), '[]') into cats
    from (select category, sum(amount)::int tot from expenses where day between p_from and p_to group by category) c;
  select count(*) into open_n from tickets where status = 'open';
  select coalesce(sum(debt), 0)::int into debt_open from private.debt_balances();
  cash := (rev->>'cash')::int + (dp->>'cash')::int;
  card := (rev->>'card')::int + (dp->>'card')::int;
  r := jsonb_build_object('from', p_from, 'to', p_to,
    'total', (rev->>'total')::int, 'card', card, 'cash', cash,
    'debt', (rev->>'debt')::int, 'debt_in', (dp->>'cash')::int + (dp->>'card')::int, 'debt_open', debt_open,
    'list_total', (rev->>'list_total')::int, 'tickets', (rev->>'tickets')::int, 'staff', st,
    'exp_total', (ex->>'total')::int, 'exp_card', (ex->>'card')::int, 'exp_cash', (ex->>'total')::int - (ex->>'card')::int,
    'exp_by_cat', cats, 'net', (rev->>'total')::int - (ex->>'total')::int,
    'cash_net', cash - ((ex->>'total')::int - (ex->>'card')::int),
    'open_tickets', open_n);
  return r;
end $$;

-- KVKK silme: borcu olan müşteri önce borcunu kapatmalı (aksi halde borç kaybolur)
create or replace function public.forget_customer(p_key text) returns int
language plpgsql security definer set search_path = public as $$
declare n int; m int;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_key is null or length(p_key) < 10 then raise exception 'Geçersiz müşteri'; end if;
  if exists (select 1 from private.debt_balances() where key = p_key) then
    raise exception 'Bu müşterinin ödenmemiş borcu var; önce borcu kapatın'; end if;
  update appointments set status = 'cancelled' where phone_key(phone) = p_key and status in ('pending','approved') and day >= salon_today();
  update appointments set customer_name = 'Silinmiş müşteri', phone = '', consent = false where phone_key(phone) = p_key;
  get diagnostics n = row_count;
  update tickets set customer_name = 'Silinmiş müşteri', phone = '', consent = false where phone_key(phone) = p_key;
  get diagnostics m = row_count;
  delete from customer_notes where key = p_key;
  delete from debt_payments where key = p_key;
  return n + m;
end $$;

revoke execute on function public.debt_list(), public.debt_keys(), public.pay_debt(text, int, text), public.revenue_report(timestamptz, timestamptz) from public, anon;
grant execute on function public.debt_list(), public.debt_keys(), public.pay_debt(text, int, text), public.revenue_report(timestamptz, timestamptz) to authenticated;

-- Gider kategorisi serbest yazılabilir (Yemek, Temizlik vb.)
alter table public.expenses drop constraint if exists expenses_category_check;
alter table public.expenses add constraint expenses_category_check check (length(trim(category)) between 1 and 40);

-- Uzun süredir gelmeyenler: son gelişi p_days günden eski, ileri tarihli randevusu olmayan, son 1 yıl içinde gelmiş müşteriler
create or replace function public.lapsed_customers(p_days int default 45)
returns table(key text, name text, phone text, consent boolean, visits int, last_visit timestamptz, days int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
  with t as (
    select phone_key(x.phone) k, x.customer_name nm, x.phone ph, x.consent cs, x.closed_at ts
      from tickets x where x.status = 'closed' and x.customer_name <> 'Silinmiş müşteri'
  ), g as (
    select t.k, (array_agg(t.nm order by t.ts desc))[1] nm, (array_agg(t.ph order by t.ts desc))[1] ph,
           (array_agg(t.cs order by t.ts desc))[1] cs, count(*)::int n, max(t.ts) last_ts
      from t where t.k is not null group by t.k
  )
  select g.k, g.nm, g.ph, g.cs, g.n, g.last_ts, (salon_today() - (g.last_ts at time zone 'Europe/Istanbul')::date)::int
    from g
    where g.last_ts < now() - make_interval(days => greatest(coalesce(p_days, 45), 1))
      and g.last_ts > now() - interval '365 days'
      and not exists (select 1 from appointments a where phone_key(a.phone) = g.k
                        and a.status in ('pending','approved') and a.day >= salon_today())
    order by g.last_ts desc
    limit 200;
end $$;
revoke execute on function public.lapsed_customers(int) from public, anon;
grant execute on function public.lapsed_customers(int) to authenticated;

-- Adisyon randevuya kendiliğinden bağlanır: randevu seçilmeden açılan adisyonda telefon, aynı berberin
-- bugünkü onaylı ve adisyonsuz randevusuyla eşleşirse (saati en yakın olan) bağlanır. Takvimde "tamamlandı" görünür.
create or replace function public.open_ticket(p_name text, p_phone text, p_consent boolean, p_items jsonb, p_appointment uuid default null, p_staff uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; tid uuid; x jsonb; sv services; pr int; ap uuid := p_appointment;
begin
  if p_staff is not null and is_admin() then
    select id into sid from staff where id = p_staff and active;
    if sid is null then raise exception 'Berber bulunamadı'; end if;
  else
    sid := my_staff_id();
  end if;
  if sid is null then raise exception 'Çalışan hesabı bulunamadı'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Müşteri adı gerekli'; end if;
  if ap is not null and exists (select 1 from tickets where appointment_id = ap) then
    raise exception 'Bu randevunun adisyonu zaten açılmış'; end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'En az bir hizmet seçin'; end if;
  if ap is null and phone_key(p_phone) is not null then
    select a.id into ap from appointments a
      where a.staff_id = sid and a.day = salon_today() and a.status = 'approved'
        and phone_key(a.phone) = phone_key(p_phone)
        and not exists (select 1 from tickets t where t.appointment_id = a.id)
      order by abs(extract(epoch from (a.at - (now() at time zone 'Europe/Istanbul')::time)))
      limit 1;
  end if;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent)
    values (sid, ap, trim(p_name), trim(coalesce(p_phone, '')), coalesce(p_consent, false))
    returning id into tid;
  for x in select * from jsonb_array_elements(p_items) loop
    select * into sv from services where id = (x->>'service_id')::uuid;
    if not found then raise exception 'Hizmet bulunamadı'; end if;
    pr := coalesce((x->>'price')::int, sv.price);
    if sv.price_max is null then pr := sv.price;
    elsif pr < sv.price or pr > sv.price_max then raise exception '% fiyatı aralık dışında', sv.name; end if;
    insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, sv.name, pr, pr);
  end loop;
  return tid;
end $$;

-- ---------- Kapanmış adisyonu düzeltme (yalnızca yönetim) ----------
alter table public.tickets add column if not exists edited_at timestamptz;
alter table public.tickets add column if not exists edited_by uuid;

-- p_prices: [{"id":"<kalem id>","price":1000}, ...]; ödeme şekli ve berber değiştirilebilir.
-- Adisyonun kapandığı gün kapatıldıysa önce gün yeniden açılmalı.
create or replace function public.edit_ticket(p_id uuid, p_pay text, p_staff uuid, p_prices jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; x jsonb;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  select * into t from tickets where id = p_id for update;
  if not found or t.status <> 'closed' then raise exception 'Kapalı adisyon bulunamadı'; end if;
  if day_closed((t.closed_at at time zone 'Europe/Istanbul')::date) then
    raise exception 'Bu adisyonun günü kapatıldı; düzeltmek için önce o günü yeniden açın'; end if;
  if p_pay not in ('Kart','Nakit','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  if p_staff is not null and not exists (select 1 from staff where id = p_staff) then raise exception 'Berber bulunamadı'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) loop
    if (x->>'price') is null or (x->>'price')::int < 0 then raise exception 'Fiyat geçersiz'; end if;
    update ticket_items set price = (x->>'price')::int where id = (x->>'id')::uuid and ticket_id = p_id;
  end loop;
  update tickets set pay = p_pay, staff_id = coalesce(p_staff, staff_id), edited_at = now(), edited_by = auth.uid() where id = p_id;
end $$;

-- Kapanmış adisyonu sil (yanlış girilen kayıt). Günü kapatılmışsa önce yeniden açılmalı.
create or replace function public.delete_ticket(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  select * into t from tickets where id = p_id for update;
  if not found then raise exception 'Adisyon bulunamadı'; end if;
  if t.status = 'closed' and day_closed((t.closed_at at time zone 'Europe/Istanbul')::date) then
    raise exception 'Bu adisyonun günü kapatıldı; silmek için önce o günü yeniden açın'; end if;
  delete from ticket_items where ticket_id = p_id;
  delete from tickets where id = p_id;
end $$;

revoke execute on function public.edit_ticket(uuid, text, uuid, jsonb), public.delete_ticket(uuid) from public, anon;
grant execute on function public.edit_ticket(uuid, text, uuid, jsonb), public.delete_ticket(uuid) to authenticated;

-- AVANS: çalışana verilen avans. Çalışan sadece kendininkini görür, yönetici hepsini görür ve yazar.
-- Kasadan çıkan para olduğu için kasa nakit/net hesabından düşülür.
create table if not exists public.advances (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),
  day date not null default salon_today(),
  amount int not null check (amount > 0),
  pay text not null default 'Nakit' check (pay in ('Nakit','Kart')),
  note text not null default '' check (length(note) <= 200),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists advances_day on public.advances(day);
create index if not exists advances_staff on public.advances(staff_id, day);
alter table public.advances enable row level security;
drop policy if exists adv_read on public.advances;
create policy adv_read on public.advances for select to authenticated using (is_admin() or staff_id = my_staff_id());
drop policy if exists adv_ins on public.advances;
create policy adv_ins on public.advances for insert to authenticated with check (is_admin());
drop policy if exists adv_del on public.advances;
create policy adv_del on public.advances for delete to authenticated using (is_admin());
revoke all on public.advances from anon;
grant select, insert, delete on public.advances to authenticated;

create or replace function public.advances_lock() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' and day_closed(old.day) then raise exception 'Bu gün kapatıldı; avansı değiştirmek için önce günü yeniden açın'; end if;
  if tg_op <> 'DELETE' and day_closed(new.day) then raise exception 'Bu gün kapatıldı; avans eklemek için önce günü yeniden açın'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists advances_lock on public.advances;
create trigger advances_lock before insert or update or delete on public.advances for each row execute function public.advances_lock();

-- Dönem raporu (avans dahil): avans kasadan çıkar; net ve kasa nakitten düşülür
create or replace function public.period_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; rev jsonb; st jsonb; ex jsonb; cats jsonb; dp jsonb; av jsonb; open_n int; debt_open int;
  cash int; card int; adv_cash int;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Yetki yok'; end if;
  select jsonb_build_object(
      'total', coalesce(sum(i.price), 0), 'card', coalesce(sum(i.price) filter (where t.pay = 'Kart'), 0),
      'cash', coalesce(sum(i.price) filter (where t.pay = 'Nakit'), 0), 'debt', coalesce(sum(i.price) filter (where t.pay = 'Borç'), 0),
      'list_total', coalesce(sum(i.list_price), 0), 'tickets', count(distinct t.id))
    into rev
    from tickets t join ticket_items i on i.ticket_id = t.id
    where t.status = 'closed' and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to;
  select jsonb_build_object('cash', coalesce(sum(amount) filter (where pay = 'Nakit'), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0))
    into dp from debt_payments where (paid_at at time zone 'Europe/Istanbul')::date between p_from and p_to;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0))
    into av from advances where day between p_from and p_to;
  select coalesce(jsonb_agg(x order by x.total desc, x.name), '[]') into st from (
    select s.id, s.name, coalesce(sum(i.price), 0)::int total, count(distinct t.id)::int tickets,
           coalesce(sum(i.price) filter (where t.pay = 'Kart'), 0)::int card,
           (select coalesce(sum(a.amount), 0)::int from advances a where a.staff_id = s.id and a.day between p_from and p_to) adv
    from staff s
    left join tickets t on t.staff_id = s.id and t.status = 'closed'
      and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to
    left join ticket_items i on i.ticket_id = t.id
    group by s.id, s.name, s.active
    having s.active or count(t.id) > 0) x;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0))
    into ex from expenses where day between p_from and p_to;
  select coalesce(jsonb_agg(jsonb_build_object('category', category, 'total', tot) order by tot desc), '[]') into cats
    from (select category, sum(amount)::int tot from expenses where day between p_from and p_to group by category) c;
  select count(*) into open_n from tickets where status = 'open';
  select coalesce(sum(debt), 0)::int into debt_open from private.debt_balances();
  cash := (rev->>'cash')::int + (dp->>'cash')::int;
  card := (rev->>'card')::int + (dp->>'card')::int;
  adv_cash := (av->>'total')::int - (av->>'card')::int;
  r := jsonb_build_object('from', p_from, 'to', p_to,
    'total', (rev->>'total')::int, 'card', card, 'cash', cash,
    'debt', (rev->>'debt')::int, 'debt_in', (dp->>'cash')::int + (dp->>'card')::int, 'debt_open', debt_open,
    'list_total', (rev->>'list_total')::int, 'tickets', (rev->>'tickets')::int, 'staff', st,
    'exp_total', (ex->>'total')::int, 'exp_card', (ex->>'card')::int, 'exp_cash', (ex->>'total')::int - (ex->>'card')::int,
    'exp_by_cat', cats,
    'adv_total', (av->>'total')::int, 'adv_card', (av->>'card')::int, 'adv_cash', adv_cash,
    'net', (rev->>'total')::int - (ex->>'total')::int - (av->>'total')::int,
    'cash_net', cash - ((ex->>'total')::int - (ex->>'card')::int) - adv_cash,
    'open_tickets', open_n);
  return r;
end $$;

-- Müşteri bilgilerini düzelt (yalnızca yönetim): ad, telefon, mesaj izni tüm randevu ve adisyonlarda güncellenir.
-- Telefon değişirse not ve borç tahsilatları yeni numaraya taşınır. Yeni numara başka müşteride kayıtlıysa
-- p_merge = true olmadan reddedilir (iki müşteri birleşir).
create or replace function public.edit_customer(p_key text, p_name text, p_phone text, p_consent boolean, p_merge boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare nm text := trim(coalesce(p_name, '')); ph text := trim(coalesce(p_phone, '')); nk text := phone_key(p_phone);
  other text; n int; m int; old_note text; new_note text;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_key is null or length(p_key) < 10 then raise exception 'Geçersiz müşteri'; end if;
  if length(nm) not between 2 and 80 then raise exception 'Ad 2-80 karakter olmalı'; end if;
  if length(regexp_replace(ph, '\D', '', 'g')) not between 10 and 13 then raise exception 'Telefon numarası eksik veya hatalı'; end if;
  if nk <> p_key and not coalesce(p_merge, false) then
    select x.nm into other from (
      select customer_name nm, created_at ts from appointments where phone_key(phone) = nk
      union all select customer_name, opened_at from tickets where phone_key(phone) = nk) x order by x.ts desc limit 1;
    if other is not null then raise exception 'BIRLESTIR:%', other; end if;
  end if;
  update appointments set customer_name = nm, phone = ph, consent = coalesce(p_consent, consent) where phone_key(phone) = p_key;
  get diagnostics n = row_count;
  update tickets set customer_name = nm, phone = ph, consent = coalesce(p_consent, consent) where phone_key(phone) = p_key;
  get diagnostics m = row_count;
  if n + m = 0 then raise exception 'Müşteri bulunamadı'; end if;
  if nk <> p_key then
    -- birleşmede diğer müşterinin kayıtları da yeni ada geçer
    update appointments set customer_name = nm, consent = coalesce(p_consent, consent) where phone_key(phone) = nk;
    update tickets set customer_name = nm, consent = coalesce(p_consent, consent) where phone_key(phone) = nk;
    select note into old_note from customer_notes where key = p_key;
    select note into new_note from customer_notes where key = nk;
    if old_note is not null then
      delete from customer_notes where key = p_key;
      insert into customer_notes(key, note, updated_by)
        values (nk, left(concat_ws(' · ', new_note, old_note), 500), auth.uid())
      on conflict (key) do update set note = excluded.note, updated_at = now(), updated_by = auth.uid();
    end if;
    update debt_payments set key = nk where key = p_key;
  end if;
  return nk;
end $$;
revoke execute on function public.edit_customer(text, text, text, boolean, boolean) from public, anon;
grant execute on function public.edit_customer(text, text, text, boolean, boolean) to authenticated;

-- Avans: çalışan kendi adına, yalnızca bugünün tarihiyle avans yazabilir. Silme ve başkası adına yazma yalnızca yönetimde.
drop policy if exists adv_ins on public.advances;
create policy adv_ins on public.advances for insert to authenticated
  with check (is_admin() or (staff_id = my_staff_id() and day = salon_today() and created_by = auth.uid()));

-- Yedek indirme: yönetim müşteri notlarını toplu okuyabilir
drop policy if exists notes_admin_read on public.customer_notes;
create policy notes_admin_read on public.customer_notes for select to authenticated using (is_admin());
grant select on public.customer_notes to authenticated;

-- GÜVENLİK: fonksiyonların arama yolu sabit (Supabase güvenlik uyarısı)
alter function public.advances_lock() set search_path = public;
alter function public.appt_cancel_stamp() set search_path = public;
alter function public.appt_wa_reset() set search_path = public;
alter function public.closed_day_guard() set search_path = public;
alter function public.debt_payments_lock() set search_path = public;
alter function public.expenses_lock() set search_path = public;
alter function public.phone_key(text) set search_path = public;
alter function public.salon_now_min() set search_path = public;
alter function public.salon_today() set search_path = public;
alter function public.tickets_debt_phone() set search_path = public;
alter function public.tickets_lock() set search_path = public;

-- =====================================================================
-- BORÇ = TAHSİLAT ESASLI CİRO: borç yazılan adisyon ciroya ve kasaya girmez.
-- Tahsil edildiğinde, tahsilat günü ciroya ve kasaya girer; berber cirosu,
-- tahsilatın kapattığı borç adisyonunun berberine yazılır (en eski borç önce kapanır).
create or replace function private.debt_alloc()
returns table(pay_id uuid, paid_at timestamptz, pay text, ticket_id uuid, staff_id uuid, amount int)
language sql stable security definer set search_path = public as $$
  with t as (
    select x.id, x.staff_id, x.k, x.amt,
           sum(x.amt) over (partition by x.k order by x.closed_at, x.id) t_end
    from (select t.id, t.staff_id, phone_key(t.phone) k, t.closed_at,
                 (select coalesce(sum(i.price), 0) from ticket_items i where i.ticket_id = t.id)::int amt
            from tickets t where t.status = 'closed' and t.pay = 'Borç' and phone_key(t.phone) is not null) x
  ), p as (
    select d.id, d.key k, d.amount, d.pay, d.paid_at,
           sum(d.amount) over (partition by d.key order by d.paid_at, d.id) p_end
    from debt_payments d
  )
  select p.id, p.paid_at, p.pay, t.id, t.staff_id,
         (least(t.t_end, p.p_end) - greatest(t.t_end - t.amt, p.p_end - p.amount))::int
  from p join t on t.k = p.k
  where least(t.t_end, p.p_end) > greatest(t.t_end - t.amt, p.p_end - p.amount)
$$;
revoke all on function private.debt_alloc() from public, anon, authenticated;

-- Berber bazında ciro (Ciro sekmesi): borç hariç adisyonlar + o aralıkta tahsil edilen borçlar
drop function if exists public.revenue_report(timestamptz, timestamptz);
create or replace function public.revenue_report(p_from timestamptz, p_to timestamptz default now() + interval '1 day')
returns table(staff_id uuid, tickets int, total int, card int, list_total int, debt int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    with e as (
      select t.staff_id s, t.id tk, i.price p, case when t.pay = 'Kart' then i.price else 0 end c,
             case when t.pay = 'Borç' then 0 else i.list_price end l, case when t.pay = 'Borç' then i.price else 0 end d,
             t.pay = 'Borç' b
        from tickets t join ticket_items i on i.ticket_id = t.id
       where t.status = 'closed' and t.closed_at >= p_from and t.closed_at < p_to
      union all
      select a.staff_id, null, a.amount, case when a.pay = 'Kart' then a.amount else 0 end, a.amount, 0, false
        from private.debt_alloc() a where a.paid_at >= p_from and a.paid_at < p_to
    )
    select e.s, count(distinct e.tk)::int,
      coalesce(sum(e.p) filter (where not e.b), 0)::int,
      coalesce(sum(e.c), 0)::int, coalesce(sum(e.l), 0)::int, coalesce(sum(e.d), 0)::int
    from e group by e.s;
end $$;
revoke execute on function public.revenue_report(timestamptz, timestamptz) from public, anon;
grant execute on function public.revenue_report(timestamptz, timestamptz) to authenticated;

-- Dönem raporu: ciro = nakit + kart adisyonlar + borç tahsilatları; borç yazılan bilgi olarak ayrı
create or replace function public.period_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; rev jsonb; st jsonb; ex jsonb; cats jsonb; dp jsonb; av jsonb; open_n int; debt_open int;
  cash int; card int; adv_cash int; total int; debt_in int;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Yetki yok'; end if;
  select jsonb_build_object(
      'paid', coalesce(sum(i.price) filter (where t.pay <> 'Borç'), 0), 'card', coalesce(sum(i.price) filter (where t.pay = 'Kart'), 0),
      'cash', coalesce(sum(i.price) filter (where t.pay = 'Nakit'), 0), 'debt', coalesce(sum(i.price) filter (where t.pay = 'Borç'), 0),
      'list_total', coalesce(sum(i.list_price) filter (where t.pay <> 'Borç'), 0), 'tickets', count(distinct t.id))
    into rev
    from tickets t join ticket_items i on i.ticket_id = t.id
    where t.status = 'closed' and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to;
  select jsonb_build_object('cash', coalesce(sum(amount) filter (where pay = 'Nakit'), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0))
    into dp from debt_payments where (paid_at at time zone 'Europe/Istanbul')::date between p_from and p_to;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0))
    into av from advances where day between p_from and p_to;
  select coalesce(jsonb_agg(x order by x.total desc, x.name), '[]') into st from (
    select s.id, s.name,
           (coalesce(tk.total, 0) + coalesce(al.total, 0))::int total, coalesce(tk.n, 0)::int tickets,
           (coalesce(tk.card, 0) + coalesce(al.card, 0))::int card,
           (select coalesce(sum(a.amount), 0)::int from advances a where a.staff_id = s.id and a.day between p_from and p_to) adv
    from staff s
    left join (select t.staff_id, count(distinct t.id) n,
                      sum(i.price) filter (where t.pay <> 'Borç') total, sum(i.price) filter (where t.pay = 'Kart') card
                 from tickets t join ticket_items i on i.ticket_id = t.id
                where t.status = 'closed' and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to
                group by t.staff_id) tk on tk.staff_id = s.id
    left join (select a.staff_id, sum(a.amount) total, sum(a.amount) filter (where a.pay = 'Kart') card
                 from private.debt_alloc() a
                where (a.paid_at at time zone 'Europe/Istanbul')::date between p_from and p_to
                group by a.staff_id) al on al.staff_id = s.id
    where s.active or tk.n > 0 or al.total > 0) x;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0))
    into ex from expenses where day between p_from and p_to;
  select coalesce(jsonb_agg(jsonb_build_object('category', category, 'total', tot) order by tot desc), '[]') into cats
    from (select category, sum(amount)::int tot from expenses where day between p_from and p_to group by category) c;
  select count(*) into open_n from tickets where status = 'open';
  select coalesce(sum(debt), 0)::int into debt_open from private.debt_balances();
  debt_in := (dp->>'cash')::int + (dp->>'card')::int;
  cash := (rev->>'cash')::int + (dp->>'cash')::int;
  card := (rev->>'card')::int + (dp->>'card')::int;
  total := (rev->>'paid')::int + debt_in;
  adv_cash := (av->>'total')::int - (av->>'card')::int;
  r := jsonb_build_object('from', p_from, 'to', p_to,
    'total', total, 'card', card, 'cash', cash,
    'debt', (rev->>'debt')::int, 'debt_in', debt_in, 'debt_open', debt_open,
    'list_total', (rev->>'list_total')::int + debt_in, 'tickets', (rev->>'tickets')::int, 'staff', st,
    'exp_total', (ex->>'total')::int, 'exp_card', (ex->>'card')::int, 'exp_cash', (ex->>'total')::int - (ex->>'card')::int,
    'exp_by_cat', cats,
    'adv_total', (av->>'total')::int, 'adv_card', (av->>'card')::int, 'adv_cash', adv_cash,
    'net', total - (ex->>'total')::int - (av->>'total')::int,
    'cash_net', cash - ((ex->>'total')::int - (ex->>'card')::int) - adv_cash,
    'open_tickets', open_n);
  return r;
end $$;

-- Çalışan paneli: kendi borç tahsilatlarım (cirom bunlarla birlikte hesaplanır)
create or replace function public.my_collections(p_from timestamptz)
returns table(paid_at timestamptz, amount int)
language plpgsql stable security definer set search_path = public as $$
begin
  if my_staff_id() is null then raise exception 'Yetki yok'; end if;
  return query select a.paid_at, a.amount from private.debt_alloc() a where a.staff_id = my_staff_id() and a.paid_at >= p_from;
end $$;
revoke execute on function public.my_collections(timestamptz) from public, anon;
grant execute on function public.my_collections(timestamptz) to authenticated;

-- =====================================================================
-- HAVALE / EFT: hesaba gelen ödeme. Kasaya (nakit) girmez; raporlarda ayrı toplanır.
alter table public.tickets drop constraint if exists tickets_pay_check;
alter table public.tickets add constraint tickets_pay_check check (pay in ('Kart','Nakit','Havale','Borç'));
alter table public.expenses drop constraint if exists expenses_pay_check;
alter table public.expenses add constraint expenses_pay_check check (pay in ('Nakit','Kart','Havale'));
alter table public.debt_payments drop constraint if exists debt_payments_pay_check;
alter table public.debt_payments add constraint debt_payments_pay_check check (pay in ('Nakit','Kart','Havale'));
alter table public.advances drop constraint if exists advances_pay_check;
alter table public.advances add constraint advances_pay_check check (pay in ('Nakit','Kart','Havale'));

create or replace function public.close_ticket(p_id uuid, p_pay text, p_prices jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare x jsonb;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Kart','Nakit','Havale','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  perform 1 from tickets where id = p_id and status = 'open' for update;
  if not found then raise exception 'Açık adisyon bulunamadı'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) loop
    update ticket_items set price = greatest(0, (x->>'price')::int)
      where id = (x->>'id')::uuid and ticket_id = p_id;
  end loop;
  update tickets set status = 'closed', pay = p_pay, closed_at = now(), closed_by = auth.uid() where id = p_id;
end $$;

create or replace function public.checkout_appointment(p_id uuid, p_pay text, p_price int) returns uuid
language plpgsql security definer set search_path = public as $$
declare a appointments; lp int; tid uuid;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Kart','Nakit','Havale','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  if p_price is null or p_price < 0 then raise exception 'Fiyat geçersiz'; end if;
  select * into a from appointments where id = p_id for update;
  if not found or a.status <> 'approved' then raise exception 'Onaylı randevu bulunamadı'; end if;
  if a.staff_id is null then raise exception 'Randevunun berberi yok'; end if;
  if exists (select 1 from tickets where appointment_id = p_id) then raise exception 'Bu randevunun adisyonu zaten var'; end if;
  select price into lp from services where id = a.service_id;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent, status, pay, closed_at, closed_by)
    values (a.staff_id, a.id, a.customer_name, a.phone, a.consent, 'closed', p_pay, now(), auth.uid())
    returning id into tid;
  insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, a.service_name, coalesce(lp, p_price), p_price);
  return tid;
end $$;

create or replace function public.edit_ticket(p_id uuid, p_pay text, p_staff uuid, p_prices jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; x jsonb;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  select * into t from tickets where id = p_id for update;
  if not found or t.status <> 'closed' then raise exception 'Kapalı adisyon bulunamadı'; end if;
  if day_closed((t.closed_at at time zone 'Europe/Istanbul')::date) then
    raise exception 'Bu adisyonun günü kapatıldı; düzeltmek için önce o günü yeniden açın'; end if;
  if p_pay not in ('Kart','Nakit','Havale','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  if p_staff is not null and not exists (select 1 from staff where id = p_staff) then raise exception 'Berber bulunamadı'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) loop
    if (x->>'price') is null or (x->>'price')::int < 0 then raise exception 'Fiyat geçersiz'; end if;
    update ticket_items set price = (x->>'price')::int where id = (x->>'id')::uuid and ticket_id = p_id;
  end loop;
  update tickets set pay = p_pay, staff_id = coalesce(p_staff, staff_id), edited_at = now(), edited_by = auth.uid() where id = p_id;
end $$;

create or replace function public.pay_debt(p_key text, p_amount int, p_pay text) returns int
language plpgsql security definer set search_path = public as $$
declare bal int;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Nakit','Kart','Havale') then raise exception 'Ödeme şekli geçersiz'; end if;
  select debt into bal from private.debt_balances() where key = p_key;
  if bal is null then raise exception 'Bu müşterinin borcu yok'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Tutar girin'; end if;
  if p_amount > bal then raise exception 'Tutar borçtan fazla (borç %)', bal; end if;
  insert into debt_payments(key, amount, pay) values (p_key, p_amount, p_pay);
  return bal - p_amount;
end $$;

-- Ciro olayları (tahsilat esaslı): borç dışı kapalı adisyonlar kapanış gününe, borç tahsilatları tahsil gününe yazılır.
-- kind: 'adisyon' | 'tahsilat' | 'borc' (borç yazılan; ciroya girmez, bilgi için)
create or replace function private.revenue_events(p_from date, p_to date)
returns table(day date, staff_id uuid, ticket_id uuid, amount int, list_amount int, pay text, kind text)
language sql stable security definer set search_path = public as $$
  select (t.closed_at at time zone 'Europe/Istanbul')::date, t.staff_id, t.id,
         coalesce(sum(i.price), 0)::int, coalesce(sum(i.list_price), 0)::int, t.pay,
         case when t.pay = 'Borç' then 'borc' else 'adisyon' end
    from tickets t join ticket_items i on i.ticket_id = t.id
   where t.status = 'closed' and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to
   group by t.id
  union all
  select (a.paid_at at time zone 'Europe/Istanbul')::date, a.staff_id, a.ticket_id, a.amount, a.amount, a.pay, 'tahsilat'
    from private.debt_alloc() a
   where (a.paid_at at time zone 'Europe/Istanbul')::date between p_from and p_to
$$;
revoke all on function private.revenue_events(date, date) from public, anon, authenticated;

-- Ciro sekmesi berber raporu (havale ayrı)
drop function if exists public.revenue_report(timestamptz, timestamptz);
create or replace function public.revenue_report(p_from timestamptz, p_to timestamptz default now() + interval '1 day')
returns table(staff_id uuid, tickets int, total int, card int, havale int, list_total int, debt int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    with e as (
      select t.staff_id s, t.id tk, i.price p, t.pay py, case when t.pay = 'Borç' then 0 else i.list_price end l, t.pay = 'Borç' b
        from tickets t join ticket_items i on i.ticket_id = t.id
       where t.status = 'closed' and t.closed_at >= p_from and t.closed_at < p_to
      union all
      select a.staff_id, null, a.amount, a.pay, a.amount, false
        from private.debt_alloc() a where a.paid_at >= p_from and a.paid_at < p_to
    )
    select e.s, count(distinct e.tk)::int,
      coalesce(sum(e.p) filter (where not e.b), 0)::int,
      coalesce(sum(e.p) filter (where e.py = 'Kart'), 0)::int,
      coalesce(sum(e.p) filter (where e.py = 'Havale'), 0)::int,
      coalesce(sum(e.l), 0)::int, coalesce(sum(e.p) filter (where e.b), 0)::int
    from e group by e.s;
end $$;
revoke execute on function public.revenue_report(timestamptz, timestamptz) from public, anon;
grant execute on function public.revenue_report(timestamptz, timestamptz) to authenticated;

-- Dönem raporu: nakit / kart / havale ayrı; kasa yalnızca nakit
create or replace function public.period_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; ev jsonb; st jsonb; ex jsonb; cats jsonb; av jsonb; open_n int; debt_open int; n_tk int;
  cash int; card int; hav int; total int; debt_in int; exp_cash int; adv_cash int;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Yetki yok'; end if;
  select jsonb_build_object(
      'cash', coalesce(sum(amount) filter (where kind <> 'borc' and pay = 'Nakit'), 0),
      'card', coalesce(sum(amount) filter (where kind <> 'borc' and pay = 'Kart'), 0),
      'havale', coalesce(sum(amount) filter (where kind <> 'borc' and pay = 'Havale'), 0),
      'debt', coalesce(sum(amount) filter (where kind = 'borc'), 0),
      'debt_in', coalesce(sum(amount) filter (where kind = 'tahsilat'), 0),
      'list_total', coalesce(sum(list_amount) filter (where kind <> 'borc'), 0))
    into ev from private.revenue_events(p_from, p_to);
  debt_in := (ev->>'debt_in')::int;
  select count(*) into n_tk from tickets where status = 'closed' and (closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to;
  select coalesce(jsonb_agg(x order by x.total desc, x.name), '[]') into st from (
    select s.id, s.name,
           coalesce(e.total, 0)::int total, coalesce(e.n, 0)::int tickets, coalesce(e.card, 0)::int card, coalesce(e.hav, 0)::int havale,
           (select coalesce(sum(a.amount), 0)::int from advances a where a.staff_id = s.id and a.day between p_from and p_to) adv
    from staff s
    left join (select v.staff_id, count(distinct v.ticket_id) filter (where v.kind <> 'tahsilat') n,
                      sum(v.amount) filter (where v.kind <> 'borc') total,
                      sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Kart') card,
                      sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Havale') hav
                 from private.revenue_events(p_from, p_to) v group by v.staff_id) e on e.staff_id = s.id
    where s.active or e.n > 0 or e.total > 0) x;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0),
                            'havale', coalesce(sum(amount) filter (where pay = 'Havale'), 0), 'cash', coalesce(sum(amount) filter (where pay = 'Nakit'), 0))
    into ex from expenses where day between p_from and p_to;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0),
                            'havale', coalesce(sum(amount) filter (where pay = 'Havale'), 0), 'cash', coalesce(sum(amount) filter (where pay = 'Nakit'), 0))
    into av from advances where day between p_from and p_to;
  select coalesce(jsonb_agg(jsonb_build_object('category', category, 'total', tot) order by tot desc), '[]') into cats
    from (select category, sum(amount)::int tot from expenses where day between p_from and p_to group by category) c;
  select count(*) into open_n from tickets where status = 'open';
  select coalesce(sum(debt), 0)::int into debt_open from private.debt_balances();
  cash := (ev->>'cash')::int; card := (ev->>'card')::int; hav := (ev->>'havale')::int;
  total := cash + card + hav;
  exp_cash := (ex->>'cash')::int; adv_cash := (av->>'cash')::int;
  r := jsonb_build_object('from', p_from, 'to', p_to,
    'total', total, 'card', card, 'cash', cash, 'havale', hav,
    'debt', (ev->>'debt')::int, 'debt_in', debt_in, 'debt_open', debt_open,
    'list_total', (ev->>'list_total')::int, 'tickets', n_tk, 'staff', st,
    'exp_total', (ex->>'total')::int, 'exp_card', (ex->>'card')::int, 'exp_havale', (ex->>'havale')::int, 'exp_cash', exp_cash,
    'exp_by_cat', cats,
    'adv_total', (av->>'total')::int, 'adv_card', (av->>'card')::int, 'adv_havale', (av->>'havale')::int, 'adv_cash', adv_cash,
    'net', total - (ex->>'total')::int - (av->>'total')::int,
    'cash_net', cash - exp_cash - adv_cash,
    'open_tickets', open_n);
  return r;
end $$;

-- Günlük döküm: her gün × her berber (tahsilat esaslı)
create or replace function public.daily_report(p_from date, p_to date)
returns table(day date, staff_id uuid, total int, cash int, card int, havale int, tickets int, debt int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_to - p_from > 400 then raise exception 'Aralık çok uzun'; end if;
  return query
    select v.day, v.staff_id,
      coalesce(sum(v.amount) filter (where v.kind <> 'borc'), 0)::int,
      coalesce(sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Nakit'), 0)::int,
      coalesce(sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Kart'), 0)::int,
      coalesce(sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Havale'), 0)::int,
      count(distinct v.ticket_id) filter (where v.kind <> 'tahsilat')::int,
      coalesce(sum(v.amount) filter (where v.kind = 'borc'), 0)::int
    from private.revenue_events(p_from, p_to) v
    group by v.day, v.staff_id;
end $$;
revoke execute on function public.daily_report(date, date) from public, anon;
grant execute on function public.daily_report(date, date) to authenticated;

-- HAFTALIK ÇALIŞAN ÖDEMESİ
-- Ücret ayarı (yalnızca yönetim görür): sabit haftalık ücret ve/veya ciro payı (%). İkisi de boşsa tutar elle girilir.
create table if not exists public.staff_pay_settings (
  staff_id uuid primary key references public.staff(id),
  weekly_wage int check (weekly_wage is null or weekly_wage >= 0),
  share_pct numeric(5,2) check (share_pct is null or (share_pct >= 0 and share_pct <= 100)),
  updated_at timestamptz not null default now()
);
alter table public.staff_pay_settings enable row level security;
drop policy if exists sps_admin on public.staff_pay_settings;
create policy sps_admin on public.staff_pay_settings for all to authenticated using (is_admin()) with check (is_admin());
revoke all on public.staff_pay_settings from anon;
grant select, insert, update, delete on public.staff_pay_settings to authenticated;

-- Yapılan haftalık ödemeler: her ödeme "Maaş ve prim" gideri olarak da yazılır (expense_id)
create table if not exists public.staff_payments (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),
  week date not null check (extract(isodow from week) = 1),
  amount int not null check (amount > 0),
  pay text not null default 'Nakit' check (pay in ('Nakit','Kart','Havale')),
  note text not null default '' check (length(note) <= 200),
  expense_id uuid references public.expenses(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (staff_id, week)
);
alter table public.staff_payments enable row level security;
drop policy if exists spay_read on public.staff_payments;
create policy spay_read on public.staff_payments for select to authenticated using (is_admin() or staff_id = my_staff_id());
revoke all on public.staff_payments from anon;
grant select on public.staff_payments to authenticated;

-- Haftanın hesabı: ciro, avans, hakediş (ayara göre), ödenecek, yapılan ödeme
create or replace function public.week_pay(p_monday date)
returns table(staff_id uuid, name text, ciro int, adv int, weekly_wage int, share_pct numeric, earned int, payable int,
              paid_id uuid, paid_amount int, paid_pay text, paid_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('week', p_monday)::date;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    with c as (select v.staff_id s, sum(v.amount) filter (where v.kind <> 'borc') tot from private.revenue_events(m, m + 6) v group by v.staff_id),
         a as (select x.staff_id s, sum(x.amount) tot from advances x where x.day between m and m + 6 group by x.staff_id)
    select st.id, st.name, coalesce(c.tot, 0)::int, coalesce(a.tot, 0)::int, ps.weekly_wage, ps.share_pct,
      case when ps.weekly_wage is null and ps.share_pct is null then null
           else (coalesce(ps.weekly_wage, 0) + round(coalesce(c.tot, 0) * coalesce(ps.share_pct, 0) / 100))::int end,
      case when ps.weekly_wage is null and ps.share_pct is null then null
           else (coalesce(ps.weekly_wage, 0) + round(coalesce(c.tot, 0) * coalesce(ps.share_pct, 0) / 100) - coalesce(a.tot, 0))::int end,
      p.id, p.amount, p.pay, p.created_at
    from staff st
    left join c on c.s = st.id left join a on a.s = st.id
    left join staff_pay_settings ps on ps.staff_id = st.id
    left join staff_payments p on p.staff_id = st.id and p.week = m
    where st.active or c.tot > 0 or a.tot > 0 or p.id is not null
    order by st.sort, st.name;
end $$;

-- Ödemeyi yap: gider olarak yazılır (bugünün tarihiyle), hafta "ödendi" olur. Aynı hafta iki kez ödenemez.
create or replace function public.pay_staff(p_staff uuid, p_monday date, p_amount int, p_pay text, p_note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('week', p_monday)::date; nm text; ex uuid; pid uuid;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Nakit','Kart','Havale') then raise exception 'Ödeme şekli geçersiz'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Tutar girin'; end if;
  select s.name into nm from staff s where s.id = p_staff;
  if nm is null then raise exception 'Çalışan bulunamadı'; end if;
  if exists (select 1 from staff_payments where staff_id = p_staff and week = m) then raise exception 'Bu hafta için ödeme zaten yapılmış'; end if;
  insert into expenses(amount, category, note, pay, day)
    values (p_amount, 'Maaş ve prim', left(nm || ' · ' || to_char(m, 'DD.MM') || '–' || to_char(m + 6, 'DD.MM') || ' haftası' ||
            case when coalesce(trim(p_note), '') <> '' then ' · ' || trim(p_note) else '' end, 200), p_pay, salon_today())
    returning id into ex;
  insert into staff_payments(staff_id, week, amount, pay, note, expense_id) values (p_staff, m, p_amount, p_pay, left(coalesce(trim(p_note), ''), 200), ex)
    returning id into pid;
  return pid;
end $$;

-- Ödemeyi geri al: gider kaydı da silinir (gider günü kapalıysa reddedilir)
create or replace function public.unpay_staff(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ex uuid;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  select expense_id into ex from staff_payments where id = p_id;
  if not found then raise exception 'Ödeme bulunamadı'; end if;
  delete from staff_payments where id = p_id;
  if ex is not null then delete from expenses where id = ex; end if;
end $$;
revoke execute on function public.week_pay(date), public.pay_staff(uuid, date, int, text, text), public.unpay_staff(uuid) from public, anon;
grant execute on function public.week_pay(date), public.pay_staff(uuid, date, int, text, text), public.unpay_staff(uuid) to authenticated;

-- ============================================================
-- SAAT KAPATMA (çalışanın özel işi) + RANDEVU HATIRLATMA İŞARETİ
-- ============================================================
create table if not exists public.time_blocks (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),
  day date not null,
  at time not null,
  duration int not null check (duration between 15 and 900),
  note text not null default '' check (length(note) <= 120),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists time_blocks_day on public.time_blocks(day, staff_id);
alter table public.time_blocks enable row level security;
drop policy if exists tb_read on public.time_blocks;
create policy tb_read on public.time_blocks for select to authenticated using (is_admin() or staff_id = my_staff_id());
drop policy if exists tb_ins on public.time_blocks;
create policy tb_ins on public.time_blocks for insert to authenticated
  with check (is_admin() or (staff_id = my_staff_id() and created_by = auth.uid() and day >= salon_today()));
drop policy if exists tb_del on public.time_blocks;
create policy tb_del on public.time_blocks for delete to authenticated using (is_admin() or (staff_id = my_staff_id() and day >= salon_today()));
revoke all on public.time_blocks from anon;
grant select, insert, delete on public.time_blocks to authenticated;

-- Onaylı randevunun üstüne saat kapatılamaz (önce randevu taşınmalı)
create or replace function public.time_blocks_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare m int := extract(epoch from new.at)::int / 60; c text;
begin
  select customer_name || ' ' || to_char(x.at, 'HH24:MI') into c from appointments x
   where x.staff_id = new.staff_id and x.day = new.day and x.status = 'approved'
     and m < extract(epoch from x.at)::int / 60 + x.duration and extract(epoch from x.at)::int / 60 < m + new.duration
   order by x.at limit 1;
  if c is not null then raise exception 'Bu saatlerde onaylı randevu var (%). Önce randevuyu taşıyın.', c; end if;
  return new;
end $$;
drop trigger if exists time_blocks_check on public.time_blocks;
create trigger time_blocks_check before insert on public.time_blocks for each row execute function public.time_blocks_check();

-- Web sitesi: kapatılan saatler de dolu görünür
create or replace function public.busy_slots(d1 date, d2 date)
returns table(day date, staff_id uuid, at time, duration int)
language sql stable security definer set search_path = public as $$
  select day, staff_id, at, duration from appointments
  where day between d1 and least(d2, d1 + 40) and status = 'approved'
  union all
  select day, staff_id, at, duration from time_blocks
  where day between d1 and least(d2, d1 + 40);
$$;

-- Randevu talebi kontrolü: kapatılan saatlere talep alınmaz
create or replace function public.slot_ok(sid uuid, d date, t time, dur int, ignore_id uuid default null)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare h jsonb; wd int; st staff; a int; b int; m int;
begin
  wd := (extract(isodow from d)::int) - 1;
  select hours -> wd into h from settings where id = 1;
  if h is null or not coalesce((h->>'open')::boolean, false) then return false; end if;
  select * into st from staff where id = sid and active;
  if not found or st.off_day = wd then return false; end if;
  a := greatest(extract(epoch from (h->>'s')::time)::int / 60, extract(epoch from st.start_time)::int / 60);
  b := least(extract(epoch from (h->>'e')::time)::int / 60, extract(epoch from st.end_time)::int / 60);
  m := extract(epoch from t)::int / 60;
  if m < a or m + dur > b then return false; end if;
  if exists (select 1 from time_blocks k where k.staff_id = sid and k.day = d
      and m < extract(epoch from k.at)::int / 60 + k.duration and extract(epoch from k.at)::int / 60 < m + dur) then return false; end if;
  return not exists (
    select 1 from appointments x
    where x.staff_id = sid and x.day = d and x.status = 'approved'
      and (ignore_id is null or x.id <> ignore_id)
      and m < extract(epoch from x.at)::int / 60 + x.duration
      and extract(epoch from x.at)::int / 60 < m + dur);
end $$;

-- Yarınki randevu hatırlatması gönderildi mi: gönderildiği andaki "gün saat" saklanır (randevu taşınırsa yeniden gönderilir)
alter table public.appointments add column if not exists wa_remind text;

-- ============================================================
-- GİDER KATEGORİLERİ: yönetim ekler / siler (geçmiş giderler etkilenmez)
-- ============================================================
create table if not exists public.expense_categories (
  name text primary key check (length(trim(name)) between 1 and 40),
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.expense_categories enable row level security;
drop policy if exists expcat_admin on public.expense_categories;
create policy expcat_admin on public.expense_categories for all to authenticated using (is_admin()) with check (is_admin());
revoke all on public.expense_categories from anon;
grant select, insert, update, delete on public.expense_categories to authenticated;
insert into public.expense_categories(name, sort)
  select x, i from unnest(array['Malzeme','Kira','Fatura','Maaş ve prim','Mutfak','Diğer']) with ordinality t(x, i)
  on conflict do nothing;
insert into public.expense_categories(name, sort)
  select distinct category, 100 from public.expenses where length(trim(category)) between 1 and 40
  on conflict do nothing;

-- ============================================================
-- ÜRÜN SATIŞI: adisyona ürün eklenir; berberin (hizmet) cirosundan ayrı tutulur,
-- salon toplamında görünür. Stok adisyon kapanınca düşer.
-- ============================================================
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  price int not null default 0 check (price >= 0),
  cost int check (cost is null or cost >= 0),
  stock int not null default 0,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.products enable row level security;
drop policy if exists prod_read on public.products;
create policy prod_read on public.products for select to authenticated using (is_admin() or my_staff_id() is not null);
drop policy if exists prod_admin on public.products;
create policy prod_admin on public.products for all to authenticated using (is_admin()) with check (is_admin());
revoke all on public.products from anon;
grant select, insert, update, delete on public.products to authenticated;
-- Alış fiyatı yalnızca yönetim: personel sütunu okuyamaz
revoke select on public.products from authenticated;
grant select (id, name, price, stock, active, sort, created_at) on public.products to authenticated;

alter table public.ticket_items add column if not exists product_id uuid references public.products(id);
create index if not exists ticket_items_product on public.ticket_items(product_id) where product_id is not null;

-- Yönetim alış fiyatını da okuyabilsin (sütun izni personelden ayrı)
create or replace function public.product_list() returns setof public.products
language sql stable security definer set search_path = public as $$
  select * from products where is_admin() order by sort, name;
$$;
revoke execute on function public.product_list() from public, anon;
grant execute on function public.product_list() to authenticated;

-- Adisyon aç: hizmet ve/veya ürün. Yalnızca ürün varsa müşteri adı boş olabilir ("Ürün satışı").
create or replace function public.open_ticket(p_name text, p_phone text, p_consent boolean, p_items jsonb, p_appointment uuid default null, p_staff uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; tid uuid; x jsonb; sv services; pd products; pr int; ap uuid := p_appointment; nm text := trim(coalesce(p_name, ''));
begin
  if p_staff is not null and is_admin() then
    select id into sid from staff where id = p_staff and active;
    if sid is null then raise exception 'Berber bulunamadı'; end if;
  else
    sid := my_staff_id();
  end if;
  if sid is null then raise exception 'Çalışan hesabı bulunamadı'; end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'En az bir hizmet veya ürün seçin'; end if;
  if nm = '' then
    if exists (select 1 from jsonb_array_elements(p_items) e where e->>'product_id' is null) then raise exception 'Müşteri adı gerekli'; end if;
    nm := 'Ürün satışı';
  end if;
  if ap is not null and exists (select 1 from tickets where appointment_id = ap) then
    raise exception 'Bu randevunun adisyonu zaten açılmış'; end if;
  if ap is null and phone_key(p_phone) is not null then
    select a.id into ap from appointments a
      where a.staff_id = sid and a.day = salon_today() and a.status = 'approved'
        and phone_key(a.phone) = phone_key(p_phone)
        and not exists (select 1 from tickets t where t.appointment_id = a.id)
      order by abs(extract(epoch from (a.at - (now() at time zone 'Europe/Istanbul')::time)))
      limit 1;
  end if;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent)
    values (sid, ap, nm, trim(coalesce(p_phone, '')), coalesce(p_consent, false))
    returning id into tid;
  for x in select * from jsonb_array_elements(p_items) loop
    if x->>'product_id' is not null then
      select * into pd from products where id = (x->>'product_id')::uuid and active;
      if not found then raise exception 'Ürün bulunamadı'; end if;
      pr := case when is_admin() then greatest(0, coalesce((x->>'price')::int, pd.price)) else pd.price end;
      insert into ticket_items(ticket_id, service_name, list_price, price, product_id) values (tid, pd.name, pd.price, pr, pd.id);
    else
      select * into sv from services where id = (x->>'service_id')::uuid;
      if not found then raise exception 'Hizmet bulunamadı'; end if;
      pr := coalesce((x->>'price')::int, sv.price);
      if sv.price_max is null then pr := sv.price;
      elsif pr < sv.price or pr > sv.price_max then raise exception '% fiyatı aralık dışında', sv.name; end if;
      insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, sv.name, pr, pr);
    end if;
  end loop;
  return tid;
end $$;

-- Açık adisyona ürün ekle / çıkar (yönetim veya adisyonun berberi)
create or replace function public.add_ticket_product(p_ticket uuid, p_product uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare t tickets; pd products; iid uuid;
begin
  select * into t from tickets where id = p_ticket for update;
  if not found or t.status <> 'open' then raise exception 'Açık adisyon bulunamadı'; end if;
  if not (is_admin() or t.staff_id = my_staff_id()) then raise exception 'Yetki yok'; end if;
  select * into pd from products where id = p_product and active;
  if not found then raise exception 'Ürün bulunamadı'; end if;
  insert into ticket_items(ticket_id, service_name, list_price, price, product_id) values (t.id, pd.name, pd.price, pd.price, pd.id) returning id into iid;
  return iid;
end $$;
create or replace function public.remove_ticket_product(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; tid uuid;
begin
  select ticket_id into tid from ticket_items where id = p_item and product_id is not null;
  if tid is null then raise exception 'Ürün kalemi bulunamadı'; end if;
  select * into t from tickets where id = tid for update;
  if t.status <> 'open' then raise exception 'Kapanmış adisyondan ürün çıkarılamaz'; end if;
  if not (is_admin() or t.staff_id = my_staff_id()) then raise exception 'Yetki yok'; end if;
  if (select count(*) from ticket_items where ticket_id = tid) <= 1 then raise exception 'Adisyonda başka kalem yok; adisyonu silin'; end if;
  delete from ticket_items where id = p_item;
end $$;
revoke execute on function public.add_ticket_product(uuid, uuid), public.remove_ticket_product(uuid) from public, anon;
grant execute on function public.add_ticket_product(uuid, uuid), public.remove_ticket_product(uuid) to authenticated;

-- Stok: adisyon kapanınca düşer; kapalı adisyon silinirse geri eklenir
create or replace function private.ticket_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'closed' and old.status is distinct from 'closed' then
    update products p set stock = p.stock - c.n
      from (select product_id, count(*)::int n from ticket_items where ticket_id = new.id and product_id is not null group by 1) c
     where p.id = c.product_id;
  end if;
  return new;
end $$;
drop trigger if exists ticket_stock on public.tickets;
create trigger ticket_stock after update of status on public.tickets for each row execute function private.ticket_stock();

create or replace function public.delete_ticket(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  select * into t from tickets where id = p_id for update;
  if not found then raise exception 'Adisyon bulunamadı'; end if;
  if t.status = 'closed' and day_closed((t.closed_at at time zone 'Europe/Istanbul')::date) then
    raise exception 'Bu adisyonun günü kapatıldı; silmek için önce o günü yeniden açın'; end if;
  if t.status = 'closed' then
    update products p set stock = p.stock + c.n
      from (select product_id, count(*)::int n from ticket_items where ticket_id = p_id and product_id is not null group by 1) c
     where p.id = c.product_id;
  end if;
  delete from ticket_items where ticket_id = p_id;
  delete from tickets where id = p_id;
end $$;

-- Ciro olayları: urun = olayın ürün kısmı (tahsilatta adisyondaki ürün oranıyla)
drop function if exists private.revenue_events(date, date);
create function private.revenue_events(p_from date, p_to date)
returns table(day date, staff_id uuid, ticket_id uuid, amount int, list_amount int, pay text, kind text, urun int)
language sql stable security definer set search_path = public as $$
  select (t.closed_at at time zone 'Europe/Istanbul')::date, t.staff_id, t.id,
         coalesce(sum(i.price), 0)::int, coalesce(sum(i.list_price), 0)::int, t.pay,
         case when t.pay = 'Borç' then 'borc' else 'adisyon' end,
         coalesce(sum(i.price) filter (where i.product_id is not null), 0)::int
    from tickets t join ticket_items i on i.ticket_id = t.id
   where t.status = 'closed' and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to
   group by t.id
  union all
  select (a.paid_at at time zone 'Europe/Istanbul')::date, a.staff_id, a.ticket_id, a.amount, a.amount, a.pay, 'tahsilat',
         coalesce(round(a.amount::numeric * s.u / nullif(s.tot, 0)), 0)::int
    from private.debt_alloc() a
    left join (select i.ticket_id, sum(i.price) tot, coalesce(sum(i.price) filter (where i.product_id is not null), 0) u
                 from ticket_items i group by i.ticket_id) s on s.ticket_id = a.ticket_id
   where (a.paid_at at time zone 'Europe/Istanbul')::date between p_from and p_to
$$;
revoke all on function private.revenue_events(date, date) from public, anon, authenticated;

-- Ciro sekmesi: total = salon (hizmet + ürün), urun = ürün kısmı; berber cirosu = total - urun
drop function if exists public.revenue_report(timestamptz, timestamptz);
create or replace function public.revenue_report(p_from timestamptz, p_to timestamptz default now() + interval '1 day')
returns table(staff_id uuid, tickets int, total int, card int, havale int, list_total int, debt int, urun int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    with s as (select i.ticket_id, sum(i.price) tot, coalesce(sum(i.price) filter (where i.product_id is not null), 0) u from ticket_items i group by i.ticket_id),
    e as (
      select t.staff_id s, t.id tk, i.price p, t.pay py, case when t.pay = 'Borç' then 0 else i.list_price end l, t.pay = 'Borç' b,
             case when i.product_id is not null and t.pay <> 'Borç' then i.price else 0 end u
        from tickets t join ticket_items i on i.ticket_id = t.id
       where t.status = 'closed' and t.closed_at >= p_from and t.closed_at < p_to
      union all
      select a.staff_id, null, a.amount, a.pay, a.amount, false, coalesce(round(a.amount::numeric * s.u / nullif(s.tot, 0)), 0)::int
        from private.debt_alloc() a left join s on s.ticket_id = a.ticket_id where a.paid_at >= p_from and a.paid_at < p_to
    )
    select e.s, count(distinct e.tk)::int,
      coalesce(sum(e.p) filter (where not e.b), 0)::int,
      coalesce(sum(e.p) filter (where e.py = 'Kart'), 0)::int,
      coalesce(sum(e.p) filter (where e.py = 'Havale'), 0)::int,
      coalesce(sum(e.l), 0)::int, coalesce(sum(e.p) filter (where e.b), 0)::int,
      coalesce(sum(e.u), 0)::int
    from e group by e.s;
end $$;
revoke execute on function public.revenue_report(timestamptz, timestamptz) from public, anon;
grant execute on function public.revenue_report(timestamptz, timestamptz) to authenticated;

-- Dönem raporu: total = salon (hizmet + ürün); urun ayrı; staff[].total = berberin hizmet cirosu, staff[].urun = sattığı ürün
create or replace function public.period_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; ev jsonb; st jsonb; ex jsonb; cats jsonb; av jsonb; open_n int; debt_open int; n_tk int;
  cash int; card int; hav int; total int; debt_in int; exp_cash int; adv_cash int;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Yetki yok'; end if;
  select jsonb_build_object(
      'cash', coalesce(sum(amount) filter (where kind <> 'borc' and pay = 'Nakit'), 0),
      'card', coalesce(sum(amount) filter (where kind <> 'borc' and pay = 'Kart'), 0),
      'havale', coalesce(sum(amount) filter (where kind <> 'borc' and pay = 'Havale'), 0),
      'urun', coalesce(sum(urun) filter (where kind <> 'borc'), 0),
      'debt', coalesce(sum(amount) filter (where kind = 'borc'), 0),
      'debt_in', coalesce(sum(amount) filter (where kind = 'tahsilat'), 0),
      'list_total', coalesce(sum(list_amount) filter (where kind <> 'borc'), 0))
    into ev from private.revenue_events(p_from, p_to);
  debt_in := (ev->>'debt_in')::int;
  select count(*) into n_tk from tickets where status = 'closed' and (closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to;
  select coalesce(jsonb_agg(x order by x.total desc, x.name), '[]') into st from (
    select s.id, s.name,
           coalesce(e.total, 0)::int total, coalesce(e.n, 0)::int tickets, coalesce(e.card, 0)::int card, coalesce(e.hav, 0)::int havale,
           coalesce(e.urun, 0)::int urun,
           (select coalesce(sum(a.amount), 0)::int from advances a where a.staff_id = s.id and a.day between p_from and p_to) adv
    from staff s
    left join (select v.staff_id, count(distinct v.ticket_id) filter (where v.kind <> 'tahsilat') n,
                      sum(v.amount - v.urun) filter (where v.kind <> 'borc') total,
                      sum(v.urun) filter (where v.kind <> 'borc') urun,
                      sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Kart') card,
                      sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Havale') hav
                 from private.revenue_events(p_from, p_to) v group by v.staff_id) e on e.staff_id = s.id
    where s.active or e.n > 0 or e.total > 0 or e.urun > 0) x;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0),
                            'havale', coalesce(sum(amount) filter (where pay = 'Havale'), 0), 'cash', coalesce(sum(amount) filter (where pay = 'Nakit'), 0))
    into ex from expenses where day between p_from and p_to;
  select jsonb_build_object('total', coalesce(sum(amount), 0), 'card', coalesce(sum(amount) filter (where pay = 'Kart'), 0),
                            'havale', coalesce(sum(amount) filter (where pay = 'Havale'), 0), 'cash', coalesce(sum(amount) filter (where pay = 'Nakit'), 0))
    into av from advances where day between p_from and p_to;
  select coalesce(jsonb_agg(jsonb_build_object('category', category, 'total', tot) order by tot desc), '[]') into cats
    from (select category, sum(amount)::int tot from expenses where day between p_from and p_to group by category) c;
  select count(*) into open_n from tickets where status = 'open';
  select coalesce(sum(debt), 0)::int into debt_open from private.debt_balances();
  cash := (ev->>'cash')::int; card := (ev->>'card')::int; hav := (ev->>'havale')::int;
  total := cash + card + hav;
  exp_cash := (ex->>'cash')::int; adv_cash := (av->>'cash')::int;
  r := jsonb_build_object('from', p_from, 'to', p_to,
    'total', total, 'card', card, 'cash', cash, 'havale', hav, 'urun', (ev->>'urun')::int, 'hizmet', total - (ev->>'urun')::int,
    'debt', (ev->>'debt')::int, 'debt_in', debt_in, 'debt_open', debt_open,
    'list_total', (ev->>'list_total')::int, 'tickets', n_tk, 'staff', st,
    'exp_total', (ex->>'total')::int, 'exp_card', (ex->>'card')::int, 'exp_havale', (ex->>'havale')::int, 'exp_cash', exp_cash,
    'exp_by_cat', cats,
    'adv_total', (av->>'total')::int, 'adv_card', (av->>'card')::int, 'adv_havale', (av->>'havale')::int, 'adv_cash', adv_cash,
    'net', total - (ex->>'total')::int - (av->>'total')::int,
    'cash_net', cash - exp_cash - adv_cash,
    'open_tickets', open_n);
  return r;
end $$;

-- Günlük döküm: total = hizmet + ürün, urun ayrı
drop function if exists public.daily_report(date, date);
create function public.daily_report(p_from date, p_to date)
returns table(day date, staff_id uuid, total int, cash int, card int, havale int, tickets int, debt int, urun int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_to - p_from > 400 then raise exception 'Aralık çok uzun'; end if;
  return query
    select v.day, v.staff_id,
      coalesce(sum(v.amount) filter (where v.kind <> 'borc'), 0)::int,
      coalesce(sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Nakit'), 0)::int,
      coalesce(sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Kart'), 0)::int,
      coalesce(sum(v.amount) filter (where v.kind <> 'borc' and v.pay = 'Havale'), 0)::int,
      count(distinct v.ticket_id) filter (where v.kind <> 'tahsilat')::int,
      coalesce(sum(v.amount) filter (where v.kind = 'borc'), 0)::int,
      coalesce(sum(v.urun) filter (where v.kind <> 'borc'), 0)::int
    from private.revenue_events(p_from, p_to) v
    group by v.day, v.staff_id;
end $$;
revoke execute on function public.daily_report(date, date) from public, anon;
grant execute on function public.daily_report(date, date) to authenticated;

-- Haftalık ödeme: ciro = yalnızca hizmet (ürün satışı hakedişe girmez)
create or replace function public.week_pay(p_monday date)
returns table(staff_id uuid, name text, ciro int, adv int, weekly_wage int, share_pct numeric, earned int, payable int,
              paid_id uuid, paid_amount int, paid_pay text, paid_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('week', p_monday)::date;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    with c as (select v.staff_id s, sum(v.amount - v.urun) filter (where v.kind <> 'borc') tot from private.revenue_events(m, m + 6) v group by v.staff_id),
         a as (select x.staff_id s, sum(x.amount) tot from advances x where x.day between m and m + 6 group by x.staff_id)
    select st.id, st.name, coalesce(c.tot, 0)::int, coalesce(a.tot, 0)::int, ps.weekly_wage, ps.share_pct,
      case when ps.weekly_wage is null and ps.share_pct is null then null
           else (coalesce(ps.weekly_wage, 0) + round(coalesce(c.tot, 0) * coalesce(ps.share_pct, 0) / 100))::int end,
      case when ps.weekly_wage is null and ps.share_pct is null then null
           else (coalesce(ps.weekly_wage, 0) + round(coalesce(c.tot, 0) * coalesce(ps.share_pct, 0) / 100) - coalesce(a.tot, 0))::int end,
      p.id, p.amount, p.pay, p.created_at
    from staff st
    left join c on c.s = st.id left join a on a.s = st.id
    left join staff_pay_settings ps on ps.staff_id = st.id
    left join staff_payments p on p.staff_id = st.id and p.week = m
    where st.active or c.tot > 0 or a.tot > 0 or p.id is not null
    order by st.sort, st.name;
end $$;


-- Personel: tahsil edilen borçların hizmet ve ürün kısmı
drop function if exists public.my_collections(timestamptz);
create function public.my_collections(p_from timestamptz)
returns table(paid_at timestamptz, amount int, urun int)
language plpgsql stable security definer set search_path = public as $$
begin
  if my_staff_id() is null then raise exception 'Yetki yok'; end if;
  return query select a.paid_at, a.amount, coalesce(round(a.amount::numeric * s.u / nullif(s.tot, 0)), 0)::int
    from private.debt_alloc() a
    left join (select i.ticket_id, sum(i.price) tot, coalesce(sum(i.price) filter (where i.product_id is not null), 0) u
                 from ticket_items i group by i.ticket_id) s on s.ticket_id = a.ticket_id
   where a.staff_id = my_staff_id() and a.paid_at >= p_from;
end $$;
revoke execute on function public.my_collections(timestamptz) from public, anon;
grant execute on function public.my_collections(timestamptz) to authenticated;

-- Ürün satış raporu (kapanış gününe göre; borca yazılanlar dahil, adet ve tutar)
create or replace function public.product_report(p_from date, p_to date)
returns table(product_id uuid, name text, qty int, total int, cost int, stock int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    select p.id, p.name, count(*)::int, coalesce(sum(i.price), 0)::int,
           case when p.cost is null then null else (count(*) * p.cost)::int end, p.stock
      from ticket_items i join tickets t on t.id = i.ticket_id join products p on p.id = i.product_id
     where t.status = 'closed' and (t.closed_at at time zone 'Europe/Istanbul')::date between p_from and p_to
     group by p.id order by 4 desc;
end $$;
revoke execute on function public.product_report(date, date) from public, anon;
grant execute on function public.product_report(date, date) to authenticated;

-- ============================================================
-- ÜRÜN TUTARI: ürün listesi tutmadan adisyona yalnızca ürün tutarı yazılır.
-- Tek bir genel "Ürün" kaydına bağlanır (listede görünmez, stok tutulmaz); raporlarda ürün olarak ayrılır.
-- ============================================================
insert into public.products(id, name, price, active, sort) values ('a0000000-0000-0000-0000-0000000000a1', 'Ürün', 0, false, 999)
  on conflict (id) do nothing;

-- Adisyon aç: hizmet ve/veya ürün. Yalnızca ürün varsa müşteri adı boş olabilir ("Ürün satışı").
create or replace function public.open_ticket(p_name text, p_phone text, p_consent boolean, p_items jsonb, p_appointment uuid default null, p_staff uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; tid uuid; x jsonb; sv services; pd products; pr int; ap uuid := p_appointment; nm text := trim(coalesce(p_name, ''));
begin
  if p_staff is not null and is_admin() then
    select id into sid from staff where id = p_staff and active;
    if sid is null then raise exception 'Berber bulunamadı'; end if;
  else
    sid := my_staff_id();
  end if;
  if sid is null then raise exception 'Çalışan hesabı bulunamadı'; end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'En az bir hizmet veya ürün seçin'; end if;
  if nm = '' then
    if exists (select 1 from jsonb_array_elements(p_items) e where e->>'product_id' is null and not e ? 'urun') then raise exception 'Müşteri adı gerekli'; end if;
    nm := 'Ürün satışı';
  end if;
  if ap is not null and exists (select 1 from tickets where appointment_id = ap) then
    raise exception 'Bu randevunun adisyonu zaten açılmış'; end if;
  if ap is null and phone_key(p_phone) is not null then
    select a.id into ap from appointments a
      where a.staff_id = sid and a.day = salon_today() and a.status = 'approved'
        and phone_key(a.phone) = phone_key(p_phone)
        and not exists (select 1 from tickets t where t.appointment_id = a.id)
      order by abs(extract(epoch from (a.at - (now() at time zone 'Europe/Istanbul')::time)))
      limit 1;
  end if;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent)
    values (sid, ap, nm, trim(coalesce(p_phone, '')), coalesce(p_consent, false))
    returning id into tid;
  for x in select * from jsonb_array_elements(p_items) loop
    if x ? 'urun' then
      pr := coalesce((x->>'urun')::int, 0);
      if pr <= 0 or pr > 100000 then raise exception 'Ürün tutarı geçersiz'; end if;
      insert into ticket_items(ticket_id, service_name, list_price, price, product_id)
        values (tid, coalesce(nullif(left(trim(x->>'name'), 60), ''), 'Ürün'), pr, pr, 'a0000000-0000-0000-0000-0000000000a1');
    elsif x->>'product_id' is not null then
      select * into pd from products where id = (x->>'product_id')::uuid and active;
      if not found then raise exception 'Ürün bulunamadı'; end if;
      pr := case when is_admin() then greatest(0, coalesce((x->>'price')::int, pd.price)) else pd.price end;
      insert into ticket_items(ticket_id, service_name, list_price, price, product_id) values (tid, pd.name, pd.price, pr, pd.id);
    else
      select * into sv from services where id = (x->>'service_id')::uuid;
      if not found then raise exception 'Hizmet bulunamadı'; end if;
      pr := coalesce((x->>'price')::int, sv.price);
      if sv.price_max is null then pr := sv.price;
      elsif pr < sv.price or pr > sv.price_max then raise exception '% fiyatı aralık dışında', sv.name; end if;
      insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, sv.name, pr, pr);
    end if;
  end loop;
  return tid;
end $$;


create or replace function public.add_ticket_amount(p_ticket uuid, p_amount int, p_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare t tickets; iid uuid;
begin
  select * into t from tickets where id = p_ticket for update;
  if not found or t.status <> 'open' then raise exception 'Açık adisyon bulunamadı'; end if;
  if not (is_admin() or t.staff_id = my_staff_id()) then raise exception 'Yetki yok'; end if;
  if coalesce(p_amount, 0) <= 0 or p_amount > 100000 then raise exception 'Ürün tutarı geçersiz'; end if;
  insert into ticket_items(ticket_id, service_name, list_price, price, product_id)
    values (t.id, coalesce(nullif(left(trim(p_name), 60), ''), 'Ürün'), p_amount, p_amount, 'a0000000-0000-0000-0000-0000000000a1')
    returning id into iid;
  return iid;
end $$;
revoke execute on function public.add_ticket_amount(uuid, int, text) from public, anon;
grant execute on function public.add_ticket_amount(uuid, int, text) to authenticated;

-- ============================================================
-- RANDEVUDAN ADİSYON KAPATIRKEN ÜRÜN TUTARI (elle)
-- ============================================================
drop function if exists public.checkout_appointment(uuid, text, int);
create or replace function public.checkout_appointment(p_id uuid, p_pay text, p_price int, p_urun int default 0)
returns uuid language plpgsql security definer set search_path = public as $$
declare a appointments; lp int; tid uuid;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Kart','Nakit','Havale','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  if p_price is null or p_price < 0 then raise exception 'Fiyat geçersiz'; end if;
  if coalesce(p_urun, 0) < 0 or p_urun > 100000 then raise exception 'Ürün tutarı geçersiz'; end if;
  select * into a from appointments where id = p_id for update;
  if not found or a.status <> 'approved' then raise exception 'Onaylı randevu bulunamadı'; end if;
  if a.staff_id is null then raise exception 'Randevunun berberi yok'; end if;
  if exists (select 1 from tickets where appointment_id = p_id) then raise exception 'Bu randevunun adisyonu zaten var'; end if;
  select price into lp from services where id = a.service_id;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent, status, pay, closed_at, closed_by)
    values (a.staff_id, a.id, a.customer_name, a.phone, a.consent, 'closed', p_pay, now(), auth.uid())
    returning id into tid;
  insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, a.service_name, coalesce(lp, p_price), p_price);
  if coalesce(p_urun, 0) > 0 then
    insert into ticket_items(ticket_id, service_name, list_price, price, product_id)
      values (tid, 'Ürün', p_urun, p_urun, 'a0000000-0000-0000-0000-0000000000a1');
  end if;
  return tid;
end $$;
revoke execute on function public.checkout_appointment(uuid, text, int, int) from public, anon;
grant execute on function public.checkout_appointment(uuid, text, int, int) to authenticated;

-- ============================================================
-- RANDEVUDA BİRDEN FAZLA İŞLEM (aynı işlem birden çok kez: baba + çocuk iki saç kesimi)
-- service_id = ilk işlem; extra_services = ek işlemler (tekrar edebilir). service_name etiket, duration toplam süre.
-- ============================================================
alter table public.appointments add column if not exists extra_services uuid[] not null default '{}';

-- "Saç kesimi ×2 + Sakal kesimi" etiketi (seçim sırasıyla)
create or replace function private.svc_label(p_ids uuid[]) returns text
language sql stable security definer set search_path = public as $$
  select string_agg(s.name || case when g.n > 1 then ' ×' || g.n else '' end, ' + ' order by g.o)
    from (select id, count(*) n, min(o) o from unnest(p_ids) with ordinality u(id, o) group by id) g
    join services s on s.id = g.id
$$;

drop function if exists public.save_appointment(uuid, text, text, uuid, uuid, date, time, boolean);
create or replace function public.save_appointment(p_id uuid, p_name text, p_phone text, p_service uuid, p_staff uuid, p_day date, p_at time, p_consent boolean, p_extra uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare sv services; m int; dur int; lbl text; ids uuid[]; ex uuid[] := coalesce(p_extra, '{}'); new_id uuid; adm boolean := is_admin(); me uuid := my_staff_id();
begin
  if not adm then
    if me is null then raise exception 'Yetki yok'; end if;
    if p_staff is distinct from me then raise exception 'Sadece kendi takviminize randevu yazabilirsiniz'; end if;
    if p_id is not null and not exists (select 1 from appointments where id = p_id and staff_id = me) then
      raise exception 'Bu randevu size ait değil'; end if;
  end if;
  select * into sv from services where id = p_service;
  if not found then raise exception 'Hizmet bulunamadı'; end if;
  if cardinality(ex) > 5 then raise exception 'Bir randevuya en fazla 6 işlem yazılabilir'; end if;
  ids := array[p_service] || ex;
  if exists (select 1 from unnest(ex) e where not exists (select 1 from services s where s.id = e)) then raise exception 'Hizmet bulunamadı'; end if;
  select sum(s.duration)::int into dur from unnest(ids) u(id) join services s on s.id = u.id;
  lbl := private.svc_label(ids);
  if not exists (select 1 from staff where id = p_staff and active) then raise exception 'Berber bulunamadı'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Müşteri adı eksik'; end if;
  m := extract(epoch from p_at)::int / 60;
  if exists (select 1 from appointments x where x.staff_id = p_staff and x.day = p_day and x.status = 'approved'
      and (p_id is null or x.id <> p_id)
      and m < extract(epoch from x.at)::int / 60 + x.duration
      and extract(epoch from x.at)::int / 60 < m + dur) then
    raise exception 'Bu berberin o saatte başka randevusu var';
  end if;
  if p_id is null then
    insert into appointments(customer_name, phone, service_id, service_name, extra_services, staff_id, day, at, duration, status, consent)
      values (trim(p_name), trim(coalesce(p_phone, '')), sv.id, lbl, ex, p_staff, p_day, p_at, dur, 'approved', coalesce(p_consent, false))
      returning id into new_id;
    return new_id;
  end if;
  update appointments set customer_name = trim(p_name), phone = trim(coalesce(p_phone, '')), service_id = sv.id, extra_services = ex,
      service_name = lbl, staff_id = p_staff, day = p_day, at = p_at, duration = dur, consent = coalesce(p_consent, false)
    where id = p_id and status in ('pending', 'approved');
  if not found then raise exception 'Randevu bulunamadı'; end if;
  return p_id;
end $$;
revoke execute on function public.save_appointment(uuid, text, text, uuid, uuid, date, time, boolean, uuid[]) from public, anon;
grant execute on function public.save_appointment(uuid, text, text, uuid, uuid, date, time, boolean, uuid[]) to authenticated;

-- Randevudan kapat: her işlem ayrı kalem; p_prices verilirse işlem sırasıyla fiyatlar (yoksa tek işlemde p_price)
drop function if exists public.checkout_appointment(uuid, text, int, int);
create or replace function public.checkout_appointment(p_id uuid, p_pay text, p_price int, p_urun int default 0, p_prices int[] default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare a appointments; tid uuid; ids uuid[]; i int; pr int; sv services;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Kart','Nakit','Havale','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  if coalesce(p_urun, 0) < 0 or p_urun > 100000 then raise exception 'Ürün tutarı geçersiz'; end if;
  select * into a from appointments where id = p_id for update;
  if not found or a.status <> 'approved' then raise exception 'Onaylı randevu bulunamadı'; end if;
  if a.staff_id is null then raise exception 'Randevunun berberi yok'; end if;
  if exists (select 1 from tickets where appointment_id = p_id) then raise exception 'Bu randevunun adisyonu zaten var'; end if;
  ids := array[a.service_id] || coalesce(a.extra_services, '{}');
  if p_prices is not null and cardinality(p_prices) <> cardinality(ids) then raise exception 'Fiyat sayısı işlem sayısıyla uyuşmuyor'; end if;
  if p_prices is null and (p_price is null or p_price < 0) then raise exception 'Fiyat geçersiz'; end if;
  if exists (select 1 from unnest(p_prices) x where x is null or x < 0) then raise exception 'Fiyat geçersiz'; end if;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent, status, pay, closed_at, closed_by)
    values (a.staff_id, a.id, a.customer_name, a.phone, a.consent, 'closed', p_pay, now(), auth.uid())
    returning id into tid;
  if p_prices is null and cardinality(ids) = 1 or a.service_id is null then
    select * into sv from services where id = a.service_id;
    insert into ticket_items(ticket_id, service_name, list_price, price)
      values (tid, a.service_name, coalesce(sv.price, p_price), p_price);
  else
    for i in 1 .. cardinality(ids) loop
      select * into sv from services where id = ids[i];
      pr := coalesce(p_prices[i], case when i = 1 then p_price else sv.price end);
      insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, coalesce(sv.name, 'Hizmet'), coalesce(sv.price, pr), pr);
    end loop;
  end if;
  if coalesce(p_urun, 0) > 0 then
    insert into ticket_items(ticket_id, service_name, list_price, price, product_id)
      values (tid, 'Ürün', p_urun, p_urun, 'a0000000-0000-0000-0000-0000000000a1');
  end if;
  return tid;
end $$;
revoke execute on function public.checkout_appointment(uuid, text, int, int, int[]) from public, anon;
grant execute on function public.checkout_appointment(uuid, text, int, int, int[]) to authenticated;

-- Siteden talep: ek işlemler (en fazla 3 ek, tekrar edebilir); süre toplam, boş saat toplam süreye göre
drop function if exists public.request_appointment(text, text, uuid, uuid, date, time, boolean);
create or replace function public.request_appointment(p_name text, p_phone text, p_service uuid, p_staff uuid, p_day date, p_at time, p_consent boolean, p_extra uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare sv services; sid uuid; new_id uuid; pend int; ex uuid[] := coalesce(p_extra, '{}'); ids uuid[]; dur int;
begin
  select * into sv from services where id = p_service and active;
  if not found then raise exception 'Hizmet bulunamadı'; end if;
  if cardinality(ex) > 3 then raise exception 'Online randevuda en fazla 4 işlem seçilebilir'; end if;
  if exists (select 1 from unnest(ex) e where not exists (select 1 from services s where s.id = e and s.active)) then raise exception 'Hizmet bulunamadı'; end if;
  ids := array[p_service] || ex;
  select sum(s.duration)::int into dur from unnest(ids) u(id) join services s on s.id = u.id;
  if p_day < salon_today() or p_day > salon_today() + 30 then raise exception 'Geçersiz tarih'; end if;
  if p_day = salon_today() and extract(epoch from p_at)::int / 60 <= salon_now_min() + 30 then
    raise exception 'Bu saat geçti'; end if;
  if extract(minute from p_at)::int % 30 <> 0 then raise exception 'Geçersiz saat'; end if;
  select count(*) into pend from appointments
    where regexp_replace(phone, '\D', '', 'g') = regexp_replace(p_phone, '\D', '', 'g') and status = 'pending';
  if pend >= 3 then raise exception 'Bu numarayla bekleyen çok fazla talep var'; end if;
  if p_staff is not null then
    if not slot_ok(p_staff, p_day, p_at, dur) then raise exception 'Seçilen saat dolu'; end if;
    sid := p_staff;
  else
    select id into sid from staff where active and slot_ok(id, p_day, p_at, dur) order by sort, name limit 1;
    if sid is null then raise exception 'Seçilen saat dolu'; end if;
  end if;
  insert into appointments(customer_name, phone, service_id, service_name, extra_services, staff_id, day, at, duration, consent)
    values (trim(p_name), trim(p_phone), sv.id, private.svc_label(ids), ex, sid, p_day, p_at, dur, coalesce(p_consent, false))
    returning id into new_id;
  return new_id;
end $$;
grant execute on function public.request_appointment(text, text, uuid, uuid, date, time, boolean, uuid[]) to anon, authenticated;

-- ============================================================
-- BORÇ DEFTERİ DÜZELTME
-- Borçta kalan adisyon (Borç → Borç) kapatılmış günde de düzeltilir/silinir: o günün cirosunu ve kasasını değiştirmez.
-- Ödeme şekli değişirse (Borç → Nakit vb.) gün kapalıysa önce gün açılır.
-- Koruma: müşterinin toplam borcu, ondan tahsil edilenin altına düşemez (önce tahsilat geri alınır).
-- ============================================================
create or replace function private.debt_guard(p_key text) returns void
language plpgsql stable security definer set search_path = public as $$
declare given int; paid int;
begin
  if p_key is null then return; end if;
  select coalesce(sum(i.price), 0)::int into given from tickets t join ticket_items i on i.ticket_id = t.id
    where t.status = 'closed' and t.pay = 'Borç' and phone_key(t.phone) = p_key;
  select coalesce(sum(amount), 0)::int into paid from debt_payments where key = p_key;
  if paid > given then
    raise exception 'Bu müşteriden % tahsil edilmiş; borç bunun altına düşemez. Önce Borç defterinden fazla tahsilatı geri alın.', paid;
  end if;
end $$;

create or replace function public.edit_ticket(p_id uuid, p_pay text, p_staff uuid, p_prices jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; x jsonb;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  select * into t from tickets where id = p_id for update;
  if not found or t.status <> 'closed' then raise exception 'Kapalı adisyon bulunamadı'; end if;
  if not (t.pay = 'Borç' and p_pay = 'Borç') and day_closed((t.closed_at at time zone 'Europe/Istanbul')::date) then
    raise exception 'Bu adisyonun günü kapatıldı; ödeme şeklini değiştirmek için önce o günü yeniden açın'; end if;
  if p_pay not in ('Kart','Nakit','Havale','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  if p_staff is not null and not exists (select 1 from staff where id = p_staff) then raise exception 'Berber bulunamadı'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) loop
    if (x->>'price') is null or (x->>'price')::int < 0 then raise exception 'Fiyat geçersiz'; end if;
    update ticket_items set price = (x->>'price')::int where id = (x->>'id')::uuid and ticket_id = p_id;
  end loop;
  update tickets set pay = p_pay, staff_id = coalesce(p_staff, staff_id), edited_at = now(), edited_by = auth.uid() where id = p_id;
  if t.pay = 'Borç' then perform private.debt_guard(phone_key(t.phone)); end if;
end $$;

create or replace function public.delete_ticket(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  select * into t from tickets where id = p_id for update;
  if not found then raise exception 'Adisyon bulunamadı'; end if;
  if t.status = 'closed' and t.pay is distinct from 'Borç' and day_closed((t.closed_at at time zone 'Europe/Istanbul')::date) then
    raise exception 'Bu adisyonun günü kapatıldı; silmek için önce o günü yeniden açın'; end if;
  if t.status = 'closed' then
    update products p set stock = p.stock + c.n
      from (select product_id, count(*)::int n from ticket_items where ticket_id = p_id and product_id is not null group by 1) c
     where p.id = c.product_id;
  end if;
  delete from ticket_items where ticket_id = p_id;
  delete from tickets where id = p_id;
  if t.pay = 'Borç' then perform private.debt_guard(phone_key(t.phone)); end if;
end $$;

-- Borç defteri: bir müşterinin borç adisyonları (kalemleriyle) ve tahsilatları
create or replace function public.debt_detail(p_key text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return jsonb_build_object(
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'customer_name', t.customer_name, 'phone', t.phone, 'consent', t.consent,
        'staff_id', t.staff_id, 'pay', t.pay, 'closed_at', t.closed_at, 'edited_at', t.edited_at,
        'ticket_items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'service_name', i.service_name, 'list_price', i.list_price, 'price', i.price, 'product_id', i.product_id)), '[]') from ticket_items i where i.ticket_id = t.id))
        order by t.closed_at)
      from tickets t where t.status = 'closed' and t.pay = 'Borç' and phone_key(t.phone) = p_key), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'paid_at', d.paid_at, 'amount', d.amount, 'pay', d.pay) order by d.paid_at)
      from debt_payments d where d.key = p_key), '[]'));
end $$;
revoke execute on function public.debt_detail(text) from public, anon;
grant execute on function public.debt_detail(text) to authenticated;

-- Yanlış girilen tahsilatı geri al (tahsilat günü kapatılmışsa önce gün açılır)
create or replace function public.undo_debt_payment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d debt_payments;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  select * into d from debt_payments where id = p_id for update;
  if not found then raise exception 'Tahsilat bulunamadı'; end if;
  if day_closed((d.paid_at at time zone 'Europe/Istanbul')::date) then
    raise exception 'Bu tahsilatın günü kapatıldı; geri almak için önce o günü yeniden açın'; end if;
  delete from debt_payments where id = p_id;
end $$;
revoke execute on function public.undo_debt_payment(uuid) from public, anon;
grant execute on function public.undo_debt_payment(uuid) to authenticated;

-- ============================================================
-- ÇALIŞAN BAŞINA NAKİT / KART / HAVALE
-- Personel paneli: tahsil edilen borçların ödeme şekli de gelir (kendi Nakit/Kart/Havale toplamı için)
-- ============================================================
drop function if exists public.my_collections(timestamptz);
create function public.my_collections(p_from timestamptz)
returns table(paid_at timestamptz, amount int, urun int, pay text)
language plpgsql stable security definer set search_path = public as $$
begin
  if my_staff_id() is null then raise exception 'Yetki yok'; end if;
  return query select a.paid_at, a.amount, coalesce(round(a.amount::numeric * s.u / nullif(s.tot, 0)), 0)::int, a.pay
    from private.debt_alloc() a
    left join (select i.ticket_id, sum(i.price) tot, coalesce(sum(i.price) filter (where i.product_id is not null), 0) u
                 from ticket_items i group by i.ticket_id) s on s.ticket_id = a.ticket_id
   where a.staff_id = my_staff_id() and a.paid_at >= p_from;
end $$;
revoke execute on function public.my_collections(timestamptz) from public, anon;
grant execute on function public.my_collections(timestamptz) to authenticated;

-- ============================================================
-- SADAKAT: saç kesimi olan her N. gelişte hediye hizmet (2027: her 5. gelişte saç bakımı)
-- Sayım telefon numarasına göre; yalnızca "sadakate sayılır" işaretli hizmetleri içeren kapanmış adisyonlar.
-- Hediye, adisyona 0 ₺'lik "gift" kalemi olarak eklenir; kullanılmayan hak dönem sonuna kadar saklanır.
-- ============================================================
alter table public.services add column if not exists loyalty boolean not null default false;
alter table public.ticket_items add column if not exists gift boolean not null default false;
alter table public.settings add column if not exists loyalty jsonb not null
  default '{"on": true, "from": "2027-01-01", "to": "2027-12-31", "every": 5, "gift": null}';
-- İlk kurulum: saç kesimi içeren hizmetler sayılır, hediye "Saç bakımı" (yönetim sonradan Ayarlar'dan değiştirebilir)
do $$ begin
  if not exists (select 1 from public.services where loyalty) then
    update public.services set loyalty = true where lower(name) in ('saç kesimi', 'saç + sakal kesimi', 'saç + sakal + kaş');
  end if;
  update public.settings set loyalty = jsonb_set(loyalty, '{gift}', to_jsonb(s.id::text))
    from (select id from public.services where lower(trim(name)) = 'saç bakımı' order by active desc limit 1) s
   where settings.id = 1 and settings.loyalty->>'gift' is null;
end $$;

create or replace function private.loyalty_state(p_key text, p_exclude uuid default null)
returns table(visits int, used int, avail int, every int, active boolean, gift text)
language plpgsql stable security definer set search_path = public as $$
declare c jsonb; f date; t date;
begin
  select s.loyalty into c from settings s where s.id = 1;
  f := coalesce((c->>'from')::date, '2027-01-01'); t := coalesce((c->>'to')::date, '2027-12-31');
  every := greatest(2, coalesce((c->>'every')::int, 5));
  select sv.name into gift from services sv where sv.id = (c->>'gift')::uuid;
  active := coalesce((c->>'on')::boolean, false) and gift is not null and salon_today() between f and t;
  select count(*)::int into visits from tickets tk
   where tk.status = 'closed' and phone_key(tk.phone) = p_key and tk.id is distinct from p_exclude
     and (tk.closed_at at time zone 'Europe/Istanbul')::date between f and t
     and exists (select 1 from ticket_items i join services s on lower(s.name) = lower(i.service_name) and s.loyalty
                  where i.ticket_id = tk.id and not i.gift and i.product_id is null);
  select count(*)::int into used from ticket_items i join tickets tk on tk.id = i.ticket_id
   where i.gift and phone_key(tk.phone) = p_key
     and coalesce((tk.closed_at at time zone 'Europe/Istanbul')::date, salon_today()) between f and t;
  -- Şu anki geliş de sayılır: 4 kapanmış gelişten sonra 5. gelişte hak doğar
  avail := case when active and p_key is not null then greatest(0, (visits + 1) / every - used) else 0 end;
  return next;
end $$;
revoke all on function private.loyalty_state(text, uuid) from public, anon, authenticated;

create or replace function public.loyalty_status(p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  if not is_admin() and my_staff_id() is null then raise exception 'Yetki yok'; end if;
  if phone_key(p_phone) is null then return null; end if;
  select * into r from private.loyalty_state(phone_key(p_phone));
  return jsonb_build_object('visits', r.visits, 'used', r.used, 'avail', r.avail, 'every', r.every, 'active', r.active, 'gift', r.gift);
end $$;
revoke execute on function public.loyalty_status(text) from public, anon;
grant execute on function public.loyalty_status(text) to authenticated;

-- Adisyona hediye kalemi ekler (kontroller burada; çağıran yetkiyi kendisi denetler)
create or replace function private.gift_insert(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tk tickets; r record; c jsonb;
begin
  select * into tk from tickets where id = p_ticket;
  if phone_key(tk.phone) is null then raise exception 'Hediye için müşterinin telefonu gerekli'; end if;
  if exists (select 1 from ticket_items where ticket_id = p_ticket and gift) then raise exception 'Bu adisyonda hediye zaten var'; end if;
  if not exists (select 1 from ticket_items i join services s on lower(s.name) = lower(i.service_name) and s.loyalty
                  where i.ticket_id = p_ticket and not i.gift and i.product_id is null) then
    raise exception 'Hediye, saç kesimi olan gelişte verilir'; end if;
  -- Bu adisyonun kendisi sayılmaz (randevudan kapatmada adisyon zaten kapalı oluşur)
  select * into r from private.loyalty_state(phone_key(tk.phone), p_ticket);
  if not r.active then raise exception 'Sadakat kampanyası şu an aktif değil'; end if;
  if r.avail < 1 then raise exception 'Bu müşterinin hediye hakkı yok (% / % geliş)', r.visits, r.every; end if;
  insert into ticket_items(ticket_id, service_name, list_price, price, gift) values (p_ticket, r.gift, 0, 0, true);
end $$;
revoke all on function private.gift_insert(uuid) from public, anon, authenticated;

create or replace function public.add_gift(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tk tickets;
begin
  select * into tk from tickets where id = p_ticket for update;
  if not found or tk.status <> 'open' then raise exception 'Açık adisyon bulunamadı'; end if;
  if not is_admin() and tk.staff_id is distinct from my_staff_id() then raise exception 'Yetki yok'; end if;
  perform private.gift_insert(p_ticket);
end $$;
revoke execute on function public.add_gift(uuid) from public, anon;
grant execute on function public.add_gift(uuid) to authenticated;

create or replace function public.remove_gift(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tk tickets;
begin
  select * into tk from tickets where id = p_ticket for update;
  if not found or tk.status <> 'open' then raise exception 'Açık adisyon bulunamadı'; end if;
  if not is_admin() and tk.staff_id is distinct from my_staff_id() then raise exception 'Yetki yok'; end if;
  delete from ticket_items where ticket_id = p_ticket and gift;
end $$;
revoke execute on function public.remove_gift(uuid) from public, anon;
grant execute on function public.remove_gift(uuid) to authenticated;

-- Açık adisyonların hediye durumu (yönetim: hepsi; personel: kendi adisyonları)
create or replace function public.loyalty_open()
returns table(ticket_id uuid, visits int, every int, avail int, has_gift boolean, eligible boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() and my_staff_id() is null then raise exception 'Yetki yok'; end if;
  return query
    select tk.id, r.visits, r.every, r.avail,
           exists (select 1 from ticket_items i where i.ticket_id = tk.id and i.gift),
           exists (select 1 from ticket_items i join services s on lower(s.name) = lower(i.service_name) and s.loyalty
                    where i.ticket_id = tk.id and not i.gift and i.product_id is null)
      from tickets tk cross join lateral private.loyalty_state(phone_key(tk.phone)) r
     where tk.status = 'open' and phone_key(tk.phone) is not null and r.active
       and (is_admin() or tk.staff_id = my_staff_id());
end $$;
revoke execute on function public.loyalty_open() from public, anon;
grant execute on function public.loyalty_open() to authenticated;

-- Randevudan adisyon kapatırken hediye (p_gift)
drop function if exists public.checkout_appointment(uuid, text, int, int, int[]);
create or replace function public.checkout_appointment(p_id uuid, p_pay text, p_price int, p_urun int default 0, p_prices int[] default null, p_gift boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare a appointments; tid uuid; ids uuid[]; i int; pr int; sv services;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if p_pay not in ('Kart','Nakit','Havale','Borç') then raise exception 'Ödeme şekli geçersiz'; end if;
  if coalesce(p_urun, 0) < 0 or p_urun > 100000 then raise exception 'Ürün tutarı geçersiz'; end if;
  select * into a from appointments where id = p_id for update;
  if not found or a.status <> 'approved' then raise exception 'Onaylı randevu bulunamadı'; end if;
  if a.staff_id is null then raise exception 'Randevunun berberi yok'; end if;
  if exists (select 1 from tickets where appointment_id = p_id) then raise exception 'Bu randevunun adisyonu zaten var'; end if;
  ids := array[a.service_id] || coalesce(a.extra_services, '{}');
  if p_prices is not null and cardinality(p_prices) <> cardinality(ids) then raise exception 'Fiyat sayısı işlem sayısıyla uyuşmuyor'; end if;
  if p_prices is null and (p_price is null or p_price < 0) then raise exception 'Fiyat geçersiz'; end if;
  if exists (select 1 from unnest(p_prices) x where x is null or x < 0) then raise exception 'Fiyat geçersiz'; end if;
  insert into tickets(staff_id, appointment_id, customer_name, phone, consent, status, pay, closed_at, closed_by)
    values (a.staff_id, a.id, a.customer_name, a.phone, a.consent, 'closed', p_pay, now(), auth.uid())
    returning id into tid;
  if p_prices is null and cardinality(ids) = 1 or a.service_id is null then
    select * into sv from services where id = a.service_id;
    insert into ticket_items(ticket_id, service_name, list_price, price)
      values (tid, a.service_name, coalesce(sv.price, p_price), p_price);
  else
    for i in 1 .. cardinality(ids) loop
      select * into sv from services where id = ids[i];
      pr := coalesce(p_prices[i], case when i = 1 then p_price else sv.price end);
      insert into ticket_items(ticket_id, service_name, list_price, price) values (tid, coalesce(sv.name, 'Hizmet'), coalesce(sv.price, pr), pr);
    end loop;
  end if;
  if coalesce(p_urun, 0) > 0 then
    insert into ticket_items(ticket_id, service_name, list_price, price, product_id)
      values (tid, 'Ürün', p_urun, p_urun, 'a0000000-0000-0000-0000-0000000000a1');
  end if;
  if p_gift then perform private.gift_insert(tid); end if;
  return tid;
end $$;
revoke execute on function public.checkout_appointment(uuid, text, int, int, int[], boolean) from public, anon;
grant execute on function public.checkout_appointment(uuid, text, int, int, int[], boolean) to authenticated;

-- ÇAKIŞAN RANDEVU: işlemin bekleme süresinde (perma, boya…) panelden "yine de ekle" ile
-- aynı berbere üst üste randevu yazılabilir. Site (request_appointment) kısıtlı kalır.
drop function if exists public.save_appointment(uuid, text, text, uuid, uuid, date, time, boolean, uuid[]);
create or replace function public.save_appointment(p_id uuid, p_name text, p_phone text, p_service uuid, p_staff uuid, p_day date, p_at time, p_consent boolean, p_extra uuid[] default '{}', p_force boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare sv services; m int; dur int; lbl text; ids uuid[]; ex uuid[] := coalesce(p_extra, '{}'); new_id uuid; cx text; adm boolean := is_admin(); me uuid := my_staff_id();
begin
  if not adm then
    if me is null then raise exception 'Yetki yok'; end if;
    if p_staff is distinct from me then raise exception 'Sadece kendi takviminize randevu yazabilirsiniz'; end if;
    if p_id is not null and not exists (select 1 from appointments where id = p_id and staff_id = me) then
      raise exception 'Bu randevu size ait değil'; end if;
  end if;
  select * into sv from services where id = p_service;
  if not found then raise exception 'Hizmet bulunamadı'; end if;
  if cardinality(ex) > 5 then raise exception 'Bir randevuya en fazla 6 işlem yazılabilir'; end if;
  ids := array[p_service] || ex;
  if exists (select 1 from unnest(ex) e where not exists (select 1 from services s where s.id = e)) then raise exception 'Hizmet bulunamadı'; end if;
  select sum(s.duration)::int into dur from unnest(ids) u(id) join services s on s.id = u.id;
  lbl := private.svc_label(ids);
  if not exists (select 1 from staff where id = p_staff and active) then raise exception 'Berber bulunamadı'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Müşteri adı eksik'; end if;
  m := extract(epoch from p_at)::int / 60;
  if not coalesce(p_force, false) then
    select string_agg(x.customer_name || ' ' || to_char(x.at, 'HH24:MI'), ', ' order by x.at) into cx
      from appointments x where x.staff_id = p_staff and x.day = p_day and x.status = 'approved'
      and (p_id is null or x.id <> p_id)
      and m < extract(epoch from x.at)::int / 60 + x.duration
      and extract(epoch from x.at)::int / 60 < m + dur;
    if cx is not null then raise exception 'Bu berberin o saatte başka randevusu var: %', cx; end if;
  end if;
  if p_id is null then
    insert into appointments(customer_name, phone, service_id, service_name, extra_services, staff_id, day, at, duration, status, consent)
      values (trim(p_name), trim(coalesce(p_phone, '')), sv.id, lbl, ex, p_staff, p_day, p_at, dur, 'approved', coalesce(p_consent, false))
      returning id into new_id;
    return new_id;
  end if;
  update appointments set customer_name = trim(p_name), phone = trim(coalesce(p_phone, '')), service_id = sv.id, extra_services = ex,
      service_name = lbl, staff_id = p_staff, day = p_day, at = p_at, duration = dur, consent = coalesce(p_consent, false)
    where id = p_id and status in ('pending', 'approved');
  if not found then raise exception 'Randevu bulunamadı'; end if;
  return p_id;
end $$;
revoke execute on function public.save_appointment(uuid, text, text, uuid, uuid, date, time, boolean, uuid[], boolean) from public, anon;
grant execute on function public.save_appointment(uuid, text, text, uuid, uuid, date, time, boolean, uuid[], boolean) to authenticated;

-- ORTAK: salon ortakları (maaş/hakediş hesabı yok, ödeme kartında "Ortak" görünür)
alter table public.staff_pay_settings add column if not exists partner boolean not null default false;
drop function if exists public.week_pay(date);
create function public.week_pay(p_monday date)
returns table(staff_id uuid, name text, ciro int, adv int, weekly_wage int, share_pct numeric, earned int, payable int,
              paid_id uuid, paid_amount int, paid_pay text, paid_at timestamptz, partner boolean)
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('week', p_monday)::date;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    with c as (select v.staff_id s, sum(v.amount - v.urun) filter (where v.kind <> 'borc') tot from private.revenue_events(m, m + 6) v group by v.staff_id),
         a as (select x.staff_id s, sum(x.amount) tot from advances x where x.day between m and m + 6 group by x.staff_id)
    select st.id, st.name, coalesce(c.tot, 0)::int, coalesce(a.tot, 0)::int, ps.weekly_wage, ps.share_pct,
      case when coalesce(ps.partner, false) or (ps.weekly_wage is null and ps.share_pct is null) then null
           else (coalesce(ps.weekly_wage, 0) + round(coalesce(c.tot, 0) * coalesce(ps.share_pct, 0) / 100))::int end,
      case when coalesce(ps.partner, false) or (ps.weekly_wage is null and ps.share_pct is null) then null
           else (coalesce(ps.weekly_wage, 0) + round(coalesce(c.tot, 0) * coalesce(ps.share_pct, 0) / 100) - coalesce(a.tot, 0))::int end,
      p.id, p.amount, p.pay, p.created_at, coalesce(ps.partner, false)
    from staff st
    left join c on c.s = st.id left join a on a.s = st.id
    left join staff_pay_settings ps on ps.staff_id = st.id
    left join staff_payments p on p.staff_id = st.id and p.week = m
    where st.active or c.tot > 0 or a.tot > 0 or p.id is not null
    order by st.sort, st.name;
end $$;
revoke execute on function public.week_pay(date) from public, anon;
grant execute on function public.week_pay(date) to authenticated;

-- HAVALE HESAPLARI: çalışanın adisyonundaki havale kimin banka hesabına yatıyor (staff_id → hesap sahibi staff_id)
alter table public.settings add column if not exists havale_acct jsonb not null default '{}';

-- SABİT GİDERLER: Ayarlar'da tanım (settings.fixed_exp: [{id,name,amount,freq gun|hafta|ay,days[],dow,dom,pay,cat}]),
-- Giderler'den tek tuşla yazılır; yazılan gider fixed_id ile işaretlenir (o gün/hafta/ay yazıldı mı?).
alter table public.settings add column if not exists fixed_exp jsonb not null default '[]';
alter table public.expenses add column if not exists fixed_id text check (fixed_id is null or length(fixed_id) <= 40);

-- PARA KİMDE: nakit (kasa) ve kart ödemeleri hangi ortakta toplanıyor ({cash: staff_id, card: staff_id})
alter table public.settings add column if not exists money_acct jsonb not null default '{}';

-- ÖDEYEN: ortak kendi cebinden ödediyse pay = 'Cepten', payer = o ortak (kasa/kart/havale hesaplarına girmez, toplam gidere girer)
alter table public.expenses add column if not exists payer uuid references public.staff(id);
alter table public.advances add column if not exists payer uuid references public.staff(id);
alter table public.expenses drop constraint if exists expenses_pay_check;
alter table public.expenses add constraint expenses_pay_check check (pay in ('Nakit','Kart','Havale','Cepten'));
alter table public.advances drop constraint if exists advances_pay_check;
alter table public.advances add constraint advances_pay_check check (pay in ('Nakit','Kart','Havale','Cepten'));
alter table public.expenses drop constraint if exists expenses_payer_check;
alter table public.expenses add constraint expenses_payer_check check ((pay = 'Cepten') = (payer is not null));
alter table public.advances drop constraint if exists advances_payer_check;
alter table public.advances add constraint advances_payer_check check ((pay = 'Cepten') = (payer is not null));

-- KASA YENİDEN: kredi kartı takibi, hafta/ay kilidi, çalışan telefonu
-- Kredi kartı harcamaları yalnızca takip içindir: gider, kâr ve kasa hesaplarına girmez.
create table if not exists public.card_spends (
  id uuid primary key default gen_random_uuid(),
  day date not null default salon_today(),
  amount int not null check (amount > 0),
  note text not null default '' check (length(note) <= 200),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists card_spends_day on public.card_spends(day);
alter table public.card_spends enable row level security;
drop policy if exists card_spends_admin on public.card_spends;
create policy card_spends_admin on public.card_spends for all using (is_admin()) with check (is_admin());

-- Gider kategorisi artık sorulmuyor
alter table public.expenses alter column category set default 'Diğer';

-- Çalışan telefonları (yalnızca yönetim görür; müşteri sitesi ve çalışan paneli göremez)
create table if not exists public.staff_contacts (
  staff_id uuid primary key references public.staff(id) on delete cascade,
  phone text not null default '' check (length(phone) <= 30)
);
alter table public.staff_contacts enable row level security;
drop policy if exists staff_contacts_admin on public.staff_contacts;
create policy staff_contacts_admin on public.staff_contacts for all using (is_admin()) with check (is_admin());
revoke all on public.staff_contacts from anon;

-- Hafta ve ay kapanışı: kapalı haftanın/ayın her günü kilitli sayılır
create table if not exists public.week_closings (
  week date primary key,
  closed_at timestamptz not null default now(),
  closed_by uuid,
  totals jsonb not null
);
create table if not exists public.month_closings (
  month date primary key,
  closed_at timestamptz not null default now(),
  closed_by uuid,
  totals jsonb not null
);
alter table public.week_closings enable row level security;
alter table public.month_closings enable row level security;
drop policy if exists week_closings_read on public.week_closings;
create policy week_closings_read on public.week_closings for select using (is_admin());
drop policy if exists month_closings_read on public.month_closings;
create policy month_closings_read on public.month_closings for select using (is_admin());

create or replace function public.day_closed(p_day date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from day_closings where day = p_day)
      or exists (select 1 from week_closings where week = date_trunc('week', p_day)::date)
      or exists (select 1 from month_closings where month = date_trunc('month', p_day)::date);
$$;

create or replace function public.close_week(p_monday date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('week', p_monday)::date; n int; r jsonb;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if m > salon_today() then raise exception 'İleri bir hafta kapatılamaz'; end if;
  if exists (select 1 from week_closings where week = m) then raise exception 'Bu hafta zaten kapatıldı'; end if;
  select count(*) into n from tickets where status = 'open';
  if n > 0 then raise exception 'Açık adisyon var (%). Önce kapatın veya silin.', n; end if;
  r := period_report(m, m + 6);
  insert into week_closings(week, closed_by, totals) values (m, auth.uid(), r);
  return r;
end $$;

create or replace function public.reopen_week(p_monday date) returns void
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('week', p_monday)::date;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if exists (select 1 from month_closings where month in (date_trunc('month', m)::date, date_trunc('month', m + 6)::date)) then
    raise exception 'Bu hafta kapalı bir aya düşüyor; önce ayı yeniden açın'; end if;
  delete from week_closings where week = m;
end $$;

create or replace function public.close_month(p_month date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; n int; r jsonb;
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if m > salon_today() then raise exception 'İleri bir ay kapatılamaz'; end if;
  if exists (select 1 from month_closings where month = m) then raise exception 'Bu ay zaten kapatıldı'; end if;
  select count(*) into n from tickets where status = 'open';
  if n > 0 then raise exception 'Açık adisyon var (%). Önce kapatın veya silin.', n; end if;
  r := period_report(m, (m + interval '1 month' - interval '1 day')::date);
  insert into month_closings(month, closed_by, totals) values (m, auth.uid(), r);
  return r;
end $$;

create or replace function public.reopen_month(p_month date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  delete from month_closings where month = date_trunc('month', p_month)::date;
end $$;

-- Günü yeniden açmak, kapalı haftayı/ayı açmaz
create or replace function public.reopen_day(p_day date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if exists (select 1 from month_closings where month = date_trunc('month', p_day)::date) then raise exception 'Bu ay kapatıldı; önce ayı yeniden açın'; end if;
  if exists (select 1 from week_closings where week = date_trunc('week', p_day)::date) then raise exception 'Bu hafta kapatıldı; önce haftayı yeniden açın'; end if;
  delete from day_closings where day = p_day;
end $$;

revoke execute on function public.close_week(date), public.reopen_week(date), public.close_month(date), public.reopen_month(date) from public, anon;
grant execute on function public.close_week(date), public.reopen_week(date), public.close_month(date), public.reopen_month(date) to authenticated;

-- YORUM LİNKİ: 1. ve 4. gelişte link, diğer gelişlerde linksiz teşekkür
alter table public.settings add column if not exists thanks_tpl text not null default 'Merhaba {ad}, bugün bizi tercih ettiğiniz için teşekkür ederiz. Bir sonraki randevunuzu dilediğiniz zaman thehairloungekuafor.com üzerinden alabilirsiniz. The Hair Lounge';
-- Müşterinin kapanmış adisyon sayısı (bu adisyon dahil)
create or replace function public.visit_count(p_phone text)
returns int language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  if phone_key(p_phone) is null then return 0; end if;
  return (select count(*) from tickets where status = 'closed' and phone_key(phone) = phone_key(p_phone));
end $$;
revoke execute on function public.visit_count(text) from public, anon;
grant execute on function public.visit_count(text) to authenticated;

-- BORÇ ÖDEMESİ LİSTESİ: Kapanan adisyonlar listesinde "Borç ödemesi alındı" satırları
create or replace function public.debt_paid_list(p_from date, p_to date)
returns table(id uuid, paid_at timestamptz, amount int, pay text, name text, staff_ids uuid[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    select d.id, d.paid_at, d.amount, d.pay,
           (select t.customer_name from tickets t where phone_key(t.phone) = d.key order by t.opened_at desc limit 1),
           (select array_agg(distinct a.staff_id) from private.debt_alloc() a where a.pay_id = d.id)
      from debt_payments d
     where (d.paid_at at time zone 'Europe/Istanbul')::date between p_from and p_to
     order by d.paid_at desc;
end $$;
revoke execute on function public.debt_paid_list(date, date) from public, anon;
grant execute on function public.debt_paid_list(date, date) to authenticated;

-- BORÇ ADİSYONU ÖDENEN: adisyon başına tahsil edilen borç (yaklaşan randevular listesinde "Borç ödemesi alındı")
create or replace function public.debt_ticket_paid(p_ids uuid[])
returns table(ticket_id uuid, paid int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query select a.ticket_id, sum(a.amount)::int from private.debt_alloc() a where a.ticket_id = any(p_ids) group by a.ticket_id;
end $$;
revoke execute on function public.debt_ticket_paid(uuid[]) from public, anon;
grant execute on function public.debt_ticket_paid(uuid[]) to authenticated;

-- MÜŞTERİ GEÇMİŞİ + BORÇ ÖDEMELERİ (kind = 'tahsilat')
create or replace function public.customer_history(p_key text)
returns table(kind text, ts timestamptz, day date, detail text, staff_id uuid, amount int, status text, pay text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    select 'adisyon', coalesce(t.closed_at, t.opened_at), null::date,
      (select string_agg(i.service_name, ', ') from ticket_items i where i.ticket_id = t.id),
      t.staff_id, (select coalesce(sum(i.price), 0) from ticket_items i where i.ticket_id = t.id)::int, t.status, t.pay
    from tickets t where phone_key(t.phone) = p_key
    union all
    select 'randevu', a.created_at, a.day, a.service_name || ' · ' || to_char(a.at, 'HH24:MI'), a.staff_id, null, a.status, null
    from appointments a where phone_key(a.phone) = p_key
    union all
    select 'tahsilat', d.paid_at, null::date, 'Borç ödemesi alındı',
      (select a.staff_id from private.debt_alloc() a where a.pay_id = d.id limit 1), d.amount, 'closed', d.pay
    from debt_payments d where d.key = p_key
    order by 2 desc;
end $$;

-- HIZ: yaklaşan randevuların adisyon durumu tek istekte (durum, ödeme, tutar, ödenen borç)
create or replace function public.appt_ticket_info(p_from date)
returns table(appointment_id uuid, status text, pay text, tot int, paid int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Yetki yok'; end if;
  return query
    select t.appointment_id, t.status, t.pay,
           (select coalesce(sum(i.price), 0) from ticket_items i where i.ticket_id = t.id)::int,
           case when t.pay = 'Borç' then (select coalesce(sum(a.amount), 0) from private.debt_alloc() a where a.ticket_id = t.id) else 0 end::int
      from tickets t join appointments ap on ap.id = t.appointment_id
     where ap.status = 'approved' and ap.day >= p_from;
end $$;
revoke execute on function public.appt_ticket_info(date) from public, anon;
grant execute on function public.appt_ticket_info(date) to authenticated;
