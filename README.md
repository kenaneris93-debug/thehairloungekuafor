# The Hair Lounge

Salon sitesi, online randevu, çalışan paneli ve yönetim paneli.

| Adres | Kim kullanır |
|---|---|
| `/` | Müşteriler: hizmetler, fiyatlar, online randevu talebi |
| `/calisan/` | Berberler: adisyon açma, kendi randevuları ve cirosu |
| `/yonetim/` | Yönetim: randevu onayı, adisyon kapatma, ciro, ayarlar |

Teknik yapı: Vite ile derlenen statik site (Netlify) + Supabase (PostgreSQL veritabanı ve giriş).
Bütün yetki kuralları veritabanında (`supabase/schema.sql`) tanımlıdır; tarayıcıdaki kod atlatılsa bile çalışan adisyon kapatamaz, ziyaretçi randevuları göremez.

## Kurulum

### 1. Supabase

1. Supabase'de projeyi açın (bölge: Central EU / Frankfurt).
2. **SQL Editor** > **New query**: `supabase/schema.sql` dosyasının tamamını yapıştırıp **Run**'a basın.
3. **Authentication > Sign In / Providers**: **Allow new users to sign up** seçeneğini **kapatın**. Böylece kimse kendi kendine hesap açamaz.
4. **Authentication > Users > Add user > Create new user**: kendi e-postanız ve şifrenizle bir kullanıcı açın, **Auto Confirm User** işaretli olsun.
5. Kendinizi yönetici yapın. SQL Editor'da e-postanızı yazarak çalıştırın:

   ```sql
   insert into admins(user_id) select id from auth.users where email = 'SIZIN@EPOSTANIZ.com';
   ```

6. **Project Settings > Data API** (veya API Keys) sayfasından **Project URL** ve **anon / publishable** anahtarını alın. `service_role` / `secret` anahtarını hiçbir yere yazmayın.

### 2. Netlify

1. **Add new site > Import an existing project > GitHub** ve bu depoyu seçin.
2. Derleme ayarları `netlify.toml` içinde hazır; değiştirmeyin.
3. **Site configuration > Environment variables** bölümüne ekleyin:
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = anon / publishable anahtar
4. **Deploys > Trigger deploy** ile yeniden yayınlayın.

### 3. Alan adı

Alan adı: `thehairloungekuafor.com` (Cloudflare Registrar; DNS ve barındırma Cloudflare Pages, GitHub main dalına push = otomatik yayın). Eski `thehairloungekuafor.hair` Netlify üzerinden alındı; Netlify NS değiştirirse yeni adrese yönlendirilecek.

### 4. Çalışan hesapları

Her berber için:

1. Supabase > **Authentication > Users > Add user**: berberin e-postası ve geçici bir şifre (**Auto Confirm User** işaretli).
2. Yönetim paneli > **Ayarlar > Çalışanlar**: berberin satırına aynı e-postayı yazın.
3. Berber `/calisan/` adresinden giriş yapar; hesap ilk girişte kendi kaydına bağlanır.

Telefonda ana ekrana ekleme: iPhone'da Safari > Paylaş > **Ana Ekrana Ekle**; Android'de Chrome > ⋮ > **Ana ekrana ekle**.

### 5. Yayından önce

- Yönetim > Ayarlar: **Google yorum linki**, Instagram, çalışan isimleri, hizmet süreleri.
- `index.html` içindeki KVKK aydınlatma metninde **veri sorumlusunun adı / ticari unvanı** eklenmeli ve metin hukuki kontrolden geçmelidir.

## Geliştirme

```bash
npm install
cp .env.example .env   # değerleri doldurun
npm run dev
```

Veritabanı testleri (yerel PostgreSQL 15+ gerekir):

```bash
PGHOST=localhost PGUSER=postgres npm run test:db
```
