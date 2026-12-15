-- The Hair Lounge: telefon bildirimleri (Web Push)
-- schema.sql'den SONRA çalıştırılır. pg_net ve pg_cron eklentileri gerekir (Supabase'de hazır).
-- Gizli değerler (fonksiyon adresi ve paylaşılan sır) private.cfg tablosuna ayrıca yazılır; bu dosyada yoktur.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------- Cihaz abonelikleri ----------
create table if not exists public.push_subs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  ua text not null default '',
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists push_own on public.push_subs;
create policy push_own on public.push_subs for select using (user_id = auth.uid());

-- Hatırlatma gönderildi mi
alter table public.appointments add column if not exists reminded_at timestamptz;

-- ---------- Gizli ayarlar (API'den erişilemez) ----------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.cfg (k text primary key, v text not null);

-- Bildirim gönderme isteği: hata olursa randevu işlemini asla bozmaz
create or replace function private.notify(p_type text, p_appt uuid default null, p_user uuid default null)
returns void language plpgsql security definer set search_path = public, private as $$
declare u text; s text;
begin
  select v into u from private.cfg where k = 'fn_url';
  select v into s from private.cfg where k = 'secret';
  if u is null or s is null then return; end if;
  perform net.http_post(
    url := u,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-thl-secret', s),
    body := jsonb_build_object('type', p_type, 'id', p_appt, 'user', p_user),
    timeout_milliseconds := 8000);
exception when others then
  raise warning 'bildirim gönderilemedi: %', sqlerrm;
end $$;
revoke all on function private.notify(text, uuid, uuid) from public, anon, authenticated;

-- ---------- Cihaz kaydı (giriş yapmış kullanıcı) ----------
create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text, p_ua text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Giriş gerekli'; end if;
  if not is_admin() and my_staff_id() is null then raise exception 'Yetki yok'; end if;
  insert into push_subs(user_id, endpoint, p256dh, auth, ua) values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_ua, ''), 200))
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, ua = excluded.ua, created_at = now();
end $$;

create or replace function public.remove_push(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;

create or replace function public.test_push() returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if auth.uid() is null then raise exception 'Giriş gerekli'; end if;
  perform private.notify('test', null, auth.uid());
end $$;

revoke execute on function public.save_push(text, text, text, text), public.remove_push(text), public.test_push() from public, anon;
grant execute on function public.save_push(text, text, text, text), public.remove_push(text), public.test_push() to authenticated;

-- ---------- Olaylar ----------
create or replace function private.appt_events() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then perform private.notify('talep', new.id);
    elsif new.status = 'approved' and not is_admin() then perform private.notify('yeni', new.id);
    end if;
    return new;
  end if;
  if new.status = 'approved' and old.status = 'approved' and not is_admin()
     and (new.day is distinct from old.day or new.at is distinct from old.at or new.staff_id is distinct from old.staff_id) then
    perform private.notify('degisti', new.id);
  elsif new.status = 'cancelled' and old.status in ('pending', 'approved') then perform private.notify('iptal', new.id);
  elsif new.status = 'approved' and old.status = 'pending' then perform private.notify('onay', new.id);
  end if;
  return new;
end $$;

-- Saat veya gün değişirse hatırlatma yeniden gönderilsin
create or replace function private.appt_reset_reminder() returns trigger language plpgsql as $$
begin
  if new.day is distinct from old.day or new.at is distinct from old.at then new.reminded_at := null; end if;
  return new;
end $$;

drop trigger if exists appt_events on public.appointments;
create trigger appt_events after insert or update of status, day, at, staff_id on public.appointments
  for each row execute function private.appt_events();
drop trigger if exists appt_reset_reminder on public.appointments;
create trigger appt_reset_reminder before update of day, at on public.appointments
  for each row execute function private.appt_reset_reminder();

-- ---------- 10 dakika önce hatırlatma (her dakika çalışır) ----------
create or replace function private.send_reminders() returns int
language plpgsql security definer set search_path = public, private as $$
declare r record; n int := 0;
begin
  for r in
    update appointments set reminded_at = now()
    where status = 'approved' and reminded_at is null
      and ((day + at) at time zone 'Europe/Istanbul') > now()
      and ((day + at) at time zone 'Europe/Istanbul') <= now() + interval '10 minutes'
    returning id
  loop
    perform private.notify('hatirlat', r.id); n := n + 1;
  end loop;
  return n;
end $$;

select cron.unschedule(jobid) from cron.job where jobname = 'thl-hatirlatma';
select cron.schedule('thl-hatirlatma', '* * * * *', 'select private.send_reminders()');

-- ---------- Haftalık kapanış: Cumartesi 23:30 (İstanbul = UTC+3 → 20:30 UTC) ----------
select cron.unschedule(jobid) from cron.job where jobname = 'thl-hafta-kapanis';
select cron.schedule('thl-hafta-kapanis', '30 20 * * 6', $$select private.notify('hafta')$$);

-- ---------- Çalışan avans yazınca yönetime bildirim ----------
create or replace function private.adv_events() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if not is_admin() then perform private.notify('avans', new.id); end if;
  return new;
end $$;
drop trigger if exists adv_events on public.advances;
create trigger adv_events after insert on public.advances for each row execute function private.adv_events();

-- GÜVENLİK: arama yolu sabit
alter function private.appt_reset_reminder() set search_path = public, private;
