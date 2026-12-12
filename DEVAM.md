# The Hair Lounge: çalışma notları ve yapılacaklar

Son güncelleme: 6 Aralık 2026. Bir sonraki oturumda buradan devam edilir.

## Canlı sistem

| Ne | Nerede |
|---|---|
| Müşteri sitesi | https://thehairloungekuafor.hair (eski adres thehairloungekuafor.netlify.app de çalışır) |
| Yönetim paneli | https://thehairloungekuafor.hair/yonetim/ |
| Çalışan paneli | https://thehairloungekuafor.hair/calisan/ |
| Kod | GitHub: kenaneris93-debug/thehairloungekuafor (main dalı) |
| Barındırma | Netlify, site kimliği `f2c7fc63-8ee2-4dbb-99d9-29c92c476062` (GitHub'a bağlı değil; zip ile yükleniyor) |
| Veritabanı ve giriş | Supabase, proje `kvvzmktpxltkkzdxviwb` |

Supabase'de yönetici e-postası tanımlı. Giriş site_url'i `https://thehairloungekuafor.hair`; izinli adresler .hair, www.hair ve netlify.app.

Canlıda 6 Aralık itibarıyla sistem kullanılmış durumda: 1 randevu onaylanmış ve Nakit ile kapatılmış.

## Özellikler (bitti)

- Müşteri sitesi:
  - Hakkımızda, hizmet ve fiyat listesi, ekip, adres ve harita, çalışma saatleri.
  - İki telefon: Kenan Eriş 0534 (WhatsApp + arama), Gökhan Öztokcan 0537.
  - Online randevu talebi. Yönetim onaylamadan randevu kesinleşmez.
  - KVKK aydınlatma metni ve onay kutuları.
  - Altbilgide "Kenan Eriş tarafından yapıldı".
- Yönetim paneli sekmeleri:
  - **Kasa:**
    - Onay bekleyen talepler.
    - Açık adisyonlar: fiyat değiştirilebilir, Nakit/Kart ile kapatılır. Yanlış açılan adisyon silinebilir.
    - Kapıdan gelen müşteri için "Aç ve kapat · Nakit/Kart".
  - **Ciro:** berber bazında ve salon toplamı; gün, hafta ve ay.
  - **Randevular:**
    - Günlük/haftalık takvim: randevu ekle, düzenle, sil.
    - Randevudan "Adisyonu kapat" (ücret, Nakit/Kart). Ciro randevunun berberine yazılır.
  - **Müşteriler:** arama, geliş sayısı, toplam harcama, geçmiş, WhatsApp. KVKK silme ile ad ve telefon silinir, ciro korunur.
  - **Ayarlar:** adres, telefonlar, Instagram, yorum linki, mesaj şablonu, salon saatleri, berberler (isim, saat, izin günü, e-posta), hizmetler ve fiyatlar.
- Çalışan paneli:
  - Kendi takvimi, kendi randevuları, adisyon açma, kendi cirosu.
  - Adisyonu sadece yönetim kapatır.
- Adisyon kapanınca hazır WhatsApp memnuniyet mesajı çıkar, gönder tuşuna yönetim basar. Mesaj, paneli açan cihazdaki WhatsApp'tan gider. Salon hattı 0534; karar böyle kaldı.

## Senden beklenenler

1. **Berberler:** Ayarlar'da "Yeni çalışan" adlı boş bir kayıt duruyor ve **müşteri sitesinde berber olarak görünüyor**. Adını düzelt ya da sil.
2. **Çalışan girişleri:**
   - Her berberin e-postasını Ayarlar'daki berber satırına yaz.
   - Supabase'de o e-postayla kullanıcı açılması gerekiyor. Bunu bir sonraki oturumda Claude yapar, e-postaları vermen yeterli.
   - Berber /calisan adresinden giriş yapınca hesabı kendiliğinden bağlanır.
   - 7 Aralık: Kenan ERİŞ berber kaydı yönetici hesabına (kenaneris93) bağlandı; tek hesapla iki panele girilir. kenaneris03 hesabı silindi.
3. **Instagram:** @by.kenaneris eklendi (6 Aralık).
4. **Ticari unvan:** "Kenan Eriş Bay Kuaför" olarak KVKK metnine eklendi (6 Aralık). Vergi levhasındaki yazımla birebir aynı olduğu kontrol edilmeli.
5. **Yorum linki:** Şu an Google Haritalar'daki yorum listesi linki var. İşletme profilindeki "Yorum iste" düğmesinden alınan `https://g.page/r/.../review` linki daha iyi, çünkü doğrudan yıldız verme ekranını açar. Ayarlar'a yapıştırman yeterli.
6. **WhatsApp Business:** 0534'ü WhatsApp Business'a geçirmen önerildi. Ücretsiz; profilde salon adı, logo ve saatler görünür.
7. **Alan adı:** 7 Aralık'ta Netlify'dan **thehairloungekuafor.hair** alındı (.com değil). Yıllık yenileme 18,99 $, otomatik yenileme açık, bitiş 7 Aralık 2027. .com hâlâ boştaysa yönlendirme için ayrıca alınması önerildi.
8. **Erişim anahtarları (token):** Netlify ve Supabase token'ları kurulum ve güncellemeler için Claude'un ortamında kayıtlı. **Bütün işler bitene kadar silme**, yoksa Claude güncelleme yükleyemez. İş bitince ikisini de sil: Netlify > User settings > Applications ve Supabase > Account > Access Tokens.

## Önemli: Netlify ziyaretçi koruması

7 Aralık'ta fark edildi: Netlify sitede "Netlify team login" koruması (sso_login, tüm deploy'lar) açıktı. Bu yüzden Netlify hesabı olmayan ziyaretçiler Netlify giriş sayfasına yönleniyordu ve Google siteyi tarayamıyordu. Site ayarından kapatıldı (`sso_login=false`). Hesap düzeyinde yeni siteler için bu ayar varsayılan olarak açık (`site_sso_login`), bu yüzden yeni site açılırsa kontrol edilmeli.

## Alan adı (7 Aralık'ta bağlandı)

- Netlify sitesine `thehairloungekuafor.hair` birincil, `www.thehairloungekuafor.hair` ek alan adı olarak eklendi; ikisi için NETLIFY DNS kaydı var.
- SSL (https) sertifikası Netlify'da isteniyor. DNS yayılınca otomatik gelir. Gelmediyse Netlify > Domain management > HTTPS > "Verify DNS configuration" / "Provision certificate".
- Supabase Auth site_url .hair yapıldı.
- Sitenin alt bilgisindeki adres .hair olarak güncellendi.
- **.com alınırsa:** Netlify'a alias olarak eklenir, otomatik olarak .hair'e yönlenir.

## Telefon bildirimleri (9 Aralık)

- **Altyapı:** Web Push. Cihaz abonelikleri `push_subs` tablosunda.
- **Gönderim:** Supabase Edge Function `push` (`supabase/functions/push/index.ts`) gönderir. Veritabanı onu pg_net ile çağırır.
- **SQL:** `supabase/push.sql`, schema.sql'den sonra uygulanır. Gerçek fonksiyon adresi ve paylaşılan sır `private.cfg` tablosunda; repoda yok.
- **Gizli değerler:** Supabase Edge Function secrets: VAPID_PUBLIC, VAPID_PRIVATE, PUSH_SECRET. VAPID public anahtarı `src/lib.js` içinde (gizli değil).
- **Olaylar:**
  - Online talep → yönetim
  - Talep onayı → berber
  - İptal → yönetim + berber
  - Başlangıçtan 10 dk önce → yönetim + berber (pg_cron, her dakika: `thl-hatirlatma`)
- Müşteriye bildirim gitmez (müşteride uygulama yok).
- iPhone'da yalnızca ana ekrana eklenmiş uygulamada çalışır.

## Önerilen sonraki geliştirmeler (sırayla)

1. **Yeni randevu talebi bildirimi:** Şu an talep gelince kimseye haber gitmiyor; panele bakmak gerekiyor. Öneri: Telegram botu ile anlık bildirim (ücretsiz).
2. **İndirim raporu:** Ciro ekranında liste fiyatı ile tahsil edilen arasındaki fark.
3. **Dışa aktarma ve yedek:** Ayda bir Excel/CSV dışa aktarma. Supabase'in ücretsiz planında otomatik yedek yok.
4. **Netlify'ı GitHub'a bağlamak:** Böylece her değişiklik otomatik yayınlanır.

## Teknik notlar (geliştirici için)

- Veritabanı şeması: `supabase/schema.sql`. Tekrar çalıştırılabilir; canlıya Supabase Management API ile uygulanıyor.
- Testler: `npm run test:db` (yerel PostgreSQL 16; `PGHOST`, `PGPORT`, `PGUSER` ayarlanır).
- Derleme: `npx vite build --mode production` (`.env.production` içinde herkese açık URL ve anon anahtar var). `dist` klasörü zip'lenip Netlify deploy API'sine gönderilir.
- service_role ya da gizli anahtar hiçbir dosyaya yazılmaz.

## WhatsApp mesajları yalnızca yönetimden (salon hattı)
- Personel panelinde "WhatsApp'ta gönder" yok; personel randevu yazınca yönetime "Personel randevu yazdı" bildirimi gider (push türleri: yeni, degisti).
- appointments.wa_sent ('ok'|'iptal'); mark_wa(p_id, p_kind) yalnız yönetim. Gün/saat/berber/hizmet değişince wa_sent sıfırlanır.
- Yönetim > Randevular üstünde "Gönderilecek WhatsApp mesajları" kutusu: onaylı + mesaj gitmemiş, ya da iptal edilmiş + önceden bilgi gitmiş randevular.

## Cloudflare'e taşıma (DEVAM EDİYOR — 2026-12-10)
- Netlify ücretsiz kredi bitti: yeni yayın yapılamıyor ("Account credit usage exceeded"). Site eski sürümle Netlify'da açık.
- Cloudflare hesabı: account 513d763f4ff417a1f74f0c041d0443d3. Pages projesi `thehairloungekuafor` GitHub'a bağlı (main'e push = otomatik yayın), https://thehairloungekuafor.pages.dev
- Cloudflare zone 662ad15a127494ed6e31847146d5a7f5 (Free) "pending". DNS: @ ve www CNAME → thehairloungekuafor.pages.dev (kullanıcı elle ekledi). Pages özel alan adları eklendi (pending).
- ENGEL: alan adı Netlify üzerinden (Name.com) kayıtlı; nameserver değiştirme panelde yok. Kullanıcı answers.netlify.com'da destek isteği açacak: NS → jay.ns.cloudflare.com, liv.ns.cloudflare.com. 60 gün dolmadan (2027-02-05) başka kayıt firmasına transfer yok.
- NS değişince: zone active → Pages alan adları active olmalı; Supabase site_url aynı kalır; netlify.toml artık gereksiz.
- Cloudflare API anahtarının zone/DNS yazma yetkisi yok (yalnız Pages çalışıyor). Taşıma bitince kullanıcı anahtarı silecek (sohbete yapıştırılmıştı).
- Doğrudan yükleme (wrangler pages deploy) bu ortamda çalışmaz: proxy, Cloudflare'in yükleme JWT'sini ezer.

## YENİ ALAN ADI: thehairloungekuafor.com (2026-12-12)
- Kullanıcı Cloudflare Registrar'dan aldı; zone c98a5e2708f5fc51c3cfb2d3e6338db3 aktif. Pages özel alan adları: thehairloungekuafor.com + www.
- Koddaki adresler .com'a çevrildi; Supabase site_url .com, izinli yönlendirmelerde .hair ve pages.dev de var; push fonksiyonu yeniden yayınlandı.
- Telefonlarda (Kenan, Gökhan, Şadet): yeni adreste giriş + bildirim aç + ana ekran simgesi yeniden.
- Kullanıcı yapacak: Google İşletme ve Instagram linki .com'a.
- .hair: Netlify NS değiştirirse .com'a 301 yönlendirme (Cloudflare Redirect Rule). Değiştirmezse 2027-12'de yenilemeyi kapat.

## Durum (12 Aralık 2026 akşamı)
- thehairloungekuafor.com ve www aktif; site açılıyor, yeni ana sayfa ve Google yorumları bölümü yayında.
- Yorumlar src/reviews.js içinde sabit kopya (Windsor deneme sürümü yalnız son 30 günü veriyor). Karar bekliyor: "86 değerlendirme" sayısı kaldırılıp Google linki mi konsun?
- YARIN: Yönetim ve çalışan panellerine ana sayfanın görünümü (renk, kart, sekme) uygulanacak; işleyiş değişmeyecek.
- Bekleyen: canlı fiyatlar yanlış (saç kesimi 1, perma 4–8, damat traşı 3); ekibin yeni adreste bildirim açması ve ana ekran simgesi; Google İşletme ve Instagram linkini .com yapma; ek salon fotoğrafları.
- .hair kaldırıldı (12 Aralık): Netlify sitesi silindi, Pages'teki .hair alan adları ve Supabase'deki .hair giriş izni kaldırıldı, Google İşletme web sitesi https://thehairloungekuafor.com/ yapıldı. Cloudflare'deki .hair zone'unu kullanıcı elle silecek (anahtarın yetkisi yok). Netlify'da .hair alan adının otomatik yenilemesi kapatılacak.

## Paneller güncellendi (13 Aralık gecesi)
- Paneller ana sayfa görünümünde (src/panel.css, body.pnl).
- Ciro sekmesi: "Bugün" kutusu + Günü kapat/yeniden aç; Haftalık kapanış (hafta gezinme, WhatsApp'ta paylaş); Gider ekle/sil.
- Veritabanı: expenses, day_closings, period_report, week_report, close_day, reopen_day, customer_notes (get_note/save_note), settings.closed_days.
- Cumartesi 23:30 (cron 'thl-hafta-kapanis', 20:30 UTC) yöneticilere "Haftalık kapanış" bildirimi gider (push fonksiyonu sürüm 5+).
- Ayarlar artık "Kaydet" ile kaydedilir; özel kapalı günler ayarlardan eklenir.
- Instagram linki: https://thehairloungekuafor.com/#randevu (randevu panelini açar).
- Sonraki iş adayları: WhatsApp otomatik mesaj (Meta), uzun süredir gelmeyenler, gelmedi işareti, berber primi.
