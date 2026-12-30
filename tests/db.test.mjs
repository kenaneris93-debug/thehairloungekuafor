// Veritabanı şemasını gerçek bir PostgreSQL üzerinde dener.
// Supabase'in auth şeması ve rolleri basitçe taklit edilir.
// Kullanım: PGHOST=... PGPORT=... PGUSER=postgres npm run test:db
import pg from 'pg';
import { readFileSync } from 'node:fs';

const admin = new pg.Client({ database: 'postgres' });
await admin.connect();
await admin.query('drop database if exists thl_test');
await admin.query('create database thl_test');
await admin.end();
const db = new pg.Client({ database: 'thl_test' });
await db.connect();
await db.query(`do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$`);
db.exec = sql => db.query(sql);
let fails = 0;
const ok = (c, m) => { console.log((c ? 'GEÇTİ ' : 'HATA  ') + m); if (!c) fails++; };

await db.exec(`
  create schema auth;
  create table auth.users(id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as
    $$ select nullif(current_setting('test.role', true), '') $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`);
await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));

const ADMIN = '00000000-0000-0000-0000-00000000000a';
const MERT = '00000000-0000-0000-0000-00000000000b';
const EMRE = '00000000-0000-0000-0000-00000000000c';
await db.exec(`
  insert into auth.users values ('${ADMIN}','kenan@ornek.com'),('${MERT}','mert@ornek.com'),('${EMRE}','emre@ornek.com');
  insert into admins values ('${ADMIN}');
  insert into staff(name, email, sort) values ('Mert','mert@ornek.com',1),('Emre','Emre@Ornek.com',2);
`);

async function as(role, uid, sql, params) {
  await db.exec(`reset role; select set_config('test.uid', '${uid || ''}', false); set role ${role};`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role'); }
}
async function fails_(role, uid, sql, params) {
  try { await as(role, uid, sql, params); return null; } catch (e) { return e.message; }
}

// İleri bir Pazartesi (salon açık)
const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
const MON = d.toISOString().slice(0, 10);
const sun = new Date(d); sun.setDate(d.getDate() + 6);
const SUN = sun.toISOString().slice(0, 10);
const svc = (await db.query(`select id from services where name='Saç kesimi'`)).rows[0].id;
const perma = (await db.query(`select id from services where name='Yeni nesil perma'`)).rows[0].id;
const sakal = (await db.query(`select id from services where name='Sakal kesimi'`)).rows[0].id;
const mert = (await db.query(`select id from staff where name='Mert'`)).rows[0].id;

// Herkese açık okuma
ok((await as('anon', null, `select name from services`)).rows.length === 10, 'Ziyaretçi hizmet listesini görür');
ok(!!(await fails_('anon', null, `select email from staff`)), 'Ziyaretçi çalışan e-postalarını göremez');
ok((await as('anon', null, `select name from staff`)).rows.length === 2, 'Ziyaretçi çalışan isimlerini görür');

// Randevu talebi
const r1 = await as('anon', null, `select request_appointment('Ali Veli','0532 111 22 33',$1,$2,$3,'10:00',true) id`, [svc, mert, MON]);
ok(!!r1.rows[0].id, 'Ziyaretçi randevu talebi gönderir');
ok((await as('anon', null, `select * from appointments`)).rows.length === 0, 'Ziyaretçi randevuları göremez');
ok((await as('anon', null, `select * from busy_slots($1,$1)`, [MON])).rows.length === 0, 'Bekleyen talep takvime girmez');
ok(!!(await fails_('anon', null, `select request_appointment('X Y','0532 111 22 34',$1,$2,$3,'10:00',false)`, [svc, mert, SUN])), 'Pazar günü talep reddedilir');
ok(!!(await fails_('anon', null, `select request_appointment('X Y','0532 111 22 34',$1,$2,$3,'20:30',false)`, [svc, mert, MON])), 'Kapanışı aşan talep reddedilir');
ok(!!(await fails_('anon', null, `update appointments set status='approved'`)) || (await db.query(`select status from appointments`)).rows[0].status === 'pending', 'Ziyaretçi randevu onaylayamaz');
const r2 = await as('anon', null, `select request_appointment('Can Kaya','0532 111 22 35',$1,$2,$3,'10:00',false) id`, [sakal, mert, MON]);
ok(!!(await fails_('authenticated', MERT, `select approve_appointment($1)`, [r1.rows[0].id])), 'Çalışan randevu onaylayamaz');

// Yönetim onayı
await as('authenticated', ADMIN, `select approve_appointment($1)`, [r1.rows[0].id]);
ok((await as('anon', null, `select * from busy_slots($1,$1)`, [MON])).rows.length === 1, 'Onaylanan randevu takvime girer');
ok(!!(await fails_('authenticated', ADMIN, `select approve_appointment($1)`, [r2.rows[0].id])), 'Çakışan ikinci talep onaylanamaz');
ok(!!(await fails_('anon', null, `select request_appointment('Z Z','0532 111 22 36',$1,$2,$3,'10:30',false)`, [svc, mert, MON])), 'Onaylı saate yeni talep alınmaz');
const any = await as('anon', null, `select request_appointment('Fark Etmez','0532 111 22 37',$1,null,$2,'10:00',false) id`, [svc, MON]);
const anyStaff = (await db.query(`select s.name from appointments a join staff s on s.id=a.staff_id where a.id=$1`, [any.rows[0].id])).rows[0].name;
ok(anyStaff === 'Emre', '"Fark etmez" seçilince boş berbere atanır');

// Çalışan hesabı bağlama
const c1 = await as('authenticated', EMRE, `select claim_staff() id`);
ok(!!c1.rows[0].id, 'Çalışan e-postasıyla (büyük-küçük harf farkına rağmen) hesabına bağlanır');
await as('authenticated', MERT, `select claim_staff()`);

// Adisyon
ok(!!(await fails_('anon', null, `select open_ticket('A','0532',false,$1)`, [JSON.stringify([{ service_id: svc }])])), 'Ziyaretçi adisyon açamaz');
const t1 = await as('authenticated', MERT, `select open_ticket('Ali Veli','0532 111 22 33',true,$1) id`, [JSON.stringify([{ service_id: svc, price: 1 }, { service_id: perma, price: 6000 }])]);
const items = (await db.query(`select service_name, price from ticket_items where ticket_id=$1 order by service_name`, [t1.rows[0].id])).rows;
ok(items.find(i => i.service_name === 'Saç kesimi').price === 1200, 'Sabit fiyatlı hizmette çalışan fiyatı değiştiremez');
ok(items.find(i => i.service_name === 'Yeni nesil perma').price === 6000, 'Aralıklı hizmette girilen fiyat kaydedilir');
ok(!!(await fails_('authenticated', MERT, `select open_ticket('B','0532',false,$1)`, [JSON.stringify([{ service_id: perma, price: 9000 }])])), 'Aralık dışı fiyat reddedilir');
{
  const own = await as('authenticated', MERT, `select my_staff_id() id`);
  const other = (await db.query(`select id from staff where id <> $1 and active limit 1`, [own.rows[0].id])).rows[0].id;
  const t = await as('authenticated', ADMIN, `select open_ticket('Kasa Müşteri','0532 999 88 77',false,$1,null,$2) id`, [JSON.stringify([{ service_id: svc }]), other]);
  const r = (await db.query(`select staff_id from tickets where id=$1`, [t.rows[0].id])).rows[0];
  ok(r.staff_id === other, 'Yönetici berber adına adisyon açar');
  const t2 = await as('authenticated', MERT, `select open_ticket('Sahte','0532 999 88 77',false,$1,null,$2) id`, [JSON.stringify([{ service_id: svc }]), other]);
  ok((await db.query(`select staff_id from tickets where id=$1`, [t2.rows[0].id])).rows[0].staff_id === own.rows[0].id, 'Çalışan başka berber adına açamaz (kendi adına düşer)');
  ok(!!(await fails_('authenticated', ADMIN, `select open_ticket('X','0532',false,$1)`, [JSON.stringify([{ service_id: svc }])])), 'Yönetici berber seçmeden açamaz');
  await db.query(`delete from tickets where id = any($1)`, [[t.rows[0].id, t2.rows[0].id]]);
}
{
  const ap = (await db.query(`insert into appointments(customer_name, phone, service_id, service_name, staff_id, day, at, duration, status, consent)
    select 'Kasa Randevu','0532 777 66 55', s.id, s.name, st.id, salon_today() + 20, '15:00', 30, 'approved', true from services s, staff st where s.id=$1 and st.id <> $2 and st.active limit 1 returning id, staff_id`,
    [svc, (await as('authenticated', MERT, `select my_staff_id() id`)).rows[0].id])).rows[0];
  ok(!!(await fails_('authenticated', MERT, `select checkout_appointment($1,'Nakit',900)`, [ap.id])), 'Çalışan randevudan adisyon kapatamaz');
  ok(!!(await fails_('anon', null, `select checkout_appointment($1,'Nakit',900)`, [ap.id])), 'Ziyaretçi randevudan adisyon kapatamaz');
  const ct = await as('authenticated', ADMIN, `select checkout_appointment($1,'Kart',900) id`, [ap.id]);
  const row = (await db.query(`select t.staff_id, t.status, t.pay, i.price from tickets t join ticket_items i on i.ticket_id=t.id where t.id=$1`, [ct.rows[0].id])).rows[0];
  ok(row.staff_id === ap.staff_id && row.status === 'closed' && row.pay === 'Kart' && row.price === 900, 'Randevudan adisyon kapanır, ciro randevunun berberine yazılır');
  ok(!!(await fails_('authenticated', ADMIN, `select checkout_appointment($1,'Nakit',900)`, [ap.id])), 'Aynı randevu iki kez kapatılamaz');
  await db.query(`delete from tickets where id=$1`, [ct.rows[0].id]);
  await db.query(`delete from appointments where id=$1`, [ap.id]);
}
{
  ok(!!(await fails_('authenticated', MERT, `select * from customer_list('')`)), 'Çalışan müşteri listesini göremez');
  ok(!!(await fails_('anon', null, `select * from customer_list('')`)), 'Ziyaretçi müşteri listesini göremez');
  const L = (await as('authenticated', ADMIN, `select * from customer_list('')`)).rows;
  const ali = L.find(c => c.key === '5321112233');
  ok(ali && ali.appts >= 1 && ali.name, 'Müşteri listesi telefonla birleştirir');
  ok((await as('authenticated', ADMIN, `select * from customer_list('111 22')`)).rows.some(c => c.key === '5321112233'), 'Telefonla arama');
  ok((await as('authenticated', ADMIN, `select * from customer_list('ali')`)).rows.some(c => c.key === '5321112233'), 'İsimle arama');
  const H = (await as('authenticated', ADMIN, `select * from customer_history('5321112233')`)).rows;
  ok(H.length >= 1, 'Müşteri geçmişi listelenir');
  ok(!!(await fails_('authenticated', MERT, `select forget_customer('5321112233')`)), 'Çalışan müşteri silemez');
}
ok((await as('authenticated', EMRE, `select * from tickets`)).rows.length === 0, 'Çalışan başkasının adisyonunu göremez');
ok((await as('authenticated', MERT, `select * from tickets`)).rows.length === 1, 'Çalışan kendi adisyonunu görür');
ok(!!(await fails_('authenticated', MERT, `select close_ticket($1,'Kart','[]')`, [t1.rows[0].id])), 'Çalışan adisyonu kapatamaz');
await as('authenticated', MERT, `update tickets set status='closed'`);
ok((await db.query(`select status from tickets`)).rows[0].status === 'open', 'Çalışan adisyon durumunu doğrudan değiştiremez');
const itemId = (await db.query(`select id from ticket_items where ticket_id=$1 and service_name='Saç kesimi'`, [t1.rows[0].id])).rows[0].id;
await as('authenticated', ADMIN, `select close_ticket($1,'Nakit',$2)`, [t1.rows[0].id, JSON.stringify([{ id: itemId, price: 1000 }])]);
const closed = (await db.query(`select t.status, t.pay, sum(i.price)::int total, sum(i.list_price)::int list from tickets t join ticket_items i on i.ticket_id=t.id group by t.id`)).rows[0];
ok(closed.status === 'closed' && closed.pay === 'Nakit' && closed.total === 7000 && closed.list === 7200, 'Yönetim ücreti değiştirip adisyonu kapatır, liste fiyatı saklanır');
ok(!!(await fails_('authenticated', ADMIN, `select close_ticket($1,'Kart','[]')`, [t1.rows[0].id])), 'Kapalı adisyon tekrar kapatılamaz');

// Takvimden randevu
const emre = (await db.query(`select id from staff where name='Emre'`)).rows[0].id;
ok(!!(await fails_('authenticated', MERT, `select save_appointment(null,'A B','',$1,$2,$3,'18:00',false)`, [svc, emre, MON])), 'Çalışan başka berberin takvimine randevu yazamaz');
const own = await as('authenticated', MERT, `select save_appointment(null,'Kendi Müşterim','',$1,$2,$3,'18:00',false) id`, [svc, mert, MON]);
ok(!!own.rows[0].id, 'Çalışan kendi takvimine randevu yazar');
ok(!!(await fails_('authenticated', EMRE, `select cancel_appointment($1)`, [own.rows[0].id])), 'Çalışan başkasının randevusunu silemez');
await as('authenticated', MERT, `select cancel_appointment($1)`, [own.rows[0].id]);
ok((await db.query(`select status from appointments where id=$1`, [own.rows[0].id])).rows[0].status === 'cancelled', 'Çalışan kendi randevusunu siler, saat boşa çıkar');
ok(!!(await fails_('anon', null, `select cancel_appointment($1)`, [own.rows[0].id])), 'Ziyaretçi randevu silemez');
const nw = await as('authenticated', ADMIN, `select save_appointment(null,'Telefon Müşterisi','',$1,$2,$3,'21:30',false) id`, [svc, mert, MON]);
ok((await db.query(`select status from appointments where id=$1`, [nw.rows[0].id])).rows[0].status === 'approved', 'Yönetimin yazdığı randevu doğrudan onaylı girer (mesai dışı da olabilir)');
ok(!!(await fails_('authenticated', ADMIN, `select save_appointment(null,'Ikinci','',$1,$2,$3,'22:00',false)`, [svc, mert, MON])), 'Takvimde çakışan randevu engellenir');
await as('authenticated', ADMIN, `select save_appointment($4,'Telefon Müşterisi','0532 000 00 00',$1,$2,$3,'22:30',true)`, [svc, mert, MON, nw.rows[0].id]);
const moved = (await db.query(`select at::text, phone from appointments where id=$1`, [nw.rows[0].id])).rows[0];
ok(moved.at === '22:30:00' && moved.phone === '0532 000 00 00', 'Randevu saati ve bilgileri takvimden değiştirilir');

// Ciro raporu
ok(!!(await fails_('authenticated', MERT, `select * from revenue_report(now() - interval '1 day')`)), 'Çalışan salon cirosunu göremez');
const rep = (await as('authenticated', ADMIN, `select * from revenue_report(now() - interval '1 day')`)).rows;
ok(rep.length === 1 && rep[0].total === 7000 && rep[0].card === 0 && rep[0].list_total === 7200 && rep[0].tickets === 1, 'Yönetim ciro raporunu doğru alır');

// Ayarlar
await as('authenticated', MERT, `update services set price=1 where id=$1`, [svc]);
ok((await db.query(`select price from services where id=$1`, [svc])).rows[0].price === 1200, 'Çalışan fiyat değiştiremez');
await as('authenticated', ADMIN, `update services set price=1300 where id=$1`, [svc]);
ok((await db.query(`select price from services where id=$1`, [svc])).rows[0].price === 1300, 'Yönetim fiyat değiştirir');

// Spam sınırı
for (const t of ['13:00', '14:00']) await as('anon', null, `select request_appointment('S P','0555 999 88 77',$1,null,$2,$3,false)`, [sakal, MON, t]);
await as('anon', null, `select request_appointment('S P','0555 999 88 77',$1,null,$2,'15:00',false)`, [sakal, MON]);
ok(!!(await fails_('anon', null, `select request_appointment('S P','0555 999 88 77',$1,null,$2,'16:00',false)`, [sakal, MON])), 'Aynı numaradan 3\'ten fazla bekleyen talep engellenir');

// Aynı randevudan ikinci adisyon açılamaz
{
  const sid = (await as('authenticated', MERT, `select my_staff_id() id`)).rows[0].id;
  const ap = (await db.query(`insert into appointments(customer_name, phone, service_id, service_name, staff_id, day, at, duration, status)
    values ('Tek Adisyon','0532 555 44 33',$1,'Saç kesimi',$2, salon_today() + 21, '11:00', 30, 'approved') returning id`, [svc, sid])).rows[0].id;
  await as('authenticated', MERT, `select open_ticket('Tek Adisyon','',false,$1,$2)`, [JSON.stringify([{ service_id: svc }]), ap]);
  const e = await fails_('authenticated', MERT, `select open_ticket('Tek Adisyon','',false,$1,$2)`, [JSON.stringify([{ service_id: svc }]), ap]);
  ok(e && e.includes('zaten açılmış'), 'Aynı randevudan ikinci adisyon açılamaz (anlaşılır mesaj)');
  ok(!(await fails_('authenticated', MERT, `select open_ticket('Telefonsuz','',false,$1)`, [JSON.stringify([{ service_id: svc }])])), 'Çalışan telefonsuz adisyon açabilir');
  await db.query(`delete from tickets where appointment_id=$1 or customer_name='Telefonsuz'`, [ap]); await db.query(`delete from appointments where id=$1`, [ap]);
}

// Müşteri önerisi
{
  const r = (await as('authenticated', MERT, `select * from customer_suggest('ali')`)).rows;
  ok(r.some(c => c.key === '5321112233' && c.phone), 'Çalışan isimle müşteri önerisi alır');
  ok((await as('authenticated', ADMIN, `select * from customer_suggest('111 22')`)).rows.some(c => c.key === '5321112233'), 'Telefonla öneri');
  ok((await as('authenticated', ADMIN, `select * from customer_suggest('a')`)).rows.length === 0, 'Tek harfle öneri yok');
  ok(!!(await fails_('anon', null, `select * from customer_suggest('ali')`)), 'Ziyaretçi öneri alamaz');
  ok(!!(await fails_('authenticated', '00000000-0000-0000-0000-0000000000ff', `select * from customer_suggest('ali')`)), 'Yetkisiz hesap öneri alamaz');
}

// WhatsApp mesaj durumu: yalnızca yönetim işaretler, saat değişince sıfırlanır
{
  const sid = (await as('authenticated', MERT, `select my_staff_id() id`)).rows[0].id;
  const ap = (await db.query(`insert into appointments(customer_name, phone, service_id, service_name, staff_id, day, at, duration, status)
    values ('Mesaj Test','0532 999 88 77',$1,'Saç kesimi',$2, salon_today() + 22, '12:00', 30, 'approved') returning id`, [svc, sid])).rows[0].id;
  ok(!!(await fails_('authenticated', MERT, `select mark_wa($1,'ok')`, [ap])), 'Çalışan mesaj durumunu işaretleyemez');
  await as('authenticated', ADMIN, `select mark_wa($1,'ok')`, [ap]);
  ok((await db.query(`select wa_sent from appointments where id=$1`, [ap])).rows[0].wa_sent === 'ok', 'Yönetim gönderildi işaretler');
  await db.query(`update appointments set at='13:00' where id=$1`, [ap]);
  ok((await db.query(`select wa_sent from appointments where id=$1`, [ap])).rows[0].wa_sent === null, 'Saat değişince yeni mesaj gerekir');
  await db.query(`delete from appointments where id=$1`, [ap]);
}

// KVKK silme: kişisel veri gider, ciro kalır
{
  const before = (await as('authenticated', ADMIN, `select coalesce(sum(total),0)::int s from revenue_report(now() - interval '30 days')`)).rows[0].s;
  const n = (await as('authenticated', ADMIN, `select forget_customer('5321112233') n`)).rows[0].n;
  ok(n > 0, 'Müşteri kayıtları anonimleştirilir');
  ok((await db.query(`select count(*)::int c from appointments where phone_key(phone)='5321112233' union all select count(*)::int from tickets where phone_key(phone)='5321112233'`)).rows.every(r => r.c === 0), 'Telefon hiçbir kayıtta kalmaz');
  const after = (await as('authenticated', ADMIN, `select coalesce(sum(total),0)::int s from revenue_report(now() - interval '30 days')`)).rows[0].s;
  ok(before === after, 'Ciro korunur');
}

// Kasa: gider, gün kapanışı, haftalık rapor
{
  const sid = (await as('authenticated', MERT, `select my_staff_id() id`)).rows[0].id;
  ok(!!(await fails_('authenticated', MERT, `insert into expenses(amount, category) values (100,'Mutfak')`)), 'Çalışan gider giremez');
  ok(!!(await fails_('authenticated', MERT, `select week_report()`)), 'Çalışan haftalık raporu göremez');
  ok(!!(await fails_('anon', null, `select week_report()`)), 'Ziyaretçi haftalık raporu göremez');
  await as('authenticated', ADMIN, `insert into expenses(amount, category, pay) values (300,'Mutfak','Nakit'),(1000,'Malzeme','Kart')`);
  const t = (await as('authenticated', MERT, `select open_ticket('Kasa Test','',false,$1) id`, [JSON.stringify([{ service_id: svc }])])).rows[0].id;
  ok(!!(await fails_('authenticated', ADMIN, `select close_day()`)), 'Açık adisyon varken gün kapatılamaz');
  await as('authenticated', ADMIN, `select close_ticket($1,'Nakit','[]')`, [t]);
  const w = (await as('authenticated', ADMIN, `select week_report() r`)).rows[0].r;
  ok(w.exp_total === 1300 && w.exp_card === 1000, 'Haftalık rapor giderleri toplar');
  ok(w.net === w.total - 1300 && w.cash_net === w.cash - 300, 'Kalan ve kasadaki nakit doğru');
  ok(w.staff.some(x => x.id === sid && x.total > 0), 'Berber cirosu raporda');
  // servis rolü (zamanlanmış bildirim) raporu okuyabilir
  await db.exec(`select set_config('test.role','service_role',false)`);
  ok(!(await fails_('authenticated', null, `select week_report()`)), 'Zamanlanmış görev raporu okuyabilir');
  await db.exec(`select set_config('test.role','',false)`);
  const c = (await as('authenticated', ADMIN, `select close_day() r`)).rows[0].r;
  ok(c.total === w.total, 'Gün kapanışı özeti saklanır');
  ok(!!(await fails_('authenticated', ADMIN, `insert into expenses(amount, category) values (50,'Diğer')`)), 'Kapanan güne gider eklenemez');
  ok(!!(await fails_('authenticated', ADMIN, `delete from expenses where amount=300`)), 'Kapanan günün gideri silinemez');
  const t2 = (await as('authenticated', MERT, `select open_ticket('Geç Müşteri','',false,$1) id`, [JSON.stringify([{ service_id: svc }])])).rows[0].id;
  ok(!!(await fails_('authenticated', ADMIN, `select close_ticket($1,'Kart','[]')`, [t2])), 'Kapanan güne adisyon kapatılamaz');
  ok(!!(await fails_('authenticated', ADMIN, `select close_day()`)), 'Gün iki kez kapatılamaz');
  await as('authenticated', ADMIN, `select reopen_day(salon_today())`);
  ok(!(await fails_('authenticated', ADMIN, `select close_ticket($1,'Kart','[]')`, [t2])), 'Gün yeniden açılınca adisyon kapatılır');
}

// Müşteri notu
{
  await as('authenticated', MERT, `select save_note('0532 777 66 55','Yanlar 0 numara')`);
  ok((await as('authenticated', ADMIN, `select get_note('+90 532 777 66 55') n`)).rows[0].n === 'Yanlar 0 numara', 'Not telefon anahtarıyla bulunur');
  ok(!!(await fails_('anon', null, `select get_note('0532 777 66 55')`)), 'Ziyaretçi notu göremez');
  ok(!!(await fails_('authenticated', '00000000-0000-0000-0000-0000000000ff', `select save_note('0532 777 66 55','x')`)), 'Yetkisiz hesap not yazamaz');
  ok((await as('authenticated', MERT, `select * from customer_notes`)).rows.length === 0, 'Not tablosu doğrudan okunamaz');
  await as('authenticated', ADMIN, `select forget_customer('5327776655')`);
  ok((await db.query(`select count(*)::int c from customer_notes`)).rows[0].c === 0, 'KVKK silmede not da silinir');
}

// Özel kapalı gün
{
  const day = (await db.query(`select (salon_today() + case when extract(dow from salon_today() + 9) = 0 then 10 else 9 end)::text d`)).rows[0].d;
  await db.query(`update settings set closed_days = $1`, [JSON.stringify([day])]);
  const e = await fails_('anon', null, `select request_appointment('Bayram Müşteri','0532 444 33 22',$1,null,$2,'11:00',false)`, [svc, day]);
  ok(!!e && /kapalı/.test(e), 'Kapalı güne siteden randevu alınmaz');
  await db.query(`update settings set closed_days = '[]'`);
}

// Gelmedi işareti ve iptal kaydı
{
  const me = (await as('authenticated', MERT, `select my_staff_id() id`)).rows[0].id;
  const today = (await db.query(`select salon_today()::text d`)).rows[0].d;
  const tom = (await db.query(`select (salon_today() + 1)::text d`)).rows[0].d;
  const a = (await as('authenticated', MERT, `select save_appointment(null,'Gelmeyen Adam','0532 555 00 11',$1,$2,$3,'08:00',false) id`, [svc, me, today])).rows[0].id;
  const b = (await as('authenticated', MERT, `select save_appointment(null,'Yarınki Adam','0532 555 00 12',$1,$2,$3,'08:00',false) id`, [svc, me, tom])).rows[0].id;
  ok(!!(await fails_('authenticated', MERT, `select set_noshow($1,true)`, [b])), 'İleri tarihli randevu gelmedi işaretlenemez');
  ok(!!(await fails_('authenticated', EMRE, `select set_noshow($1,true)`, [a])), 'Başka berber gelmedi işaretleyemez');
  await as('authenticated', MERT, `select set_noshow($1,true)`, [a]);
  ok((await as('authenticated', MERT, `select status from appointments where id=$1`, [a])).rows[0]?.status === 'noshow', 'Berber kendi gelmeyenini görür');
  const nc = (await as('authenticated', MERT, `select * from noshow_counts() where key='5325550011'`)).rows[0];
  ok(nc && nc.n === 1, 'Gelmedi sayısı telefona göre sayılır');
  ok((await as('authenticated', ADMIN, `select noshows from customer_list('Gelmeyen')`)).rows[0]?.noshows === 1, 'Müşteri listesinde gelmedi sayısı');
  ok(!!(await fails_('anon', null, `select * from noshow_counts()`)), 'Ziyaretçi gelmedi sayısını göremez');
  await as('authenticated', MERT, `select set_noshow($1,false)`, [a]);
  ok((await db.query(`select status from appointments where id=$1`, [a])).rows[0].status === 'approved', 'Gelmedi geri alınır');
  await as('authenticated', MERT, `select cancel_appointment($1)`, [b]);
  const c = (await db.query(`select cancelled_at, cancelled_by from appointments where id=$1`, [b])).rows[0];
  ok(!!c.cancelled_at && c.cancelled_by === MERT, 'İptal zamanı ve iptal eden kaydedilir');
}

// Borç
{
  const me = (await as('authenticated', MERT, `select my_staff_id() id`)).rows[0].id;
  const items = JSON.stringify([{ service_id: svc }]);
  const t1 = (await as('authenticated', MERT, `select open_ticket('Borçlu Bey','0532 888 77 66',false,$1) id`, [items])).rows[0].id;
  ok(!!(await fails_('authenticated', MERT, `select close_ticket($1,'Borç','[]')`, [t1])), 'Personel borç yazamaz');
  await as('authenticated', ADMIN, `select close_ticket($1,'Borç','[]')`, [t1]);
  const t2 = (await as('authenticated', MERT, `select open_ticket('Borçlu Bey','0532 888 77 66',false,$1) id`, [items])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Borç','[]')`, [t2]);
  const t3 = (await as('authenticated', MERT, `select open_ticket('Telefonsuz','',false,$1) id`, [items])).rows[0].id;
  ok(!!(await fails_('authenticated', ADMIN, `select close_ticket($1,'Borç','[]')`, [t3])), 'Telefonsuz müşteriye borç yazılmaz');
  await as('authenticated', ADMIN, `select close_ticket($1,'Nakit','[]')`, [t3]);
  const price = (await db.query(`select price from services where id=$1`, [svc])).rows[0].price;
  const L = (await as('authenticated', ADMIN, `select * from debt_list() where key='5328887766'`)).rows[0];
  ok(L && L.debt === 2 * price && L.tickets === 2, 'Borç listesinde toplam ve adisyon sayısı');
  const k = (await as('authenticated', MERT, `select * from debt_keys() where key='5328887766'`)).rows[0];
  ok(k && k.debt === null, 'Personel borçluyu görür, tutarı görmez');
  ok(!!(await fails_('anon', null, `select * from debt_keys()`)), 'Ziyaretçi borçluları göremez');
  const today = (await db.query(`select salon_today()::text d`)).rows[0].d;
  const before = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  ok(before.debt >= 2 * price && before.total === before.cash + before.card, 'Borç yazılan ciroya ve kasaya girmez');
  const rr = (await as('authenticated', ADMIN, `select * from revenue_report(now() - interval '1 day')`)).rows.find(r => r.staff_id === me);
  ok(rr && rr.debt >= 2 * price, 'Berber raporunda borç yazılan ayrıca görünür');
  ok(!!(await fails_('authenticated', ADMIN, `select pay_debt('5328887766',$1,'Nakit')`, [2 * price + 1])), 'Borçtan fazla tahsilat olmaz');
  ok(!!(await fails_('authenticated', MERT, `select pay_debt('5328887766',100,'Nakit')`)), 'Personel tahsilat yapamaz');
  ok(!!(await fails_('authenticated', ADMIN, `select forget_customer('5328887766')`)), 'Borçlu müşteri silinemez');
  await as('authenticated', ADMIN, `select pay_debt('5328887766',$1,'Nakit')`, [price]);
  const mid = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  ok(mid.cash === before.cash + price && mid.debt_in === price, 'Tahsilat o günün nakit kasasına girer');
  ok(mid.total === before.total + price && mid.net === before.net + price, 'Tahsilat o günün cirosuna girer');
  const ms = mid.staff.find(x => x.id === me), bs = before.staff.find(x => x.id === me);
  ok(ms.total === bs.total + price, 'Tahsilat borcu yazılan berberin cirosuna girer');
  const dpl = (await as('authenticated', ADMIN, `select * from debt_paid_list($1,$1)`, [today])).rows.find(r => r.amount === price);
  ok(dpl && dpl.name && dpl.staff_ids.includes(me), 'Borç ödemesi listede müşteri adı ve berberiyle görünür');
  ok(!!(await fails_('authenticated', MERT, `select * from debt_paid_list($1,$1)`, [today])), 'Çalışan borç ödemesi listesini göremez');
  const dtp = (await as('authenticated', ADMIN, `select coalesce(sum(paid),0)::int s from debt_ticket_paid(array(select id from tickets where pay = 'Borç' and phone_key(phone) = '5328887766'))`)).rows[0].s;
  ok(dtp === price, 'Adisyon başına ödenen borç doğru');
  ok((await as('authenticated', ADMIN, `select * from customer_history('5328887766')`)).rows.some(h => h.kind === 'tahsilat' && h.amount === price), 'Müşteri geçmişinde borç ödemesi görünür');
  ok(!!(await fails_('authenticated', MERT, `select * from debt_ticket_paid(array[]::uuid[])`)), 'Çalışan adisyon borç ödemesini göremez');
  ok(!!(await fails_('authenticated', MERT, `select * from appt_ticket_info(current_date)`)), 'Çalışan randevu adisyon özetini göremez');
  const rr2 = (await as('authenticated', ADMIN, `select * from revenue_report(now() - interval '1 day')`)).rows.find(r => r.staff_id === me);
  ok(rr2.total === rr.total + price, 'Ciro sekmesinde berber cirosu tahsilatla artar');
  const myc = (await as('authenticated', MERT, `select coalesce(sum(amount),0)::int s from my_collections(now() - interval '1 day')`)).rows[0].s;
  ok(myc === price, 'Çalışan kendi tahsilatını görür');
  ok(!!(await fails_('anon', null, `select * from my_collections(now())`)), 'Ziyaretçi tahsilat göremez');
  await as('authenticated', ADMIN, `select pay_debt('5328887766',$1,'Kart')`, [price]);
  ok((await as('authenticated', ADMIN, `select * from debt_list() where key='5328887766'`)).rows.length === 0, 'Borç bitince listeden çıkar');
}

// Borç tahsilatı birden fazla berbere: en eski borç önce kapanır
{
  const items = JSON.stringify([{ service_id: svc }]);
  const mert = (await db.query(`select id from staff where name='Mert'`)).rows[0].id;
  const emre = (await db.query(`select id from staff where name='Emre'`)).rows[0].id;
  const price = (await db.query(`select price from services where id=$1`, [svc])).rows[0].price;
  const a1 = (await as('authenticated', ADMIN, `select open_ticket('İki Berber','0532 444 55 66',false,$1,null,$2) id`, [items, emre])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Borç','[]')`, [a1]);
  const a2 = (await as('authenticated', ADMIN, `select open_ticket('İki Berber','0532 444 55 66',false,$1,null,$2) id`, [items, mert])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Borç','[]')`, [a2]);
  const today = (await db.query(`select salon_today()::text d`)).rows[0].d;
  const b = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  await as('authenticated', ADMIN, `select pay_debt('5324445566',$1,'Nakit')`, [price + 100]);
  const a = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  const d = id => a.staff.find(x => x.id === id).total - b.staff.find(x => x.id === id).total;
  ok(d(emre) === price && d(mert) === 100, 'Kısmi tahsilat önce en eski borcun berberine, kalanı sonrakine yazılır');
  await as('authenticated', ADMIN, `select pay_debt('5324445566',$1,'Kart')`, [price - 100]);
}

// Uzun süredir gelmeyenler
{
  const items = JSON.stringify([{ service_id: svc }]);
  const t = (await as('authenticated', MERT, `select open_ticket('Eski Müşteri','0532 101 20 30',true,$1) id`, [items])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Nakit','[]')`, [t]);
  ok((await as('authenticated', ADMIN, `select * from lapsed_customers(45) where key='5321012030'`)).rows.length === 0, 'Yeni gelen müşteri listede yok');
  await db.query(`update tickets set closed_at = now() - interval '60 days' where id=$1`, [t]);
  const r = (await as('authenticated', ADMIN, `select * from lapsed_customers(45) where key='5321012030'`)).rows[0];
  ok(r && r.days >= 59 && r.consent === true, '60 gündür gelmeyen listede');
  ok(!!(await fails_('authenticated', MERT, `select * from lapsed_customers(45)`)), 'Personel listeyi göremez');
}

// Adisyon bugünkü randevuya kendiliğinden bağlanır
{
  const me = (await as('authenticated', MERT, `select my_staff_id() id`)).rows[0].id;
  const today = (await db.query(`select salon_today()::text d`)).rows[0].d;
  const a = (await as('authenticated', MERT, `select save_appointment(null,'Bağlanan Bey','0532 404 50 60',$1,$2,$3,'23:00',false) id`, [svc, me, today])).rows[0].id;
  const t = (await as('authenticated', MERT, `select open_ticket('Bağlanan Bey','+90 532 404 50 60',false,$1) id`, [JSON.stringify([{ service_id: svc }])])).rows[0].id;
  ok((await db.query(`select appointment_id from tickets where id=$1`, [t])).rows[0].appointment_id === a, 'Adisyon aynı telefonlu bugünkü randevuya bağlanır');
  { const ai = (await as('authenticated', ADMIN, `select * from appt_ticket_info($1)`, [today])).rows.find(r => r.appointment_id === a);
    ok(ai && ai.status === 'open' && ai.tot > 0, 'Yaklaşan randevu adisyon özeti (durum, tutar) tek sorguda gelir'); }
  const t2 = (await as('authenticated', MERT, `select open_ticket('Bağlanan Bey','0532 404 50 60',false,$1) id`, [JSON.stringify([{ service_id: svc }])])).rows[0].id;
  ok((await db.query(`select appointment_id from tickets where id=$1`, [t2])).rows[0].appointment_id === null, 'İkinci adisyon aynı randevuya bağlanmaz');
}

// Kapalı adisyon düzeltme
{
  const items = JSON.stringify([{ service_id: svc }]);
  const t = (await as('authenticated', MERT, `select open_ticket('Düzeltilen','0532 606 70 80',false,$1) id`, [items])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Nakit','[]')`, [t]);
  const it = (await db.query(`select id from ticket_items where ticket_id=$1`, [t])).rows[0].id;
  ok(!!(await fails_('authenticated', MERT, `select edit_ticket($1,'Kart',null,$2)`, [t, JSON.stringify([{ id: it, price: 5 }])])), 'Personel kapalı adisyonu düzeltemez');
  await as('authenticated', ADMIN, `select edit_ticket($1,'Kart',null,$2)`, [t, JSON.stringify([{ id: it, price: 750 }])]);
  const r = (await db.query(`select t.pay, i.price, t.edited_at from tickets t join ticket_items i on i.ticket_id=t.id where t.id=$1`, [t])).rows[0];
  ok(r.pay === 'Kart' && r.price === 750 && !!r.edited_at, 'Yönetim fiyatı ve ödeme şeklini düzeltir');
  ok(!!(await fails_('authenticated', MERT, `select delete_ticket($1)`, [t])), 'Personel adisyon silemez');
  await as('authenticated', ADMIN, `select delete_ticket($1)`, [t]);
  ok((await db.query(`select count(*)::int c from tickets where id=$1`, [t])).rows[0].c === 0, 'Yönetim kapalı adisyonu siler');
}

// Avans
{
  const mert = (await db.query(`select id from staff where name='Mert'`)).rows[0].id;
  const emre = (await db.query(`select id from staff where name='Emre'`)).rows[0].id;
  await as('authenticated', ADMIN, `insert into advances(staff_id, amount, note) values ($1, 1000, 'kira'), ($2, 700, '')`, [mert, emre]);
  await as('authenticated', ADMIN, `insert into advances(staff_id, amount, pay) values ($1, 300, 'Kart')`, [mert]);
  ok(!!(await fails_('authenticated', MERT, `insert into advances(staff_id, amount) values ($1, 500)`, [emre])), 'Çalışan başkası adına avans yazamaz');
  ok(!!(await fails_('authenticated', MERT, `insert into advances(staff_id, amount, day) values ($1, 500, salon_today() - 3)`, [mert])), 'Çalışan geçmiş tarihe avans yazamaz');
  await as('authenticated', MERT, `insert into advances(staff_id, amount, note) values ($1, 250, 'yol')`, [mert]);
  ok((await db.query(`select count(*)::int c from advances where staff_id=$1 and amount=250`, [mert])).rows[0].c === 1, 'Çalışan kendi adına bugüne avans yazar');
  ok((await as('authenticated', MERT, `delete from advances where amount=250 returning id`)).rows.length === 0, 'Çalışan kendi yazdığı avansı da silemez');
  await db.query(`delete from advances where amount=250`);
  const mine = (await as('authenticated', MERT, `select staff_id, amount from advances`)).rows;
  ok(mine.length === 2 && mine.every(r => r.staff_id === mert), 'Çalışan sadece kendi avanslarını görür');
  ok((await as('authenticated', ADMIN, `select count(*)::int c from advances`)).rows[0].c === 3, 'Yönetici tüm avansları görür');
  ok((await as('anon', null, `select count(*)::int c from advances`).catch(() => ({ rows: [{ c: 0 }] }))).rows[0].c === 0, 'Ziyaretçi avans göremez');
  const before = (await as('authenticated', ADMIN, `select period_report(salon_today(), salon_today()) r`)).rows[0].r;
  ok(before.adv_total === 2000 && before.adv_cash === 1700 && before.adv_card === 300, 'Raporda avans toplamı doğru');
  const ms = before.staff.find(x => x.id === mert);
  ok(ms && ms.adv === 1300, 'Raporda berber bazında avans doğru');
  ok(before.cash_net === before.cash - before.exp_cash - 1700 && before.net === before.total - before.exp_total - 2000, 'Avans kasadan ve netten düşülür');
  const del = (await as('authenticated', MERT, `delete from advances returning id`)).rows;
  ok(del.length === 0, 'Çalışan avans silemez');
  await as('authenticated', ADMIN, `delete from advances`);
  ok((await db.query(`select count(*)::int c from advances`)).rows[0].c === 0, 'Yönetici avans siler');
}

// Müşteri bilgilerini düzelt
{
  const items = JSON.stringify([{ service_id: svc }]);
  const t = (await as('authenticated', MERT, `select open_ticket('ahmet yilmaz','0533 100 20 30',false,$1) id`, [items])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Borç','[]')`, [t]);
  await as('authenticated', ADMIN, `select save_note('0533 100 20 30','kısa kesim')`);
  await as('authenticated', ADMIN, `select pay_debt('5331002030', 100, 'Nakit')`);
  ok(!!(await fails_('authenticated', MERT, `select edit_customer('5331002030','Ahmet Yılmaz','0533 100 20 30',true)`)), 'Personel müşteri bilgisi değiştiremez');
  await as('authenticated', ADMIN, `select edit_customer('5331002030','Ahmet Yılmaz','0533 100 20 30',true)`);
  const r = (await db.query(`select customer_name, consent from tickets where id=$1`, [t])).rows[0];
  ok(r.customer_name === 'Ahmet Yılmaz' && r.consent === true, 'Yönetim adı ve mesaj iznini düzeltir');
  const nk = (await as('authenticated', ADMIN, `select edit_customer('5331002030','Ahmet Yılmaz','0533 999 88 77',true) k`)).rows[0].k;
  const note = (await db.query(`select note from customer_notes where key='5339998877'`)).rows[0]?.note;
  const dp = (await db.query(`select count(*)::int c from debt_payments where key='5339998877'`)).rows[0].c;
  ok(nk === '5339998877' && note === 'kısa kesim' && dp === 1, 'Telefon değişince not ve borç tahsilatı yeni numaraya taşınır');
  const bal = (await as('authenticated', ADMIN, `select debt from debt_list() where key='5339998877'`)).rows[0]?.debt;
  ok(bal > 0, 'Borç bakiyesi yeni numarada devam eder');
  const t2 = (await as('authenticated', MERT, `select open_ticket('Başka Kişi','0544 111 22 33',false,$1) id`, [items])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Nakit','[]')`, [t2]);
  const e = await fails_('authenticated', ADMIN, `select edit_customer('5339998877','Ahmet Yılmaz','0544 111 22 33',true)`);
  ok(!!e && e.includes('BIRLESTIR:Başka Kişi'), 'Başka müşterinin numarasına geçiş onaysız reddedilir');
  await as('authenticated', ADMIN, `select edit_customer('5339998877','Ahmet Yılmaz','0544 111 22 33',true,true)`);
  ok((await db.query(`select count(distinct customer_name)::int c from tickets where phone_key(phone)='5441112233'`)).rows[0].c === 1, 'Onaylı birleştirmede tek müşteri olur');
}

// Yedek: müşteri notlarını toplu okuma yalnızca yönetimde
{
  await as('authenticated', ADMIN, `select save_note('0533 222 11 00','yedek testi')`);
  ok((await as('authenticated', ADMIN, `select count(*)::int c from customer_notes`)).rows[0].c >= 1, 'Yönetim notları toplu okuyabilir');
  ok((await as('authenticated', MERT, `select count(*)::int c from customer_notes`)).rows[0].c === 0, 'Personel notları toplu okuyamaz');
}

// Güvenlik: ziyaretçi çalışan e-postalarını göremez
{
  ok(!!(await fails_('anon', null, `select email from staff`)), 'Ziyaretçi çalışan e-postasını okuyamaz');
  ok(!!(await fails_('anon', null, `select user_id from staff`)), 'Ziyaretçi çalışan kullanıcı kimliğini okuyamaz');
  ok((await as('anon', null, `select id, name, title, start_time, end_time, off_day, sort from staff where active order by sort`)).rows.length >= 1, 'Site çalışan listesini (ad, unvan, saat) okuyabilir');
  ok((await as('authenticated', ADMIN, `select email from staff limit 1`)).rows.length === 1, 'Yönetim e-postaları görür');
}

// Havale, günlük döküm, haftalık ödeme
{
  const items = JSON.stringify([{ service_id: svc }]);
  const mert = (await db.query(`select id from staff where name='Mert'`)).rows[0].id;
  const emre = (await db.query(`select id from staff where name='Emre'`)).rows[0].id;
  const price = (await db.query(`select price from services where id=$1`, [svc])).rows[0].price;
  const today = (await db.query(`select salon_today()::text d`)).rows[0].d;
  const b = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  const h = (await as('authenticated', MERT, `select open_ticket('Havaleci','0532 777 00 11',false,$1) id`, [items])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Havale','[]')`, [h]);
  await as('authenticated', ADMIN, `insert into expenses(amount, category, pay) values (300, 'Kira', 'Havale')`);
  await as('authenticated', ADMIN, `insert into advances(staff_id, amount, pay) values ($1, 200, 'Havale')`, [mert]);
  const a = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  ok(a.havale === b.havale + price && a.cash === b.cash && a.card === b.card, 'Havale adisyon ayrı toplanır, kasaya girmez');
  ok(a.total === a.cash + a.card + a.havale, 'Ciro = nakit + kart + havale');
  ok(a.exp_havale === b.exp_havale + 300 && a.exp_cash === b.exp_cash && a.cash_net === b.cash_net, 'Havale gider ve avans kasa nakitten düşmez');
  ok(a.net === b.net + price - 300 - 200, 'Havale net hesabına girer');
  const dt = (await as('authenticated', MERT, `select open_ticket('Havale Borçlu','0532 777 00 22',false,$1) id`, [items])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Borç','[]')`, [dt]);
  await as('authenticated', ADMIN, `select pay_debt('5327770022',$1,'Havale')`, [price]);
  const c = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  ok(c.havale === a.havale + price && c.debt_in >= price, 'Borç havaleyle tahsil edilebilir');
  const d = (await as('authenticated', ADMIN, `select * from daily_report($1,$1) where staff_id=$2`, [today, mert])).rows[0];
  const pm = c.staff.find(x => x.id === mert);
  ok(d && d.total === pm.total && d.havale >= 2 * price, 'Günlük döküm berber cirosu raporla aynı');
  const dsum = (await as('authenticated', ADMIN, `select coalesce(sum(total),0)::int s from daily_report($1,$1)`, [today])).rows[0].s;
  ok(dsum === c.total, 'Günlük döküm toplamı salon cirosuna eşit');
  ok(!!(await fails_('authenticated', MERT, `select * from daily_report($1,$1)`, [today])), 'Personel günlük dökümü göremez');
  // Haftalık ödeme
  const mon = (await db.query(`select date_trunc('week', salon_today())::date::text m`)).rows[0].m;
  ok(!!(await fails_('authenticated', MERT, `select * from week_pay($1)`, [mon])), 'Personel haftalık hesabı göremez');
  ok(!!(await fails_('authenticated', MERT, `select * from staff_pay_settings`)) || (await as('authenticated', MERT, `select * from staff_pay_settings`)).rows.length === 0, 'Personel ücret ayarlarını göremez');
  await as('authenticated', ADMIN, `insert into staff_pay_settings(staff_id, weekly_wage, share_pct) values ($1, 5000, 10)`, [mert]);
  const w = (await as('authenticated', ADMIN, `select * from week_pay($1) where staff_id=$2`, [mon, mert])).rows[0];
  ok(w.earned === 5000 + Math.round(w.ciro * 0.1) && w.payable === w.earned - w.adv, 'Hakediş = sabit + ciro payı, ödenecek = hakediş − avans');
  const we = (await as('authenticated', ADMIN, `select * from week_pay($1) where staff_id=$2`, [mon, emre])).rows[0];
  ok(we && we.earned === null && we.payable === null, 'Ayarı olmayan çalışanda tutar elle girilir');
  const e0 = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  const pid = (await as('authenticated', ADMIN, `select pay_staff($1,$2,$3,'Nakit','') id`, [mert, mon, w.payable])).rows[0].id;
  const e1 = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  ok(e1.exp_total === e0.exp_total + w.payable && e1.exp_by_cat.some(x => x.category === 'Maaş ve prim'), 'Ödeme "Maaş ve prim" gideri olarak yazılır');
  ok(!!(await fails_('authenticated', ADMIN, `select pay_staff($1,$2,100,'Nakit','')`, [mert, mon])), 'Aynı hafta iki kez ödenemez');
  ok(!!(await fails_('authenticated', MERT, `select pay_staff($1,$2,100,'Nakit','')`, [emre, mon])), 'Personel ödeme yapamaz');
  ok((await as('authenticated', MERT, `select count(*)::int c from staff_payments`)).rows[0].c === 1, 'Çalışan kendi ödemesini görür');
  ok((await as('authenticated', EMRE, `select count(*)::int c from staff_payments`)).rows[0].c === 0, 'Çalışan başkasının ödemesini görmez');
  ok((await as('authenticated', ADMIN, `select paid_amount from week_pay($1) where staff_id=$2`, [mon, mert])).rows[0].paid_amount === w.payable, 'Haftalık hesapta ödendi görünür');
  await as('authenticated', ADMIN, `select unpay_staff($1)`, [pid]);
  const e2 = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  ok(e2.exp_total === e0.exp_total && (await db.query(`select count(*)::int c from staff_payments`)).rows[0].c === 0, 'Ödeme geri alınınca gider de silinir');
}

// ---------- Saat kapatma (çalışanın özel işi) ----------
console.log('\nSaat kapatma');
{
  const ids = Object.fromEntries((await db.query(`select name, id from staff`)).rows.map(r => [r.name, r.id]));
  const mert = ids.Mert, emre = ids.Emre;
  const ins = `insert into time_blocks(staff_id, day, at, duration, note) values ($1,$2,$3,$4,'banka') returning id`;
  const b1 = (await as('authenticated', MERT, ins, [mert, MON, '12:00', 60])).rows[0].id;
  ok(!!b1, 'Çalışan kendi saatini kapatabilir');
  const busy = (await as('anon', null, `select * from busy_slots($1,$1) where staff_id=$2 and at='12:00'`, [MON, mert])).rows;
  ok(busy.length === 1 && busy[0].duration === 60, 'Kapatılan saat sitede dolu görünür');
  ok(/dolu/.test(await fails_('anon', null, `select request_appointment('Web Müşteri','0532 444 55 66',$1,$2,$3,'12:30',false)`, [svc, mert, MON]) || ''), 'Kapalı saate web talebi alınmaz');
  ok(!(await fails_('anon', null, `select request_appointment('Web Müşteri','0532 444 55 66',$1,$2,$3,'14:00',false)`, [svc, mert, MON])), 'Kapalı olmayan saate talep alınır');
  ok(!!(await fails_('authenticated', MERT, ins, [emre, MON, '10:00', 30])), 'Çalışan başkasının saatini kapatamaz');
  ok(!!(await fails_('authenticated', MERT, ins, [mert, '2020-01-06', '10:00', 30])), 'Geçmiş güne saat kapatılamaz');
  ok((await as('authenticated', EMRE, `select count(*)::int c from time_blocks where id=$1`, [b1])).rows[0].c === 0, 'Başka çalışan kapatılan saati görmez');
  await as('authenticated', EMRE, `delete from time_blocks where id=$1`, [b1]);
  ok((await db.query(`select count(*)::int c from time_blocks where id=$1`, [b1])).rows[0].c === 1, 'Başka çalışan silemez');
  ok((await as('authenticated', ADMIN, `select count(*)::int c from time_blocks`)).rows[0].c >= 1, 'Yönetim tüm kapatmaları görür');
  const ap = (await as('authenticated', ADMIN, `select save_appointment(null,'Onaylı Müşteri','0532 444 77 88',$1,$2,$3,'16:00',false) id`, [svc, mert, MON])).rows[0].id;
  ok(/onaylı randevu/.test(await fails_('authenticated', MERT, ins, [mert, MON, '15:30', 60]) || ''), 'Onaylı randevunun üstüne saat kapatılamaz');
  await as('authenticated', MERT, `delete from time_blocks where id=$1`, [b1]);
  ok((await db.query(`select count(*)::int c from time_blocks where id=$1`, [b1])).rows[0].c === 0, 'Çalışan kendi kapatmasını kaldırabilir');
  await as('authenticated', ADMIN, `update appointments set wa_remind = day || ' ' || at where id=$1`, [ap]);
  ok((await db.query(`select wa_remind from appointments where id=$1`, [ap])).rows[0].wa_remind.startsWith(MON), 'Hatırlatma işareti yönetimce kaydedilir');
}

// ---------- Gider kategorileri ----------
console.log('\nGider kategorileri');
{
  ok((await as('authenticated', ADMIN, `select count(*)::int c from expense_categories`)).rows[0].c >= 6, 'Varsayılan kategoriler var');
  await as('authenticated', ADMIN, `insert into expense_categories(name, sort) values ('Temizlik', 7)`);
  await as('authenticated', ADMIN, `delete from expense_categories where name='Mutfak'`);
  const L = (await as('authenticated', ADMIN, `select name from expense_categories`)).rows.map(r => r.name);
  ok(L.includes('Temizlik') && !L.includes('Mutfak'), 'Yönetim kategori ekler ve siler');
  ok((await as('authenticated', MERT, `select count(*)::int c from expense_categories`)).rows[0].c === 0, 'Personel kategorileri görmez');
  ok(!!(await fails_('authenticated', MERT, `insert into expense_categories(name) values ('X')`)), 'Personel kategori ekleyemez');
  ok(!!(await fails_('anon', null, `select * from expense_categories`)), 'Ziyaretçi kategorileri göremez');
}

// ---------- Ürün satışı ----------
console.log('\nÜrün satışı');
{
  const mert = (await db.query(`select id from staff where name='Mert'`)).rows[0].id;
  const today = (await db.query(`select salon_today()::text d`)).rows[0].d;
  const mon = (await db.query(`select date_trunc('week', salon_today())::date::text m`)).rows[0].m;
  const price = (await db.query(`select price from services where id=$1`, [svc])).rows[0].price;
  const wax = (await as('authenticated', ADMIN, `insert into products(name, price, cost, stock) values ('Wax', 300, 120, 5) returning id`)).rows[0].id;
  ok(!!(await fails_('authenticated', MERT, `insert into products(name, price) values ('X', 1)`)), 'Personel ürün ekleyemez');
  ok((await as('authenticated', MERT, `select name, price, stock from products where active`)).rows.length === 1, 'Personel ürün listesini görür');
  ok(!!(await fails_('authenticated', MERT, `select cost from products`)), 'Personel alış fiyatını göremez');
  ok(!!(await fails_('anon', null, `select name from products`)), 'Ziyaretçi ürünleri göremez');
  ok((await as('authenticated', ADMIN, `select * from product_list()`)).rows[0].cost === 120, 'Yönetim alış fiyatını görür');
  ok((await as('authenticated', MERT, `select * from product_list()`)).rows.length === 0, 'Personel product_list ile maliyet göremez');
  const b = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  const wb = (await as('authenticated', ADMIN, `select * from week_pay($1) where staff_id=$2`, [mon, mert])).rows[0];
  // Hizmet + ürün adisyonu
  const t1 = (await as('authenticated', MERT, `select open_ticket('Ürünlü','0532 555 44 33',false,$1) id`, [JSON.stringify([{ service_id: svc }, { product_id: wax, price: 1 }])])).rows[0].id;
  const it = (await db.query(`select service_name, price, product_id from ticket_items where ticket_id=$1 and product_id is not null`, [t1])).rows[0];
  ok(it && it.service_name === 'Wax' && it.price === 300, 'Personel ürün ekler, fiyatı değiştiremez');
  // Sadece ürün, adsız
  const t2 = (await as('authenticated', MERT, `select open_ticket('','',false,$1) id`, [JSON.stringify([{ product_id: wax }])])).rows[0].id;
  ok((await db.query(`select customer_name from tickets where id=$1`, [t2])).rows[0].customer_name === 'Ürün satışı', 'Sadece ürün satışı adsız açılır');
  ok(!!(await fails_('authenticated', MERT, `select open_ticket('','',false,$1)`, [JSON.stringify([{ service_id: svc }])])), 'Hizmette müşteri adı yine zorunlu');
  // Açık adisyona ekle/çıkar
  const i3 = (await as('authenticated', MERT, `select add_ticket_product($1,$2) id`, [t1, wax])).rows[0].id;
  ok(!!(await fails_('authenticated', EMRE, `select add_ticket_product($1,$2)`, [t1, wax])), 'Başkasının adisyonuna ürün eklenemez');
  await as('authenticated', MERT, `select remove_ticket_product($1)`, [i3]);
  ok((await db.query(`select count(*)::int c from ticket_items where ticket_id=$1`, [t1])).rows[0].c === 2, 'Açık adisyondan ürün çıkarılır');
  ok(!!(await fails_('authenticated', MERT, `select remove_ticket_product((select id from ticket_items where ticket_id=$1))`, [t2])), 'Tek kalem çıkarılamaz');
  ok((await db.query(`select stock from products where id=$1`, [wax])).rows[0].stock === 5, 'Açık adisyonda stok düşmez');
  await as('authenticated', ADMIN, `select close_ticket($1,'Nakit','[]')`, [t1]);
  await as('authenticated', ADMIN, `select close_ticket($1,'Kart','[]')`, [t2]);
  ok((await db.query(`select stock from products where id=$1`, [wax])).rows[0].stock === 3, 'Kapanınca stok düşer');
  ok(!!(await fails_('authenticated', MERT, `select add_ticket_product($1,$2)`, [t1, wax])), 'Kapalı adisyona ürün eklenmez');
  const a = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  const pb = b.staff.find(x => x.id === mert), pa = a.staff.find(x => x.id === mert);
  ok(a.total === b.total + price + 600 && a.urun === (b.urun || 0) + 600, 'Salon toplamı hizmet + ürün, ürün ayrı görünür');
  ok(a.hizmet === a.total - a.urun, 'Hizmet = toplam − ürün');
  ok(pa.total === pb.total + price && pa.urun === (pb.urun || 0) + 600, 'Berber cirosuna ürün girmez, ayrı yazılır');
  const wa = (await as('authenticated', ADMIN, `select * from week_pay($1) where staff_id=$2`, [mon, mert])).rows[0];
  ok(wa.ciro === wb.ciro + price, 'Haftalık hakediş cirosuna ürün girmez');
  const dr = (await as('authenticated', ADMIN, `select coalesce(sum(total),0)::int s, coalesce(sum(urun),0)::int u from daily_report($1,$1)`, [today])).rows[0];
  ok(dr.s === a.total && dr.u === a.urun, 'Günlük döküm ürün toplamı rapora eşit');
  const rr = (await as('authenticated', ADMIN, `select coalesce(sum(total),0)::int s, coalesce(sum(urun),0)::int u from revenue_report(now() - interval '1 day')`)).rows[0];
  ok(rr.u >= 600 && rr.s >= rr.u, 'Ciro sekmesi ürün tutarını ayrı verir');
  const pr = (await as('authenticated', ADMIN, `select * from product_report($1,$1)`, [today])).rows[0];
  ok(pr.qty === 2 && pr.total === 600 && pr.cost === 240 && pr.stock === 3, 'Ürün raporu adet, tutar, maliyet, stok');
  ok(!!(await fails_('authenticated', MERT, `select * from product_report($1,$1)`, [today])), 'Personel ürün raporunu göremez');
  // Borçla ürün: tahsilatta orantılı ürün payı
  const t4 = (await as('authenticated', MERT, `select open_ticket('Ürün Borçlu','0532 555 99 88',false,$1) id`, [JSON.stringify([{ service_id: svc }, { product_id: wax }])])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Borç','[]')`, [t4]);
  const c0 = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  await as('authenticated', ADMIN, `select pay_debt('5325559988',$1,'Nakit')`, [price + 300]);
  const c1 = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  ok(c1.urun === c0.urun + 300 && c1.total === c0.total + price + 300, 'Borç tahsilatında ürün payı ayrılır');
  const mc = (await as('authenticated', MERT, `select coalesce(sum(urun),0)::int u from my_collections(now() - interval '1 day')`)).rows[0].u;
  ok(mc >= 300, 'Personel tahsilatlarında ürün payı görünür');
  // Silince stok geri
  await as('authenticated', ADMIN, `select delete_ticket($1)`, [t2]);
  ok((await db.query(`select stock from products where id=$1`, [wax])).rows[0].stock === 3, 'Kapalı ürün adisyonu silinince stok geri eklenir');
}

// ---------- Ürün tutarı (listesiz) ----------
console.log('\nÜrün tutarı');
{
  const mert = (await db.query(`select id from staff where name='Mert'`)).rows[0].id;
  const today = (await db.query(`select salon_today()::text d`)).rows[0].d;
  const price = (await db.query(`select price from services where id=$1`, [svc])).rows[0].price;
  const b = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  const t = (await as('authenticated', MERT, `select open_ticket('Tutar','',false,$1) id`, [JSON.stringify([{ service_id: svc }, { urun: 750 }])])).rows[0].id;
  const t2 = (await as('authenticated', MERT, `select open_ticket('','',false,$1) id`, [JSON.stringify([{ urun: 200 }])])).rows[0].id;
  ok(!!(await fails_('authenticated', MERT, `select open_ticket('','',false,$1)`, [JSON.stringify([{ urun: 0 }])])), 'Sıfır ürün tutarı reddedilir');
  await as('authenticated', MERT, `select add_ticket_amount($1, 100)`, [t]);
  ok(!!(await fails_('authenticated', EMRE, `select add_ticket_amount($1, 100)`, [t])), 'Başkasının adisyonuna tutar eklenemez');
  await as('authenticated', ADMIN, `select close_ticket($1,'Nakit','[]')`, [t]);
  await as('authenticated', ADMIN, `select close_ticket($1,'Nakit','[]')`, [t2]);
  const a = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  const pb = b.staff.find(x => x.id === mert), pa = a.staff.find(x => x.id === mert);
  ok(a.urun === b.urun + 1050 && a.total === b.total + price + 1050, 'Ürün tutarı salon toplamında ayrı');
  ok(pa.total === pb.total + price && pa.urun === pb.urun + 1050, 'Ürün tutarı berber cirosuna girmez');
  const ap2 = (await db.query(`insert into appointments(customer_name, phone, service_id, service_name, staff_id, day, at, duration, status, consent)
    values ('Ürünlü Randevu','0532 777 66 99', $1, 'Saç kesimi', $2, salon_today() + 21, '16:00', 30, 'approved', false) returning id`, [svc, mert])).rows[0].id;
  const c0 = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  const ck = (await as('authenticated', ADMIN, `select checkout_appointment($1,'Nakit',1000,350) id`, [ap2])).rows[0].id;
  const c1 = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [today])).rows[0].r;
  ok((await db.query(`select count(*)::int c from ticket_items where ticket_id=$1`, [ck])).rows[0].c === 2 && c1.urun === c0.urun + 350 && c1.staff.find(x => x.id === mert).total === c0.staff.find(x => x.id === mert).total + 1000, 'Randevudan kapatırken ürün tutarı ayrı yazılır');
  ok((await as('authenticated', ADMIN, `select count(*)::int c from product_list() where active`)).rows[0].c === (await db.query(`select count(*)::int c from products where active`)).rows[0].c, 'Genel ürün kaydı listede görünmez');
}

// ---------- Randevuda birden fazla işlem ----------
console.log('\nÇoklu işlem');
{
  const mert = (await db.query(`select id from staff where name='Mert'`)).rows[0].id;
  const S1 = (await db.query(`select price, duration from services where id=$1`, [svc])).rows[0];
  const S2 = (await db.query(`select price, duration from services where id=$1`, [sakal])).rows[0];
  const d = (await db.query(`select (salon_today() + 30)::text d`)).rows[0].d;
  const id = (await as('authenticated', MERT, `select save_appointment(null,'Baba Oğul','0532 444 33 22',$1,$2,$3,'11:00',false,$4) id`, [svc, mert, d, [svc, sakal]])).rows[0].id;
  const ap = (await db.query(`select service_name, duration, extra_services from appointments where id=$1`, [id])).rows[0];
  ok(ap.duration === 2 * S1.duration + S2.duration, 'Süre işlemlerin toplamı');
  ok(ap.service_name === 'Saç kesimi ×2 + Sakal kesimi', 'Etiket: ' + ap.service_name);
  ok(!!(await fails_('authenticated', ADMIN, `select save_appointment(null,'Çakışan','',$1,$2,$3,$4,false)`, [svc, mert, d, `11:${String(2 * S1.duration - 60 + 10).padStart(2, '0')}`])) || 2 * S1.duration < 70, 'Toplam süre çakışma kontrolünde kullanılır');
  const one = (await as('authenticated', ADMIN, `select save_appointment(null,'Tek İşlem','',$1,$2,$3,'18:00',false) id`, [svc, mert, d])).rows[0].id;
  ok((await db.query(`select extra_services, duration from appointments where id=$1`, [one])).rows[0].duration === S1.duration, 'Ek işlemsiz randevu eskisi gibi');
  ok(!!(await fails_('authenticated', ADMIN, `select checkout_appointment($1,'Nakit',0,0,$2)`, [id, [1000]])), 'Fiyat sayısı uyuşmazsa reddedilir');
  const tk = (await as('authenticated', ADMIN, `select checkout_appointment($1,'Nakit',0,0,$2) id`, [id, [1000, 800, 500]])).rows[0].id;
  const it = (await db.query(`select service_name, price from ticket_items where ticket_id=$1 order by price desc`, [tk])).rows;
  ok(it.length === 3 && it.map(x => x.price).join() === '1000,800,500' && it[0].service_name === 'Saç kesimi', 'Her işlem ayrı kalem, kendi fiyatıyla');
  const tk1 = (await as('authenticated', ADMIN, `select checkout_appointment($1,'Kart',$2) id`, [one, S1.price])).rows[0].id;
  const d2 = (await db.query(`select (salon_today() + case when extract(dow from salon_today() + 12) = 0 then 13 else 12 end)::text d`)).rows[0].d;
  const rq = (await as('anon', null, `select request_appointment('Site Baba','0532 444 33 77',$1,$2,$3,'14:00',false,$4) id`, [svc, mert, d2, [svc]])).rows[0].id;
  const ra = (await db.query(`select duration, service_name, status from appointments where id=$1`, [rq])).rows[0];
  ok(ra.duration === 2 * S1.duration && ra.service_name === 'Saç kesimi ×2' && ra.status === 'pending', 'Siteden iki saç kesimi talebi');
  ok(!!(await fails_('anon', null, `select request_appointment('Fazla','0532 444 33 78',$1,null,$2,'16:00',false,$3)`, [svc, d2, [svc, svc, svc, svc]])), 'Siteden en fazla 4 işlem');
  ok((await as('anon', null, `select request_appointment('Tek Site','0532 444 33 79',$1,null,$2,'17:00',false) id`, [svc, d2])).rows.length === 1, 'Siteden tek işlem eskisi gibi');
  ok((await db.query(`select count(*)::int c from ticket_items where ticket_id=$1`, [tk1])).rows[0].c === 1, 'Tek işlem eski çağrıyla kapanır');
}

// ---------- Borç defteri düzeltme ----------
console.log('\nBorç düzeltme');
{
  const items = JSON.stringify([{ service_id: svc }]);
  const price = (await db.query(`select price from services where id=$1`, [svc])).rows[0].price;
  const today = (await db.query(`select salon_today()::text d`)).rows[0].d;
  const t1 = (await as('authenticated', MERT, `select open_ticket('Düzelt Borç','0532 123 45 67',false,$1) id`, [items])).rows[0].id;
  await as('authenticated', ADMIN, `select close_ticket($1,'Borç','[]')`, [t1]);
  const it = (await db.query(`select id from ticket_items where ticket_id=$1`, [t1])).rows[0].id;
  const D0 = (await as('authenticated', ADMIN, `select debt_detail('5321234567') r`)).rows[0].r;
  ok(D0.tickets.length === 1 && D0.tickets[0].ticket_items.length === 1 && D0.payments.length === 0, 'Borç detayı adisyonları ve tahsilatları getirir');
  ok(!!(await fails_('authenticated', MERT, `select debt_detail('5321234567')`)), 'Personel borç detayını göremez');
  await as('authenticated', ADMIN, `select pay_debt('5321234567', 300, 'Nakit')`);
  ok(!!(await fails_('authenticated', ADMIN, `select edit_ticket($1,'Borç',null,$2)`, [t1, JSON.stringify([{ id: it, price: 200 }])])), 'Borç tahsil edilenin altına düşürülemez');
  ok(!!(await fails_('authenticated', ADMIN, `select delete_ticket($1)`, [t1])), 'Tahsilatı olan borç adisyonu silinemez');
  await as('authenticated', ADMIN, `select edit_ticket($1,'Borç',null,$2)`, [t1, JSON.stringify([{ id: it, price: 500 }])]);
  ok((await as('authenticated', ADMIN, `select debt from debt_list() where key='5321234567'`)).rows[0].debt === 200, 'Borç tutarı düzeltilir (500 − 300 tahsilat = 200)');
  // Gün kapalıyken borçta kalan düzeltme serbest, ödeme şekli değişimi değil
  await db.query(`insert into day_closings(day, totals) values ($1, '{}') on conflict do nothing`, [today]);
  await as('authenticated', ADMIN, `select edit_ticket($1,'Borç',null,$2)`, [t1, JSON.stringify([{ id: it, price: 600 }])]);
  ok((await as('authenticated', ADMIN, `select debt from debt_list() where key='5321234567'`)).rows[0].debt === 300, 'Kapalı günde borç tutarı düzeltilir');
  ok(!!(await fails_('authenticated', ADMIN, `select edit_ticket($1,'Nakit',null,'[]')`, [t1])), 'Kapalı günde borç nakde çevrilemez');
  const pid = (await db.query(`select id from debt_payments where key='5321234567'`)).rows[0].id;
  ok(!!(await fails_('authenticated', ADMIN, `select undo_debt_payment($1)`, [pid])), 'Kapalı günün tahsilatı geri alınamaz');
  await db.query(`delete from day_closings where day=$1`, [today]);
  ok(!!(await fails_('authenticated', MERT, `select undo_debt_payment($1)`, [pid])), 'Personel tahsilat geri alamaz');
  await as('authenticated', ADMIN, `select undo_debt_payment($1)`, [pid]);
  ok((await as('authenticated', ADMIN, `select debt from debt_list() where key='5321234567'`)).rows[0].debt === 600, 'Tahsilat geri alınınca borç geri gelir');
  await as('authenticated', ADMIN, `select delete_ticket($1)`, [t1]);
  ok((await as('authenticated', ADMIN, `select count(*)::int c from debt_list() where key='5321234567'`)).rows[0].c === 0, 'Yanlış borç adisyonu silinir');
}

console.log('\nSadakat (5. gelişte hediye)');
{
  const P = '0532 999 88 77';
  const gift = (await db.query(`insert into services(name, price, duration, sort) values ('Saç bakımı', 1000, 30, 99) returning id`)).rows[0].id;
  await db.query(`update services set loyalty = (name = 'Saç kesimi')`);
  await db.query(`update settings set loyalty = jsonb_build_object('on', true, 'from', (salon_today() - 30)::text, 'to', (salon_today() + 30)::text, 'every', 5, 'gift', $1::text) where id = 1`, [gift]);
  const visit = async (sv, phone = P) => {
    const t = (await as('authenticated', MERT, `select open_ticket('Sadık Müşteri',$2,true,$1) id`, [JSON.stringify([{ service_id: sv }]), phone])).rows[0].id;
    await as('authenticated', ADMIN, `select close_ticket($1,'Nakit','[]')`, [t]);
    return t;
  };
  const st = async (phone = P) => (await as('authenticated', MERT, `select loyalty_status($1) r`, [phone])).rows[0].r;
  for (let i = 0; i < 4; i++) await visit(svc);
  await visit(sakal);
  let s0 = await st();
  ok(s0.visits === 4 && s0.avail === 1 && s0.every === 5 && s0.gift === 'Saç bakımı', 'Sadece saç kesimli gelişler sayılır (4 geliş, 5.de hediye hakkı)');
  ok(!!(await fails_('anon', null, `select loyalty_status($1)`, [P])), 'Ziyaretçi sadakat durumunu göremez');
  const ts = (await as('authenticated', MERT, `select open_ticket('Sadık Müşteri',$2,true,$1) id`, [JSON.stringify([{ service_id: sakal }]), P])).rows[0].id;
  ok(!!(await fails_('authenticated', MERT, `select add_gift($1)`, [ts])), 'Sadece sakal gelişinde hediye verilmez');
  await as('authenticated', ADMIN, `select delete_ticket($1)`, [ts]);
  const t5 = (await as('authenticated', MERT, `select open_ticket('Sadık Müşteri',$2,true,$1) id`, [JSON.stringify([{ service_id: svc }]), P])).rows[0].id;
  ok(!!(await fails_('authenticated', EMRE, `select add_gift($1)`, [t5])), 'Başka berber bu adisyona hediye ekleyemez');
  const lo = (await as('authenticated', MERT, `select * from loyalty_open() where ticket_id=$1`, [t5])).rows[0];
  ok(lo && lo.avail === 1 && lo.eligible && !lo.has_gift, 'Açık adisyonda hediye hakkı görünür');
  await as('authenticated', MERT, `select add_gift($1)`, [t5]);
  ok(!!(await fails_('authenticated', MERT, `select add_gift($1)`, [t5])), 'Aynı adisyona ikinci hediye eklenmez');
  await as('authenticated', MERT, `select remove_gift($1)`, [t5]);
  await as('authenticated', MERT, `select add_gift($1)`, [t5]);
  const gi = (await db.query(`select service_name, price, list_price, gift from ticket_items where ticket_id=$1 and gift`, [t5])).rows;
  ok(gi.length === 1 && gi[0].price === 0 && gi[0].list_price === 0 && gi[0].service_name === 'Saç bakımı', 'Hediye 0 ₺ kalem olarak eklenir');
  await as('authenticated', ADMIN, `select close_ticket($1,'Kart','[]')`, [t5]);
  s0 = await st();
  ok(s0.visits === 5 && s0.used === 1 && s0.avail === 0, 'Hediye kullanılınca hak sıfırlanır, 5. geliş de sayılır');
  for (let i = 0; i < 4; i++) await visit(svc);
  ok((await st()).avail === 1, 'Döngü devam eder (10. gelişte yeni hediye)');
  // Randevudan kapatma: 4. gelişte hediye verilmez, 5.de verilir
  const P2 = '0532 999 88 66';
  for (let i = 0; i < 3; i++) await visit(svc, P2);
  const mkAp = async () => (await db.query(`insert into appointments(customer_name, phone, service_id, service_name, staff_id, day, at, duration, status)
    values ('Randevulu Sadık', $1, $2, 'Saç kesimi', $3, salon_today(), '11:00', 30, 'approved') returning id`, [P2, svc, mert])).rows[0].id;
  const ap4 = await mkAp();
  ok(!!(await fails_('authenticated', ADMIN, `select checkout_appointment($1,'Nakit',1000,0,null,true)`, [ap4])), 'Randevudan kapatmada 4. gelişte hediye verilmez');
  await as('authenticated', ADMIN, `select checkout_appointment($1,'Nakit',1000,0,null,false)`, [ap4]);
  const ap5 = await mkAp();
  const ct = (await as('authenticated', ADMIN, `select checkout_appointment($1,'Nakit',1000,0,null,true) id`, [ap5])).rows[0].id;
  ok((await db.query(`select count(*)::int c from ticket_items where ticket_id=$1 and gift`, [ct])).rows[0].c === 1, 'Randevudan kapatmada 5. gelişte hediye eklenir');
  // Kampanya dönemi dışında hediye yok
  await db.query(`update settings set loyalty = jsonb_set(jsonb_set(loyalty, '{from}', to_jsonb((salon_today() + 10)::text)), '{to}', to_jsonb((salon_today() + 40)::text)) where id = 1`);
  const s1 = await st();
  ok(s1.active === false && s1.avail === 0 && s1.visits === 0, 'Kampanya başlamadan önceki gelişler sayılmaz');
  await db.query(`update settings set loyalty = jsonb_set(loyalty, '{on}', 'false') where id = 1`);
}


// Çakışan randevu: yine de ekle
{
  const d = MON;
  const r = await fails_('authenticated', ADMIN, `select save_appointment(null,'Ikinci','',$1,$2,$3,'22:00',false)`, [svc, mert, d]);
  ok(/başka randevusu var: Telefon Müşterisi/.test(r || ''), 'Çakışma mesajı mevcut randevunun adını verir');
  const f = await as('authenticated', ADMIN, `select save_appointment(null,'Bekleme Müşterisi','',$1,$2,$3,'22:30',false,'{}',true) id`, [svc, mert, d]);
  ok(!!f.rows[0].id, 'Yine de ekle ile çakışan randevu yazılır');
  const g = await as('authenticated', MERT, `select save_appointment(null,'Bekleme İki','',$1,$2,$3,'22:30',false,'{}',true) id`, [svc, mert, d]);
  ok(!!g.rows[0].id, 'Çalışan kendi takvimine yine de ekleyebilir');
  ok(!!(await fails_('authenticated', MERT, `select save_appointment(null,'X Y','',$1,$2,$3,'22:30',false,'{}',true)`, [svc, emre, d])), 'Yine de ekle başka berberin takvimine yazdırmaz');
}

// Ortak: hakediş hesabı yok
{
  await as('authenticated', ADMIN, `insert into staff_pay_settings(staff_id, share_pct, partner) values ($1, 60, true) on conflict (staff_id) do update set share_pct = 60, partner = true`, [mert]);
  const r = (await as('authenticated', ADMIN, `select * from week_pay(current_date) where staff_id = $1`, [mert])).rows[0];
  ok(r && r.partner === true && r.earned === null && r.payable === null, 'Ortakta hakediş ve ödenecek hesaplanmaz');
  await as('authenticated', ADMIN, `update staff_pay_settings set partner = false where staff_id = $1`, [mert]);
  const r2 = (await as('authenticated', ADMIN, `select * from week_pay(current_date) where staff_id = $1`, [mert])).rows[0];
  ok(r2.earned === (r2.weekly_wage || 0) + Math.round(r2.ciro * 0.6), 'Ciro payı %60 hesaplanır ' + JSON.stringify(r2));
  ok(!!(await fails_('authenticated', MERT, `select * from week_pay(current_date)`, [])), 'Çalışan haftalık ödeme tablosunu göremez');
}

// Cepten: ortağın kendi cebinden ödediği gider kasadan düşmez, toplam gidere girer
{
  const d = '2031-03-04';
  const b = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [d])).rows[0].r;
  ok(!!(await fails_('authenticated', ADMIN, `insert into expenses(day, amount, category, note, pay) values ($1, 500, 'Malzeme', 'x', 'Cepten')`, [d])), 'Cepten giderde ödeyen zorunlu');
  ok(!!(await fails_('authenticated', ADMIN, `insert into expenses(day, amount, category, note, pay, payer) values ($1, 500, 'Malzeme', 'x', 'Nakit', $2)`, [d, mert])), 'Nakitte ödeyen yazılmaz');
  await as('authenticated', ADMIN, `insert into expenses(day, amount, category, note, pay, payer) values ($1, 500, 'Malzeme', 'cepten test', 'Cepten', $2)`, [d, mert]);
  const a = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [d])).rows[0].r;
  ok(a.exp_total - b.exp_total === 500 && a.exp_cash === b.exp_cash && a.exp_card === b.exp_card && a.exp_havale === b.exp_havale && a.cash_net === b.cash_net, 'Cepten gider: toplama girer, kasa/kart/havaleye girmez');
  await as('authenticated', ADMIN, `insert into advances(staff_id, day, amount, pay, payer) values ($1, $2, 300, 'Cepten', $3)`, [emre, d, mert]);
  const c = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [d])).rows[0].r;
  ok(c.cash_net === b.cash_net, 'Cepten avans kasadan düşmez');
  await as('authenticated', ADMIN, `delete from expenses where note = 'cepten test'`);
  await as('authenticated', ADMIN, `delete from advances where pay = 'Cepten'`);
}

// Kasa: kart takibi, hafta/ay kilidi, çalışan telefonu
{
  const d = '2026-05-06', m = '2026-05-04', ay = '2026-05-01';
  await db.query(`delete from ticket_items where ticket_id in (select id from tickets where status = 'open')`); await db.query(`delete from tickets where status = 'open'`);
  const b = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [d])).rows[0].r;
  await as('authenticated', ADMIN, `insert into card_spends(day, amount, note) values ($1, 700, 'kart test')`, [d]);
  const a = (await as('authenticated', ADMIN, `select period_report($1,$1) r`, [d])).rows[0].r;
  ok(a.exp_total === b.exp_total && a.cash_net === b.cash_net, 'Kart harcaması gidere ve kasaya girmez');
  ok(!!(await fails_('authenticated', MERT, `insert into card_spends(day, amount) values ($1, 5)`, [d])) || (await as('authenticated', MERT, `select count(*)::int n from card_spends`)).rows[0].n === 0, 'Çalışan kart harcamasını göremez/yazamaz');
  await as('authenticated', ADMIN, `insert into expenses(day, amount, note) values ($1, 100, 'kategorisiz')`, [d]);
  ok((await db.query(`select category from expenses where note = 'kategorisiz'`)).rows[0].category === 'Diğer', 'Kategori boşsa Diğer');
  await as('authenticated', ADMIN, `select close_week($1)`, [m]);
  ok(!!(await fails_('authenticated', ADMIN, `insert into expenses(day, amount, note) values ($1, 100, 'kilit')`, [d])), 'Kapalı haftaya gider eklenemez');
  ok(!!(await fails_('authenticated', ADMIN, `select close_week($1)`, [m])), 'Hafta iki kez kapatılamaz');
  ok(!!(await fails_('authenticated', ADMIN, `select reopen_day($1)`, [d])), 'Kapalı haftada gün tek başına açılamaz');
  ok(!!(await fails_('authenticated', MERT, `select reopen_week($1)`, [m])), 'Çalışan haftayı açamaz');
  await as('authenticated', ADMIN, `select reopen_week($1)`, [m]);
  await as('authenticated', ADMIN, `insert into expenses(day, amount, note) values ($1, 100, 'kilit')`, [d]);
  ok(true, 'Hafta açılınca gider eklenir');
  await as('authenticated', ADMIN, `select close_month($1)`, [ay]);
  ok(!!(await fails_('authenticated', ADMIN, `delete from expenses where note = 'kilit'`)), 'Kapalı ayda gider silinemez');
  ok(!!(await fails_('authenticated', ADMIN, `select reopen_week($1)`, [m])), 'Kapalı aydaki hafta açılamaz');
  await as('authenticated', ADMIN, `select reopen_month($1)`, [ay]);
  await as('authenticated', ADMIN, `delete from expenses where note in ('kilit','kategorisiz')`);
  await as('authenticated', ADMIN, `insert into staff_contacts(staff_id, phone) values ($1, '05550000000')`, [mert]);
  ok((await as('authenticated', MERT, `select count(*)::int n from staff_contacts`)).rows[0].n === 0, 'Çalışan telefonları göremez');
  ok(!!(await fails_('anon', null, `select * from staff_contacts`)) || (await as('anon', null, `select count(*)::int n from staff_contacts`)).rows[0].n === 0, 'Ziyaretçi telefonları göremez');
}
// Yorum linki: geliş sayısı
{
  const ph = '0599 123 45 67';
  ok((await as('authenticated', ADMIN, `select visit_count($1) n`, [ph])).rows[0].n === 0, 'Yeni müşteri 0 geliş');
  await db.query(`insert into tickets(customer_name, phone, staff_id, status, pay, opened_at, closed_at) values ('Geliş Test', $1, $2, 'closed', 'Nakit', '2025-02-03 10:00+03', '2025-02-03 10:30+03'), ('Geliş Test', '+90 599 123 4567', $2, 'closed', 'Nakit', '2025-02-04 10:00+03', '2025-02-04 10:30+03'), ('Geliş Test', $1, $2, 'open', null, '2025-02-05 10:00+03', null)`, [ph, mert]);
  ok((await as('authenticated', ADMIN, `select visit_count($1) n`, [ph])).rows[0].n === 2, 'Geliş sayısı kapanmış adisyonları sayar (numara biçimi fark etmez)');
  ok(!!(await fails_('authenticated', MERT, `select visit_count($1)`, [ph])), 'Çalışan geliş sayısını çağıramaz');
  ok(!!(await fails_('anon', null, `select visit_count($1)`, [ph])), 'Ziyaretçi geliş sayısını çağıramaz');
  ok((await as('anon', null, `select thanks_tpl from settings`)).rows[0].thanks_tpl.includes('{ad}'), 'Teşekkür mesajı ayarı var');
  await db.query(`delete from tickets where customer_name = 'Geliş Test'`);
}
console.log(fails ? `\n${fails} test başarısız` : '\nTüm testler geçti');
await db.end();
process.exit(fails ? 1 : 0);
