# The Hair Lounge: çalışma notları ve yapılacaklar

Son güncelleme: 13 Aralık 2026. Bir sonraki oturum buradan devam eder.

## PAZARTESİ BRİFİNGİ (14 Aralık)

### 1. Ekip telefonları (önce bu)
Kenan, Gökhan ve Şadet'in telefonlarının her birinde:
1. Eski .hair ana ekran simgesini ve yer imlerini silin; o adres artık açılmıyor.
2. Tarayıcıya `thehairloungekuafor.com/calisan/` yazın (yönetim için `/yonetim/`) ve giriş yapın.
3. Panelin üstündeki düğmeyle **bildirim iznini açın**.
4. Ana ekrana ekleyin:
   - iPhone: Safari > Paylaş > Ana Ekrana Ekle. iPhone'da bildirim yalnızca ana ekrandaki uygulamadan gelir.
   - Android: Chrome > ⋮ > Ana ekrana ekle.
5. Bir deneme randevusu yazıp bildirimin geldiğini görün.

### 2. Gerçek kullanımda kontrol (13 Aralık'ta eklenenler)
- Randevular sekmesi: açık adisyonlar, köşede "+ Adisyon" ve "+ Randevu" düğmeleri (Kasa sekmesi kaldırıldı).
- **Gelmedi** düğmesi: takvimde bugünkü ya da geçmiş randevuda çıkar. Önceden gelmemiş müşteride "⚠ … kez gelmedi" uyarısı görünür.
- **Bugün iptal edilenler ve gelmeyenler** kutusu: kimin iptal ettiği yazar.
- **Borç**:
  - Adisyonda "Borç yaz" düğmesi; borç yalnızca yönetim panelinden yazılır ve telefon gerektirir.
  - Borçlu müşteride kırmızı "Borç" etiketi çıkar.
  - Müşteriler sekmesinde Borç defteri var; tahsilat Nakit veya Kart olarak girilir, kısmi ödeme kabul edilir.
  - Borç ciroya yazılır, kasaya girmez. Tahsilat, ödendiği günün kasasına girer.

### 3. Sizden karar bekleyenler
1. Ana sayfadaki Google yorumlarında "86 değerlendirme" sayısı kalsın mı, kalksın mı?
2. Tutarı şüpheli 3 kapalı adisyon var (10 ₺, 1 ₺ ve 0 ₺ saç kesimi). Bunlar deneme mi, düzeltilsin mi?
3. Berber primi: kural nedir (ör. cironun %30'u)? Kural belli olunca haftalık rapora eklenir.
4. Sırada bekleyen öneriler:
   - **Uzun süredir gelmeyenler listesi:** hazır WhatsApp mesajıyla.
   - **Randevudan adisyona tek dokunuş:** yönetim tarafında da olsun, hizmet ve fiyat kendiliğinden gelsin.

### 4. Sizin yapacaklarınız
- Instagram biyografisine `https://thehairloungekuafor.com/#randevu` linkini ekleyin; bu link randevu ekranını açar.
- Salon fotoğrafları gönderirseniz siteye eklenir.

### 5. Proje bitince (güvenlik)
- **Cloudflare API anahtarı:** 14 Aralık'ta silindi. Yayın kontrolü artık canlı siteyi açarak yapılıyor; main'e push yine otomatik yayınlanıyor.
- **Supabase erişim anahtarı:** silin.
- **Netlify anahtarı:** artık gerekmiyor, silin.

## Canlı sistem

| Ne | Nerede |
|---|---|
| Müşteri sitesi | https://thehairloungekuafor.com |
| Yönetim paneli | https://thehairloungekuafor.com/yonetim/ |
| Çalışan paneli | https://thehairloungekuafor.com/calisan/ |
| Kod | GitHub: kenaneris93-debug/thehairloungekuafor (main dalı) |
| Barındırma | Cloudflare Pages, proje `thehairloungekuafor`. main'e her push otomatik yayınlanır. |
| Alan adı | Cloudflare Registrar, zone c98a5e2708f5fc51c3cfb2d3e6338db3 |
| Veritabanı ve giriş | Supabase, proje `kvvzmktpxltkkzdxviwb` |

.hair adresi ve Netlify sitesi tamamen kaldırıldı (12 Aralık). .hair'in otomatik yenilemesi kapalı; süresi 2027-12-07'de doluyor. Google İşletme profilindeki web sitesi .com.

## Özellikler

- **Müşteri sitesi:**
  - Hizmetler ve fiyatlar, ekip, harita, çalışma saatleri, Google yorumları.
  - Online randevu talebi; talepler yönetim onayıyla kesinleşir.
  - Özel kapalı günlerde randevu alınmaz.
  - KVKK metni.
- **Yönetim paneli (Randevular, Ciro, Müşteriler, Ayarlar):**
  - **Randevular:** takvim, onay bekleyenler, açık adisyonlar, bugün iptal/gelmedi kutusu, WhatsApp mesaj kutusu.
  - **Ciro:** Bugün kutusu ve günü kapat, haftalık kapanış, gider, ciro raporu.
  - **Müşteriler:** borç defteri, müşteri listesi, notlar, KVKK silme.
  - **Ayarlar:** "Kaydet" ile kaydedilir.
- **Çalışan paneli:**
  - Kendi takvimi, randevuları, adisyon açma ve cirosu.
  - Kendi randevusunu silebilir ve değiştirebilir; silinen randevu "iptal" olarak saklanır ve yönetime bildirim gider.
  - Adisyon kapatamaz, borç yazamaz.
- **Bildirimler (Web Push):**
  - Online talep, personelin yazdığı ya da değiştirdiği randevu, iptal, randevudan 10 dk önce hatırlatma.
  - Cumartesi 23:30 haftalık kapanış: ciro, personel, gider, kalan, borç.

## Teknik notlar (geliştirici için)

- **Şema:** `supabase/schema.sql` tekrar çalıştırılabilir; canlıya Supabase Management API ile uygulanır. `supabase/push.sql` bildirim ve cron işlerini içerir.
- **Edge function `push`:** `supabase/functions/push/index.ts`.
  - Gizli değerler Supabase secrets'ta: VAPID_PUBLIC, VAPID_PRIVATE, PUSH_SECRET.
  - Gerçek adres ve sır `private.cfg` tablosunda.
- **Cron işleri:** `thl-hatirlatma` (her dakika) ve `thl-hafta-kapanis` (Cumartesi 20:30 UTC).
- **13 Aralık'ta eklenenler:**
  - Durum `appointments.status` içinde 'noshow'.
  - İptal bilgisi `cancelled_at` ve `cancelled_by` alanlarında.
  - Fonksiyonlar: set_noshow, noshow_counts.
  - Ödeme `tickets.pay` içinde 'Borç'.
  - Tablo `debt_payments`; fonksiyonlar `private.debt_balances()`, debt_list, debt_keys, pay_debt.
  - period_report artık debt, debt_in ve debt_open döndürür. Nakit ve kart, borç tahsilatlarını da içerir.
- **Testler:** `node tests/db.test.mjs` (yerel PostgreSQL 16; PGHOST, PGPORT ve PGUSER ayarlanır).
- **Derleme:** `npx vite build`.
- service_role ya da gizli anahtar hiçbir dosyaya yazılmaz.

## 15 Aralık eklemeleri
- **Avans** sekmesi (yönetim): avans yaz/sil, aylık toplam, berber bazında. Çalışan panelinde "Avanslarım": çalışan yalnızca kendi adına ve bugüne avans yazabilir, silemez; yazınca yönetime bildirim gider ("avans" bildirimi). Avans kasa nakitten ve netten düşer (period_report adv_*). Ay sonu: yalnızca kalan maaş "Maaş ve prim" gideri olarak girilmeli.
- **Yenile** hızlandı: panel + takvim verisi tek turda paralel; tekrar eden istekler paylaşılıyor; düğme "Yenileniyor…" gösteriyor ve üst üste yüklemeyi engelliyor.
- **Müşteri bilgilerini düzenle** (yalnızca yönetim, `edit_customer`): ad, telefon, mesaj izni tüm kayıtlarda; telefon değişince not ve borç tahsilatı taşınır; başka müşterinin numarasıysa onayla birleşir.
- **Yedek indir** (Ayarlar): tüm tablolar tek .xlsx (src/backup.js, fflate). Son yedek tarihi cihazda (localStorage `thl-yedek`); 7 gün geçince Ciro'da hatırlatma; Cumartesi bildiriminde hatırlatma. Supabase ücretsiz planda otomatik yedek YOK (API: backups []).
- iPhone bildirimleri 15 Aralık'ta doğrulandı (test bildirimi geldi).
- Bekleyen: Gökhan/Şadet geçici şifre değişimi (doğrulanamıyor); proje bitince Supabase erişim anahtarı silinecek.
- **Online randevu özeti** (site): "Devam · özeti gör" → ad, telefon, hizmet, berber, gün, saat; her satırda Düzelt; "Onayla ve talebi gönder". Gönderimden sonra müşteri değiştiremez (kimlik doğrulama yok), değişiklik WhatsApp'tan.
- **Şifre değiştir**: canlı 8 karakter sayacı ve eşleşme kontrolü; Supabase password_min_length = 8.

## 16 Aralık eklemeleri
- **Havale / EFT** ödeme şekli: adisyon kapatma (açık adisyon, "Aç ve kapat", takvimden kapatma, düzeltme), borç tahsilatı, gider, avans (yönetim + çalışan). Havale kasaya (nakit) girmez; raporlarda ayrı gösterilir. Veritabanı: `private.revenue_events`, yeni `period_report` / `revenue_report` (havale sütunu).
- **Ciro sekmesi alt bölümler**: Bugün · Günlük döküm · Haftalık · Giderler · Kapanan adisyonlar.
- **Günlük döküm** (`daily_report`): satır = gün, sütun = Salon + çalışanlar; Bu hafta / Geçen hafta / Bu ay / Geçen ay.
- **Haftalık çalışan ödemesi**: `week_pay`, `pay_staff`, `unpay_staff`, `staff_pay_settings` (haftalık sabit ücret ve/veya ciro %). "Ödendi" → giderlere "Maaş ve prim" (bugünün tarihiyle). Çalışan panelinde "Haftalık ödemelerim".
- Takvimde yarım saat etiketleri (13:30 vb.). Sitede her yorumda Google "G" simgesi + "Google yorumu".
- Push fonksiyonu v8: haftalık bildirimde havale.
- **Günü kapat hatırlatması**: `private.day_reminder()` her 10 dk (cron `thl-gun-kapat`). O günün kapanış saatinden 30 dk sonra gün kapatılmamışsa yönetime bir kez bildirim (tip `gun`, push v9). Kapalı / özel kapalı / kapatılmış günde gitmez.
- **Yarınki randevular** kutusu (Randevular sekmesi): bir sonraki açık günün onaylı randevuları, hazır WhatsApp hatırlatma mesajı; gönderilen `appointments.wa_remind` ile işaretlenir (randevu taşınırsa yeniden gönderilir).
- **Giderler**: liste varsayılan bugünü gösterir; tarih seçip önceki günlerin giderleri görülür, **Düzelt** ile tutar/kategori/açıklama/tarih/ödeme şekli değiştirilir. Kapatılmış güne değişiklik yapılamaz (önce günü yeniden açın).
- **Saat kapat** (takvimde, yönetim + personel): `time_blocks` tablosu. Kapatılan saat sitede dolu görünür (`busy_slots`), web talebi alınmaz (`slot_ok`). Onaylı randevunun üstüne kapatılamaz. Çalışan yalnızca kendi saatini, bugün ve sonrası için kapatır/kaldırır; yönetim hepsini görür ve kaldırabilir.
- 16 Aralık (sonra): "Yarınki randevular" hatırlatma kutusu kullanıcı isteğiyle kaldırıldı (`wa_remind` sütunu duruyor, kullanılmıyor). Avans artık **günlük** kasadan düşülmüyor (Bugün kutusu, günü kapat onayı, günlük bildirim); yalnızca **haftalık** kalan ve haftalık kasa nakdinden ve haftalık ödemeden düşer. Veritabanı `period_report` değişmedi; günlük gösterimde `cash_net + adv_cash`.
- Günlük döküm: seçilen aralığın altında **Avans** ve **Avans sonrası** satırları (salon ve çalışan başına).
- Ayarlar: hizmet sırası ↑ ↓; özel kapalı günler tarih aralığıyla (ardışık günler tek satırda, ✕ ile aralık kaldırılır). Giderler: **Kategorileri düzenle** (`expense_categories` tablosu, yalnızca yönetim). Takvim: berber seçimi günlük görünümde de çalışıyor.
- **Ürün satışı (17 Aralık)**: `products` tablosu (ad, satış, alış=`cost`, stok, aktif, sıra). Personel yalnızca `id,name,price,stock,active,sort,created_at` sütunlarını okur (alış fiyatı kapalı); yönetim `product_list()` ile tümünü görür. `ticket_items.product_id` ürün kalemini işaretler. `open_ticket` kalemlerde `{product_id, price}` kabul eder (fiyatı yalnızca yönetim değiştirir); sadece ürün varsa müşteri adı boş kalabilir → "Ürün satışı". Açık adisyona `add_ticket_product` / `remove_ticket_product`. Stok adisyon **kapanınca** düşer (`ticket_stock` trigger), kapalı adisyon silinince geri eklenir.
  - Hesap: `revenue_events.urun` (tahsilatta adisyondaki ürün oranıyla). `period_report.total` ve `daily_report.total` = salon (hizmet + ürün), ayrıca `urun` ve `hizmet`; `period_report.staff[].total` = **yalnızca hizmet**, `staff[].urun` ayrı. `revenue_report.total` salon toplamı, `urun` ayrı (arayüz berber çubuğunda `total - urun` gösterir). `week_pay.ciro` ürünü **içermez** (hakediş yalnızca hizmetten). `my_collections.urun`. `product_report(from,to)`: adet, tutar, maliyet, stok.
  - Arayüz: Ayarlar > 🛍 Ürünler ve stok; adisyon formunda ürün çipleri + adet; açık adisyonda "+ Ürün ekle" ve ✕; Ciro raporunda Hizmet / Ürün KPI'ları ve ürün satış tablosu (kâr); Bugün kutusunda düşük stok (<3) uyarısı; döküm ve haftalıkta 🛍 ürün ayrı. Personel KPI'sı ürünü ciroya katmaz, "ürün satışım" olarak ayrı yazar. Yedekte "Ürünler" sayfası ve kalemlerde Tür sütunu.
- **Ürün tutarı (17 Aralık, sonra)**: Kullanıcı ürün listesi tutmak istemedi. Adisyon formunda **🛍 Ürün satışı (₺)** kutusu ve açık adisyonda "Ürün tutarı + Ürün ekle" (elle fiyat). `open_ticket` kalemi `{urun: tutar}`, `add_ticket_amount(ticket, tutar, ad)`; yönetim ve adisyonun berberi ekleyebilir. Kalem, gizli genel ürün kaydına bağlanır (`products.id = a0000000-0000-0000-0000-0000000000a1`, `active=false`), böylece tüm raporlarda ürün olarak ayrılır. Stok tutulmaz. Ürün listesi Ayarlar'da isteğe bağlı (katlanır) kaldı.
- **Randevudan "Adisyonu kapat" formu** (takvim ve yaklaşan randevular): ücretin altında **🛍 Ürün satışı (₺)** kutusu ve canlı toplam. `checkout_appointment(p_id, p_pay, p_price, p_urun default 0)`: ürün tutarı genel ürün kaydına ayrı kalem olarak yazılır.
- **Çalışan başına Hizmet / Ürün / Toplam tablosu** (`staffTbl`): Ciro raporu, Bugün kutusu ("Çalışanlar · bugün") ve Haftalık kapanışta; alt satır Salon toplamı (hizmet + ürün). Çalışan panelinde KPI: hizmet cirom + "🛍 Ürün satışım" ayrı.
- **Randevuda birden fazla işlem (18 Aralık)**: `appointments.extra_services uuid[]` (ek işlemler, tekrar edebilir: baba + çocuk iki saç kesimi). `service_id` ilk işlem, `service_name` etiket (`private.svc_label`: "Saç kesimi ×2 + Sakal kesimi"), `duration` toplam. `save_appointment(..., p_extra uuid[] default '{}')` (en fazla 6 işlem), `request_appointment(..., p_extra)` siteden (en fazla 4 işlem; boş saat toplam süreyle), `checkout_appointment(..., p_urun, p_prices int[])` her işlem ayrı kalem. Panel randevu formunda "+ İşlem ekle"; sitede rezervasyon panelinde "+ İşlem ekle" seçimi; adisyon formlarında hizmet adedi; çalışan "Bu randevudan adisyon aç" ek işlemleri adetle getirir.
- Test düzeltmesi: "Kapalı güne siteden randevu" testi Pazar'a denk gelirse bir gün kaydırıyor.
- **Borç defteri düzeltme (18 Aralık)**: Her borçlunun yanında **Düzelt**: `debt_detail(key)` borç adisyonlarını (kalemleriyle) ve tahsilatları getirir. Adisyon "Düzelt" mevcut düzeltme kutusunu (`openEdit(t, host)`) borç defterinin içinde açar; tahsilatta **Geri al** (`undo_debt_payment`, tahsilat günü kapalıysa önce gün açılır). `edit_ticket` / `delete_ticket`: Borç → Borç düzeltme/silme kapalı günde de serbest (o günün ciro/kasasını değiştirmez); ödeme şekli değişimi için gün açık olmalı. `private.debt_guard`: müşterinin toplam borcu tahsil edilenin altına düşürülemez.
- **Çalışan başına Nakit / Kart / Havale (18 Aralık)**: Yönetimde `payTbl` ("Ödeme şekline göre") Bugün kutusu, Haftalık ve Ciro raporunda `staffTbl` altında. Nakit = (hizmet + ürün) − kart − havale; borç tahsilatı borcu yazan çalışana, tahsil edildiği ödeme şekliyle. Personel KPI kartlarında Nakit/Kart/Havale (ürün dahil, tahsilat dahil); `my_collections` artık `pay` döndürür.
- **Gider özeti açıklamalı (19 Aralık)**: Giderler > Gider özeti, her kategorinin altında haftanın kalemlerini tarih + açıklama + tutar ile listeler (`D.wex`, hafta günleri arası `expenses` sorgusu).
- **Sitede dolu saatler (21 Aralık)**: Randevu panelinde `grid()` tüm saatleri gösterir; dolu olanlar gri/çizgili "dolu" (seçilemez), üstte Boş/Dolu açıklaması. "Fark etmez"de tüm berberler doluysa dolu. Berber değişince seçili gün, o berberin boş saati varsa korunur.
- **Sadakat: her 5. gelişte hediye (21 Aralık; 2027-01-01 – 2027-12-31)**: `settings.loyalty` {on, from, to, every, gift(service id)}; `services.loyalty` sayılan hizmetler (Saç kesimi, Saç + sakal kesimi, Saç + sakal + kaş); `ticket_items.gift`. Sayım telefona göre, sayılan hizmeti (ad eşleşmesi) olan kapanmış adisyonlar. Hak = floor((geliş+1)/5) − kullanılan; kullanılmayan hak dönem sonuna kadar kalır. RPC: `loyalty_status(phone)`, `loyalty_open()`, `add_gift(ticket)`, `remove_gift(ticket)`, `checkout_appointment(..., p_gift)`. Arayüz `src/loyalty.js`: formlarda hediye kutusu (yönetim `tLoy`, çalışan `cLoy`, takvim `coL`), açık adisyonda "🎁 Hediye ekle", memnuniyet mesajına ilerleme satırı (hediye verilen gelişte "Hediyenizi aldınız, yeni kartınız başladı!"), müşteri kartında durum, Ayarlar'da 🎁 Sadakat bölümü. Not: hizmet adı değişirse eski kalemler eşleşmez.

## Çakışan randevu: "Yine de ekle" (23 Ara 2026)
- `save_appointment(..., p_force boolean default false)`: çakışmada hata mesajı mevcut randevuyu verir ("…başka randevusu var: Ad 14:00"). Panelde (yönetim + çalışan) hata altında **Yine de ekle** düğmesi → `p_force=true` ile tekrar kaydeder. Çalışan yine yalnız kendi takvimine yazabilir.
- Site (`request_appointment`/`slot_ok`) kısıtlı kalır; müşteri dolu saate talep oluşturamaz.
- Takvim: aynı berberin üst üste binen randevuları yan yana alt sütunlarda çizilir (`sub_` in calendar.js).

## Avans haftalık sayfa (24 Ara 2026)
- Yönetim → Avans: aylık yerine **haftalık** (Pazartesi–Pazar, `avWk`), varsayılan bu hafta, ‹ › ile eski haftalar. Avans eklenince o tarihin haftasına geçer.
- Çalışan paneli: "Bu hafta avansım" + "Geçen hafta" kutusu, liste bu haftayı gösterir.
- Haftalık çalışan ödemesi zaten aynı haftanın avansını düşüyordu; artık iki ekran aynı haftayı gösteriyor.

## Ortaklar ve Şadet %60 (24 Ara 2026)
- `staff_pay_settings.partner`: Kenan ve Gökhan salon ortağı (kasa bir). `week_pay` artık `partner` döner; ortakta hakediş/ödenecek null, ödeme kartında "Ortak" etiketi, Ödendi düğmesi yok.
- Şadet: `share_pct = 60`, sabit ücret yok. Hakediş = hizmet cirosu × %60 (ürün satışı ve tahsil edilmemiş borç dahil değil) − haftanın avansı.
- Ücret ayarı içinde "Salon ortağı" kutusu ile değiştirilebilir.

## Havale hesapları (24 Ara 2026)
- `settings.havale_acct` jsonb: çalışan staff_id → havalenin yattığı hesabın sahibi staff_id. Canlı: Kenan→Kenan, Gökhan→Gökhan, Şadet→Gökhan.
- Ayarlar → "🏦 Havale hesapları" (`data-hv` select, Kaydet ile).
- Ödeme şekline göre tablosunun altında "Havale hangi hesaba yattı" kutusu (`hvAcct`; Bugün, Haftalık, Ciro raporu). Haftalık WhatsApp raporunda "Havale: Kenan hesabı X, Gökhan hesabı Y" satırı (`hvSplit`).
- Not: havale ile verilen avans/gider hangi hesaptan çıktığı takip edilmiyor.

## Sabit giderler (24 Ara 2026)
- `settings.fixed_exp` jsonb dizi: {id,name,amount,freq gun|hafta|ay,days[isodow],dow,dom,pay,cat}. `expenses.fixed_id` yazılan sabit gideri işaretler.
- Canlı: Kadir yemek 150 (Pt,Sa,Ça,Cu,Ct — Perşembe okul), Devran yemek 150 (Pt,Ça,Pe,Cu,Ct — Salı okul), Kadir/Devran haftalık 1000 (Cumartesi, Nakit, Maaş ve prim). Kira henüz girilmedi.
- Ciro → Giderler: `#fxDue` kutusu o günün yazılmamış sabitlerini gösterir (işaret + tutar düzeltilebilir) → "Seçilenleri gidere yaz". Haftalık ödeme gününden, aylık ayın gününden itibaren yazılana kadar görünür. fixed_id'siz eski kayıtlar açıklama adı içeriyorsa yazılmış sayılır.
- Gün kapatırken yazılmamış sabit gider varsa uyarı.
- Ayarlar → 📌 Sabit giderler: ekle/sil/düzenle, ayrı "Sabit giderleri kaydet" düğmesi (genel Kaydet çubuğuna bağlı değil).

## Para kimde (24 Ara 2026)
- `settings.money_acct` {cash, card}: nakit (kasa) Gökhan'da, kart ödemeleri Kenan'da. Havale çalışana göre `havale_acct` (Kenan→Kenan, Gökhan/Şadet→Gökhan).
- `moneyBox(rows, rep)` (eski hvAcct yerine) Bugün / Haftalık / Ciro raporunda "💼 Para kimde": kişi başına nakit (gün: dayCash, hafta: cash_net) + kart + havale. Kartla/havaleyle ödenen gider ve avans düşülmez, not olarak yazılır.
- Ayarlar kutusu adı "💼 Para ve havale hesapları" (`data-ma` cash/card + `data-hv`). WhatsApp haftalık raporuna "Para kimde" satırı.

## Ayarlar ve Ciro düzeni (24 Ara 2026)
- Ayarlar alt sekmeleri (`#aySb`, `AYG`, `ayGrp()`, seçim localStorage `thl_ayg`): Salon ve saatler · Çalışanlar · Hizmet ve ürün · Para ve giderler · Sadakat · Yedek. Kutular `data-grp` ile; gizli gruptaki değişiklikler de Kaydet çubuğuyla kaydedilir.
- Sabit gider satırları `<details>` özet (ad · tutar · sıklık · ödeme), Düzenle ile açılır.
- Ciro alt sekmeleri: Bugün · Haftalık · Giderler · Ciro raporu (yeni, eskiden Bugün'ün altındaydı) · Günlük döküm · Kapanan adisyonlar.

## Aylık özet ve ortak payı (24 Ara 2026)
- Ciro → "Aylık özet" sekmesi (`renderAy`, `ayM`, ‹ › ay gezinme). Veri: `period_report(ay başı, min(ay sonu, bugün))`, ayın avansları, `staff_pay_settings.partner`.
- Net kâr = ciro − gider − çalışan (ortak olmayan) avansları. Ortak payı yarı yarıya; ortağın avansı kendi payından düşer.
- "Elinde": gelir (nakit→money_acct.cash, kart→card, havale→havale_acct) − ödediği gider/avans (nakit→cash, kart→`card_exp`, havale→`hav_exp`). Belirtilmeyen varsa devir gösterilmez, uyarı çıkar; hepsi belliyse "Ay sonu devri: X → Y tutar".
- Uyarı: aylık sabit gider (Kira) ay içinde yazılmadıysa veya ayda hiç "Maaş ve prim" yoksa.
- Ayarlar → Para ve giderler: "Kartla ödenen gider/avans", "Havaleyle ödenen gider/avans" seçimleri (canlı: ikisi de "ortak" — yarı yarıya düşülür). moneyBox da bunları düşer.

## Ödeyen ve Kredi kartı sekmesi (25 Ara 2026)
- Gider ve avans formunda "Ödeyen": otomatik (Nakit→kasa, Kart/Havale→ortak) ya da "Kenan'da / Gökhan'da biriken paradan". Ortak seçilince pay='Cepten', payer=staff_id (DB kısıtı: Cepten ⇔ payer dolu). Kasa/kart/havale toplamlarına girmez, toplam gidere girer.
- Para kimde (gün/hafta) ve Aylık özet "Elinde" hesabı Cepten kayıtları ödeyenden düşer (`D.cep`, `cepIn`).
- Ciro → "Kredi kartı" sekmesi (`renderKart`, `kO`, `cardPer`): pay='Kart' gider+avans, ekstre dönemine göre. Kesim günü sekmeden seçilir, `settings.money_acct.cut` (0 = ay sonu). Ekstre ödemesi gider yazılmaz.

## Ciro sadeleştirme ve haftalık ortak devri (25 Ara 2026)
- Ciro alt sekmeleri: Bugün, Bu hafta, Kredi kartı, Raporlar, Kapanan adisyonlar. HTML'de aynı data-sub birden çok div'de: "hafta" = haftalık kapanış + çalışan ödemeleri + gider formu/listesi; "rapor" = Aylık özet + Ciro raporu + Gün gün ciro (eski "Günlük döküm").
- Kâr paylaşımı ve devir HAFTALIK yapılıyor (kullanıcı). `ortakHesap(r, A, cp)` ortak hesap; `ortakBox(w)` Bu hafta sayfasında (week_report + `D.wkAdv` + cepIn). Aylık özet artık yalnızca bilgi (devir yok).
- Şadet o hafta Ödendi yapılmadıysa uyarı. Devir yalnızca o haftanın paralarına bakar.
- Yaklaşan randevular: tamamlananda ödeme şekli ve tutar (`D.tkPay`).
- Sabit giderler canlıda boşaltıldı (fixed_exp = []), bölüm duruyor. Eski tanımlar oturum yedeğinde.
- Takvimde hızlı taşıma (▲▼, ‹ ›) kullanıcı düşünüyor, yapılmadı.
- (25 Ara, sonra) Kullanıcı isteği: "Giderler" alt sekmesi geri geldi ve EN BAŞTA (Bugün'ün solunda): yalnızca gider formu + günün listesi. Haftalık gider özeti "Bu hafta" sayfasında. Kullanıcı çok fazla değişiklikten şikâyetçi: yılbaşına kadar yeni özellik önerme/yapma, sadece hata düzeltme.
- (25 Ara, son) Ciro YALNIZCA 3 sekme: Bugün (özet + Kalan KPI + gider formu/listesi), Bu hafta (kapanış, ortak devri, çalışan ödemeleri, haftalık gider özeti), Bu ay (aylık özet + açılır: Kredi kartı, Ciro raporu, Gün gün ciro). Kapanan adisyonlar her sekmenin altında, data-sub'suz, kendi içinde kayan kutu (max-height 420px).
- Bu hafta sayfasının en altında haftanın tüm kapanan adisyonları (`renderWkTk`, `D.wkTk`, kayan kutu). Günlük kapanan kutusu data-sub="bugun ay" (render döngüsü boşlukla ayrılmış çoklu data-sub destekler).
- Bu ay sayfasının en altında ayın tüm kapanan adisyonları (`renderAyTk`, `D.ayTk`, ortak `tkListBox`). Bugün sayfasında günlük kapanan kutusu (düzeltme burada).
- Ciro sekmelerinin içinde dönem seçici YOK: `subRange()` sekmeye göre (Bugün/seçili hafta/seçili ay) Kredi kartı, Çalışan cirosu ve ürün, Gün gün ciro (yalnız hafta/ay) ve kapanan adisyonları belirler. Kredi kartı artık ekstre dönemi değil sekmenin dönemi (kesim günü seçimi kaldırıldı, money_acct.cut kullanılmıyor).
- Telefon taşmaları düzeltildi (360/390px ölçüldü): Para kimde etiketleri kısaldı, stc/pyt/dk tablolar sıkı, Gün gün ciro hücreleri yalnızca tutar (satıra dokununca ayrıntı: data-dkx/dk-x), kapanan listelerde berber müşteri altında, Bugün kapanan: Saat/Müşteri/Tutar/[Düzelt+Mesaj], toplam satırı 4 sütun.
- Bugün sekmesinde gün gezinmesi: dayBox üstünde ‹ › (data-exd). Seçili gün = exDay; dayRep, closing, giderler, kapanan adisyonlar (clDay), kart/çalışan raporu (subRange) ve Günü kapat/yeniden aç o güne göre.
- Gider düğmeleri: Kasadan nakit / Kredi kartıyla / Havaleyle; Ödeyen: 'Salon parası (kasa, kredi kartı, havale)' ve 'X'a gelen paradan (POS, havale)'. Avans düğmeleri değişmedi (Ödeyen seçenek metni ortak).
- KASA YENİDEN (Ciro → Kasa): tek dönem modeli (sub + exDay/wk/ayM, kPer/loadKasa/kLock). Her sekmede ‹ › gezinme; özet satırları (Ciro/Nakit/Havale/Kart/Gider/Kasada olması gereken), gider formu (kategori yok → 'Diğer'; ödeme: Nakit / Cepten:ortak), gider listesi, Para kimde, Ortak payları ve devir, (hafta) Çalışan ödemeleri, Kredi kartı (card_spends tablosu, yalnızca takip), Çalışan cirosu, (hafta/ay) Gün gün ciro + tarih seç, Kapanan adisyonlar, Kapat/Yeniden aç.
- DB: card_spends, staff_contacts (yalnızca admin), week_closings/month_closings + close_week/reopen_week/close_month/reopen_month; day_closed() artık kapalı hafta/ayı da kilitli sayar; reopen_day kapalı hafta/ayda hata verir. 23 Ara 1.050 ₺ kart gideri card_spends'e taşındı (yedek: scratchpad kart_exp_yedek.json).
- Kapanış penceresi (dialog#kDlg): özet tablo, kapattıktan sonra WhatsApp: ortaklara (giriş yapan hariç) özet, haftada ücretli çalışana hakediş. Telefonlar Ayarlar → Çalışanlar (data-ph).
- Kapanış penceresi sıkı (tek ekrana sığar); gider listesi ve Gün gün ciro kendi içinde kayar (360/440px); Ayarlar'dan Sabit giderler bölümü kaldırıldı (fixed_exp zaten boştu).
- Kapalı haftadaki/aydaki gün: Bugün sekmesinde 'Haftayı yeniden aç' düğmesi (data-kreup) ve açıklama; yeniden açma hatası düğmenin altında (kCloseE).
- Yorum linki yalnızca 1. ve 4. gelişte (REVIEW_AT, visit_count RPC = kapanmış adisyon sayısı, telefon anahtarıyla); diğer gelişlerde settings.thanks_tpl (linksiz teşekkür). Not: db testindeki 'Adisyon bugünkü randevuya bağlanır' (23:00) gece yarısından sonra çakışma verip düşebilir; saatle ilgili, eski.
- Kapanan adisyonlar: borç ödemeleri '💰 Borç ödemesi alındı' satırı olarak (debt_paid_list RPC; ad = o telefonun son adisyon adı, berber = debt_alloc). Özet satırında adet ve toplam; ciro hesabı değişmedi.
- Yaklaşan onaylı randevular: borcu olan müşterinin adının yanında 'Borç X ₺' etiketi (bt).
- Yaklaşan onaylı randevular: borçla kapanan adisyon ödendiyse '💰 Borç ödemesi alındı', kısmen ödendiyse 'X ödendi · kalan Y' (debt_ticket_paid RPC).
- Yaklaşan randevular: randevu günü alınan eski borç ödemesi de satırda (dpLine, debt_payments key|gün). Randevusu listede olmayan müşterinin ödemesi yalnız Kapanan adisyonlarda görünür.
- Müşteri geçmişi (customer_history) borç ödemelerini 'tahsilat' satırı olarak döndürür; Müşteriler kartında '💰 Borç ödemesi'. Canlı veri denetimi 29 Ara: borç/ödeme tutarlı; 26 Ara günü ve 21–27 Ara haftası yeniden açık bırakılmış; 0 ₺ iki adisyon (Efe 12 Ara, oğuzhan 24 Ara perma liste 4000).
- Randevular sekmesi: 'Bugün alınan borç ödemeleri' kutusu (debt_paid_list bugün), yaklaşan randevuların üstünde; ödeme yoksa gizli.
- Bugün alınan borç ödemeleri kutusu kapalı (details), başlıkta sayı; ödeme yoksa gizli.
- HIZ (a,b,c): yaklaşan randevu adisyon durumu tek RPC (appt_ticket_info) ve borç sorguları ana Promise.all içinde; Kasa sekme/ok/gün gün aralığı yalnız loadKasa (refreshKasa); ayarlar/hizmetler/çalışanlar/ortaklık/telefon/kategori/kullanıcı önbellekte (SC) — Yenile, Ayarlar sekmesi ya da 10 dk sonra tazelenir. Ölçüm (150 ms gecikme taklidi): açılış 1216→558 ms, Kasa sekmesi 39→15 istek 1325→553 ms.
- Avans formu: gider gibi tek 'Ödeme şekli' seçimi (Kasadan nakit çıkışı / X'daki kasa parası), tek 'Avans ekle' düğmesi; Kart/Havale seçenekleri kaldırıldı (eski kayıtlar aynen). Eski 'Ödeyen' listesi ortakları hiç göstermiyordu (payerOpts çağrılmıyordu).
