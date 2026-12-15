import { createClient } from '@supabase/supabase-js';
import './style.css';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const sb = url && key ? createClient(url, key) : null;
export const configured = !!sb;

export const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const $ = id => document.getElementById(id);
// Fiyat kutusu: "3.000", "3 000 ₺" gibi yazımlar 3000 olarak okunur (nokta binlik ayracıdır)
export const num = v => +String(v ?? '').replace(/,\d{1,2}\s*(₺|tl)?\s*$/i, '').replace(/[^\d]/g, '') || 0;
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
export const phoneKey = p => String(p || '').replace(/\D/g, '').slice(-10) || null;
export const debtTag = (debt, tl) => debt === undefined ? '' : `<span class="debt">Borç${debt ? ' ' + tl(debt) : ''}</span>`;
// Müşteriye hitap: ilk isim, baş harfi büyük + "Bey" (ör. "ali veli" → "Ali Bey")
export const hitap = n => { const f = String(n || '').trim().split(/\s+/)[0].toLocaleLowerCase('tr-TR'); return f ? f.charAt(0).toLocaleUpperCase('tr-TR') + f.slice(1) + ' Bey' : ''; };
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

export async function logout() {
  // Bu cihazdaki bildirim aboneliği çıkış yapan kişiye bildirim getirmesin
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) { await sb.rpc('remove_push', { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
  } catch { /* yoksay */ }
  await sb.auth.signOut(); location.reload();
}

// ---------- Telefon bildirimleri ----------
const VAPID = 'BDyjTdW0URdHXWN89wcUm_zpZYeJJQ4PP-7GzhZQH_GPJg8WpgdsbIgZZi-JBfO_hrHPS9XEwR3DvN48aG3RWzY';
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// Panelde bildirim durumu çubuğu: kapalıysa "Bildirimleri aç", açıksa küçük "Deneme bildirimi"
export async function pushBar(host) {
  const bar = document.createElement('div'); bar.className = 'pushbar'; host.prepend(bar);
  const msg = (h) => { bar.innerHTML = h; };
  if (!('serviceWorker' in navigator)) return bar.remove();
  if (isIOS() && !standalone()) return msg('<span>iPhone\'da bildirim almak için bu sayfayı Safari\'de <b>Paylaş → Ana Ekrana Ekle</b> ile ekleyip simgeden açın.</span>');
  if (!('PushManager' in window) || !('Notification' in window)) return msg('<span>Bu tarayıcı bildirim desteklemiyor. Chrome veya ana ekran uygulamasını kullanın.</span>');
  const reg = await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready;
  const draw = async (justOn) => {
    const sub = await reg.pushManager.getSubscription();
    if (Notification.permission === 'denied') return msg('<span>Bildirimler bu cihazda engellenmiş. Telefon ayarlarından bu uygulamaya bildirim izni verin.</span>');
    if (sub && Notification.permission === 'granted') {
      await sb.rpc('save_push', { p_endpoint: sub.endpoint, p_p256dh: sub.toJSON().keys.p256dh, p_auth: sub.toJSON().keys.auth, p_ua: navigator.userAgent });
      if (!justOn) return bar.remove();
      msg('<span class="ok">🔔 Bildirimler açıldı.</span>');
      return setTimeout(() => bar.remove(), 3000);
    }
    msg('<span>🔕 Bu cihazda bildirimler kapalı.</span> <button class="btn sm" id="pOn">Bildirimleri aç</button>');
  };
  bar.addEventListener('click', async e => {
    if (e.target.id === 'pOn') {
      e.target.disabled = true;
      try {
        if (await Notification.requestPermission() !== 'granted') return draw();
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID) });
        const k = sub.toJSON().keys;
        await must(sb.rpc('save_push', { p_endpoint: sub.endpoint, p_p256dh: k.p256dh, p_auth: k.auth, p_ua: navigator.userAgent }));
        await draw(true);
      } catch (err) { msg(`<span class="err">Bildirim açılamadı: ${esc(errText(err))}</span>`); }
    } else if (e.target.id === 'pTest') {
      e.target.disabled = true; e.target.textContent = 'Gönderildi, birkaç saniye içinde gelir';
      try { await must(sb.rpc('test_push')); } catch (err) { e.target.textContent = errText(err); }
    }
  });
  navigator.serviceWorker.addEventListener('message', ev => { if (ev.data === 'thl-yenile') location.reload(); });
  draw().catch(() => bar.remove());
}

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
      <p class="note" id="pLen" style="margin:6px 0 0" aria-live="polite"></p>
      <label for="np2">Yeni şifre (tekrar)</label><input id="np2" type="password" autocomplete="new-password" minlength="8" required>
      <p class="note" id="pSame" style="margin:6px 0 0" aria-live="polite"></p>
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="pShow">Şifreyi göster</label>
      <button class="btn" type="submit" id="pSave" disabled style="margin-top:10px">Kaydet</button><p class="err" id="pmsg"></p>`;
    document.querySelector('main').prepend(f);
    // Canlı kontrol: 8 karakter sayacı ve iki şifrenin aynı olması; ikisi tamamsa Kaydet açılır
    const chk = () => {
      const a = $('np1').value, b2 = $('np2').value, okL = a.length >= 8, okS = okL && a === b2;
      $('pLen').innerHTML = okL ? '<b style="color:#1d7a3c">✓ 8 karakter tamam</b>' : `<b class="down">${a.length} / 8 karakter</b>`;
      $('pSame').innerHTML = !b2 ? '' : a === b2 ? '<b style="color:#1d7a3c">✓ Şifreler aynı</b>' : '<b class="down">Şifreler aynı değil</b>';
      $('pSave').disabled = !okS; $('pSave').style.opacity = okS ? '' : '.5';
    };
    f.addEventListener('input', chk);
    $('pShow').addEventListener('change', () => { const t = $('pShow').checked ? 'text' : 'password'; $('np1').type = t; $('np2').type = t; });
    chk();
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

// ---------- Müşteri önerisi: ad veya telefon yazılırken kayıtlı müşterileri altta gösterir ----------
// opt: { name: input, phone: input, consent?: checkbox, onPick?: (c) => void }
export function suggest(opt) {
  const box = document.createElement('div');
  box.className = 'sugg'; box.hidden = true; box.setAttribute('role', 'listbox');
  let list = [], seq = 0, timer = null, active = -1;
  const ago = t => { if (!t) return ''; const d = Math.round((Date.now() - new Date(t)) / 864e5); return d <= 0 ? 'bugün' : d === 1 ? 'dün' : d < 30 ? d + ' gün önce' : Math.round(d / 30) + ' ay önce'; };
  const close = () => { box.hidden = true; active = -1; };
  const pick = c => {
    opt.name.value = c.name; if (opt.phone) opt.phone.value = c.phone || '';
    if (opt.consent) opt.consent.checked = !!c.consent;
    close(); opt.onPick?.(c);
  };
  const show = input => {
    if (!list.length) return close();
    input.insertAdjacentElement('afterend', box);
    box.innerHTML = list.map((c, i) => `<button type="button" role="option" data-i="${i}" class="${i === active ? 'on' : ''}"><b>${esc(c.name)}</b> <span>${esc(c.phone || '')}</span><small>${c.visits ? c.visits + ' geliş' : 'yeni'}${c.last_service ? ' · son: ' + esc(c.last_service) : ''}${c.last_visit ? ' · ' + ago(c.last_visit) : ''}</small></button>`).join('');
    box.hidden = false;
  };
  const run = input => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { list = []; return close(); }
    timer = setTimeout(async () => {
      const my = ++seq;
      const { data, error } = await sb.rpc('customer_suggest', { p_q: q });
      if (my !== seq || error) return;
      // Tam olarak seçilmiş müşteri yazılıysa listeyi gösterme
      list = (data || []).filter(c => !(c.name === opt.name.value.trim() && (!opt.phone || (c.phone || '') === opt.phone.value.trim())));
      active = -1; show(input);
    }, 250);
  };
  for (const input of [opt.name, opt.phone].filter(Boolean)) {
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('input', () => run(input));
    input.addEventListener('blur', () => setTimeout(() => { if (!box.contains(document.activeElement)) close(); }, 200));
    input.addEventListener('keydown', e => {
      if (box.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length; show(input); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(list[active]); }
      else if (e.key === 'Escape') close();
    });
  }
  box.addEventListener('mousedown', e => e.preventDefault()); // tıklayınca input odağı kaybolmasın
  box.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) pick(list[+b.dataset.i]); });
  return { close };
}
