import { sb, configured, $, DAYS, tl, esc, hm, toM, fromM, ds, pd, wd, fmtD, waNum, wa, pr, errText, must } from './lib.js';

let S = { settings: null, services: [], staff: [], busy: [] };
const bk = { svc: null, staff: 'any', date: null, time: null };

async function load() {
  const [settings, services, staff] = await Promise.all([
    must(sb.from('settings').select('*').eq('id', 1).single()),
    must(sb.from('services').select('id,name,price,price_max,duration,note,sort').eq('active', true).order('sort')),
    must(sb.from('staff').select('id,name,title,start_time,end_time,off_day,sort').eq('active', true).order('sort')),
  ]);
  S.settings = settings; S.services = services; S.staff = staff;
  await loadBusy();
}

async function loadBusy() {
  const d1 = new Date(), d2 = new Date(); d2.setDate(d2.getDate() + 14);
  S.busy = await must(sb.rpc('busy_slots', { d1: ds(d1), d2: ds(d2) }));
}

function clash(st, date, t, dur) {
  return S.busy.some(a => a.staff_id === st && a.day === date && t < toM(a.at) + a.duration && toM(a.at) < t + dur);
}

function slots(date, svcId, stId) {
  const d = pd(date), h = (S.settings.hours || [])[wd(d)];
  if (!h || !h.open) return [];
  const sv = S.services.find(s => s.id === svcId); if (!sv) return [];
  const now = new Date(), today = date === ds(now), nowM = now.getHours() * 60 + now.getMinutes();
  const res = new Map();
  for (const st of (stId === 'any' ? S.staff : S.staff.filter(s => s.id === stId))) {
    if (+st.off_day === wd(d)) continue;
    const a = Math.max(toM(h.s), toM(st.start_time)), b = Math.min(toM(h.e), toM(st.end_time));
    for (let t = Math.ceil(a / 30) * 30; t + sv.duration <= b; t += 30) {
      if (today && t <= nowM + 30) continue;
      if (clash(st.id, date, t, sv.duration)) continue;
      if (!res.has(t)) res.set(t, st.id);
    }
  }
  return [...res.entries()].sort((x, y) => x[0] - y[0]);
}

function renderInfo() {
  const sl = S.settings;
  $('svcList').innerHTML = S.services.map(s => `<div><span><b>${esc(s.name)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}</span><span class="price">${pr(s)}</span></div>`).join('');
  $('team').innerHTML = S.staff.map(s => `<div class="member"><div class="av">${esc((s.name || '?')[0])}</div><div><h3>${esc(s.name)}</h3><span class="note">${esc(s.title)}</span></div></div>`).join('');
  const td = wd(new Date());
  $('hours').innerHTML = (sl.hours || []).map((h, i) => `<div class="${i === td ? 'today' : ''}"><span>${DAYS[i]}${i === td ? ' (bugün)' : ''}</span><span class="price">${h.open ? esc(h.s) + ' – ' + esc(h.e) : 'Kapalı'}</span></div>`).join('');
  $('addr').textContent = sl.addr;
  document.querySelectorAll('.waL').forEach(a => a.href = wa(sl.phone, 'Merhaba, randevu almak istiyorum.'));
  document.querySelectorAll('.telL').forEach(a => a.href = 'tel:+' + waNum(sl.phone));
  document.querySelectorAll('.telT').forEach(a => a.textContent = sl.phone);
  $('tel2L').hidden = !sl.phone2; $('tel2L').href = 'tel:+' + waNum(sl.phone2); $('tel2T').textContent = sl.phone2 || '';
  $('pn1').textContent = sl.pn1 || ''; $('pn2').textContent = sl.pn2 || '';
  $('mapBtn').href = sl.map_url || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('The Hair Lounge ' + sl.addr);
  const ig = (sl.ig || '').replace('@', '');
  cookieBar(sl.ga_id);
  $('igBtn').hidden = !ig; $('igBtn').href = 'https://instagram.com/' + encodeURIComponent(ig); $('igBtn').textContent = 'Instagram: @' + ig;
}

function renderBook() {
  if (!S.services.length) { $('bookF').innerHTML = '<p class="empty">Şu an online randevu alınamıyor. Lütfen WhatsApp\'tan yazın.</p>'; return; }
  if (!bk.svc || !S.services.some(s => s.id === bk.svc)) bk.svc = S.services[0].id;
  $('bSvc').innerHTML = S.services.map(s => `<option value="${s.id}" ${s.id === bk.svc ? 'selected' : ''}>${esc(s.name)} · ${pr(s)} · ${s.duration} dk</option>`).join('');
  $('bSt').innerHTML = '<option value="any">Fark etmez</option>' + S.staff.map(s => `<option value="${s.id}" ${s.id === bk.staff ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  const days = []; const d = new Date();
  for (let i = 0; i < 14; i++) { const x = new Date(d); x.setDate(d.getDate() + i); days.push(x); }
  if (!bk.date) bk.date = ds(days.find(x => slots(ds(x), bk.svc, bk.staff).length) || days[0]);
  $('bDays').innerHTML = days.map(x => {
    const k = ds(x), n = slots(k, bk.svc, bk.staff).length;
    return `<button type="button" class="chip" data-day="${k}" aria-pressed="${k === bk.date}" ${n ? '' : 'disabled'}>${x.toLocaleDateString('tr-TR', { weekday: 'short' })}<br>${x.getDate()} ${x.toLocaleDateString('tr-TR', { month: 'short' })}</button>`;
  }).join('');
  const sl = slots(bk.date, bk.svc, bk.staff);
  if (!sl.some(([t]) => fromM(t) === bk.time)) bk.time = null;
  $('bSlots').innerHTML = sl.length ? sl.map(([t]) => `<button type="button" class="chip" data-time="${fromM(t)}" aria-pressed="${fromM(t) === bk.time}">${fromM(t)}</button>`).join('') : '<p class="empty">Bu gün için boş saat yok.</p>';
  const s = S.services.find(x => x.id === bk.svc);
  $('bSum').textContent = bk.time ? `${s.name}, ${fmtD(bk.date)} ${bk.time}` : 'Saat seçin';
}

$('bSvc').addEventListener('change', e => { bk.svc = e.target.value; bk.date = null; renderBook(); });
$('bSt').addEventListener('change', e => { bk.staff = e.target.value; bk.date = null; renderBook(); });
$('bDays').addEventListener('click', e => { const b = e.target.closest('[data-day]'); if (!b) return; bk.date = b.dataset.day; bk.time = null; renderBook(); });
$('bSlots').addEventListener('click', e => { const b = e.target.closest('[data-time]'); if (!b) return; bk.time = b.dataset.time; renderBook(); });

let sending = false;
$('bookF').addEventListener('submit', async e => {
  e.preventDefault();
  if (sending) return;
  const msg = $('bMsg');
  if (!bk.time) { msg.innerHTML = '<span class="warn">Lütfen bir saat seçin.</span>'; return; }
  const name = $('bName').value.trim(), phone = $('bPhone').value.trim();
  if (name.length < 2) { msg.innerHTML = '<span class="warn">Lütfen adınızı yazın.</span>'; return; }
  if (phone.replace(/\D/g, '').length < 10) { msg.innerHTML = '<span class="warn">Telefon numarası eksik görünüyor.</span>'; return; }
  sending = true; msg.textContent = 'Gönderiliyor…';
  const { error } = await sb.rpc('request_appointment', {
    p_name: name, p_phone: phone, p_service: bk.svc, p_staff: bk.staff === 'any' ? null : bk.staff,
    p_day: bk.date, p_at: bk.time, p_consent: $('bOk').checked,
  });
  sending = false;
  if (error) {
    msg.innerHTML = `<span class="warn">${esc(errText(error))}</span>`;
    try { await loadBusy(); renderBook(); } catch { /* yoksay */ }
    return;
  }
  track('generate_lead', { yontem: 'online_randevu' });
  msg.innerHTML = `<span class="ok">Talebiniz alındı: ${esc(fmtD(bk.date))} ${esc(bk.time)}.</span> Salon onayladığında WhatsApp'tan bilgi verilecek.`;
  bk.time = null; $('bName').value = ''; $('bPhone').value = ''; $('bOk').checked = false;
  renderBook();
});

const kv = () => { if (location.hash === '#kvkk') { $('kvkkD').open = true; $('kvkk').scrollIntoView(); } };
window.addEventListener('hashchange', kv);

(async () => {
  if (!configured) { $('bookF').innerHTML = '<p class="empty">Randevu sistemi henüz bağlanmadı.</p>'; return; }
  try { await load(); renderInfo(); renderBook(); kv(); }
  catch (e) { $('bookF').innerHTML = `<p class="warn">Bilgiler yüklenemedi: ${esc(errText(e))}. Sayfayı yenileyin ya da WhatsApp'tan yazın.</p>`; }
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// Netlify rozeti varsa alttaki Ara/WhatsApp çubuğunu rozetin üstüne kaldır (rozet nerede olursa olsun)
const nlb = () => {
  const f = document.getElementById('nl-badge-frame'), dock = document.querySelector('.dock');
  if (!dock) return;
  let pad = '';
  if (f && f.offsetWidth > 0 && f.offsetHeight > 0) {
    const r = f.getBoundingClientRect(), fromBottom = innerHeight - r.top;
    if (r.bottom > innerHeight - 120 && fromBottom < 200) pad = Math.ceil(fromBottom + 10) + 'px';
  }
  dock.style.paddingBottom = pad;
};
new MutationObserver(nlb).observe(document.body, { childList: true });
addEventListener('resize', nlb); setInterval(nlb, 2000); nlb();

// ---------- Google Analytics (yalnızca çerez onayından sonra) ----------
const CK = 'thl_cerez';
let gaReady = false;
export function track(name, params = {}) { if (gaReady && window.gtag) window.gtag('event', name, params); }
function loadGA(id) {
  if (gaReady || !id) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', id, { anonymize_ip: true });
  const sc = document.createElement('script'); sc.async = true; sc.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
  document.head.appendChild(sc); gaReady = true;
}
function cookieBar(id) {
  if (!id) return;
  const c = localStorage.getItem(CK);
  if (c === 'evet') return loadGA(id);
  if (c === 'hayir') return;
  if ($('ckBar')) return;
  const d = document.createElement('div'); d.id = 'ckBar'; d.className = 'ckbar'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Çerez tercihi');
  d.innerHTML = `<p>Sitemizi kaç kişinin, hangi reklam veya bağlantıdan ziyaret ettiğini ölçmek için Google Analytics çerezlerini kullanmak istiyoruz. Ayrıntılar <a href="#kvkk">KVKK metninde</a>.</p><div><button class="btn sm ghost" data-ck="hayir">Reddet</button><button class="btn sm" data-ck="evet">Kabul et</button></div>`;
  document.body.appendChild(d);
  d.addEventListener('click', e => { const b = e.target.closest('[data-ck]'); if (!b) return; localStorage.setItem(CK, b.dataset.ck); d.remove(); if (b.dataset.ck === 'evet') loadGA(id); });
}
document.addEventListener('click', e => {
  const a = e.target.closest('a,button'); if (!a) return;
  if (a.id === 'ckReset') { e.preventDefault(); localStorage.removeItem(CK); cookieBar(S.settings?.ga_id); return; }
  if (a.classList.contains('telL') || a.id === 'tel2L') track('telefon_arama', { konum: a.closest('.dock') ? 'alt_cubuk' : 'sayfa' });
  else if (a.classList.contains('waL')) track('whatsapp_tiklama', { konum: a.closest('.dock') ? 'alt_cubuk' : 'sayfa' });
  else if (a.id === 'mapBtn') track('yol_tarifi');
  else if (a.id === 'igBtn') track('instagram_tiklama');
}, true);

// Salon fotoğrafları: birden fazlaysa 5 saniyede bir değişir
{
  const ph = [...document.querySelectorAll('.photos img')];
  if (ph.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let i = 0;
    setInterval(() => { if (document.hidden) return; ph[i].classList.remove('on'); i = (i + 1) % ph.length; ph[i].classList.add('on'); }, 5000);
  }
}
