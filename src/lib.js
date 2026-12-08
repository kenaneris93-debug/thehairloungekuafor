import { createClient } from '@supabase/supabase-js';
import './style.css';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const sb = url && key ? createClient(url, key) : null;
export const configured = !!sb;

export const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const $ = id => document.getElementById(id);
export const tl = n => new Intl.NumberFormat('tr-TR').format(Math.round(n || 0)) + ' ₺';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const hm = t => String(t || '').slice(0, 5);
export const toM = t => { const [a, b] = String(t).split(':'); return (+a) * 60 + (+b || 0); };
export const fromM = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
export const ds = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const wd = d => (d.getDay() + 6) % 7;
export const fmtD = s => pd(s).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtT = v => new Date(v).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const waNum = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('90')) return d; if (d.startsWith('0')) d = d.slice(1); return '90' + d; };
export const wa = (p, t) => 'https://wa.me/' + waNum(p) + '?text=' + encodeURIComponent(t);
export const pr = s => s.price_max ? tl(s.price).replace(' ₺', '') + ' – ' + tl(s.price_max) : tl(s.price);
export const first = n => String(n || '').trim().split(' ')[0];
export const sum = t => (t.ticket_items || []).reduce((a, b) => a + b.price, 0);

export function since(p) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (p === 'gun') return d;
  if (p === 'hafta') { d.setDate(d.getDate() - wd(d)); return d; }
  if (p === 'ay') { d.setDate(1); return d; }
  return new Date(2000, 0, 1);
}

// Supabase hata mesajını kullanıcıya okunur hâle getirir.
export const errText = e => {
  const m = e?.message || String(e);
  if (/Invalid login credentials/i.test(m)) return 'E-posta veya şifre hatalı.';
  if (/Failed to fetch|NetworkError|Load failed|network connection was lost/i.test(m)) return 'İnternet bağlantısı yok gibi görünüyor. Bağlantı gelince tekrar deneyin.';
  if (/JWT expired|invalid JWT|refresh_token|Refresh Token/i.test(m)) return 'Oturum süresi doldu. Sayfayı yenileyin; olmazsa çıkış yapıp tekrar girin.';
  if (/tickets_one_per_appt/i.test(m)) return 'Bu randevunun adisyonu zaten açılmış.';
  if (/duplicate key/i.test(m)) return 'Bu kayıt zaten var.';
  return m;
};

// Telefonda uygulama arka planda uzun kaldıysa oturum anahtarını yenile, sonra veriyi çek
export async function wake() { try { await sb.auth.getSession(); } catch { /* yoksay */ } }

export async function must(q) {
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

export const notConfigured = el => {
  el.innerHTML = '<div class="box login"><h3>Kurulum eksik</h3><p>Supabase bağlantı bilgileri (VITE_SUPABASE_URL ve VITE_SUPABASE_ANON_KEY) tanımlı değil. README dosyasındaki kurulum adımlarına bakın.</p></div>';
};

// Panel sayfaları için e-posta ve şifreyle giriş.
export async function requireLogin(root, title) {
  const { data: { session } } = await sb.auth.getSession();
  if (session) return session;
  return new Promise(resolve => {
    root.innerHTML = `<form class="box login" id="lf">
      <h3>${esc(title)}</h3>
      <label for="le">E-posta</label><input id="le" type="email" autocomplete="username" required>
      <label for="lp">Şifre</label><input id="lp" type="password" autocomplete="current-password" required>
      <button class="btn" type="submit">Giriş yap</button>
      <p class="err" id="lerr"></p>
      ${otherPanel().html}
    </form>`;
    $('lf').addEventListener('submit', async e => {
      e.preventDefault();
      $('lerr').textContent = '';
      const { data, error } = await sb.auth.signInWithPassword({ email: $('le').value.trim(), password: $('lp').value });
      if (error) { $('lerr').textContent = errText(error); return; }
      resolve(data.session);
    });
  });
}

// Yönetim <-> çalışan paneli arasında geçiş bağlantısı
export function otherPanel() {
  const inAdmin = location.pathname.startsWith('/yonetim');
  const href = inAdmin ? '/calisan/' : '/yonetim/', label = inAdmin ? 'Çalışan girişi' : 'Yönetim girişi';
  return { href, label, html: `<a class="swl" href="${href}">${label} →</a>` };
}
export function panelSwitch(host) {
  const o = otherPanel(), a = document.createElement('a');
  a.className = 'btn sm'; a.href = o.href; a.textContent = o.label.replace(' girişi', '');
  a.style.cssText = 'background:transparent;color:#fff;border:1px solid #fff';
  host.prepend(a);
}
// Yetkisiz hesap ekranı: çıkış yapıp doğru hesapla girme ve diğer panele geçme
export function wrongAccount(root, title, text) {
  root.innerHTML = `<div class="box login"><h3>${esc(title)}</h3><p>${esc(text)}</p>
    <button class="btn" id="relog" style="width:100%;justify-content:center">Çıkış yap, başka hesapla gir</button>${otherPanel().html}</div>`;
  $('relog').onclick = logout;
}

export async function logout() { await sb.auth.signOut(); location.reload(); }

// Üst menüye "Şifre" düğmesi: giriş yapan kişi kendi şifresini değiştirir.
export function passwordButton(host) {
  const b = document.createElement('button');
  b.className = 'btn sm'; b.textContent = 'Şifre'; b.style.cssText = 'background:transparent;color:#fff;border:1px solid #fff';
  host.prepend(b);
  b.onclick = () => {
    if ($('pwd')) { $('pwd').remove(); return; }
    const f = document.createElement('form');
    f.id = 'pwd'; f.className = 'box login';
    f.innerHTML = `<h3>Şifre değiştir</h3>
      <label for="np1">Yeni şifre (en az 8 karakter)</label><input id="np1" type="password" autocomplete="new-password" minlength="8" required>
      <label for="np2">Yeni şifre (tekrar)</label><input id="np2" type="password" autocomplete="new-password" minlength="8" required>
      <button class="btn" type="submit">Kaydet</button><p class="err" id="pmsg"></p>`;
    document.querySelector('main').prepend(f);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      if ($('np1').value !== $('np2').value) { $('pmsg').textContent = 'Şifreler aynı değil.'; return; }
      const { error } = await sb.auth.updateUser({ password: $('np1').value });
      if (error) { $('pmsg').textContent = errText(error); return; }
      f.innerHTML = '<h3>Şifren değiştirildi.</h3>';
      setTimeout(() => f.remove(), 2500);
    });
  };
}
