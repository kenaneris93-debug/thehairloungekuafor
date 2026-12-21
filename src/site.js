import { sb, configured, $, DAYS, tl, esc, hm, toM, fromM, ds, pd, wd, fmtD, waNum, wa, pr, errText, must } from './lib.js';
import './site.css';
import { REVIEWS } from './reviews.js';

// Salon fotoğrafları (public/foto). Yeni fotoğraf eklemek için bu listeye bir satır eklenir.
const PHOTOS = [
  { s: '/foto/salon-1-800.webp', l: '/foto/salon-1-1600.webp', alt: 'The Hair Lounge salonu: duvardaki THL logosu ve bitkiler', pos: '50% 35%' },
];

let S = { settings: null, services: [], staff: [], busy: [] };
const bk = { svc: null, extra: [], staff: 'any', date: null, time: null };
// Seçilen tüm işlemler (ilk + ek; aynı işlem tekrar edebilir) ve toplam süre / fiyat
const bkIds = () => [bk.svc, ...bk.extra];
const bkDur = () => bkIds().reduce((a, id) => a + ((S.services.find(s => s.id === id) || {}).duration || 0), 0);
const bkPrice = () => { const L = bkIds().map(id => S.services.find(s => s.id === id)).filter(Boolean); const lo = L.reduce((a, s) => a + s.price, 0), hi = L.reduce((a, s) => a + (s.price_max || s.price), 0); return pr({ price: lo, price_max: hi > lo ? hi : null }); };
const bkLabel = () => { const m = new Map(); for (const id of bkIds()) m.set(id, (m.get(id) || 0) + 1); return [...m].map(([id, n]) => ((S.services.find(s => s.id === id) || {}).name || '') + (n > 1 ? ' ×' + n : '')).join(' + '); };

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

// Gün ızgarası: çalışma saatleri içindeki tüm başlangıç saatleri, boş olanlar işaretli (dolu saatler de gösterilir)
function grid(date, svcId, stId) {
  const free = new Set(slots(date, svcId, stId).map(([t]) => t));
  const d = pd(date), h = (S.settings.hours || [])[wd(d)];
  if (!h || !h.open || (S.settings.closed_days || []).includes(date) || !S.services.some(s => s.id === svcId)) return [];
  const dur = bkDur(), now = new Date(), today = date === ds(now), nowM = now.getHours() * 60 + now.getMinutes(), all = new Set();
  for (const st of (stId === 'any' ? S.staff : S.staff.filter(s => s.id === stId))) {
    if (+st.off_day === wd(d)) continue;
    const a = Math.max(toM(h.s), toM(st.start_time)), b = Math.min(toM(h.e), toM(st.end_time));
    for (let t = Math.ceil(a / 30) * 30; t + dur <= b; t += 30) if (!(today && t <= nowM + 30)) all.add(t);
  }
  return [...all].sort((x, y) => x - y).map(t => [t, free.has(t)]);
}

function slots(date, svcId, stId) {
  const d = pd(date), h = (S.settings.hours || [])[wd(d)];
  if (!h || !h.open || (S.settings.closed_days || []).includes(date)) return [];
  if (!S.services.some(s => s.id === svcId)) return [];
  const sv = { duration: bkDur() };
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

const ini = n => esc(((n || '?').trim()[0] || '?').toLocaleUpperCase('tr-TR'));
const svcName = id => S.services.find(x => x.id === id);

function renderInfo() {
  const sl = S.settings;
  $('svcCnt').textContent = S.services.length + ' hizmet';
  $('team').innerHTML = S.staff.map(s => `<div class="mate"><div class="av">${ini(s.name)}</div><h3>${esc(s.name)}</h3><span class="note">${esc(s.title || '')}</span><button type="button" class="btn sm" data-pick-staff="${s.id}">Randevu al</button></div>`).join('');
  const td = wd(new Date());
  $('hours').innerHTML = (sl.hours || []).map((h, i) => `<div class="${i === td ? 'today' : ''}"><span>${DAYS[i]}${i === td ? ' (bugün)' : ''}</span><span class="price">${h.open ? esc(h.s) + ' – ' + esc(h.e) : 'Kapalı'}</span></div>`).join('');
  openNow();
  $('addr').textContent = sl.addr;
  document.querySelectorAll('.waL').forEach(a => a.href = wa(sl.phone, 'Merhaba, randevu almak istiyorum.'));
  document.querySelectorAll('.telL').forEach(a => a.href = 'tel:+' + waNum(sl.phone));
  document.querySelectorAll('.telT').forEach(a => a.textContent = sl.phone);
  $('tel2L').hidden = !sl.phone2; $('tel2L').href = 'tel:+' + waNum(sl.phone2); $('tel2T').textContent = sl.phone2 || '';
  $('pn1').textContent = sl.pn1 || ''; $('pn2').textContent = sl.pn2 || '';
  $('mapBtn').href = sl.map_url || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('The Hair Lounge ' + sl.addr);
  const ig = (sl.ig || '').replace('@', '');
  $('igBtn').hidden = !ig; $('igBtn').href = 'https://instagram.com/' + encodeURIComponent(ig);
  $('revBtn').hidden = !sl.map_url; $('revBtn').href = sl.map_url || '#';
  renderReviews(sl.map_url);
  cookieBar(sl.ga_id);
}

const AY = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
const trD = d => { const [y, m, g] = d.split('-').map(Number); return `${g} ${AY[m - 1]} ${y}`; };
const stars = r => `<span class="stars" aria-label="5 üzerinden ${r} yıldız">${'★'.repeat(Math.round(r))}${'☆'.repeat(5 - Math.round(r))}</span>`;
// Google "G" simgesi: yorumların Google'dan geldiğini gösterir
const GICON = '<svg class="gi" viewBox="0 0 48 48" width="14" height="14" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
function renderReviews(mapUrl) {
  const R = REVIEWS, all = mapUrl || R.write;
  $('rvSum').innerHTML = `<b class="big">${String(R.rating).replace('.', ',')}</b><div>${stars(R.rating)}<small>${GICON} Google puanımız</small></div><span class="acts2"><a class="btn" href="${esc(all)}" target="_blank" rel="noopener" data-rev>Tümünü gör</a><a class="btn" href="${esc(R.write)}" target="_blank" rel="noopener" data-rev>Yorum yaz</a></span>`;
  $('rvList').innerHTML = R.items.map(x => `<article class="rv"><header><span class="av">${esc(x.n[0])}</span><div><b>${esc(x.n)}</b><small>${trD(x.d)}</small></div>${stars(x.r)}</header><span class="gsrc">${GICON} Google yorumu</span><p>${esc(x.t)}</p>${x.rep ? `<div class="rep"><b>Salonun yanıtı</b><p>${esc(x.rep)}</p></div>` : ''}</article>`).join('');
  $('rvSrc').textContent = `Yorumlar Google İşletme Profilimizden alınmıştır, puan ${trD(R.asOf)} tarihlidir.`;
}

function renderSvcs() {
  $('svcList').innerHTML = S.services.map(s => `<button type="button" class="sv" data-svc="${s.id}" aria-pressed="${s.id === bk.svc}"><b>${esc(s.name)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}<span class="ft"><span class="dur">${s.duration} dk</span><span class="price">${pr(s)}</span><span class="pl" aria-hidden="true">${s.id === bk.svc ? '✓' : '+'}</span></span></button>`).join('');
}

// Şu an açık mı? (salon saatine göre)
function openNow() {
  const h = (S.settings.hours || []), now = new Date(), i = wd(now), m = now.getHours() * 60 + now.getMinutes(), d = h[i];
  const el = $('openNow'); el.hidden = false;
  const off = k => (S.settings.closed_days || []).includes(ds(new Date(now.getFullYear(), now.getMonth(), now.getDate() + k)));
  if (d && d.open && !off(0) && m >= toM(d.s) && m < toM(d.e)) { el.className = 'open'; el.textContent = `Şu an açık · ${d.e}'e kadar`; return; }
  for (let k = 0; k < 7; k++) {
    const j = (i + k) % 7, x = h[j];
    if (!x || !x.open || off(k) || (k === 0 && m >= toM(x.s))) continue;
    el.className = 'open closed'; el.textContent = `Şu an kapalı · ${k === 0 ? 'bugün' : k === 1 ? 'yarın' : DAYS[j]} ${x.s}'de açılır`; return;
  }
  el.hidden = true;
}

function renderBook() {
  if (!S.services.length) { $('bookF').innerHTML = '<p class="empty">Şu an online randevu alınamıyor. Lütfen WhatsApp\'tan yazın.</p>'; return; }
  if (!bk.svc || !S.services.some(s => s.id === bk.svc)) bk.svc = S.services[0].id;
  bk.extra = bk.extra.filter(id => S.services.some(s => s.id === id));
  renderSvcs();
  const s = svcName(bk.svc), one = !bk.extra.length;
  $('bSel').innerHTML = `<span><b>${esc(one ? s.name : bkLabel())}</b><small>${bkDur()} dk · ${bkPrice()}</small></span><a href="#hizmetler" data-change-svc>Değiştir</a>` +
    (bk.extra.length ? `<div class="bk-ex">${bk.extra.map((id, i) => `<span class="cd">+ ${esc((svcName(id) || {}).name || '')}<button type="button" class="x" data-xrm="${i}" aria-label="${esc((svcName(id) || {}).name || '')} işlemini çıkar">✕</button></span>`).join('')}</div>` : '') +
    (bk.extra.length < 3 ? `<label class="bk-add"><span class="sr-only">Başka işlem ekle</span><select data-addx><option value="">+ İşlem ekle (örn. çocuğa saç kesimi)</option>${S.services.map(v => `<option value="${v.id}">${esc(v.name)} · ${v.duration} dk · ${pr(v)}</option>`).join('')}</select></label>` : '');
  $('bSt').innerHTML = `<button type="button" class="any" data-st="any" aria-pressed="${bk.staff === 'any'}"><i>✦</i>Fark etmez</button>` + S.staff.map(x => `<button type="button" data-st="${x.id}" aria-pressed="${x.id === bk.staff}"><i>${ini(x.name)}</i>${esc((x.name || '').split(' ')[0])}</button>`).join('');
  const days = []; const d = new Date();
  for (let i = 0; i < 14; i++) { const x = new Date(d); x.setDate(d.getDate() + i); days.push(x); }
  if (!bk.date) bk.date = ds(days.find(x => slots(ds(x), bk.svc, bk.staff).length) || days[0]);
  $('bDays').innerHTML = days.map((x, i) => {
    const k = ds(x), n = slots(k, bk.svc, bk.staff).length;
    const w = i === 0 ? 'Bugün' : i === 1 ? 'Yarın' : x.toLocaleDateString('tr-TR', { weekday: 'short' });
    return `<button type="button" class="chip" data-day="${k}" aria-pressed="${k === bk.date}" ${n ? '' : 'disabled'}>${w}<br>${x.getDate()} ${x.toLocaleDateString('tr-TR', { month: 'short' })}</button>`;
  }).join('');
  const gr = grid(bk.date, bk.svc, bk.staff), nFree = gr.filter(([, f]) => f).length;
  if (!gr.some(([t, f]) => f && fromM(t) === bk.time)) bk.time = null;
  $('bSlots').innerHTML = gr.length ? `<p class="bk-leg"><span><i class="f"></i>Boş</span><span><i class="b"></i>Dolu</span>${nFree ? '' : '<b>Bu gün dolu</b>'}</p>` +
    gr.map(([t, f]) => f ? `<button type="button" class="chip" data-time="${fromM(t)}" aria-pressed="${fromM(t) === bk.time}">${fromM(t)}</button>`
      : `<button type="button" class="chip busy" disabled aria-label="${fromM(t)} dolu"><s>${fromM(t)}</s><small>dolu</small></button>`).join('') : '<p class="empty">Bu gün kapalı.</p>';
  $('bSum').textContent = bk.time ? `${fmtD(bk.date)}, saat ${bk.time}` : 'Saat seçin';
  $('dockTxt').textContent = bk.time ? `Randevu al · ${bk.time}` : 'Randevu al';
}

// Telefonda randevu paneli alttan açılır; masaüstünde sağda sabit durur
const mobile = () => matchMedia('(max-width: 980px)').matches;
function openBook() {
  if (!mobile()) { $('randevu').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  $('randevu').classList.add('open'); $('bkShade').hidden = false; document.body.style.overflow = 'hidden';
}
function closeBook() { $('randevu').classList.remove('open'); $('bkShade').hidden = true; document.body.style.overflow = ''; }
$('bkClose').addEventListener('click', closeBook);
$('bkShade').addEventListener('click', closeBook);
addEventListener('keydown', e => { if (e.key === 'Escape') closeBook(); });
document.addEventListener('click', e => {
  if (e.target.closest('[data-open-book]')) { e.preventDefault(); openBook(); return; }
  const sv = e.target.closest('[data-svc]');
  if (sv) { bk.svc = sv.dataset.svc; bk.date = null; renderBook(); openBook(); return; }
  const ps = e.target.closest('[data-pick-staff]');
  if (ps) { bk.staff = ps.dataset.pickStaff; bk.date = null; renderBook(); openBook(); return; }
  if (e.target.closest('[data-change-svc]')) { e.preventDefault(); closeBook(); $('hizmetler').scrollIntoView({ behavior: 'smooth' }); }
});

$('bSel').addEventListener('change', e => { const sl = e.target.closest('[data-addx]'); if (!sl || !sl.value) return; bk.extra.push(sl.value); bk.date = null; bk.time = null; renderBook(); });
$('bSel').addEventListener('click', e => { const b = e.target.closest('[data-xrm]'); if (!b) return; bk.extra.splice(+b.dataset.xrm, 1); bk.date = null; bk.time = null; renderBook(); });
$('bSt').addEventListener('click', e => { const b = e.target.closest('[data-st]'); if (!b) return; bk.staff = b.dataset.st; if (bk.date && !slots(bk.date, bk.svc, bk.staff).length) bk.date = null; renderBook(); });
$('bDays').addEventListener('click', e => { const b = e.target.closest('[data-day]'); if (!b) return; bk.date = b.dataset.day; bk.time = null; renderBook(); });
$('bSlots').addEventListener('click', e => { const b = e.target.closest('[data-time]'); if (!b) return; bk.time = b.dataset.time; renderBook(); });

// Gönderimden önce özet: müşteri bilgileri kontrol eder, yanlışı "Düzelt" ile değiştirir
let sending = false;
const stName = () => bk.staff === 'any' ? 'Fark etmez (ilk müsait berber)' : ((S.staff.find(x => x.id === bk.staff) || {}).name || '');
function showReview(done) {
  const name = $('bName').value.trim(), phone = $('bPhone').value.trim();
  const row = (l, v, k) => `<div class="bkr"><span>${l}</span><b>${esc(v)}</b>${done ? '' : `<button type="button" data-fix="${k}">Düzelt</button>`}</div>`;
  $('bRev').innerHTML = (done ? `<div class="done"><b>✓ Randevu talebiniz alındı.</b><br><span class="note">Salon onayladığında WhatsApp'tan bilgi verilecek. Değişiklik için WhatsApp'tan yazabilirsiniz.</span></div>`
      : '<h4>Randevu özeti</h4><p class="note" style="margin:0 0 6px">Bilgileri kontrol edin. Yanlış olanı "Düzelt" ile değiştirin.</p>') +
    row('Ad soyad', name, 'name') + row('Telefon', phone, 'phone') + row(bk.extra.length ? 'İşlemler' : 'Hizmet', `${bkLabel()} · ${bkDur()} dk · ${bkPrice()}`, 'svc') +
    row('Berber', stName(), 'st') + row('Gün', fmtD(bk.date), 'day') + row('Saat', bk.time, 'time') +
    (done ? '<button type="button" class="btn bk-go" data-new>Yeni randevu talebi</button>'
      : `<button type="button" class="btn bk-go" data-send>Onayla ve talebi gönder</button><p class="note" id="rMsg" style="margin:8px 0 0">Talebiniz salon onayladıktan sonra kesinleşir.</p><button type="button" class="bk-back" data-fix="back">← Geri dön</button>`);
  $('bRev').hidden = false; $('bookF').classList.add('rev');
  $('randevu').scrollTop = 0; if (!mobile()) $('randevu').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function hideReview(focusId) {
  $('bRev').hidden = true; $('bookF').classList.remove('rev');
  const el = focusId && $(focusId);
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (el.matches('input')) setTimeout(() => el.focus(), 300); }
}
$('bookF').addEventListener('submit', e => {
  e.preventDefault();
  const msg = $('bMsg');
  if (!bk.time) { msg.innerHTML = '<span class="warn">Lütfen bir saat seçin.</span>'; return; }
  const name = $('bName').value.trim(), phone = $('bPhone').value.trim();
  if (name.length < 2) { msg.innerHTML = '<span class="warn">Lütfen adınızı yazın.</span>'; return; }
  if (phone.replace(/\D/g, '').length < 10) { msg.innerHTML = '<span class="warn">Telefon numarası eksik görünüyor.</span>'; return; }
  msg.textContent = 'Talebiniz salon onayladıktan sonra kesinleşir; onay WhatsApp\'tan iletilir.';
  showReview(false);
});
$('bRev').addEventListener('click', async e => {
  const fx = e.target.closest('[data-fix]');
  if (fx) {
    const k = fx.dataset.fix;
    if (k === 'svc') { hideReview(); closeBook(); $('hizmetler').scrollIntoView({ behavior: 'smooth' }); return; }
    return hideReview({ name: 'bName', phone: 'bPhone', st: 'stSt', day: 'stDay', time: 'stTime', back: null }[k]);
  }
  if (e.target.closest('[data-new]')) {
    bk.time = null; bk.extra = []; $('bName').value = ''; $('bPhone').value = ''; $('bOk').checked = false; hideReview('stSvc');
    try { await loadBusy(); } catch { /* yoksay */ } renderBook(); return;
  }
  if (!e.target.closest('[data-send]') || sending) return;
  const b = e.target.closest('[data-send]'), rm = $('rMsg');
  sending = true; b.disabled = true; rm.textContent = 'Gönderiliyor…';
  const { error } = await sb.rpc('request_appointment', {
    p_name: $('bName').value.trim(), p_phone: $('bPhone').value.trim(), p_service: bk.svc, p_staff: bk.staff === 'any' ? null : bk.staff,
    p_day: bk.date, p_at: bk.time, p_consent: $('bOk').checked, ...(bk.extra.length ? { p_extra: bk.extra } : {}),
  });
  sending = false; b.disabled = false;
  if (error) {
    rm.innerHTML = `<span class="warn">${esc(errText(error))}</span> Saati değiştirmek için "Düzelt"e basın.`;
    try { await loadBusy(); renderBook(); } catch { /* yoksay */ }
    return;
  }
  track('generate_lead', { yontem: 'online_randevu' });
  showReview(true);
});

const kv = () => {
  if (location.hash === '#kvkk') { $('kvkkD').open = true; $('kvkk').scrollIntoView(); }
  // Instagram ve diğer linkler: thehairloungekuafor.com/#randevu doğrudan randevu panelini açar
  if (location.hash === '#randevu') openBook();
};
window.addEventListener('hashchange', kv);

(async () => {
  if (!configured) { $('bookF').innerHTML = '<p class="empty">Randevu sistemi henüz bağlanmadı.</p>'; return; }
  try { await load(); renderInfo(); renderBook(); kv(); }
  catch (e) { $('bookF').innerHTML = `<p class="warn">Bilgiler yüklenemedi: ${esc(errText(e))}. Sayfayı yenileyin ya da WhatsApp'tan yazın.</p>`; }
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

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
  else if (a.id === 'revBtn' || a.hasAttribute('data-rev')) track('yorum_tiklama');
}, true);

// ---------- Galeri: kaydırılabilir, birden fazla fotoğrafta noktalar ve oklar ----------
{
  const tr = $('galTrack');
  tr.innerHTML = PHOTOS.map((p, i) => `<figure><img src="${p.l}" srcset="${p.s} 800w, ${p.l} 1600w" sizes="100vw" alt="${esc(p.alt)}" style="object-position:${p.pos || '50% 50%'}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}></figure>`).join('');
  if (PHOTOS.length > 1) {
    const dots = $('galDots'), nav = document.querySelectorAll('.gal-nav');
    dots.innerHTML = PHOTOS.map((_, i) => `<button type="button" aria-label="${i + 1}. fotoğraf" aria-current="${i === 0}"></button>`).join('');
    nav.forEach(b => b.hidden = false);
    const cur = () => Math.round(tr.scrollLeft / tr.clientWidth);
    const go = i => tr.scrollTo({ left: ((i + PHOTOS.length) % PHOTOS.length) * tr.clientWidth, behavior: 'smooth' });
    tr.addEventListener('scroll', () => { const c = cur(); [...dots.children].forEach((d, i) => d.setAttribute('aria-current', i === c)); }, { passive: true });
    dots.addEventListener('click', e => { const i = [...dots.children].indexOf(e.target); if (i >= 0) go(i); });
    document.querySelector('.gal-nav.prev').onclick = () => go(cur() - 1);
    document.querySelector('.gal-nav.next').onclick = () => go(cur() + 1);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => { if (!document.hidden) go(cur() + 1); }, 6000);
  }
}

// ---------- Sekmeler: kaydırırken bulunduğun bölüm işaretlenir ----------
{
  const tabs = [...document.querySelectorAll('#tabs a')];
  const secs = tabs.map(a => document.querySelector(a.getAttribute('href')));
  const io = new IntersectionObserver(es => {
    for (const e of es) if (e.isIntersecting) {
      const i = secs.indexOf(e.target);
      tabs.forEach((a, j) => a.classList.toggle('on', j === i));
      const t = tabs[i], bar = t.parentElement; bar.scrollLeft = t.offsetLeft - (bar.clientWidth - t.clientWidth) / 2;
    }
  }, { rootMargin: '-45% 0px -50% 0px' });
  secs.forEach(s => s && io.observe(s));
}
