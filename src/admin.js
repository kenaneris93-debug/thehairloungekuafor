import { sb, configured, $, DAYS, tl, esc, hm, toM, ds, fmtD, fmtT, wa, pr, first, sum, since, errText, must, notConfigured, requireLogin, logout, passwordButton, panelSwitch, wrongAccount, wake, suggest, pushBar } from './lib.js';
import { calendar } from './calendar.js';

const root = $('root');
const D = { msgs: [], cancelledSent: [], paid: new Set(), settings: null, services: [], staff: [], pending: [], approved: [], open: [], closed: [], report: [] };
let tab = 'masa', period = 'ay', flash = null, cal = null, picked = [];

const stName = id => (D.staff.find(s => s.id === id) || { name: '?' }).name;
const msgFor = t => (D.settings.msg_tpl || '').replace('{ad}', first(t.customer_name)).replace('{link}', D.settings.review_link || '');
const okMsg = a => `Merhaba ${first(a.customer_name)}, ${fmtD(a.day)} saat ${hm(a.at)} için ${a.service_name} randevunuz onaylandı (berber: ${stName(a.staff_id)}). The Hair Lounge, ${D.settings.addr}`;
const cxMsg = a => `Merhaba ${first(a.customer_name)}, ${fmtD(a.day)} saat ${hm(a.at)} randevunuz iptal edilmiştir. Yeni bir saat için bize yazabilirsiniz. The Hair Lounge`;
const noMsg = a => `Merhaba ${first(a.customer_name)}, maalesef ${fmtD(a.day)} saat ${hm(a.at)} için randevu talebinizi karşılayamıyoruz. Başka bir saat için bize yazabilirsiniz. The Hair Lounge`;
const closedFlash = (t, pay) => {
  const title = `${t.customer_name} adisyonu kapandı (${tl(sum(t))}, ${pay}).`;
  return t.consent && t.phone ? { title, text: msgFor(t), phone: t.phone } : { title, note: t.phone ? 'Müşterinin mesaj izni yok; memnuniyet mesajı gönderilmeyecek.' : 'Telefon girilmedi; memnuniyet mesajı gönderilemez.' };
};
const clash = a => D.approved.some(x => x.staff_id === a.staff_id && x.day === a.day && x.id !== a.id && toM(a.at) < toM(x.at) + x.duration && toM(x.at) < toM(a.at) + a.duration);

async function load() {
  const today = ds(new Date());
  const [settings, services, staff, pending, approved, open, closed, report, cancelledSent] = await Promise.all([
    must(sb.from('settings').select('*').eq('id', 1).single()),
    must(sb.from('services').select('*').eq('active', true).order('sort')),
    must(sb.from('staff').select('*').order('sort')),
    must(sb.from('appointments').select('*').eq('status', 'pending').gte('day', today).order('day').order('at')),
    must(sb.from('appointments').select('*').eq('status', 'approved').gte('day', today).order('day').order('at')),
    must(sb.from('tickets').select('*,ticket_items(*)').eq('status', 'open').order('opened_at')),
    must(sb.from('tickets').select('*,ticket_items(*)').eq('status', 'closed').order('closed_at', { ascending: false }).limit(15)),
    must(sb.rpc('revenue_report', { p_from: since(period).toISOString() })),
    must(sb.from('appointments').select('*').eq('status', 'cancelled').eq('wa_sent', 'ok').gte('day', today).order('day').order('at')),
  ]);
  const ids = approved.map(a => a.id);
  const paid = new Set(ids.length ? (await must(sb.from('tickets').select('appointment_id').in('appointment_id', ids))).map(t => t.appointment_id) : []);
  Object.assign(D, { settings, services, staff, pending, approved, open, closed, report, paid });
  // Müşteriye gönderilmesi gereken WhatsApp mesajları (personelin yazdığı/değiştirdiği/iptal ettiği randevular)
  D.msgs = [...approved.filter(a => a.phone && a.wa_sent !== 'ok').map(a => ({ a, kind: 'ok' })), ...cancelledSent.filter(a => a.phone).map(a => ({ a, kind: 'iptal' }))];
}

// ---------- Müşteriler ----------
let custs = [], custKey = null;
async function loadCustomers() {
  try {
    custs = await must(sb.rpc('customer_list', { p_q: $('mQ').value }));
    $('mList').innerHTML = custs.length ? '<table><tr><th>Müşteri</th><th class="n">Geliş</th><th class="n">Toplam</th><th>Son geliş</th><th>Sıradaki randevu</th></tr>' +
      custs.map(c => `<tr class="pick" data-cust="${esc(c.key)}" tabindex="0"><td><b>${esc(c.name)}</b><br><span class="note">${esc(c.phone)}${c.consent ? '' : ' · mesaj izni yok'}</span></td><td class="n">${c.visits}</td><td class="n">${tl(c.total)}</td><td>${c.last_visit ? esc(fmtT(c.last_visit)) : '—'}</td><td>${c.next_appt ? esc(fmtD(c.next_appt)) : '—'}</td></tr>`).join('') + '</table>'
      : '<p class="empty">Kayıt bulunamadı.</p>';
    $('mInfo').textContent = `${custs.length} müşteri${custs.length === 300 ? ' (ilk 300 gösteriliyor, arama yapın)' : ''}. Kayıtlar telefon numarasına göre birleştirilir; telefonu olmayan kayıtlar listede yer almaz.`;
  } catch (err) { $('mList').innerHTML = `<p class="err">${esc(errText(err))}</p>`; }
}
const ST_TR = { approved: 'onaylı', pending: 'onay bekliyor', rejected: 'reddedildi', cancelled: 'iptal', open: 'açık', closed: 'kapalı' };
async function showCustomer(key) {
  custKey = key;
  const c = custs.find(x => x.key === key);
  try {
    const H = await must(sb.rpc('customer_history', { p_key: key }));
    $('mDet').innerHTML = `<div class="box"><div class="ptitle" style="margin:0 0 8px"><h3 style="margin:0">${esc(c.name)}</h3><a class="btn sm" style="background:#1c9e4f;color:#fff" href="${wa(c.phone, `Merhaba ${first(c.name)}, `)}" target="_blank" rel="noopener">WhatsApp</a></div>
      <p class="note" style="margin:0 0 12px">${esc(c.phone)} · ${c.visits} geliş · toplam ${tl(c.total)}${c.visits ? ` · ortalama ${tl(Math.round(c.total / c.visits))}` : ''}</p>
      <div class="scroll"><table><tr><th>Tarih</th><th>Kayıt</th><th>Detay</th><th>Berber</th><th class="n">Tutar</th></tr>${H.map(h => `<tr><td style="white-space:nowrap">${h.kind === 'randevu' ? esc(fmtD(h.day)) : esc(fmtT(h.ts))}</td><td>${h.kind === 'adisyon' ? 'Adisyon' : 'Randevu'} <span class="note">(${ST_TR[h.status] || h.status}${h.pay ? ', ' + h.pay : ''})</span></td><td>${esc(h.detail || '')}</td><td>${esc(stName(h.staff_id))}</td><td class="n">${h.amount != null ? tl(h.amount) : ''}</td></tr>`).join('')}</table></div>
      <details style="margin-top:16px"><summary class="note">KVKK: verilerini sil</summary>
        <p class="note">Müşteri silinme talep ederse: ad ve telefon tüm kayıtlardan kalıcı olarak silinir, ileri tarihli randevuları iptal edilir. Ciro tutarları "Silinmiş müşteri" adıyla korunur. Geri alınamaz.</p>
        <button class="btn sm" id="mForget" style="background:#c8202f;color:#fff">Bu müşterinin kişisel verilerini sil</button></details></div>`;
    $('mDet').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) { $('mDet').innerHTML = `<p class="err">${esc(errText(err))}</p>`; }
}
async function forgetCustomer() {
  const c = custs.find(x => x.key === custKey); if (!c) return;
  const ans = window.prompt(`${c.name} (${c.phone}) kişisel verileri kalıcı olarak silinecek. Onaylamak için SİL yazın.`);
  if ((ans || '').trim().toLocaleUpperCase('tr-TR') !== 'SİL') return;
  try {
    await must(sb.rpc('forget_customer', { p_key: custKey }));
    flash = { title: 'Müşterinin kişisel verileri silindi.', note: 'Ciro kayıtları "Silinmiş müşteri" adıyla korundu.' };
    $('mDet').innerHTML = ''; custKey = null;
    await refresh(); await loadCustomers(); scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) { flash = { title: 'Silinemedi', note: errText(err), err: true }; render(); }
}

function renderTk() {
  const act = D.staff.filter(x => x.active), cur = $('tB').value;
  $('tB').innerHTML = '<option value="">Berber seçin</option>' + act.map(x => `<option value="${x.id}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  picked = picked.filter(x => D.services.some(v => v.id === x.id));
  $('tPick').innerHTML = D.services.map(v => `<button type="button" class="chip" data-ts="${v.id}" aria-pressed="${picked.some(x => x.id === v.id)}">${esc(v.name)} · ${pr(v)}</button>`).join('');
  renderTkPrices();
}
function renderTkPrices() {
  const svc = id => D.services.find(v => v.id === id) || {};
  if (!$('tPr').contains(document.activeElement)) {
    $('tPr').innerHTML = picked.filter(x => svc(x.id).price_max).map(x => {
      const v = svc(x.id);
      return `<label for="tp-${v.id}">${esc(v.name)} fiyatı (${pr(v)})</label><input id="tp-${v.id}" type="number" step="250" min="${v.price}" max="${v.price_max}" value="${x.p}" data-tp="${v.id}">`;
    }).join('');
  }
  $('tTot').textContent = tl(picked.reduce((a, x) => a + x.p, 0));
}

function render() {
  const T = [['masa', 'Kasa', D.pending.length], ['ciro', 'Ciro'], ['randevu', 'Randevular', D.msgs.length], ['musteri', 'Müşteriler'], ['ayar', 'Ayarlar']];
  $('tabs').innerHTML = T.map(([k, l, n]) => `<button class="chip" data-tab="${k}" aria-pressed="${tab === k}">${l}${n ? `<span class="badge">${n}</span>` : ''}</button>`).join('');
  for (const [k] of T) $('t-' + k).hidden = tab !== k;
  const f = flash;
  $('flash').innerHTML = !f ? '' : f.text
    ? `<div class="alert"><button class="ax" data-fx aria-label="Kapat">✕</button><b>${esc(f.title)}</b><p>${esc(f.text)}</p><a class="btn wa sm" data-wsent ${f.id && f.kind ? `data-wid="${f.id}" data-wkind="${f.kind}"` : ''} href="${esc(wa(f.phone, f.text))}" target="_blank" rel="noopener">WhatsApp'ta gönder</a> <span class="note">Alıcı: ${esc(f.phone)}</span></div>`
    : `<div class="alert" style="border-color:${f.err ? '#c8202f' : 'var(--line)'};background:var(--card)"><button class="ax" data-fx aria-label="Kapat">✕</button><b>${esc(f.title)}</b>${f.note ? `<p>${esc(f.note)}</p>` : ''}</div>`;

  $('pend').innerHTML = D.pending.length ? D.pending.map(a => {
    const c = clash(a);
    return `<div class="tk"><header><b>${esc(a.customer_name)}</b><span class="tag">${esc(stName(a.staff_id))}</span></header><p style="margin:6px 0">${esc(fmtD(a.day))} · <b>${esc(hm(a.at))}</b><br><span class="note">${esc(a.service_name)} · ${a.duration} dk · ${esc(a.phone)}${a.consent ? '' : ' · mesaj izni yok'}</span></p>${c ? '<p class="warn">Bu saatte onaylı başka randevu var.</p>' : ''}<div class="row"><button class="btn sm" data-ok="${a.id}" ${c ? 'disabled style="opacity:.5"' : ''}>Onayla</button><button class="btn ghost sm" data-no="${a.id}" style="color:var(--ink)">Reddet</button></div></div>`;
  }).join('') : '<p class="empty">Bekleyen randevu talebi yok.</p>';

  if (!$('allOpen').contains(document.activeElement)) {
    $('allOpen').innerHTML = D.open.length ? D.open.map(t => `<div class="tk"><header><b>${esc(t.customer_name)}</b><span class="tag">${esc(stName(t.staff_id))} · ${fmtT(t.opened_at)}</span></header>${t.consent ? '' : '<p class="note" style="margin:6px 0 0">Mesaj izni yok</p>'}<div class="items">${t.ticket_items.map(i => `<label class="it" for="ip-${i.id}"><span>${esc(i.service_name)}${i.price !== i.list_price ? `<small>Liste fiyatı ${tl(i.list_price)}</small>` : ''}</span><input type="number" min="0" step="50" id="ip-${i.id}" data-tid="${t.id}" data-iid="${i.id}" value="${i.price}" aria-label="${esc(i.service_name)} ücreti"></label>`).join('')}</div><div class="tot" style="margin:0 0 10px"><span>Toplam</span><span class="price" id="tt-${t.id}">${tl(sum(t))}</span></div><p class="note" style="margin:0 0 6px">Adisyonu kapat — ödeme şekli:</p><div class="paybar"><button class="btn sm" data-close="${t.id}" data-pay="Nakit">Kapat · Nakit</button><button class="btn sm" data-close="${t.id}" data-pay="Kart">Kapat · Kart</button></div><button class="linkdel" data-deltk="${t.id}">Yanlış açıldı, sil</button></div>`).join('') : '<p class="empty">Açık adisyon yok.</p>';
    renderTk();
  }

  const P = [['gun', 'Bugün'], ['hafta', 'Bu hafta'], ['ay', 'Bu ay'], ['tum', 'Tüm zamanlar']];
  $('period').innerHTML = P.map(([k, l]) => `<button class="chip" data-p="${k}" aria-pressed="${period === k}">${l}</button>`).join('');
  const total = D.report.reduce((a, r) => a + r.total, 0), count = D.report.reduce((a, r) => a + r.tickets, 0);
  const card = D.report.reduce((a, r) => a + r.card, 0), list = D.report.reduce((a, r) => a + r.list_total, 0);
  $('salonKpi').innerHTML = `<div class="kpi"><span>Salon cirosu</span><b>${tl(total)}</b>${list > total ? `<span>İndirim ${tl(list - total)}</span>` : ''}</div><div class="kpi"><span>Adisyon</span><b>${count}</b></div><div class="kpi"><span>Ortalama adisyon</span><b>${tl(count ? total / count : 0)}</b></div><div class="kpi"><span>Kart</span><b>${tl(card)}</b><span>Nakit ${tl(total - card)}</span></div>`;
  const per = D.staff.filter(s => s.active || D.report.some(r => r.staff_id === s.id)).map(s => {
    const r = D.report.find(x => x.staff_id === s.id) || { total: 0, tickets: 0 };
    return { n: s.name + (s.active ? '' : ' (ayrıldı)'), v: r.total, k: r.tickets };
  });
  const mx = Math.max(1, ...per.map(p => p.v));
  $('bars').innerHTML = per.map(p => `<div class="r"><span><b>${esc(p.n)}</b><small>${p.k} adisyon</small></span><div class="tr"><div class="fl" style="width:${(p.v / mx * 100).toFixed(1)}%"></div></div><span class="v">${tl(p.v)}</span></div>`).join('') + `<p class="note">Salon toplamı: <b>${tl(total)}</b>. Her adisyon onu açan berberin cirosuna yazılır.</p>`;
  $('closedTbl').innerHTML = '<tr><th>Zaman</th><th>Müşteri</th><th>Berber</th><th class="n">Tutar</th><th>Mesaj</th></tr>' + D.closed.map(t => {
    const lt = t.ticket_items.reduce((a, i) => a + i.list_price, 0);
    return `<tr><td style="white-space:nowrap">${fmtT(t.closed_at)}</td><td>${esc(t.customer_name)}</td><td>${esc(stName(t.staff_id))}</td><td class="n">${tl(sum(t))}${lt !== sum(t) ? `<br><small class="note">liste ${tl(lt)}</small>` : ''}</td><td>${t.consent && t.phone ? `<a href="${esc(wa(t.phone, msgFor(t)))}" target="_blank" rel="noopener">Gönder</a>` : '<span class="note">İzin yok</span>'}</td></tr>`;
  }).join('');

  $('msgs').innerHTML = D.msgs.length ? `<div class="box" style="margin-bottom:24px;border-color:#1c9e4f"><h3>Gönderilecek WhatsApp mesajları <span class="badge">${D.msgs.length}</span></h3><p class="note" style="margin:0 0 10px">Personelin yazdığı, değiştirdiği veya iptal ettiği randevular. Salon telefonundan gönderin.</p>` +
    D.msgs.map(({ a, kind }) => `<div class="tk"><header><b>${esc(a.customer_name)}</b><span class="tag">${kind === 'iptal' ? 'İptal bilgisi' : 'Randevu bilgisi'}</span></header><p style="margin:6px 0" class="note">${esc(fmtD(a.day))} ${esc(hm(a.at))} · ${esc(a.service_name)} · ${esc(stName(a.staff_id))} · ${esc(a.phone)}</p><div class="row"><a class="btn wa sm" data-wa1="${a.id}" data-wkind="${kind}" href="${esc(wa(a.phone, kind === 'iptal' ? cxMsg(a) : okMsg(a)))}" target="_blank" rel="noopener">WhatsApp'ta gönder</a><button class="btn ghost sm" style="color:var(--ink)" data-waskip="${a.id}" data-wkind="${kind}">Gönderme</button></div></div>`).join('') + '</div>' : '';
  $('upc').innerHTML = D.approved.length ? '<div class="scroll"><table><tr><th>Gün</th><th>Saat</th><th>Müşteri</th><th>Hizmet</th><th>Berber</th><th></th></tr>' + D.approved.map(a => `<tr><td style="white-space:nowrap">${esc(fmtD(a.day))}</td><td class="n">${esc(hm(a.at))}</td><td>${esc(a.customer_name)}<br><span class="note">${esc(a.phone)}</span></td><td>${esc(a.service_name)}</td><td>${esc(stName(a.staff_id))}</td><td style="white-space:nowrap">${D.paid.has(a.id) ? '<span class="tag">Ödendi ✓</span>' : `<button class="btn sm" data-coa="${a.id}" style="background:#1d7a3c;color:#fff">Adisyonu kapat</button> <button class="x" data-cancel="${a.id}" aria-label="Randevuyu iptal et">✕</button>`}</td></tr>`).join('') + '</table></div>' : '<p class="empty">Onaylı randevu yok.</p>';

  if (tab === 'ayar' && !$('ayar').contains(document.activeElement)) renderSettings();
}

function renderSettings() {
  const sl = D.settings;
  const dayOpt = v => `<option value="-1" ${+v === -1 ? 'selected' : ''}>Yok</option>` + DAYS.map((d, i) => `<option value="${i}" ${+v === i ? 'selected' : ''}>${d}</option>`).join('');
  const inp = (k, label, extra = '') => `<label for="s-${k}">${label}</label><input id="s-${k}" data-k="${k}" value="${esc(sl[k] || '')}" ${extra}>`;
  $('ayar').innerHTML = `
  <div class="box"><h3>Salon bilgileri</h3>
    ${inp('addr', 'Adres')}
    ${inp('pn1', 'Birinci numaranın sahibi')}${inp('phone', 'Telefon ve WhatsApp', 'inputmode="tel"')}
    ${inp('pn2', 'İkinci numaranın sahibi')}${inp('phone2', 'İkinci telefon (boşsa sitede görünmez)', 'inputmode="tel"')}
    ${inp('ig', 'Instagram kullanıcı adı (boşsa sitede görünmez)')}
    ${inp('map_url', 'Google Haritalar linki')}
    ${inp('review_link', 'Google yorum linki')}
    ${inp('msg_tpl', 'Memnuniyet mesajı ({ad} ve {link} otomatik dolar)')}
    ${inp('ga_id', 'Google Analytics ölçüm kimliği (G-XXXXXXX; boşsa ölçüm kapalı)', 'autocapitalize="characters" placeholder="G-…"')}
    <h3 style="margin-top:22px">Salon çalışma saatleri</h3>
    ${(sl.hours || []).map((h, i) => `<div class="set h"><span>${DAYS[i]}</span><label class="chk" style="margin:0"><input type="checkbox" data-h="${i}:open" ${h.open ? 'checked' : ''} aria-label="${DAYS[i]} açık">Açık</label><input type="time" data-h="${i}:s" value="${esc(h.s)}" aria-label="${DAYS[i]} açılış"><input type="time" data-h="${i}:e" value="${esc(h.e)}" aria-label="${DAYS[i]} kapanış"></div>`).join('')}
  </div>
  <div>
  <div class="box" style="margin-bottom:24px"><h3>Çalışanlar</h3>
    ${D.staff.filter(s => s.active).map(s => `<div class="tk">
      <div class="set st" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto"><input data-st="${s.id}:name" value="${esc(s.name)}" aria-label="İsim"><input data-st="${s.id}:title" value="${esc(s.title)}" aria-label="Unvan"><button class="x" data-delst="${s.id}" aria-label="${esc(s.name)} çalışanını kaldır">✕</button></div>
      <div class="set st" style="grid-template-columns:7.5em 7.5em minmax(0,1fr)"><input type="time" data-st="${s.id}:start_time" value="${hm(s.start_time)}" aria-label="Mesai başlangıcı"><input type="time" data-st="${s.id}:end_time" value="${hm(s.end_time)}" aria-label="Mesai bitişi"><select data-st="${s.id}:off_day" aria-label="İzin günü">${dayOpt(s.off_day)}</select></div>
      <label for="em-${s.id}" style="margin-top:0">Giriş e-postası ${s.user_id ? '<span class="ok">(hesap bağlı)</span>' : ''}</label><input id="em-${s.id}" type="email" data-st="${s.id}:email" value="${esc(s.email || '')}">
    </div>`).join('')}
    <button class="btn sm" id="addSt">+ Çalışan ekle</button>
    <p class="note">Kaldırılan çalışanın geçmiş cirosu raporlarda kalır. Çalışanın giriş yapabilmesi için Supabase'de aynı e-postayla bir kullanıcı açılmalıdır (README).</p></div>
  <div class="box"><h3>Hizmetler ve fiyatlar</h3>
    <div class="set sv"><span class="hd">Hizmet</span><span class="hd">Fiyat ₺</span><span class="hd">En fazla ₺</span><span class="hd">Süre dk</span><span></span></div>
    ${D.services.map(s => `<div class="set sv"><input data-sv="${s.id}:name" value="${esc(s.name)}" aria-label="Hizmet adı"><input type="number" min="0" step="50" data-sv="${s.id}:price" value="${s.price}" aria-label="Fiyat"><input type="number" min="0" step="50" data-sv="${s.id}:price_max" value="${s.price_max ?? ''}" placeholder="—" aria-label="En yüksek fiyat"><input type="number" min="5" step="5" data-sv="${s.id}:duration" value="${s.duration}" aria-label="Süre (dakika)"><button class="x" data-delsv="${s.id}" aria-label="${esc(s.name)} hizmetini kaldır">✕</button></div>`).join('')}
    <button class="btn sm" id="addSv">+ Hizmet ekle</button>
    <p class="note">"En fazla" doluysa fiyat aralık olarak gösterilir; gerçek tutarı berber adisyonda girer.</p></div>
  </div>`;
}

const say = (t, err) => { $('saveMsg').textContent = t; $('saveMsg').className = err ? 'err' : 'note'; };
async function saveField(el) {
  const d = el.dataset, v = el.type === 'checkbox' ? el.checked : el.value;
  try {
    if (d.k === 'ga_id') {
      const g = v.trim().toUpperCase();
      if (g && !/^G-[A-Z0-9]{4,15}$/.test(g)) { say('Ölçüm kimliği G- ile başlamalı (örn. G-AB12CD34EF).', true); return; }
      el.value = g; D.settings.ga_id = g; await must(sb.from('settings').update({ ga_id: g }).eq('id', 1));
    } else if (d.k) { D.settings[d.k] = v; await must(sb.from('settings').update({ [d.k]: v }).eq('id', 1)); }
    else if (d.h) {
      const [i, f] = d.h.split(':'); D.settings.hours[i][f] = v;
      await must(sb.from('settings').update({ hours: D.settings.hours }).eq('id', 1));
    } else if (d.st) {
      const [id, f] = d.st.split(':');
      const val = f === 'off_day' ? +v : f === 'email' ? (v.trim().toLowerCase() || null) : v;
      await must(sb.from('staff').update({ [f]: val }).eq('id', id));
      Object.assign(D.staff.find(s => s.id === id), { [f]: val });
    } else if (d.sv) {
      const [id, f] = d.sv.split(':');
      const val = f === 'name' ? v : f === 'price_max' ? (+v > 0 ? +v : null) : Math.max(0, +v || 0);
      await must(sb.from('services').update({ [f]: val }).eq('id', id));
      Object.assign(D.services.find(s => s.id === id), { [f]: val });
    } else return;
    say('Kaydedildi.');
  } catch (e) { say('Kaydedilemedi: ' + errText(e), true); }
}

function bind() {
  $('refresh').onclick = refresh;
  $('tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab; render(); if (tab === 'ayar') renderSettings(); if (tab === 'randevu') cal.render(); if (tab === 'musteri') loadCustomers(); });
  $('period').addEventListener('click', async e => { const b = e.target.closest('[data-p]'); if (!b) return; period = b.dataset.p; await refresh(); });
  $('allOpen').addEventListener('input', e => {
    const el = e.target; if (!el.dataset.tid) return;
    const t = D.open.find(x => x.id === el.dataset.tid), i = t.ticket_items.find(x => x.id === el.dataset.iid);
    i.price = Math.max(0, +el.value || 0); $('tt-' + t.id).textContent = tl(sum(t));
  });
  // Mesaj kutusu: WhatsApp'a gönderilince ya da ✕ ile kapanır
  $('flash').addEventListener('click', e => {
    const ws = e.target.closest('[data-wsent]');
    if (ws) { if (ws.dataset.wid) markWa(ws.dataset.wid, ws.dataset.wkind); setTimeout(() => { flash = null; $('flash').innerHTML = ''; }, 400); return; }
    if (e.target.closest('[data-fx]')) { flash = null; $('flash').innerHTML = ''; }
  });
  root.addEventListener('click', async e => {
    const dtk = e.target.closest('[data-deltk]');
    if (dtk) {
      const t = D.open.find(x => x.id === dtk.dataset.deltk);
      if (!window.confirm(`${t.customer_name} adisyonu silinsin mi? Ciroya işlenmez, geri alınamaz.`)) return;
      try { await must(sb.from('tickets').delete().eq('id', t.id).eq('status', 'open')); flash = { title: `${t.customer_name} adisyonu silindi.`, note: 'Ciroya işlenmedi.' }; }
      catch (err) { flash = { title: 'Silinemedi', note: errText(err), err: true }; }
      await refresh(); return;
    }
    const w1 = e.target.closest('[data-wa1],[data-waskip]');
    if (w1) {
      const id = w1.dataset.wa1 || w1.dataset.waskip;
      D.msgs = D.msgs.filter(m => m.a.id !== id); setTimeout(render, 400);
      markWa(id, w1.dataset.wkind); return;
    }
    const mc = e.target.closest('[data-cust]');
    if (mc) return showCustomer(mc.dataset.cust);
    if (e.target.closest('#mForget')) return forgetCustomer();
    const coa = e.target.closest('[data-coa]');
    if (coa) return cal.checkout(D.approved.find(x => x.id === coa.dataset.coa));
    const ok = e.target.closest('[data-ok]'), no = e.target.closest('[data-no]'), cl = e.target.closest('[data-close]'), cn = e.target.closest('[data-cancel]');
    if (!(ok || no || cl || cn)) return;
    const btn = e.target.closest('button'); btn.disabled = true;
    try {
      if (ok) {
        const a = D.pending.find(x => x.id === ok.dataset.ok);
        await must(sb.rpc('approve_appointment', { p_id: a.id }));
        flash = { title: `${a.customer_name} randevusu onaylandı ve takvime girdi.`, text: okMsg(a), phone: a.phone, id: a.id, kind: 'ok' };
      } else if (no) {
        const a = D.pending.find(x => x.id === no.dataset.no);
        await must(sb.from('appointments').update({ status: 'rejected' }).eq('id', a.id));
        flash = { title: `${a.customer_name} randevu talebi reddedildi.`, text: noMsg(a), phone: a.phone };
      } else if (cl) {
        document.activeElement?.blur?.();
        const t = D.open.find(x => x.id === cl.dataset.close);
        await must(sb.rpc('close_ticket', { p_id: t.id, p_pay: cl.dataset.pay, p_prices: t.ticket_items.map(i => ({ id: i.id, price: i.price })) }));
        flash = closedFlash(t, cl.dataset.pay);
      } else if (cn) {
        const a = D.approved.find(x => x.id === cn.dataset.cancel);
        if (!window.confirm(`${a.customer_name} randevusu iptal edilsin mi?`)) { btn.disabled = false; return; }
        await must(sb.from('appointments').update({ status: 'cancelled' }).eq('id', a.id));
        flash = { title: `${a.customer_name} randevusu iptal edildi.`, text: cxMsg(a), phone: a.phone, ...(a.wa_sent === 'ok' ? { id: a.id, kind: 'iptal' } : {}) };
      }
    } catch (err) { flash = { title: 'İşlem yapılamadı', note: errText(err), err: true }; }
    await refresh(); scrollTo({ top: 0, behavior: 'smooth' });
  });
  let qT = null;
  $('mQ').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(loadCustomers, 300); });
  $('tPick').addEventListener('click', e => {
    const b = e.target.closest('[data-ts]'); if (!b) return;
    const v = D.services.find(x => x.id === b.dataset.ts);
    picked = picked.some(x => x.id === v.id) ? picked.filter(x => x.id !== v.id) : [...picked, { id: v.id, p: v.price }];
    renderTk();
  });
  $('tPr').addEventListener('input', e => {
    const x = picked.find(v => v.id === e.target.dataset.tp);
    if (x) { x.p = Math.max(0, +e.target.value || 0); renderTkPrices(); }
  });
  suggest({ name: $('tN'), phone: $('tP'), consent: $('tC'), onPick: c => { if (c.last_staff_id && D.staff.some(x => x.id === c.last_staff_id && x.active) && !$('tB').value) $('tB').value = c.last_staff_id; } });
  let busyTk = false;
  const openTk = async pay => {
    if (busyTk) return;
    const n = $('tN').value.trim(), p = $('tP').value.trim(), msg = t => { $('tMsg').textContent = t; };
    if (!$('tB').value) return msg('Berber seçin (ciro o berbere yazılır).');
    if (!n) return msg('Müşteri adı gerekli.');
    if (!picked.length) return msg('En az bir hizmet seçin.');
    if (p && p.replace(/\D/g, '').length < 10) return msg('Telefon numarası eksik görünüyor.');
    if ($('tC').checked && !p) return msg('Mesaj izni için telefon gerekli.');
    for (const x of picked) {
      const v = D.services.find(y => y.id === x.id);
      if (v.price_max && (x.p < v.price || x.p > v.price_max)) return msg(`${v.name} fiyatı ${pr(v)} aralığında olmalı.`);
    }
    busyTk = true; msg('Kaydediliyor…');
    try {
      const id = await must(sb.rpc('open_ticket', { p_name: n, p_phone: p, p_consent: $('tC').checked, p_items: picked.map(x => ({ service_id: x.id, price: x.p })), p_appointment: null, p_staff: $('tB').value }));
      const t = { customer_name: n, phone: p, consent: $('tC').checked, ticket_items: picked.map(x => ({ price: x.p })) };
      if (pay) {
        const items = await must(sb.from('ticket_items').select('id,price').eq('ticket_id', id));
        await must(sb.rpc('close_ticket', { p_id: id, p_pay: pay, p_prices: items.map(i => ({ id: i.id, price: i.price })) }));
        flash = closedFlash(t, pay);
      } else flash = { title: `${n} adisyonu açıldı.`, note: 'Aşağıdaki "Açık adisyonlar" listesinden Nakit veya Kart ile kapatabilirsiniz.' };
      picked = []; $('tN').value = ''; $('tP').value = ''; $('tC').checked = false;
      msg('Müşteri hemen ödüyorsa "Aç ve kapat" düğmelerini kullanın; ciroya o anda işlenir.');
      document.activeElement?.blur?.();
      await refresh(); scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) { msg('Kaydedilemedi: ' + errText(err)); }
    busyTk = false;
  };
  $('aTk').addEventListener('submit', e => { e.preventDefault(); openTk(null); });
  $('aTk').addEventListener('click', e => { const b = e.target.closest('[data-oc]'); if (b) openTk(b.dataset.oc); });
  $('ayar').addEventListener('change', e => saveField(e.target));
  $('ayar').addEventListener('click', async e => {
    const dst = e.target.closest('[data-delst]'), dsv = e.target.closest('[data-delsv]');
    try {
      if (e.target.id === 'addSt') await must(sb.from('staff').insert({ name: 'Yeni çalışan', sort: D.staff.length + 1 }));
      else if (e.target.id === 'addSv') await must(sb.from('services').insert({ name: 'Yeni hizmet', price: 0, duration: 30, sort: D.services.length + 1 }));
      else if (dst) await must(sb.from('staff').update({ active: false }).eq('id', dst.dataset.delst));
      else if (dsv) await must(sb.from('services').update({ active: false }).eq('id', dsv.dataset.delsv));
      else return;
      say('Kaydedildi.');
    } catch (err) { say('Kaydedilemedi: ' + errText(err), true); }
    document.activeElement?.blur?.();
    await refresh(); renderSettings();
  });
}

async function markWa(id, kind) {
  try { await must(sb.rpc('mark_wa', { p_id: id, p_kind: kind })); D.msgs = D.msgs.filter(m => m.a.id !== id); render(); }
  catch (err) { flash = { title: 'Mesaj durumu kaydedilemedi', note: errText(err), err: true }; render(); }
}

async function refresh() {
  await wake();
  try { await load(); render(); if (cal) await cal.reload(); }
  catch (e) { flash = { title: 'Veriler yüklenemedi', note: errText(e), err: true }; render(); }
}

(async () => {
  if (!configured) return notConfigured(root);
  const session = await requireLogin(root, 'Yönetim girişi');
  $('out').hidden = false; $('out').onclick = logout; passwordButton($('out').parentElement); panelSwitch($('out').parentElement);
  const adm = await sb.from('admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
  if (!adm.data) {
    wrongAccount(root, 'Bu hesabın yönetim yetkisi yok', `${session.user.email} hesabıyla giriş yapılmış. Yönetim için yönetici hesabınızla girin.`);
    return;
  }
  root.innerHTML = $('ui').innerHTML;
  pushBar($('pushHost'));
  bind();
  cal = calendar($('calHost'), {
    admin: true, myStaff: null, ctx: () => D,
    notify: f => { flash = f; render(); scrollTo({ top: 0, behavior: 'smooth' }); },
    closed: (t, pay) => { flash = closedFlash(t, pay); render(); scrollTo({ top: 0, behavior: 'smooth' }); },
    changed: async () => { await load(); render(); },
  });
  await refresh();
  setInterval(() => { if (!document.hidden && !root.contains(document.activeElement)) refresh(); }, 30000);
  // Uygulamaya geri dönülünce hemen güncelle (telefonda arka plandan dönüş)
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !root.contains(document.activeElement)) refresh(); });
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
