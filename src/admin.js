import { sb, configured, $, DAYS, tl, num, esc, hm, toM, ds, pd, fmtD, fmtT, wa, pr, first, sum, since, errText, must, notConfigured, requireLogin, logout, passwordButton, panelSwitch, wrongAccount, wake, suggest, pushBar, phoneKey, debtTag, hitap } from './lib.js';
import { calendar } from './calendar.js';
import { loyWatch, loyLine, loyOpen, loyTag, loyClick } from './loyalty.js';
import './panel.css';

const root = $('root');
const D = { msgs: [], cancelledSent: [], paid: new Set(), settings: null, services: [], staff: [], pending: [], approved: [], open: [], closed: [], report: [] };
let tab = 'randevu', period = 'ay', flash = null, cal = null, picked = [];
// Haftalık kapanış: gösterilen haftanın Pazartesi'si
const ayEnd = m => { const [y, mo] = m.split('-').map(Number); return ds(new Date(y, mo, 0)); };
// Ciro sekmesinin dönemi: Bugün = o gün, Bu hafta = seçili hafta, Bu ay = seçili ay (içerideki tüm bölümler bu dönemi gösterir)
const subRange = (today = ds(new Date())) => sub === 'hafta' ? [wk, addD(wk, 6)] : sub === 'ay' ? [ayM + '-01', ayEnd(ayM)] : [exDay || today, exDay || today];
const monday = d => { const x = new Date(d); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return ds(x); };
const addD = (s, n) => { const x = pd(s); x.setDate(x.getDate() + n); return ds(x); };
let wk = monday(new Date());
// Ciro sekmesinin alt bölümleri ve günlük döküm aralığı
let sub = 'bugun', dkR = 'bu-hafta', ayM = ds(new Date()).slice(0, 7), kO = 0;
// Elle seçilen tarih aralıkları (Ciro raporu ve Günlük döküm için)
const RG = { pr: null, dk: null };
const SUBS = [['bugun', 'Bugün'], ['hafta', 'Bu hafta'], ['ay', 'Bu ay']];
const DKR = [['bu-hafta', 'Bu hafta'], ['gecen-hafta', 'Geçen hafta'], ['bu-ay', 'Bu ay'], ['gecen-ay', 'Geçen ay'], ['ozel', '📅 Tarih seç']];
function dkRange(k, today = ds(new Date())) {
  const m = monday(pd(today)), [y, mo] = today.split('-').map(Number);
  if (k === 'gecen-hafta') return [addD(m, -7), addD(m, -1)];
  if (k === 'bu-ay') return [today.slice(0, 8) + '01', today];
  if (k === 'gecen-ay') return [ds(new Date(y, mo - 2, 1)), ds(new Date(y, mo - 1, 0))];
  if (k === 'ozel' && RG.dk) return RG.dk;
  return [m, today];
}

const stName = id => (D.staff.find(s => s.id === id) || { name: '?' }).name;
const msgFor = t => (D.settings.msg_tpl || '').replace('{ad}', hitap(t.customer_name)).replace('{link}', D.settings.review_link || '');
const okMsg = a => `Merhaba ${hitap(a.customer_name)}, ${fmtD(a.day)} saat ${hm(a.at)} için ${a.service_name} randevunuz onaylandı (berber: ${stName(a.staff_id)}). The Hair Lounge, ${D.settings.addr}`;
const cxMsg = a => `Merhaba ${hitap(a.customer_name)}, ${fmtD(a.day)} saat ${hm(a.at)} randevunuz iptal edilmiştir. Yeni bir saat için bize yazabilirsiniz. The Hair Lounge`;
const noMsg = a => `Merhaba ${hitap(a.customer_name)}, maalesef ${fmtD(a.day)} saat ${hm(a.at)} için randevu talebinizi karşılayamıyoruz. Başka bir saat için bize yazabilirsiniz. The Hair Lounge`;
const closedFlash = (t, pay) => {
  const title = pay === 'Borç' ? `${t.customer_name} adisyonu borç olarak yazıldı (${tl(sum(t))}).` : `${t.customer_name} adisyonu kapandı (${tl(sum(t))}, ${pay}).`;
  return t.consent && t.phone ? { title, text: msgFor(t), phone: t.phone } : { title, note: t.phone ? 'Müşterinin mesaj izni yok; memnuniyet mesajı gönderilmeyecek.' : 'Telefon girilmedi; memnuniyet mesajı gönderilemez.' };
};
// Kapanış bildirimi + memnuniyet mesajına sadakat satırı (adisyon kapandıktan sonraki duruma göre)
const closedFlashL = async (t, pay) => { const f = closedFlash(t, pay); if (f.text) f.text += await loyLine(f.phone, !!(t.gift || t.ticket_items?.some(i => i.gift))); return f; };
const bt = ph => { const k = phoneKey(ph); return k && D.debt?.has(k) ? debtTag(D.debt.get(k), tl) : ''; };
let clDay = null, edTk = null, edHost = 'tkEd';
// Borç defteri: açık düzeltme paneli (müşteri anahtarı) ve detayı
let dfxKey = null, dfx = null;
// Giderler listesi: gösterilen gün (boşsa bugün) ve düzeltilen gider
let exDay = null, edEx = null;
// Avans: gösterilen ay (YYYY-MM)
let avWk = monday(new Date());
const clash = a => D.approved.some(x => x.staff_id === a.staff_id && x.day === a.day && x.id !== a.id && toM(a.at) < toM(x.at) + x.duration && toM(x.at) < toM(a.at) + a.duration);

const shared = () => { const sh = { ns: must(sb.rpc('noshow_counts')), debt: must(sb.rpc('debt_keys')) }; sh.ns.catch(() => {}); sh.debt.catch(() => {}); return sh; };
async function load(sh = shared()) {
  const today = ds(new Date());
  { const r = subRange(today); period = 'ozel'; RG.pr = r; dkR = 'ozel'; RG.dk = r; }
  const mid = new Date(); mid.setHours(0, 0, 0, 0);
  const [settings, services, staff, pending, approved, open, closed, report, cancelledSent, week, dayRep, closing, expenses, cxToday, nsToday, nsc, adv, catRows, dk, daily, wpay, dkAdv, prods, prep, wex, lo, fxe, ayRep, ayAdv, psets, wkAdv, wkTk, ayTk] = await Promise.all([
    must(sb.from('settings').select('*').eq('id', 1).single()),
    must(sb.from('services').select('*').eq('active', true).order('sort')),
    must(sb.from('staff').select('*').order('sort')),
    must(sb.from('appointments').select('*').eq('status', 'pending').gte('day', today).order('day').order('at')),
    must(sb.from('appointments').select('*').eq('status', 'approved').gte('day', today).order('day').order('at')),
    must(sb.from('tickets').select('*,ticket_items(*)').eq('status', 'open').order('opened_at')),
    (() => { const d0 = pd(clDay || ds(new Date())), d1 = new Date(d0); d1.setDate(d1.getDate() + 1);
      return must(sb.from('tickets').select('*,ticket_items(*)').eq('status', 'closed').gte('closed_at', d0.toISOString()).lt('closed_at', d1.toISOString()).order('closed_at', { ascending: false })); })(),
    must(sb.rpc('revenue_report', period === 'ozel' && RG.pr ? { p_from: pd(RG.pr[0]).toISOString(), p_to: pd(addD(RG.pr[1], 1)).toISOString() } : { p_from: since(period).toISOString() })),
    must(sb.from('appointments').select('*').eq('status', 'cancelled').eq('wa_sent', 'ok').gte('day', today).order('day').order('at')),
    must(sb.rpc('week_report', { p_monday: wk })),
    must(sb.rpc('period_report', { p_from: exDay || today, p_to: exDay || today })),
    must(sb.from('day_closings').select('day,closed_at,totals').eq('day', exDay || today).maybeSingle()),
    must(sb.from('expenses').select('*').eq('day', exDay || today).order('created_at', { ascending: false })),
    must(sb.from('appointments').select('*').eq('status', 'cancelled').gte('cancelled_at', mid.toISOString()).order('cancelled_at', { ascending: false })),
    must(sb.from('appointments').select('*').eq('status', 'noshow').eq('day', today).order('at')),
    sh.ns,
    must(sb.from('advances').select('*').gte('day', avWk).lte('day', addD(avWk, 6)).order('day', { ascending: false }).order('created_at', { ascending: false })),
    must(sb.from('expense_categories').select('name').order('sort').order('name')).catch(() => []),
    sh.debt,
    must(sb.rpc('daily_report', { p_from: dkRange(dkR)[0], p_to: dkRange(dkR)[1] })).catch(() => null),
    must(sb.rpc('week_pay', { p_monday: wk })).catch(() => null),
    must(sb.from('advances').select('staff_id,amount').gte('day', dkRange(dkR)[0]).lte('day', dkRange(dkR)[1])).catch(() => []),
    must(sb.rpc('product_list')).catch(() => []),
    must(sb.rpc('product_report', period === 'ozel' && RG.pr ? { p_from: RG.pr[0], p_to: RG.pr[1] } : { p_from: ds(since(period)), p_to: today })).catch(() => []),
    // Haftalık gider özeti için kalemler (açıklamalarıyla)
    must(sb.from('expenses').select('id,day,amount,category,note,pay,payer').gte('day', wk).lte('day', addD(wk, 6)).order('day').order('created_at')).catch(() => []),
    loyOpen(),
    // Sabit giderler için: görülen günün ayı/haftasından bugüne kadar yazılan giderler
    (() => { const v = exDay || today, f = [v.slice(0, 8) + '01', monday(pd(v))].sort()[0];
      return must(sb.from('expenses').select('id,day,amount,category,note,fixed_id').gte('day', f).lte('day', today)).catch(() => []); })(),
    // Aylık özet: ayın 1'inden ay sonuna (bugünü geçmez)
    must(sb.rpc('period_report', { p_from: ayM + '-01', p_to: [ayEnd(ayM), today].sort()[0] })).catch(() => null),
    must(sb.from('advances').select('staff_id,amount,pay').gte('day', ayM + '-01').lte('day', ayEnd(ayM))).catch(() => []),
    must(sb.from('staff_pay_settings').select('staff_id,partner')).catch(() => []),
    must(sb.from('advances').select('staff_id,amount,pay').gte('day', wk).lte('day', addD(wk, 6))).catch(() => null),
    must(sb.from('tickets').select('id,customer_name,staff_id,pay,closed_at,ticket_items(price)').eq('status', 'closed').gte('closed_at', pd(wk).toISOString()).lt('closed_at', pd(addD(wk, 7)).toISOString()).order('closed_at', { ascending: false })).catch(() => null),
    must(sb.from('tickets').select('id,customer_name,staff_id,pay,closed_at,ticket_items(price)').eq('status', 'closed').gte('closed_at', pd(ayM + '-01').toISOString()).lt('closed_at', pd(addD(ayEnd(ayM), 1)).toISOString()).order('closed_at', { ascending: false })).catch(() => null),
  ]);
  { const f = [wk, ayM + '-01', today].sort()[0], t = [addD(wk, 6), ayEnd(ayM), today].sort().pop(), kp = subRange(today);
    const [ce, ca, ke, ka] = await Promise.all([
      must(sb.from('expenses').select('day,amount,payer').eq('pay', 'Cepten').gte('day', f).lte('day', t)).catch(() => []),
      must(sb.from('advances').select('day,amount,payer').eq('pay', 'Cepten').gte('day', f).lte('day', t)).catch(() => []),
      must(sb.from('expenses').select('id,day,amount,category,note').eq('pay', 'Kart').gte('day', kp[0]).lte('day', kp[1]).order('day').order('created_at')).catch(() => null),
      must(sb.from('advances').select('id,day,amount,staff_id,note').eq('pay', 'Kart').gte('day', kp[0]).lte('day', kp[1]).order('day')).catch(() => null)]);
    D.cep = [...ce, ...ca]; D.kart = ke && ka ? { per: kp, ex: ke, av: ka } : null; }
  D.products = prods.filter(x => x.active); D.prep = prep; D.wex = wex; D.lo = lo; D.fxe = fxe; D.ayRep = ayRep; D.ayAdv = ayAdv; D.wkAdv = wkAdv; D.wkTk = wkTk; D.ayTk = ayTk; D.partners = (Array.isArray(psets) ? psets : []).filter(x => x.partner).map(x => x.staff_id);
  D.daily = daily; D.wpay = wpay; D.dkAdv = dkAdv;
  D.adv = adv;
  D.cats = catRows.map(x => x.name);
  D.debt = new Map(dk.map(r => [r.key, r.debt]));
  D.cx = [...cxToday.map(a => ({ a, kind: 'iptal' })), ...nsToday.map(a => ({ a, kind: 'gelmedi' }))];
  D.ns = new Map(nsc.map(r => [r.key, r.n]));
  Object.assign(D, { week, dayRep, closing, expenses, today });
  const ids = approved.map(a => a.id);
  const tkRows = ids.length ? await must(sb.from('tickets').select('appointment_id,status,pay,ticket_items(price)').in('appointment_id', ids)) : [];
  const tkSt = new Map(tkRows.map(t => [t.appointment_id, t.status]));
  D.tkPay = new Map(tkRows.map(t => [t.appointment_id, { pay: t.pay, tot: (t.ticket_items || []).reduce((a, i) => a + i.price, 0) }]));
  const paid = new Set(tkSt.keys()); D.tkSt = tkSt;
  Object.assign(D, { settings, services, staff, pending, approved, open, closed, report, paid });
  // Müşteriye gönderilmesi gereken WhatsApp mesajları (personelin yazdığı/değiştirdiği/iptal ettiği randevular)
  D.msgs = [...approved.filter(a => a.phone && a.wa_sent !== 'ok').map(a => ({ a, kind: 'ok' })), ...cancelledSent.filter(a => a.phone).map(a => ({ a, kind: 'iptal' }))];
}

// ---------- Müşteriler ----------
let custs = [], custKey = null;
// Uzun süredir gelmeyenler: hazır WhatsApp mesajıyla geri çağırma
let lpDays = 45;
const lpMsg = c => `Merhaba ${hitap(c.name)}, sizi bir süredir göremedik. Müsait olduğunuzda yeni randevunuzu buradan alabilirsiniz: https://thehairloungekuafor.com/#randevu The Hair Lounge`;
async function loadLapsed() {
  $('lpDays').innerHTML = [30, 45, 60, 90].map(d => `<button class="chip" data-lp="${d}" aria-pressed="${d === lpDays}">${d} gün</button>`).join('');
  try {
    const L = await must(sb.rpc('lapsed_customers', { p_days: lpDays }));
    $('lpInfo').textContent = L.length ? `${lpDays} günden uzun süredir gelmeyen ve ileri tarihli randevusu olmayan ${L.length} müşteri (son 1 yıl). Mesajı siz gönderirsiniz.` : `${lpDays} günden uzun süredir gelmeyen müşteri yok.`;
    $('lpList').innerHTML = L.map(c => `<div class="dbt"><div><b>${esc(c.name)}</b>${bt(c.phone)}<br><span class="note">${esc(c.phone)} · ${c.visits} geliş · son geliş ${c.days} gün önce</span></div>
      ${c.consent ? `<a class="btn sm" style="background:#1c9e4f;color:#fff" href="${wa(c.phone, lpMsg(c))}" target="_blank" rel="noopener">WhatsApp</a>` : '<span class="note">Mesaj izni yok</span>'}</div>`).join('');
  } catch (err) { $('lpList').innerHTML = `<p class="err">${esc(errText(err))}</p>`; }
}
let debts = [], dOk = '';
function renderDebts() {
  $('debtBox').hidden = !debts.length;
  const tot = debts.reduce((a, d) => a + d.debt, 0);
  $('debtSum').innerHTML = `${debts.length} müşteri · toplam <b>${tl(tot)}</b>. Ödeme alınca tutarı girip Nakit, Kart veya Havale'ye basın (kısmi ödeme olur).`;
  $('debtList').innerHTML = (dOk ? `<p class="ok" style="color:#1c7a43;font-weight:600;margin:6px 0">✓ ${esc(dOk)}</p>` : '') + debts.map(d => `<div class="dbt"><div><b>${esc(d.name)}</b><span class="debt">${tl(d.debt)}</span><br><span class="note">${esc(d.phone)} · ${d.tickets} adisyon · ${esc(fmtT(d.since).replace(/ \d+:\d+$/, ''))} tarihinden beri</span></div>
    <div class="dpay"><span class="note">Ödeme al:</span><input type="text" inputmode="numeric" value="${d.debt}" data-damt="${esc(d.key)}" aria-label="${esc(d.name)} tahsil edilen tutar"><button class="btn sm" data-dpay="${esc(d.key)}" data-pay="Nakit">Nakit</button><button class="btn sm" data-dpay="${esc(d.key)}" data-pay="Kart">Kart</button><button class="btn sm" data-dpay="${esc(d.key)}" data-pay="Havale">Havale</button><button class="btn ghost sm" style="color:var(--ink)" data-dfix="${esc(d.key)}" aria-expanded="${dfxKey === d.key}">Düzelt</button></div>${dfxKey === d.key ? `<div class="dfx">${dfxHtml(d)}</div>` : ''}</div>`).join('');
}
// Borç defteri düzeltme: borç adisyonları (Düzelt / sil) ve tahsilatlar (geri al)
function dfxHtml(d) {
  if (!dfx) return '<p class="note">Yükleniyor…</p>';
  const tk = dfx.tickets || [], py = dfx.payments || [];
  return `<h4 style="margin:4px 0 6px">Borç yazılan adisyonlar</h4>` +
    (tk.length ? tk.map(t => `<div class="dfr"><span>${esc(fmtT(t.closed_at))} · ${esc(stName(t.staff_id))}<br><small class="note">${esc(t.ticket_items.map(i => i.service_name).join(', '))}${t.edited_at ? ' · düzeltildi' : ''}</small></span><b>${tl(sum(t))}</b><button class="btn sm" data-dtk="${t.id}">Düzelt</button></div>`).join('') : '<p class="note">Yok.</p>') +
    `<div id="dfxEd"></div>` +
    `<h4 style="margin:12px 0 6px">Tahsilatlar</h4>` +
    (py.length ? py.map(p => `<div class="dfr"><span>${esc(fmtT(p.paid_at))}<br><small class="note">${esc(p.pay)}</small></span><b>${tl(p.amount)}</b><button class="btn ghost sm" style="color:#c8202f" data-dund="${p.id}">Geri al</button></div>`).join('') : '<p class="note">Henüz tahsilat yok.</p>') +
    `<p class="note" style="margin-top:8px">Doğru tutarı yazıp <b>Kaydet</b>'e basın. Müşteri ödediyse yukarıdan <b>Ödeme al</b>. Yanlış girilen ödeme için <b>Geri al</b>.</p><p class="err" id="dfxErr"></p>`;
}
async function reloadDebt() {
  try { debts = await must(sb.rpc('debt_list')); } catch { /* yoksay */ }
  if (dfxKey) { try { dfx = await must(sb.rpc('debt_detail', { p_key: dfxKey })); } catch { dfx = { tickets: [], payments: [] }; } }
  if (dfxKey && !debts.some(d => d.key === dfxKey)) { dfxKey = null; dfx = null; }
  renderDebts();
}
let cSort = localStorage.getItem('thl_csort') || 'az';
async function loadCustomers() {
  loadLapsed();
  try { debts = await must(sb.rpc('debt_list')); if (dfxKey) await reloadDebt(); else renderDebts(); } catch (err) { $('debtMsg').textContent = errText(err); }
  try {
    custs = await must(sb.rpc('customer_list', { p_q: $('mQ').value }));
    if (cSort === 'az') custs.sort((a, b) => a.name.localeCompare(b.name, 'tr', { sensitivity: 'base' }));
    $('mSort').innerHTML = [['az', 'A–Z'], ['son', 'Son gelen']].map(([k, l]) => `<button class="chip" data-csort="${k}" aria-pressed="${cSort === k}">${l}</button>`).join('');
    $('mList').innerHTML = custs.length ? '<table><tr><th>Müşteri</th><th class="n">Geliş</th><th class="n">Toplam</th><th>Son geliş</th><th>Sıradaki randevu</th></tr>' +
      custs.map(c => `<tr class="pick" data-cust="${esc(c.key)}" tabindex="0"><td><b>${esc(c.name)}</b>${bt(c.phone)}<br><span class="note">${esc(c.phone)}${c.consent ? '' : ' · mesaj izni yok'}</span></td><td class="n">${c.visits}${c.noshows ? `<br><span class="warn">${c.noshows} gelmedi</span>` : ''}</td><td class="n">${tl(c.total)}</td><td>${c.last_visit ? esc(fmtT(c.last_visit)) : '—'}</td><td>${c.next_appt ? esc(fmtD(c.next_appt)) : '—'}</td></tr>`).join('') + '</table>'
      : '<p class="empty">Kayıt bulunamadı.</p>';
    $('mInfo').textContent = `${custs.length} müşteri${custs.length === 1000 ? ' (son gelen 1000 gösteriliyor, arama yapın)' : ''}. Kayıtlar telefon numarasına göre birleştirilir; telefonu olmayan kayıtlar listede yer almaz.`;
  } catch (err) { $('mList').innerHTML = `<p class="err">${esc(errText(err))}</p>`; }
}
const LY = () => D.settings?.loyalty || {};
const ST_TR = { noshow: 'gelmedi', approved: 'onaylı', pending: 'onay bekliyor', rejected: 'reddedildi', cancelled: 'iptal', open: 'açık', closed: 'kapalı' };
async function showCustomer(key) {
  custKey = key;
  const c = custs.find(x => x.key === key);
  try {
    const [H, note, ls] = await Promise.all([must(sb.rpc('customer_history', { p_key: key })), must(sb.rpc('get_note', { p_phone: c.phone })), must(sb.rpc('loyalty_status', { p_phone: c.phone })).catch(() => null)]);
    $('mDet').innerHTML = `<div class="box"><div class="ptitle" style="margin:0 0 8px"><h3 style="margin:0">${esc(c.name)}</h3><a class="btn sm" style="background:#1c9e4f;color:#fff" href="${wa(c.phone, `Merhaba ${hitap(c.name)}, `)}" target="_blank" rel="noopener">WhatsApp</a></div>
      ${ls && ls.active ? `<p class="loy${ls.avail ? ' on' : ''}">🎁 ${ls.avail ? `<b>Hediye hakkı var:</b> ${esc(ls.gift)} (sonraki saç kesimli gelişte)` : `Sadakat: ${ls.visits % ls.every}/${ls.every} geliş · ${ls.every}. gelişte ${esc(ls.gift)} hediye`}${ls.used ? ` · ${ls.used} hediye kullandı` : ''}</p>` : ''}
      <details id="mEd" style="margin:0 0 14px"><summary class="btn ghost sm" style="color:var(--ink);display:inline-flex">✎ Bilgileri düzenle</summary>
        <div class="grid2" style="gap:0 12px;margin-top:8px">
          <div><label for="mEdN">Ad soyad</label><input id="mEdN" maxlength="80" value="${esc(c.name)}" autocomplete="off"></div>
          <div><label for="mEdP">Telefon</label><input id="mEdP" inputmode="tel" value="${esc(c.phone)}" autocomplete="off"></div>
        </div>
        <label class="chk"><input type="checkbox" id="mEdC" ${c.consent ? 'checked' : ''}>Mesaj izni var (WhatsApp ile bilgi gönderilebilir)</label>
        <p class="note" style="margin:6px 0">Değişiklik bu müşterinin tüm randevu ve adisyonlarına uygulanır. Telefon değişirse not ve borç da yeni numaraya taşınır.</p>
        <button class="btn sm" id="mEdSave" type="button">Kaydet</button> <span class="err" id="mEdMsg"></span>
      </details>
      <label for="mNote" style="margin-top:0">Müşteri notu <span class="note">(berberler de görür; örn. "yanlar 0 numara, sakal kısa")</span></label>
      <div class="cd-add" style="margin-bottom:12px"><input id="mNote" maxlength="500" value="${esc(note || '')}" placeholder="Not yok"><button class="btn sm" id="mNoteSave" type="button">Kaydet</button></div>
      ${D.debt?.has(key) ? `<p class="warn" style="margin:0 0 8px">Ödenmemiş borç: ${tl(D.debt.get(key))} · Tahsilat için üstteki Borç defterini kullanın.</p>` : ''}<p class="note" style="margin:0 0 12px">${esc(c.phone)} · ${c.visits} geliş · toplam ${tl(c.total)}${c.visits ? ` · ortalama ${tl(Math.round(c.total / c.visits))}` : ''}</p>
      <div class="scroll"><table><tr><th>Tarih</th><th>Kayıt</th><th>Detay</th><th>Berber</th><th class="n">Tutar</th></tr>${H.map(h => `<tr><td style="white-space:nowrap">${h.kind === 'randevu' ? esc(fmtD(h.day)) : esc(fmtT(h.ts))}</td><td>${h.kind === 'adisyon' ? 'Adisyon' : 'Randevu'} <span class="note">(${ST_TR[h.status] || h.status}${h.pay ? ', ' + h.pay : ''})</span></td><td>${esc(h.detail || '')}</td><td>${esc(stName(h.staff_id))}</td><td class="n">${h.amount != null ? tl(h.amount) : ''}</td></tr>`).join('')}</table></div>
      <details style="margin-top:16px"><summary class="note">KVKK: verilerini sil</summary>
        <p class="note">Müşteri silinme talep ederse: ad ve telefon tüm kayıtlardan kalıcı olarak silinir, ileri tarihli randevuları iptal edilir. Ciro tutarları "Silinmiş müşteri" adıyla korunur. Geri alınamaz.</p>
        <button class="btn sm" id="mForget" style="background:#c8202f;color:#fff">Bu müşterinin kişisel verilerini sil</button></details></div>`;
    $('mDet').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) { $('mDet').innerHTML = `<p class="err">${esc(errText(err))}</p>`; }
}
async function editCustomer(merge = false) {
  const c = custs.find(x => x.key === custKey); if (!c) return;
  const nm = $('mEdN').value.trim(), ph = $('mEdP').value.trim(), cs = $('mEdC').checked, b = $('mEdSave');
  if (nm.length < 2) { $('mEdMsg').textContent = 'Adı yazın.'; return; }
  if (ph.replace(/\D/g, '').length < 10) { $('mEdMsg').textContent = 'Telefon numarası eksik görünüyor.'; return; }
  b.disabled = true; $('mEdMsg').textContent = '';
  try {
    const nk = await must(sb.rpc('edit_customer', { p_key: custKey, p_name: nm, p_phone: ph, p_consent: cs, p_merge: merge }));
    flash = { title: `${nm} bilgileri güncellendi.`, note: nk !== c.key ? 'Telefon değişti; not ve borç yeni numaraya taşındı.' : '' };
    $('mQ').value = ''; await refresh(); await loadCustomers();
    if (custs.some(x => x.key === nk)) await showCustomer(nk); else { $('mDet').innerHTML = ''; custKey = null; }
  } catch (err) {
    const m = /BIRLESTIR:(.*)/.exec(err.message || '');
    if (m && !merge) {
      b.disabled = false;
      if (window.confirm(`${ph} numarası zaten "${m[1].trim()}" adlı müşteriye kayıtlı.\n\nDevam ederseniz iki müşteri tek kişi olarak birleşir (geçmiş, not ve borç birleşir) ve adı "${nm}" olur. Birleştirilsin mi?`)) return editCustomer(true);
      return;
    }
    $('mEdMsg').textContent = 'Kaydedilemedi: ' + errText(err); b.disabled = false;
  }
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
  picked = picked.filter(x => x.pid ? D.products.some(v => v.id === x.pid) : D.services.some(v => v.id === x.id));
  $('tPickPW').hidden = !D.products.length;
  $('tPickP').innerHTML = D.products.map(v => `<button type="button" class="chip sv2" data-tpp="${v.id}" aria-pressed="${picked.some(x => x.pid === v.id)}"><span>🛍 ${esc(v.name)}</span><small>${tl(v.price)}${v.stock < 3 ? ` · stok ${v.stock}` : ''}</small></button>`).join('');
  $('tPick').innerHTML = D.services.map(v => `<button type="button" class="chip sv2" data-ts="${v.id}" aria-pressed="${picked.some(x => x.id === v.id)}"><span>${esc(v.name)}</span><small>${pr(v)}</small></button>`).join('');
  renderTkPrices();
}
function renderTkPrices() {
  const svc = id => D.services.find(v => v.id === id) || {};
  if (!$('tPr').contains(document.activeElement)) {
    $('tPr').innerHTML = picked.filter(x => !x.pid).map(x => {
      const v = svc(x.id);
      return `<div class="set pq"><span>${esc(v.name)}${v.price_max ? `<small class="note"> (${pr(v)})</small>` : ''}</span><input type="number" min="1" max="6" value="${x.q || 1}" data-tsq="${v.id}" aria-label="${esc(v.name)} adet">${v.price_max ? `<input id="tp-${v.id}" type="text" inputmode="numeric" value="${x.p}" data-tp="${v.id}" aria-label="${esc(v.name)} fiyatı">` : `<span class="note">${tl(x.p)}</span>`}<span class="note">adet</span></div>`;
    }).join('') + picked.filter(x => x.pid).map(x => {
      const v = D.products.find(y => y.id === x.pid);
      return `<div class="set pq"><span>🛍 ${esc(v.name)}</span><label class="sr" for="tq-${v.id}">Adet</label><input id="tq-${v.id}" type="number" min="1" max="20" value="${x.q}" data-tq="${v.id}" aria-label="${esc(v.name)} adet"><input type="text" inputmode="numeric" value="${x.p}" data-tpu="${v.id}" aria-label="${esc(v.name)} birim fiyatı"><span class="note">₺/adet</span></div>`;
    }).join('');
  }
  $('tTot').textContent = tl(picked.reduce((a, x) => a + x.p * (x.q || 1), 0) + num($('tUr').value));
  tLoy?.redraw();
}
let tLoy = null;

function render() {
  const T = [['randevu', 'Randevular', D.msgs.length + D.pending.length], ['ciro', 'Ciro'], ['avans', 'Avans'], ['musteri', 'Müşteriler'], ['ayar', 'Ayarlar']];
  $('tabs').innerHTML = T.map(([k, l, n]) => `<button class="chip" data-tab="${k}" aria-pressed="${tab === k}">${l}${n ? `<span class="badge">${n}</span>` : ''}</button>`).join('');
  for (const [k] of T) $('t-' + k).hidden = tab !== k;
  $('fabs').hidden = tab === 'ayar' || tab === 'avans';
  $('ciroSub').innerHTML = SUBS.map(([k, l]) => `<button class="chip" role="tab" data-sb="${k}" aria-selected="${sub === k}" aria-pressed="${sub === k}">${l}</button>`).join('');
  document.querySelectorAll('#t-ciro > [data-sub]').forEach(el => { el.hidden = !el.dataset.sub.split(' ').includes(sub); });
  $('openBox').hidden = !D.open.length;
  const f = flash;
  $('flash').innerHTML = !f ? '' : f.text
    ? `<div class="alert"><button class="ax" data-fx aria-label="Kapat">✕</button><b>${esc(f.title)}</b><p>${esc(f.text)}</p><a class="btn wa sm" data-wsent ${f.id && f.kind ? `data-wid="${f.id}" data-wkind="${f.kind}"` : ''} href="${esc(wa(f.phone, f.text))}" target="_blank" rel="noopener">WhatsApp'ta gönder</a> <span class="note">Alıcı: ${esc(f.phone)}</span></div>`
    : `<div class="alert" style="border-color:${f.err ? '#c8202f' : 'var(--line)'};background:var(--card)"><button class="ax" data-fx aria-label="Kapat">✕</button><b>${esc(f.title)}</b>${f.note ? `<p>${esc(f.note)}</p>` : ''}</div>`;

  const byWho = uid => { if (!uid) return 'müşteri / sistem'; const s = D.staff.find(x => x.user_id === uid); return s ? s.name : 'yönetim'; };
  $('cxBox').hidden = !D.cx.length; $('cxN').textContent = D.cx.length;
  $('cxList').innerHTML = D.cx.map(({ a, kind }) => `<div class="pr"><div class="pi"><b>${esc(a.customer_name)}</b><span>${esc(fmtD(a.day).replace(/ [^ ]+$/, ''))} · <b>${esc(hm(a.at))}</b> · ${esc(a.service_name)} · ${esc(stName(a.staff_id))}</span><span class="${kind === 'iptal' ? 'note' : 'warn'}">${kind === 'iptal' ? `İptal eden: ${esc(byWho(a.cancelled_by))} · ${esc(fmtT(a.cancelled_at).split(' ').pop())}` : 'Gelmedi'}</span></div></div>`).join('');
  $('pendBox').hidden = !D.pending.length;
  $('pend').innerHTML = D.pending.length ? D.pending.map(a => {
    const c = clash(a);
    return `<div class="pr"><div class="pi"><b>${esc(a.customer_name)}${bt(a.phone)}</b><span>${esc(fmtD(a.day).replace(/ [^ ]+$/, ''))} · <b>${esc(hm(a.at))}</b> · ${esc(a.service_name)} · ${esc(stName(a.staff_id))}</span>${c ? '<span class="warn">Bu saatte başka randevu var</span>' : ''}${D.ns.get(phoneKey(a.phone)) ? `<span class="warn">⚠ Daha önce ${D.ns.get(phoneKey(a.phone))} kez gelmedi</span>` : ''}</div><div class="pa"><button class="btn sm" data-ok="${a.id}" ${c ? 'disabled style="opacity:.5"' : ''}>Onayla</button><button class="x" data-no="${a.id}" aria-label="Reddet" title="Reddet">✕</button></div></div>`;
  }).join('') : '<p class="empty">Bekleyen randevu talebi yok.</p>';

  if (!$('allOpen').contains(document.activeElement)) {
    $('allOpen').innerHTML = D.open.length ? D.open.map(t => `<div class="tk"><header><b>${esc(t.customer_name)}${bt(t.phone)}</b><span class="tag">${esc(stName(t.staff_id))} · ${fmtT(t.opened_at)}</span></header>${t.consent ? '' : '<p class="note" style="margin:6px 0 0">Mesaj izni yok</p>'}${loyTag(D.lo, t.id)}<div class="items">${t.ticket_items.map(i => `<label class="it${i.product_id ? ' pr' : ''}" for="ip-${i.id}"><span>${i.gift ? '🎁 ' : i.product_id ? '🛍 ' : ''}${esc(i.service_name)}${i.price !== i.list_price ? `<small>Liste fiyatı ${tl(i.list_price)}</small>` : ''}</span><input type="text" inputmode="numeric" id="ip-${i.id}" data-tid="${t.id}" data-iid="${i.id}" value="${i.price}" aria-label="${esc(i.service_name)} ücreti">${i.product_id && t.ticket_items.length > 1 ? `<button class="x" type="button" data-rmpr="${i.id}" aria-label="${esc(i.service_name)} ürününü çıkar">✕</button>` : ''}</label>`).join('')}</div>${D.products.length ? `<select class="addpr" data-addpr="${t.id}" aria-label="Adisyona ürün ekle"><option value="">🛍 + Ürün ekle…</option>${D.products.map(v => `<option value="${v.id}">${esc(v.name)} · ${tl(v.price)}</option>`).join('')}</select>` : ''}<div class="addur"><input inputmode="numeric" data-urin="${t.id}" placeholder="🛍 Ürün tutarı ₺" aria-label="Adisyona ürün tutarı ekle"><button class="btn sm" type="button" data-addur="${t.id}">Ürün ekle</button></div><div class="tot" style="margin:0 0 10px"><span>Toplam</span><span class="price" id="tt-${t.id}">${tl(sum(t))}</span></div><p class="note" style="margin:0 0 6px">Adisyonu kapat — ödeme şekli:</p><div class="paybar"><button class="btn sm" data-close="${t.id}" data-pay="Nakit">Kapat · Nakit</button><button class="btn sm" data-close="${t.id}" data-pay="Kart">Kapat · Kart</button><button class="btn sm" data-close="${t.id}" data-pay="Havale">Kapat · Havale</button><button class="btn sm borc" data-close="${t.id}" data-pay="Borç" title="Müşteri sonra ödeyecek">Borç yaz</button></div><button class="linkdel" data-deltk="${t.id}">Yanlış açıldı, sil</button></div>`).join('') : '<p class="empty">Açık adisyon yok.</p>';
    renderTk();
  }

  const P = [['gun', 'Bugün'], ['hafta', 'Bu hafta'], ['ay', 'Bu ay'], ['tum', 'Tüm zamanlar'], ['ozel', '📅 Tarih seç']];
  $('period').innerHTML = P.map(([k, l]) => `<button class="chip" data-p="${k}" aria-pressed="${period === k}">${l}</button>`).join('');
  showRng('pr', false);
  const total = D.report.reduce((a, r) => a + r.total, 0), count = D.report.reduce((a, r) => a + r.tickets, 0);
  const urun = D.report.reduce((a, r) => a + (r.urun || 0), 0);
  const card = D.report.reduce((a, r) => a + r.card, 0), hav = D.report.reduce((a, r) => a + (r.havale || 0), 0), debt = D.report.reduce((a, r) => a + (r.debt || 0), 0), list = D.report.reduce((a, r) => a + r.list_total, 0);
  $('salonKpi').innerHTML = `<div class="kpi"><span>Salon cirosu${period === 'ozel' && RG.pr ? ` · ${esc(trK(RG.pr[0]))} – ${esc(trK(RG.pr[1]))}` : ''}</span><b>${tl(total)}</b>${list > total ? `<span>İndirim ${tl(list - total)}</span>` : ''}</div>${urun ? `<div class="kpi"><span>Hizmet</span><b>${tl(total - urun)}</b></div><div class="kpi"><span>🛍 Ürün satışı</span><b>${tl(urun)}</b><span>berber cirosuna girmez</span></div>` : ''}<div class="kpi"><span>Adisyon</span><b>${count}</b></div><div class="kpi"><span>Ortalama adisyon</span><b>${tl(count ? total / count : 0)}</b></div><div class="kpi"><span>Nakit</span><b>${tl(total - card - hav)}</b></div><div class="kpi"><span>Kart</span><b>${tl(card)}</b></div>${hav ? `<div class="kpi"><span>Havale / EFT</span><b>${tl(hav)}</b><span>hesaba geldi</span></div>` : ''}${debt ? `<div class="kpi"><span>Borç yazılan</span><b class="down">${tl(debt)}</b><span>ciroda değil; tahsil edilince girer</span></div>` : ''}`;
  const per = D.staff.filter(s => s.active || D.report.some(r => r.staff_id === s.id)).map(s => {
    const r = D.report.find(x => x.staff_id === s.id) || { total: 0, tickets: 0 };
    return { id: s.id, n: s.name + (s.active ? '' : ' (ayrıldı)'), hz: r.total - (r.urun || 0), ur: r.urun || 0, k: r.tickets, ka: r.card || 0, hv: r.havale || 0, na: r.total - (r.card || 0) - (r.havale || 0) };
  });
  $('bars').innerHTML = staffTbl(per) + payTbl(per) + `<p class="note">Salon toplamı: <b>${tl(total)}</b>${urun ? ` (hizmet ${tl(total - urun)} + ürün ${tl(urun)})` : ''}. Her adisyon onu açan berberin cirosuna yazılır; ürün satışı berber cirosuna girmez, ayrı gösterilir. Borç yazılan adisyon ciroya tahsil edildiği gün girer.</p>` + prodReport();
  $('closedTbl').innerHTML = '<tr><th>Saat</th><th>Müşteri</th><th class="n">Tutar</th><th></th></tr>' + D.closed.map(t => {
    const lt = t.ticket_items.reduce((a, i) => a + i.list_price, 0);
    return `<tr><td style="white-space:nowrap">${esc(fmtT(t.closed_at).split(' ').pop())}</td><td>${esc(t.customer_name)}${t.pay === 'Borç' ? '<span class="debt">Borç</span>' : ''}<br><small class="note">${esc(ilk(stName(t.staff_id)))}</small></td><td class="n">${tl(sum(t))}${lt !== sum(t) ? `<br><small class="note">liste ${tl(lt)}</small>` : ''}</td><td><button class="btn sm ghost" style="color:var(--ink)" data-edtk="${t.id}">Düzelt</button>${t.edited_at ? '<br><span class="note">düzeltildi</span>' : ''}<br>${t.consent && t.phone ? `<a href="${esc(wa(t.phone, msgFor(t)))}" target="_blank" rel="noopener" style="font-size:13px">Mesaj gönder</a>` : '<span class="note" style="font-size:12px">izin yok</span>'}</td></tr>`;
  }).join('') + (D.closed.length ? `<tr><td colspan="2"><b>Toplam (${D.closed.length} adisyon)</b>${D.closed.some(t => t.pay === 'Borç') ? `<br><small class="note">+ borç ${tl(D.closed.filter(t => t.pay === 'Borç').reduce((x, t) => x + sum(t), 0))} (ciroda değil)</small>` : ''}</td><td class="n"><b>${tl(D.closed.filter(t => t.pay !== 'Borç').reduce((x, t) => x + sum(t), 0))}</b></td><td></td></tr>` : '<tr><td colspan="4" class="empty">Bu gün kapanan adisyon yok.</td></tr>');
  if (!clDay) { $('clDay').value = ds(new Date()); $('clDay').max = ds(new Date()); } else if (document.activeElement !== $('clDay')) $('clDay').value = clDay;

  renderKasa();
  renderAdv();
  $('msgs').innerHTML = D.msgs.length ? `<div class="box" style="margin-bottom:24px;border-color:#1c9e4f"><h3>Gönderilecek WhatsApp mesajları <span class="badge">${D.msgs.length}</span></h3><p class="note" style="margin:0 0 10px">Personelin yazdığı, değiştirdiği veya iptal ettiği randevular. Salon telefonundan gönderin.</p>` +
    D.msgs.map(({ a, kind }) => `<div class="tk"><header><b>${esc(a.customer_name)}</b><span class="tag">${kind === 'iptal' ? 'İptal bilgisi' : 'Randevu bilgisi'}</span></header><p style="margin:6px 0" class="note">${esc(fmtD(a.day))} ${esc(hm(a.at))} · ${esc(a.service_name)} · ${esc(stName(a.staff_id))} · ${esc(a.phone)}</p><div class="row"><a class="btn wa sm" data-wa1="${a.id}" data-wkind="${kind}" href="${esc(wa(a.phone, kind === 'iptal' ? cxMsg(a) : okMsg(a)))}" target="_blank" rel="noopener">WhatsApp'ta gönder</a><button class="btn ghost sm" style="color:var(--ink)" data-waskip="${a.id}" data-wkind="${kind}">Gönderme</button></div></div>`).join('') + '</div>' : '';
  $('upc').innerHTML = D.approved.length ? '<div class="scroll"><table><tr><th>Gün</th><th>Saat</th><th>Müşteri</th><th>Hizmet</th><th>Berber</th><th></th></tr>' + D.approved.map(a => `<tr><td style="white-space:nowrap">${esc(fmtD(a.day))}</td><td class="n">${esc(hm(a.at))}</td><td>${esc(a.customer_name)}<br><span class="note">${esc(a.phone)}</span></td><td>${esc(a.service_name)}</td><td>${esc(stName(a.staff_id))}</td><td style="white-space:nowrap">${D.paid.has(a.id) ? (D.tkSt.get(a.id) === 'closed' ? `<span class="tag">Tamamlandı ✓</span><br><span class="note">${esc(D.tkPay.get(a.id)?.pay || '')} · ${tl(D.tkPay.get(a.id)?.tot || 0)}</span>` : '<span class="tag">Adisyon açık</span>') : `<button class="btn sm" data-coa="${a.id}" style="background:#1d7a3c;color:#fff">Adisyonu kapat</button> <button class="x" data-cancel="${a.id}" aria-label="Randevuyu iptal et">✕</button>`}</td></tr>`).join('') + '</table></div>' : '<p class="empty">Onaylı randevu yok.</p>';

  renderBackup();
  if (tab === 'ayar' && !dirty.size && !$('ayar').contains(document.activeElement)) renderSettings();
}

const ilk = n => { const f = first(n).toLocaleLowerCase('tr-TR'); return f.charAt(0).toLocaleUpperCase('tr-TR') + f.slice(1); };
const kisaT = s => pd(s).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
function weekText(w) {
  return [`The Hair Lounge · Haftalık kapanış (${kisaT(w.from)} – ${kisaT(addD(w.from, 5))})`,
    `Salon cirosu: ${tl(w.total)} (nakit ${tl(w.cash)}, kart ${tl(w.card)}${w.havale ? `, havale ${tl(w.havale)}` : ''}) · ${w.tickets} adisyon`,
    ...(w.urun ? [`Hizmet: ${tl(w.total - w.urun)} · Ürün satışı: ${tl(w.urun)}`] : []),
    ...(w.havale ? [`Havale: ${hvSplit(w.staff).map(([o, v]) => `${o ? ilk(stName(o)) + ' hesabı' : 'hesap seçilmedi'} ${tl(v)}`).join(', ')}`] : []),
    ...w.staff.filter(x => x.total > 0 || x.urun > 0).map(x => `${ilk(x.name)}: ${tl(x.total)} (${x.tickets} adisyon)${x.urun ? ` + ürün ${tl(x.urun)}` : ''}`),
    `Gider: ${tl(w.exp_total)}${w.exp_by_cat.length ? ' (' + w.exp_by_cat.map(c => `${c.category} ${tl(c.total)}`).join(', ') + ')' : ''}`,
    ...(w.adv_total ? [`Avans: ${tl(w.adv_total)} (${w.staff.filter(x => x.adv > 0).map(x => `${ilk(x.name)} ${tl(x.adv)}`).join(', ')})`] : []),
    ...(w.debt || w.debt_in || w.debt_open ? [`Borç: bu hafta yazılan ${tl(w.debt)}, tahsil edilen ${tl(w.debt_in)}, toplam açık ${tl(w.debt_open)}`] : []),
    `Kalan: ${tl(w.net)}`, `Kasadaki nakit (nakit ciro − nakit gider − nakit avans): ${tl(w.cash_net)}`,
    ...(MA().cash || MA().card ? [`Para kimde: ${moneySplit(w.staff.map(payRow), w.cash_net).map(([o, v]) => `${o ? ilk(stName(o)) + "'da" : 'seçilmedi'} ${tl(v)}`).join(', ')}`] : [])].join('\n');
}
// Gider kategorileri: yönetimin listesi (Kategorileri düzenle) + "Kendim yazayım"
function renderCats() {
  const sel = $('exC'), cur = sel.value, L = D.cats || [];
  if (!sel.contains(document.activeElement)) {
    sel.innerHTML = L.map(c => `<option>${esc(c)}</option>`).join('') + '<option value="__yaz">✎ Kendim yazayım…</option>';
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
  }
  if (!$('catEd').contains(document.activeElement)) $('catList').innerHTML = L.length ? L.map(c => `<span class="cd">${esc(c)}<button class="x" type="button" data-catdel="${esc(c)}" aria-label="${esc(c)} kategorisini sil">✕</button></span>`).join('') : '<p class="empty">Kategori yok.</p>';
}
// Kapanmış adisyonu düzelt (yalnızca yönetim)
function openEdit(t, host = 'tkEd') {
  if (edHost !== host && $(edHost)) $(edHost).innerHTML = '';
  edTk = t; edHost = host;
  $(host).innerHTML = `<div class="tk" style="margin-bottom:12px"><header><b>${esc(t.customer_name)}</b><span class="tag">${esc(fmtT(t.closed_at))}</span></header>
    <div class="items">${t.ticket_items.map(i => `<label class="it" for="ed-${i.id}"><span>${esc(i.service_name)}<small>Liste fiyatı ${tl(i.list_price)}</small></span><input type="text" inputmode="numeric" id="ed-${i.id}" data-edi="${i.id}" value="${i.price}"></label>`).join('')}</div>
    <label for="edB">Berber (ciro bu berbere yazılır)</label><select id="edB">${D.staff.map(s => `<option value="${s.id}" ${s.id === t.staff_id ? 'selected' : ''}>${esc(s.name)}${s.active ? '' : ' (ayrıldı)'}</option>`).join('')}</select>
    ${host === 'dfxEd' ? `<button class="btn" style="width:100%;margin-top:12px;justify-content:center" data-edpay="Borç">Kaydet</button>
    <div class="btns" style="margin-top:10px"><button class="btn ghost sm" style="color:var(--ink)" data-edx>Vazgeç</button><button class="linkdel" data-eddel>Bu borcu sil</button></div>
    <p class="err" id="edErr"></p></div>` : `<p class="note" style="margin:12px 0 6px">Ödeme şekli: şu an <b>${esc(t.pay || '')}</b>. Kaydetmek için doğru olanı seçin:</p>
    <div class="paybar"><button class="btn sm" data-edpay="Nakit">Kaydet · Nakit</button><button class="btn sm" data-edpay="Kart">Kaydet · Kart</button><button class="btn sm" data-edpay="Havale">Kaydet · Havale</button><button class="btn sm borc" data-edpay="Borç">Kaydet · Borç</button></div>
    <div class="btns" style="margin-top:10px"><button class="btn ghost sm" style="color:var(--ink)" data-edx>Vazgeç</button><button class="linkdel" data-eddel>Bu adisyonu sil</button></div>
    <p class="err" id="edErr"></p></div>`}`;
  $(host).querySelector('[data-edi]')?.focus();
  $(host).scrollIntoView({ behavior: 'smooth', block: 'center' });
}
// Çalışan başına hizmet cirosu ve ürün satışı ayrı; salon satırı ikisinin toplamı
function staffTbl(rows) {
  const H = rows.reduce((a, r) => a + r.hz, 0), U = rows.reduce((a, r) => a + r.ur, 0), K = rows.reduce((a, r) => a + (r.k || 0), 0);
  const c = v => v ? tl(v) : '<span class="note">—</span>';
  return `<div class="scroll"><table class="stc"><tr><th>Çalışan</th><th class="n">Hizmet cirosu</th><th class="n">Ürün</th><th class="n">Toplam</th></tr>` +
    rows.map(r => `<tr><td><b>${esc(r.n)}</b>${r.k !== undefined ? `<br><small class="note">${r.k} adisyon</small>` : ''}</td><td class="n">${c(r.hz)}</td><td class="n">${c(r.ur)}</td><td class="n">${c(r.hz + r.ur)}</td></tr>`).join('') +
    `<tr class="dk-t"><th>Salon</th><th class="n">${tl(H)}</th><th class="n">${tl(U)}</th><th class="n">${tl(H + U)}</th></tr></table></div>`;
}
// Çalışan başına ödeme şekli: nakit / kart / havale (borç tahsilatı tahsil edildiği şekle yazılır)
function payTbl(rows, rep) {
  rows = rows.filter(r => r.na || r.ka || r.hv);
  if (!rows.length) return '';
  const S = k => rows.reduce((a, r) => a + r[k], 0), c = v => v ? tl(v) : '<span class="note">—</span>';
  return `<h4 style="margin:14px 0 6px">Ödeme şekline göre</h4><div class="scroll"><table class="stc pyt"><tr><th>Çalışan</th><th class="n">Nakit</th><th class="n">Kart</th><th class="n">Havale</th><th class="n">Toplam</th></tr>` +
    rows.map(r => `<tr><td><b>${esc(r.n)}</b></td><td class="n">${c(r.na)}</td><td class="n">${c(r.ka)}</td><td class="n">${c(r.hv)}</td><td class="n">${tl(r.na + r.ka + r.hv)}</td></tr>`).join('') +
    `<tr class="dk-t"><th>Salon</th><th class="n">${tl(S('na'))}</th><th class="n">${tl(S('ka'))}</th><th class="n">${tl(S('hv'))}</th><th class="n">${tl(S('na') + S('ka') + S('hv'))}</th></tr></table></div>` + moneyBox(rows, rep);
}
// Havale hangi hesaba yattı: Ayarlar > Havale hesapları (çalışan → hesap sahibi)
const HV = () => D.settings?.havale_acct || {};
const hvSplit = st => { const m = new Map(); st.filter(x => x.havale).forEach(x => { const o = HV()[x.id] || ''; m.set(o, (m.get(o) || 0) + x.havale); }); return [...m]; };
// PARA KİMDE: nakit kimde toplanıyor, kart kimin hesabına, havale çalışana göre (Ayarlar → Para ve havale hesapları)
const MA = () => D.settings?.money_acct || {};
// Ödeme etiketi: "Kart" / "Kenan cebinden"
const payLbl = x => x.pay === 'Cepten' ? `${ilk(stName(x.payer))}'daki paradan` : x.pay;
// Ortakların kendi cebinden ödediği gider + avans, dönem içinde, ödeyene göre
const cepIn = (f, t) => { const m = new Map(); (D.cep || []).filter(x => x.day >= f && x.day <= t).forEach(x => m.set(x.payer, (m.get(x.payer) || 0) + x.amount)); return [...m]; };
// Kredi kartı ekstre dönemi: kesim günü (money_acct.cut; yoksa ay sonu). o = 0 bu dönem, -1 önceki…
function cardPer(o, ma = MA()) {
  const c = +(ma || {}).cut || 0, end = (y, m) => c ? new Date(y, m, Math.min(c, new Date(y, m + 1, 0).getDate())) : new Date(y, m + 1, 0);
  const n = new Date(), y = n.getFullYear(); let m = n.getMonth();
  if (ds(n) > ds(end(y, m))) m += 1;
  m += o;
  return [addD(ds(end(y, m - 1)), 1), ds(end(y, m))];
}
const moneySplit = (rows, cash) => { const m = new Map(), add = (o, v) => v && m.set(o, (m.get(o) || 0) + v);
  add(MA().cash || '', cash); add(MA().card || '', rows.reduce((a, r) => a + r.ka, 0)); rows.forEach(r => add(HV()[r.id] || '', r.hv)); return [...m]; };
function moneyBox(rows, rep) {
  const m = new Map(), add = (o, k, v) => { if (!v) return; const x = m.get(o) || { na: 0, ka: 0, hv: 0, who: [] }; x[k] += v; m.set(o, x); };
  const cashTot = rep ? rep.cash : rows.reduce((a, r) => a + r.na, 0);
  add(MA().cash || '', 'na', cashTot);
  add(MA().card || '', 'ka', rows.reduce((a, r) => a + r.ka, 0));
  rows.filter(r => r.hv).forEach(r => { const o = HV()[r.id] || ''; add(o, 'hv', r.hv); const x = m.get(o); if (!x.who.includes(ilk(r.n))) x.who.push(ilk(r.n)); });
  if (!m.size) return '';
  let paid = 0;
  if (rep) for (const [k, v] of [['card_exp', (rep.ek || 0) + (rep.ak || 0)], ['hav_exp', (rep.eh || 0) + (rep.ah || 0)]]) {
    if (!v) continue;
    const P = D.partners || [], tgt = MA()[k] === 'ortak' ? P.map((id, i) => [id, i ? Math.trunc(v / P.length) : v - Math.trunc(v / P.length) * (P.length - 1)]) : MA()[k] ? [[MA()[k], v]] : [];
    if (!tgt.length) { paid += v; continue; }
    tgt.forEach(([o, w]) => { const x = m.get(o) || { na: 0, ka: 0, hv: 0, who: [] }; x.out = (x.out || 0) + w; m.set(o, x); });
  }
  if (rep && rep.cp) rep.cp.forEach(([o, w]) => { const x = m.get(o) || { na: 0, ka: 0, hv: 0, who: [] }; x.cep = (x.cep || 0) + w; m.set(o, x); });
  const who = o => o ? esc(ilk(stName(o))) + "'da" : '<span class="down">Seçilmedi</span>';
  return `<div class="hva"><b>💼 Para kimde${rep ? ' · ' + esc(rep.lbl) : ''}</b>` + [...m].map(([o, x]) => `<div class="mny"><div class="prow"><b>${who(o)}</b><b>${tl(x.na + x.ka + x.hv - (x.out || 0) - (x.cep || 0))}</b></div>` +
      (x.na ? `<div class="prow sub"><span>Nakit (kasa)${rep ? ' <small class="note">gider ve avans düşülmüş</small>' : ''}</span><span>${tl(x.na)}</span></div>` : '') +
      (x.ka ? `<div class="prow sub"><span>Kart ödemeleri</span><span>${tl(x.ka)}</span></div>` : '') +
      (x.hv ? `<div class="prow sub"><span>Havale <small class="note">(${esc(x.who.join(', '))})</small></span><span>${tl(x.hv)}</span></div>` : '') +
      (x.out ? `<div class="prow sub"><span>Kart/havale gider payı</span><span>− ${tl(x.out)}</span></div>` : '') +
      (x.cep ? `<div class="prow sub"><span>Kendi parasından gider</span><span>− ${tl(x.cep)}</span></div>` : '') + '</div>').join('') +
    (paid ? `<p class="note" style="margin:6px 0 0">Kartla / havaleyle ödenen gider ve avans (${tl(paid)}) bu tutarlardan düşülmedi.</p>` : '') +
    (m.has('') ? '<p class="note" style="margin:4px 0 0">Ayarlar → Para ve havale hesapları bölümünden seçin.</p>' : '') + '</div>';
}
// period_report / week_report satırı: total = hizmet, ürün ayrı; kart ve havale ürünü de içerir
const payRow = x => ({ id: x.id, n: ilk(x.name), ka: x.card || 0, hv: x.havale || 0, na: (x.total || 0) + (x.urun || 0) - (x.card || 0) - (x.havale || 0) });
// Ürün satış raporu (Ciro raporu dönemi) ve düşük stok uyarısı
function prodReport() {
  const L = D.prep || []; if (!L.length) return '';
  const t = L.reduce((a, r) => a + r.total, 0), c = L.some(r => r.cost !== null) ? L.reduce((a, r) => a + (r.cost || 0), 0) : null;
  return `<h4 style="margin-top:18px">🛍 Ürün satışları</h4><div class="scroll"><table><tr><th>Ürün</th><th class="n">Adet</th><th class="n">Tutar</th><th class="n">Kâr</th><th class="n">Stok</th></tr>` +
    L.map(r => `<tr><td>${esc(r.name)}</td><td class="n">${r.qty}</td><td class="n">${tl(r.total)}</td><td class="n">${r.cost === null ? '<span class="note">—</span>' : tl(r.total - r.cost)}</td><td class="n${r.stock < 3 ? ' down' : ''}">${r.stock}</td></tr>`).join('') +
    `<tr><td><b>Toplam</b></td><td class="n"><b>${L.reduce((a, r) => a + r.qty, 0)}</b></td><td class="n"><b>${tl(t)}</b></td><td class="n">${c === null ? '' : `<b>${tl(t - c)}</b>`}</td><td></td></tr></table></div><p class="note">Borca yazılan ürün satışları da adet olarak sayılır. Kâr, Ayarlar'daki alış fiyatı girilmiş ürünler için hesaplanır.</p>`;
}
const lowStock = () => { const L = (D.products || []).filter(p => p.stock < 3); return L.length ? `<p class="warn" style="margin:10px 0 0">🛍 Stok azaldı: ${L.map(p => `${esc(p.name)} (${p.stock})`).join(', ')}. Ayarlar > Ürünler'den stoğu güncelleyin.</p>` : ''; };
// Günlük kasa: avans düşülmez (avans yalnızca haftalık kalandan düşer)
const dayCash = r => r.cash_net + (r.adv_cash || 0);
function renderKasa() {
  const r = D.dayRep, c = D.closing, gD = exDay || D.today, gT = gD === D.today;
  $('dayBox').innerHTML = `<div class="wnav" style="margin:0 0 10px"><button class="chip" type="button" data-exd="-1" aria-label="Önceki gün">‹</button><span>${gT ? 'Bugün' : esc(kisaT(gD))}</span><button class="chip" type="button" data-exd="1" aria-label="Sonraki gün" ${gT ? 'disabled' : ''}>›</button></div><div class="dh"><div><h3>${gT ? 'Bugün' : esc(pd(gD).toLocaleDateString('tr-TR', { weekday: 'long' }))} · ${esc(kisaT(gD))}</h3><p class="note" style="margin:2px 0 0">${c ? `Gün kapatıldı (${esc(fmtT(c.closed_at))}). Bu güne adisyon ve gider eklenemez.` : 'Gün sonunda kasayı sayıp günü kapatın.'}</p></div>
    ${c ? `<button class="btn ghost sm" style="color:var(--ink)" data-reopen>Günü yeniden aç</button>` : `<button class="btn" data-closeday>Günü kapat</button>`}</div>
    <div class="kpis" style="margin:14px 0 0"><div class="kpi"><span>Ciro</span><b>${tl(r.total)}</b><span>${r.tickets} adisyon${r.urun ? ` · hizmet ${tl(r.total - r.urun)} · 🛍 ürün ${tl(r.urun)}` : ''}</span></div><div class="kpi"><span>Nakit</span><b>${tl(r.cash)}</b></div><div class="kpi"><span>Kart</span><b>${tl(r.card)}</b></div>${r.havale ? `<div class="kpi"><span>Havale</span><b>${tl(r.havale)}</b><span>kasada değil</span></div>` : ''}<div class="kpi"><span>Gider</span><b>${tl(r.exp_total)}</b></div><div class="kpi hi"><span>Kalan (ciro − gider)</span><b class="${r.total - r.exp_total < 0 ? 'down' : ''}">${tl(r.total - r.exp_total)}</b></div><div class="kpi"><span>Kasada olması gereken nakit</span><b>${tl(dayCash(r))}</b></div></div>
    ${r.staff.some(x => x.total || x.urun) ? `<h4 style="margin:16px 0 6px">Çalışanlar · ${gT ? 'bugün' : esc(kisaT(gD))}</h4>${staffTbl(r.staff.filter(x => x.total || x.urun || x.tickets).map(x => ({ n: ilk(x.name), hz: x.total, ur: x.urun || 0, k: x.tickets })))}${payTbl(r.staff.map(payRow), { cash: dayCash(r), ek: r.exp_card || 0, eh: r.exp_havale || 0, cp: cepIn(gD, gD), lbl: gT ? 'bugün' : kisaT(gD) })}` : ''}
    ${r.adv_total ? `<p class="note" style="margin:10px 0 0">Bugün yazılan avans: <b>${tl(r.adv_total)}</b> — günlük kasadan düşülmez, haftalık kalandan düşer.</p>` : ''}
    ${r.debt || r.debt_in ? `<p class="note" style="margin:10px 0 0">Bugün borç yazılan: <b>${tl(r.debt)}</b> (ciroda ve kasada yok) · Bugün tahsil edilen borç: <b>${tl(r.debt_in)}</b> (ciroya ve kasaya girdi)</p>` : ''}
    ${(bkLast() ?? 99) >= 7 ? `<p class="note" style="margin:10px 0 0">💾 ${bkLast() === null ? 'Henüz yedek indirilmedi.' : `Son yedek ${bkLast()} gün önce.`} Ayarlar sekmesinden <b>Yedek indir</b>.</p>` : ''}
    ${lowStock()}
    ${D.open.length && !c ? `<p class="warn" style="margin:12px 0 0">${D.open.length} açık adisyon var. Günü kapatmadan önce Randevular sekmesinden kapatın.</p>` : ''}`;

  const w = D.week, thisWk = wk === monday(new Date());
  const pct = w.prev_total ? Math.round((w.total - w.prev_total) / w.prev_total * 100) : null;
  $('hafta').innerHTML = `<div class="dh"><h3>Haftalık kapanış</h3><div class="wnav"><button class="chip" data-wk="-1" aria-label="Önceki hafta">‹</button><span>${esc(kisaT(w.from))} – ${esc(kisaT(addD(w.from, 5)))}</span><button class="chip" data-wk="1" aria-label="Sonraki hafta" ${thisWk ? 'disabled' : ''}>›</button></div></div>
    <p class="note" style="margin:2px 0 12px">${thisWk ? 'Bu hafta, şu ana kadar. Rapor her Cumartesi 23:30\'da telefonunuza bildirim olarak gelir.' : 'Geçmiş hafta.'}</p>
    <div class="wsum">
      <div><span>Salon cirosu</span><b>${tl(w.total)}</b><small>${w.urun ? `hizmet ${tl(w.total - w.urun)} · 🛍 ürün ${tl(w.urun)} · ` : ''}nakit ${tl(w.cash)} · kart ${tl(w.card)}${w.havale ? ` · havale ${tl(w.havale)}` : ''} · ${w.tickets} adisyon${pct !== null ? ` · geçen haftaya göre <b class="${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '+' : ''}${pct}%</b>` : ''}</small></div>
      <div><span>Gider</span><b>${tl(w.exp_total)}</b><small>${w.exp_by_cat.map(c => `${esc(c.category)} ${tl(c.total)}`).join(' · ') || 'Gider girilmedi'}${w.adv_total ? ` · <b>Avans ${tl(w.adv_total)}</b>` : ''}</small></div>
      <div class="hi"><span>Kalan</span><b>${tl(w.net)}</b><small>Kasadaki nakit: ${tl(w.cash_net)}</small></div>
    </div>
    ${ortakBox(w)}
    ${w.debt || w.debt_in || w.debt_open ? `<p class="note">Bu hafta borç yazılan ${tl(w.debt)} · tahsil edilen ${tl(w.debt_in)} · <b class="down">toplam açık borç ${tl(w.debt_open)}</b></p>` : ''}
    <h4>Personel cirosu</h4>
    ${staffTbl(w.staff.map(x => ({ n: ilk(x.name), hz: x.total, ur: x.urun || 0, k: x.tickets })))}
    ${payTbl(w.staff.map(payRow), { cash: w.cash_net, ek: w.exp_card || 0, eh: w.exp_havale || 0, ak: w.adv_card || 0, ah: w.adv_havale || 0, cp: cepIn(wk, addD(wk, 6)), lbl: 'bu hafta' })}
    ${w.open_tickets && thisWk ? `<p class="warn">${w.open_tickets} açık adisyon var; kapatılınca ciroya eklenir.</p>` : ''}
    <a class="btn ghost sm" style="color:var(--ink);margin-top:8px" href="https://wa.me/?text=${encodeURIComponent(weekText(w))}" target="_blank" rel="noopener">Raporu WhatsApp'ta paylaş</a>`;

  renderExList();
  $('exSum').innerHTML = `<div class="dh"><span class="note">${thisWk ? 'Bu hafta' : 'Geçmiş hafta'}</span><div class="wnav"><button class="chip" data-wk="-1" aria-label="Önceki hafta">‹</button><span>${esc(kisaT(w.from))} – ${esc(kisaT(addD(w.from, 6)))}</span><button class="chip" data-wk="1" aria-label="Sonraki hafta" ${thisWk ? 'disabled' : ''}>›</button></div></div>
    <div class="kpis" style="margin:12px 0"><div class="kpi hi"><span>Toplam gider</span><b>${tl(w.exp_total)}</b></div><div class="kpi"><span>Nakit (kasadan)</span><b>${tl(w.exp_cash)}</b></div><div class="kpi"><span>Kart</span><b>${tl(w.exp_card)}</b></div><div class="kpi"><span>Havale</span><b>${tl(w.exp_havale || 0)}</b></div>${w.exp_total - (w.exp_cash || 0) - (w.exp_card || 0) - (w.exp_havale || 0) > 0 ? `<div class="kpi"><span>Ortaktaki paradan</span><b>${tl(w.exp_total - (w.exp_cash || 0) - (w.exp_card || 0) - (w.exp_havale || 0))}</b></div>` : ''}</div>
    ${w.exp_by_cat.length ? '<table class="exs">' + w.exp_by_cat.map(c => `<tr class="exc"><td><b>${esc(c.category)}</b></td><td class="n"><b>${tl(c.total)}</b></td></tr>` +
      (D.wex || []).filter(e => e.category === c.category).map(e => `<tr class="exi"><td>${esc(kisaT(e.day))}${e.note ? ` · ${esc(e.note)}` : ' · <span class="note">açıklama yok</span>'}${e.pay !== 'Nakit' ? ` <span class="note">(${esc(payLbl(e))})</span>` : ''}</td><td class="n">${tl(e.amount)}</td></tr>`).join('')).join('') + '</table>' : '<p class="empty">Bu hafta gider yok.</p>'}
    ${w.adv_total ? `<p class="note" style="margin-top:10px">Ayrıca avans: <b>${tl(w.adv_total)}</b> (Avans sekmesinde).</p>` : ''}`;
  renderWkTk(); renderAyTk(); renderDokum(); renderPay(); renderAy(); renderKart(); payerOpts();
  if (!$('exD').value) { $('exD').value = D.today; $('exD').max = D.today; }
  renderCats();
}

// Tarih aralığı kutusu: seçiliyse görünür; varsayılan bu hafta
const trK = s => pd(s).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
function showRng(k, on) {
  $(k + 'C').hidden = !on; if (!on) return;
  const [f, t] = RG[k] || [monday(new Date()), D.today];
  if (!$(k + 'C').contains(document.activeElement)) { $(k + 'F').value = f; $(k + 'T').value = t; }
  $(k + 'F').max = D.today; $(k + 'T').max = D.today;
}
// Günlük döküm: satırlar gün, sütunlar çalışanlar ve salon toplamı
function renderDokum() {
  $('dkR').innerHTML = DKR.map(([k, l]) => `<button class="chip" data-dk="${k}" aria-pressed="${dkR === k}">${l}</button>`).join('');
  showRng('dk', false);
  const R = D.daily;
  if (!R) { $('dkTbl').innerHTML = '<p class="err">Döküm yüklenemedi. Yenile\'ye basın.</p>'; return; }
  const [from, to] = dkRange(dkR, D.today), days = [];
  for (let d = to; d >= from; d = addD(d, -1)) days.push(d);
  const cols = D.staff.filter(s => s.active || R.some(r => r.staff_id === s.id));
  const cell = (d, sid) => R.filter(r => r.day === d && (!sid || r.staff_id === sid));
  const add = (rows, k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const gname = d => `${pd(d).getDate()} ${pd(d).toLocaleDateString('tr-TR', { weekday: 'short' })}`;
  const hz = rows => add(rows, 'total') - add(rows, 'urun');
  const td = rows => { const t = hz(rows), u = add(rows, 'urun'), n = add(rows, 'tickets'); return `<td class="n">${t || n || u ? tl(t) : '<span class="note">—</span>'}</td>`; };
  const salon = rows => {
    const t = add(rows, 'total'), h = add(rows, 'havale'), c = add(rows, 'card'), db = add(rows, 'debt');
    return `<td class="n dk-s"><b>${tl(t)}</b></td>`;
  };
  // Satıra dokununca açılan ayrıntı: ödeme şekilleri, ürün, borç, çalışan başına adisyon
  const det = (d, rows) => { const t = add(rows, 'total'); if (!t && !add(rows, 'debt')) return '';
    const parts = [['Nakit', add(rows, 'cash')], ['Kart', add(rows, 'card')], ['Havale', add(rows, 'havale')], ['🛍 Ürün', add(rows, 'urun')], ['Borç yazılan', add(rows, 'debt')]].filter(x => x[1]).map(x => `${x[0]} ${tl(x[1])}`);
    const per = cols.map(s => { const r = cell(d, s.id), n = add(r, 'tickets'); return n ? `${esc(ilk(s.name))} ${n} adisyon` : ''; }).filter(Boolean);
    return `<tr class="dk-x" data-dkrow="${d}" hidden><td colspan="${cols.length + 2}"><small>${parts.join(' · ')}${per.length ? '<br>' + per.join(' · ') : ''}</small></td></tr>`; };
  const tot = add(R, 'total'), tu = add(R, 'urun'), open = days.filter(d => cell(d).length).length;
  const A = D.dkAdv || [], advOf = sid => A.filter(x => x.staff_id === sid).reduce((a, x) => a + x.amount, 0), av = A.reduce((a, x) => a + x.amount, 0);
  $('dkTbl').innerHTML = `<table class="dk"><tr><th>Gün</th><th class="n">Salon</th>${cols.map(s => `<th class="n">${esc(ilk(s.name))}</th>`).join('')}</tr>` +
    days.map(d => { const rows = cell(d), dt = det(d, rows); return `<tr${rows.length ? '' : ' class="dk-off"'}${dt ? ` data-dkx="${d}" style="cursor:pointer"` : ''}><td style="white-space:nowrap">${d === D.today ? '<b>Bugün</b>' : esc(gname(d))}${dt ? ' <small class="note">▸</small>' : ''}</td>${salon(rows)}${cols.map(s => td(cell(d, s.id))).join('')}</tr>${dt}`; }).join('') +
    `<tr class="dk-t"><th>Toplam ciro</th><th class="n">${tl(tot)}</th>${cols.map(s => `<th class="n">${tl(hz(R.filter(r => r.staff_id === s.id)))}</th>`).join('')}</tr>` +
    (tu ? `<tr><td>🛍 Ürün</td><td class="n">${tl(tu)}</td>${cols.map(s => { const v = add(R.filter(r => r.staff_id === s.id), 'urun'); return `<td class="n">${v ? tl(v) : '—'}</td>`; }).join('')}</tr>` : '') +
    (av ? `<tr><td>Avans</td><td class="n down">− ${tl(av)}</td>${cols.map(s => { const v = advOf(s.id); return `<td class="n${v ? ' down' : ''}">${v ? '− ' + tl(v) : '—'}</td>`; }).join('')}</tr>` +
      `<tr class="dk-t"><th>Avans sonrası</th><th class="n">${tl(tot - av)}</th>${cols.map(s => `<th class="n">${tl(hz(R.filter(r => r.staff_id === s.id)) - advOf(s.id))}</th>`).join('')}</tr>` : '') + `</table>` +
    `<p class="note" style="margin-top:8px">${dkR === 'ozel' ? esc(trK(from) + ' – ' + trK(to)) : esc(DKR.find(x => x[0] === dkR)[1])}: ${open} çalışılan gün · günlük ortalama ${tl(open ? tot / open : 0)}.${tu ? ' Çalışan sütunları hizmet cirosudur; ürün satışı salon toplamına dahil, çalışan cirosuna değil (🛍 satırı).' : ''}</p>`;
}

// AYLIK ÖZET: kâr = ciro − gider − çalışan avansı (ortak avansı kârı düşürmez, ortağın payından düşer).
// Ortak payı yarı yarıya; "Para kimde" ile karşılaştırıp ay sonu devrini hesaplar.
// Ödeyen seçimi: ortaklar (kendi cebinden). Seçilince Nakit/Kart/Havale yerine tek "cepten" düğmesi
function payerOpts() {
  for (const k of ['ex', 'av']) {
    const s = $(k + 'W'), v = s.value, P = D.partners || [];
    s.innerHTML = '<option value="">Salon parası (kasa, kredi kartı, havale)</option>' + P.map(id => `<option value="${id}" ${id === v ? 'selected' : ''}>${esc(ilk(stName(id)))}'a gelen paradan (POS, havale)</option>`).join('');
    const on = !!s.value;
    document.querySelectorAll(`[data-${k === 'ex' ? 'exp' : 'av'}]:not([data-${k === 'ex' ? 'exp' : 'av'}="Cepten"])`).forEach(b => { b.hidden = on; });
    $(k + 'Wb').hidden = !on; if (on) $(k + 'Wb').textContent = `${ilk(stName(s.value))}'a gelen paradan`;
  }
}

// Kredi kartı: ekstre dönemindeki kartla yazılan gider ve avanslar (yeni kayıt girilmez, Giderler'den gelir)
function renderKart() {
  const K = D.kart, cut = +MA().cut || 0;
  const opt = `<label for="kCut" style="margin:0">Hesap kesim günü</label><select id="kCut" style="max-width:160px"><option value="0" ${!cut ? 'selected' : ''}>Ay sonu</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${cut === i + 1 ? 'selected' : ''}>Ayın ${i + 1}'i</option>`).join('')}</select>`;
  if (!K) { $('kartBox').innerHTML = '<h3>Kredi kartı</h3><p class="err">Kart harcamaları yüklenemedi. Yenile\'ye basın.</p>'; return; }
  const [f, t] = K.per, L = [...K.ex.map(e => ({ ...e, kind: 'g' })), ...K.av.map(a => ({ ...a, kind: 'a', category: 'Avans · ' + ilk(stName(a.staff_id)) }))].sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0);
  const tot = L.reduce((a, x) => a + x.amount, 0), cats = new Map();
  L.forEach(x => { const c = x.kind === 'a' ? 'Avans' : x.category; cats.set(c, (cats.get(c) || 0) + x.amount); });
  $('kartBox').innerHTML = `<p class="note" style="margin:0 0 12px">${esc(kisaT(f))}${f !== t ? ' – ' + esc(kisaT(t)) : ''} · işyeri kartıyla ("Kart") yazılan gider ve avanslar. Ekstre ödemesini ayrıca gider yazmayın.</p>
    <div class="kpis"><div class="kpi hi"><span>Kartla harcanan</span><b>${tl(tot)}</b><span>${L.length} harcama</span></div></div>
    ${cats.size ? `<details class="hva" style="margin-top:10px"><summary><b>Kategoriye göre</b> · ${tl(tot)}</summary>${[...cats].map(([c, v]) => `<div class="prow sub"><span>${esc(c)}</span><span>${tl(v)}</span></div>`).join('')}</details>` : ''}
    ${L.length ? '<div class="scroll" style="margin-top:10px"><table><tr><th>Tarih</th><th>Ne</th><th class="n">Tutar</th><th></th></tr>' + L.map(x => `<tr><td style="white-space:nowrap">${esc(kisaT(x.day))}</td><td>${esc(x.category)}${x.note ? `<br><span class="note">${esc(x.note)}</span>` : ''}</td><td class="n">${tl(x.amount)}</td><td>${x.kind === 'g' ? `<button class="btn sm ghost" type="button" style="color:var(--ink)" data-kday="${x.day}">Düzelt</button>` : ''}</td></tr>`).join('') + `<tr><th colspan="2">Toplam</th><th class="n">${tl(tot)}</th><th></th></tr></table></div>` : '<p class="empty">Bu dönemde kartla yazılmış harcama yok.</p>'}
`;
}

// Ortak payı ve devir: r = period/week raporu, A = dönemin avansları, cp = ortaktaki paradan ödenenler
function ortakHesap(r, A, cp) {
  const P = D.partners || [];
  const advOf = id => A.filter(a => a.staff_id === id).reduce((t, a) => t + a.amount, 0);
  const empAdv = A.filter(a => !P.includes(a.staff_id)).reduce((t, a) => t + a.amount, 0);
  const kar = r.total - r.exp_total - empAdv, half = Math.round(kar / 2);
  const hold = new Map(), add = (o, v) => { if (v) hold.set(o || '', (hold.get(o || '') || 0) + v); };
  add(MA().cash, r.cash); add(MA().card, r.card); (r.staff || []).forEach(x => add(HV()[x.id], x.havale || 0));
  const ap = p => A.filter(a => a.pay === p).reduce((t, a) => t + a.amount, 0);
  const out = (o, v) => { if (o === 'ortak' && P.length) { P.forEach((id, i) => add(id, i ? Math.trunc(v / P.length) : v - Math.trunc(v / P.length) * (P.length - 1))); } else add(o, v); };
  cp.forEach(([o, v]) => add(o, -v));
  out(MA().cash, -(r.exp_cash || 0) - ap('Nakit')); out(MA().card_exp, -(r.exp_card || 0) - ap('Kart')); out(MA().hav_exp, -(r.exp_havale || 0) - ap('Havale'));
  const unk = hold.get('') || 0;
  const rows = P.map(id => { const av = advOf(id), hak = half - av, h = hold.get(id) || 0; return { id, av, hak, h, diff: h - hak }; });
  return { P, empAdv, kar, half, unk, rows, giver: rows.find(x => x.diff > 0), taker: rows.find(x => x.diff < 0) };
}
// "Bu hafta": ortak payları (yarı yarıya) ve hafta sonu devri
function ortakBox(w) {
  if (!D.wkAdv) return '<p class="err">Ortak payı yüklenemedi. Yenile\'ye basın.</p>';
  const { P, kar, half, unk, rows, giver, taker, empAdv } = ortakHesap(w, D.wkAdv, cepIn(wk, addD(wk, 6)));
  if (!P.length) return '';
  const unpaid = (D.wpay || []).filter(x => !x.partner && !x.paid_id && x.payable > 0);
  return `<h4 style="margin:16px 0 6px">🤝 Ortak payları ve devir</h4>
    <div class="hva"><div class="prow"><b>Kalan kâr</b><b class="${kar < 0 ? 'down' : ''}">${tl(kar)}</b></div>
      <div class="prow sub"><span>Ciro</span><span>${tl(w.total)}</span></div>
      <div class="prow sub"><span>Giderler</span><span>− ${tl(w.exp_total)}</span></div>
      ${empAdv ? `<div class="prow sub"><span>Çalışan avansları</span><span>− ${tl(empAdv)}</span></div>` : ''}
      <div class="prow sub"><span>Ortak başı (yarısı)</span><span>${tl(half)}</span></div></div>
    ${unpaid.length ? `<p class="warn">⚠ ${unpaid.map(x => `${esc(ilk(x.name))}: ${tl(x.payable)}`).join(', ')} ödemesi bu hafta "Ödendi" yapılmadı. Ödenince kalan kâr bu kadar düşer; devirden önce aşağıdan Ödendi'ye basın.</p>` : ''}
    <div class="hva">` + rows.map(x => `<div class="mny"><div class="prow"><b>${esc(ilk(stName(x.id)))} · kalan payı</b><b>${tl(x.hak)}</b></div>
        <div class="prow sub"><span>Kârın yarısı</span><span>${tl(half)}</span></div>
        ${x.av ? `<div class="prow sub"><span>Bu hafta aldığı avans</span><span>− ${tl(x.av)}</span></div>` : ''}
        <div class="prow sub"><span>Şu an elinde</span><span>${tl(x.h)}</span></div></div>`).join('') + '</div>' +
    (unk ? `<p class="warn">Hesabı belirtilmemiş ${tl(Math.abs(unk))} var. Ayarlar → Para ve giderler bölümünden seçin; devir ondan sonra doğru olur.</p>`
      : giver && taker ? `<div class="hva"><b>Hafta sonu devri</b><div class="prow"><span>${esc(ilk(stName(giver.id)))} → ${esc(ilk(stName(taker.id)))}</span><b>${tl(giver.diff)}</b></div><p class="note" style="margin:4px 0 0">Bu tutar devredilince ikinizin elinde de kalan payınız kadar para olur. Devir yalnızca bu haftanın paralarına bakar; her hafta yapılmalıdır.</p></div>`
      : '<p class="note">Bu hafta ortaklar arasında devir gerekmiyor.</p>');
}

// Bu hafta: haftanın tüm kapanan adisyonları (yeniden eskiye), kendi içinde kayan liste
function renderWkTk() {
  const thisWk = wk === monday(new Date());
  tkListBox('wkTk', D.wkTk, `${thisWk ? 'Bu haftanın' : esc(kisaT(wk)) + ' haftasının'} kapanan adisyonları`, 'Bu hafta');
}
function renderAyTk() {
  const [y, mo] = ayM.split('-').map(Number), name = new Date(y, mo - 1, 1).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
  tkListBox('ayTk', D.ayTk, `${esc(name)} kapanan adisyonları`, 'Bu ay');
}
function tkListBox(el, L, title, bu) {
  const head = `<h3>${title}</h3>`;
  if (!L) { $(el).innerHTML = head + '<p class="err">Yüklenemedi. Yenile\'ye basın.</p>'; return; }
  const tot = L.filter(t => t.pay !== 'Borç').reduce((a, t) => a + sum(t), 0);
  $(el).innerHTML = head + `<p class="note" style="margin:2px 0 10px">${L.length} adisyon · ödenen toplam <b>${tl(tot)}</b>. Düzeltmek için "Bugün" sekmesinin altındaki kutudan günü seçin.</p>` +
    (L.length ? `<div class="scroll" style="max-height:420px;overflow:auto;border:1px solid var(--line);border-radius:12px"><table><tr><th>Gün · saat</th><th>Müşteri</th><th class="n">Tutar</th></tr>` +
      L.map(t => `<tr><td style="white-space:nowrap">${esc(fmtT(t.closed_at))}</td><td>${esc(t.customer_name)}${t.pay === 'Borç' ? '<span class="debt">Borç</span>' : ''}<br><small class="note">${esc(ilk(stName(t.staff_id)))}</small></td><td class="n" style="white-space:nowrap">${tl(sum(t))}<br><span class="note">${esc(t.pay)}</span></td></tr>`).join('') + '</table></div>'
      : `<p class="empty">${bu} kapanan adisyon yok.</p>`);
}

function renderAy() {
  const r = D.ayRep, P = D.partners || [], A = D.ayAdv || [];
  const [y, mo] = ayM.split('-').map(Number), name = new Date(y, mo - 1, 1).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
  const thisM = ayM === D.today.slice(0, 7);
  const head = `<div class="dh"><h3>Bu ay</h3><div class="wnav"><button class="chip" type="button" data-aym="-1" aria-label="Önceki ay">‹</button><span>${esc(name)}</span><button class="chip" type="button" data-aym="1" aria-label="Sonraki ay" ${thisM ? 'disabled' : ''}>›</button></div></div>
    <p class="note" style="margin:2px 0 12px">${thisM ? `Ayın 1'inden bugüne kadar.` : 'Ayın tamamı.'} Borç yazılan adisyon tahsil edildiği ayın cirosuna girer.</p>`;
  if (!r) { $('ayBox').innerHTML = head + '<p class="err">Aylık rapor yüklenemedi. Yenile\'ye basın.</p>'; return; }
  const { empAdv, kar, half } = ortakHesap(r, A, cepIn(ayM + '-01', ayEnd(ayM)));
  const cats = (r.exp_by_cat || []).map(c => `<div class="prow sub"><span>${esc(c.category)}</span><span>${tl(c.total)}</span></div>`).join('');
  const fxM = FX().filter(f => f.freq === 'ay' && !fxDone(f, thisM ? D.today : ayEnd(ayM)));
  $('ayBox').innerHTML = head + `
    <div class="kpis"><div class="kpi"><span>Ciro</span><b>${tl(r.total)}</b><span>${r.tickets} adisyon${r.urun ? ' · ürün ' + tl(r.urun) : ''}</span></div>
      <div class="kpi"><span>Gider</span><b>${tl(r.exp_total)}</b>${empAdv ? `<span>+ çalışan avansı ${tl(empAdv)}</span>` : ''}</div>
      <div class="kpi hi"><span>Net kâr</span><b class="${kar < 0 ? 'down' : ''}">${tl(kar)}</b><span>ortak başı ${tl(half)}</span></div></div>
    ${fxM.length || (r.exp_by_cat || []).every(c => c.category !== 'Maaş ve prim') ? `<p class="warn">⚠ ${[...fxM.map(f => `${esc(f.name)} (${tl(f.amount)}) bu ay gidere yazılmadı`), ...((r.exp_by_cat || []).every(c => c.category !== 'Maaş ve prim') ? ['bu ay hiç maaş/hakediş ödemesi yazılmadı'] : [])].join(' · ')}. Yazılmayan gider kârı olduğundan yüksek gösterir.</p>` : ''}
    ${cats ? `<details class="hva" style="margin-top:10px"><summary><b>Giderler kategoriye göre</b> · ${tl(r.exp_total)}</summary>${cats}${empAdv ? `<div class="prow sub"><span>Çalışan avansları</span><span>${tl(empAdv)}</span></div>` : ''}</details>` : ''}
    <p class="note" style="margin-top:10px">Ayın toplamı, bilgi için. Ortak payı ve devir her hafta "Bu hafta" sayfasında hesaplanır.</p>`;
}

// Haftalık çalışan ödemesi: ciro, avans, (ayar varsa) hakediş, ödenecek; "Ödendi" gider olarak yazılır
function renderPay() {
  const W = D.wpay, thisWk = wk === monday(new Date());
  const head = `<div><h3>Çalışan ödemeleri</h3><p class="note" style="margin:2px 0 12px">${esc(kisaT(wk))} – ${esc(kisaT(addD(wk, 6)))} haftası${thisWk ? ' (bu hafta)' : ''}. Hafta değiştirmek için yukarıdaki ‹ › oklarını kullanın.</p></div>`;
  if (!W) { $('payBox').innerHTML = head + '<p class="err">Ödeme bilgisi yüklenemedi. Yenile\'ye basın.</p>'; return; }
  const kur = r => r.weekly_wage == null && r.share_pct == null ? '' : [r.weekly_wage ? `haftalık ${tl(r.weekly_wage)}` : '', r.share_pct ? `ciro × %${+r.share_pct}` : ''].filter(Boolean).join(' + ');
  $('payBox').innerHTML = head + (W.length ? W.map(r => {
    const due = r.payable == null ? '' : Math.max(0, r.payable);
    const pf = `<label class="chk" style="margin-top:8px"><input type="checkbox" id="po-${r.staff_id}" ${r.partner ? 'checked' : ''}> Salon ortağı (maaş / hakediş hesabı yok)</label>`;
    if (r.partner && !r.paid_id) return `<div class="tk pay"><header><b>${esc(ilk(r.name))}</b><span class="tag">Ortak</span></header>
    <div class="prow"><span>Haftalık ciro</span><b>${tl(r.ciro)}</b></div>
    ${r.adv ? `<div class="prow"><span>Bu hafta aldığı avans</span><b class="down">${tl(r.adv)}</b></div>` : ''}
    <p class="note" style="margin:8px 0 0">Ortak: maaş ödemesi yazılmaz, cirosu kasaya kalır.</p>
    <details class="pset"><summary>Ücret ayarı: ortak</summary>${pf}
      <input type="hidden" id="pw-${r.staff_id}" value=""><input type="hidden" id="pp-${r.staff_id}" value="">
      <button class="btn sm" data-pset="${r.staff_id}" style="margin-top:8px">Ayarı kaydet</button></details></div>`;
    return `<div class="tk pay"><header><b>${esc(ilk(r.name))}</b>${r.paid_id ? '<span class="tag">Ödendi ✓</span>' : ''}</header>
    <div class="prow"><span>Haftalık ciro</span><b>${tl(r.ciro)}</b></div>
    ${r.earned != null ? `<div class="prow"><span>Hakediş <small>(${esc(kur(r))})</small></span><b>${tl(r.earned)}</b></div>` : ''}
    <div class="prow"><span>Bu hafta aldığı avans</span><b class="${r.adv ? 'down' : ''}">− ${tl(r.adv)}</b></div>
    ${r.payable != null ? `<div class="prow hi"><span>Ödenecek</span><b>${tl(r.payable)}</b></div>${r.payable < 0 ? '<p class="warn">Avans hakedişten fazla; bu hafta ödenecek bir şey yok.</p>' : ''}` : ''}
    ${r.paid_id ? `<p class="note" style="margin:8px 0 0"><b>${tl(r.paid_amount)}</b> ${esc(r.paid_pay)} ödendi · ${esc(fmtT(r.paid_at))}. Giderlere "Maaş ve prim" olarak yazıldı.</p><button class="linkdel" data-unpay="${r.paid_id}" data-nm="${esc(ilk(r.name))}">Ödemeyi geri al</button>`
      : `<label for="pa-${r.staff_id}">Ödenen tutar (₺)</label><input id="pa-${r.staff_id}" type="text" inputmode="numeric" value="${due}" placeholder="${r.payable == null ? 'Tutarı yazın' : ''}" autocomplete="off">
      <div class="paybar" style="margin-top:8px"><button class="btn sm" data-paid="${r.staff_id}" data-pay="Nakit">Ödendi · Nakit</button><button class="btn sm" data-paid="${r.staff_id}" data-pay="Kart">Ödendi · Kart</button><button class="btn sm" data-paid="${r.staff_id}" data-pay="Havale">Ödendi · Havale</button></div>`}
    <details class="pset"><summary>Ücret ayarı${kur(r) ? ': ' + esc(kur(r)) : ' (girilmedi)'}</summary>
      <div class="grid2" style="gap:0 12px"><div><label for="pw-${r.staff_id}">Haftalık sabit ücret (₺)</label><input id="pw-${r.staff_id}" inputmode="numeric" value="${r.weekly_wage ?? ''}" placeholder="Yoksa boş bırakın" autocomplete="off"></div>
      <div><label for="pp-${r.staff_id}">Ciro payı (%)</label><input id="pp-${r.staff_id}" inputmode="decimal" value="${r.share_pct == null ? '' : +r.share_pct}" placeholder="Örn. 40" autocomplete="off"></div></div>
      ${pf}
      <button class="btn sm" data-pset="${r.staff_id}" style="margin-top:8px">Ayarı kaydet</button>
      <p class="note" style="margin:6px 0 0">İkisi de boşsa ödenecek tutarı her hafta elle yazarsınız. Hakediş = sabit ücret + ciro × pay. Avans otomatik düşülür.</p></details>
    </div>`;
  }).join('') : '<p class="empty">Bu hafta için çalışan yok.</p>') +
    '<p class="note">"Ödendi" deyince tutar bugünün tarihiyle giderlere (Maaş ve prim) yazılır ve çalışan kendi panelinde görür. Nakit ödeme kasadan düşer.</p>';
}

// Seçilen günün giderleri; her satır düzeltilebilir veya silinebilir
// SABİT GİDERLER: Ayarlar'da tanımlanır (settings.fixed_exp), Giderler'de o gün yazılmayanlar tek tuşla yazılır
const FX = () => D.settings?.fixed_exp || [];
const isoD = d => (pd(d).getDay() + 6) % 7 + 1;
const GUN = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
const fxLow = t => (t || '').toLocaleLowerCase('tr-TR');
function fxDone(f, day) {
  const [a, b] = f.freq === 'gun' ? [day, day] : f.freq === 'hafta' ? [monday(pd(day)), addD(monday(pd(day)), 6)] : [day.slice(0, 8) + '01', day.slice(0, 8) + '31'];
  return (D.fxe || []).some(e => e.day >= a && e.day <= b && (e.fixed_id ? e.fixed_id === f.id : fxLow(e.note).includes(fxLow(f.name))));
}
function fxDue(day) {
  return FX().filter(f => f.amount > 0 && (f.freq === 'gun' ? (f.days || []).includes(isoD(day)) : f.freq === 'hafta' ? isoD(day) >= (f.dow || 6) : +day.slice(8) >= (f.dom || 1)))
    .map(f => ({ f, done: fxDone(f, day) }));
}
const fxWhen = f => f.freq === 'gun' ? `her gün (${GUN.filter((g, i) => (f.days || []).includes(i + 1)).join(', ')})` : f.freq === 'hafta' ? `her hafta ${['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'][(f.dow || 6) - 1]}` : `her ayın ${f.dom || 1}'i`;
function renderFxDue(day) {
  const L = fxDue(day), todo = L.filter(x => !x.done), closed = day === D.today ? !!D.closing : false;
  if (!L.length) { $('fxDue').innerHTML = ''; return; }
  $('fxDue').innerHTML = `<div class="tk fxd"><b>📌 Sabit giderler · ${day === D.today ? 'bugün' : esc(kisaT(day))}</b>` +
    L.map(({ f, done }) => done ? `<div class="prow"><span>${esc(f.name)}</span><span class="note">✓ yazıldı</span></div>`
      : `<label class="prow chk"><span><input type="checkbox" data-fxon="${f.id}" checked> ${esc(f.name)} <small class="note">${f.pay}${f.freq !== 'gun' ? ' · ' + esc(fxWhen(f)) : ''}</small></span><input class="fxa" data-fxa="${f.id}" inputmode="numeric" value="${f.amount}" aria-label="${esc(f.name)} tutarı"></label>`).join('') +
    (todo.length && !closed ? `<button class="btn sm" type="button" data-fxwrite="${day}" style="margin-top:8px">Seçilenleri gidere yaz</button><p class="note" style="margin:6px 0 0">Gelmeyen olduysa işaretini kaldırın.</p>` : '') + '</div>';
}

function renderExList() {
  const day = exDay || D.today, E = D.expenses;
  $('exH').textContent = day === D.today ? 'Bugünün giderleri' : `${kisaT(day)} giderleri`;
  if (document.activeElement !== $('exLD')) { $('exLD').value = day; $('exLD').max = D.today; }
  document.querySelector('[data-exd="1"]').disabled = day >= D.today;
  $('exCats').innerHTML = (D.cats || []).map(c => `<option value="${esc(c)}">`).join('');
  renderFxDue(day);
  if (edEx && !E.some(e => e.id === edEx)) edEx = null;
  $('exList').innerHTML = E.length ? '<div class="scroll"><table>' + E.map(e => e.id === edEx
    ? `<tr><td colspan="4"><div class="tk" style="margin:0"><div class="grid2" style="gap:0 12px">
        <div><label for="xeA">Tutar (₺)</label><input id="xeA" inputmode="numeric" value="${e.amount}" autocomplete="off"></div>
        <div><label for="xeC">Kategori</label><input id="xeC" list="exCats" maxlength="40" value="${esc(e.category)}" autocomplete="off"></div>
        <div><label for="xeN">Açıklama</label><input id="xeN" maxlength="200" value="${esc(e.note || '')}" autocomplete="off"></div>
        <div><label for="xeD">Tarih</label><input id="xeD" type="date" max="${D.today}" value="${e.day}"></div></div>
        <label for="xeP">Ödeme şekli</label><select id="xeP">${['Nakit', 'Kart', 'Havale'].map(p => `<option ${p === e.pay ? 'selected' : ''}>${p}</option>`).join('')}${(D.partners || []).map(id => `<option value="Cepten:${id}" ${e.pay === 'Cepten' && e.payer === id ? 'selected' : ''}>${esc(ilk(stName(id)))}'daki paradan</option>`).join('')}</select>
        <div class="btns" style="margin-top:10px"><button class="btn sm" type="button" data-exsave="${e.id}">Kaydet</button><button class="btn ghost sm" type="button" style="color:var(--ink)" data-exx>Vazgeç</button></div>
        <p class="err" id="xeErr"></p></div></td></tr>`
    : `<tr><td>${esc(e.category)}${e.note ? `<br><span class="note">${esc(e.note)}</span>` : ''}</td><td class="n">${tl(e.amount)}<br><span class="note">${esc(payLbl(e))}</span></td><td><button class="btn sm ghost" type="button" style="color:var(--ink)" data-edex="${e.id}">Düzelt</button></td><td><button class="x" data-delex="${e.id}" aria-label="Gideri sil">✕</button></td></tr>`).join('') +
    `<tr><th>Toplam</th><th class="n">${tl(E.reduce((a, e) => a + e.amount, 0))}</th><th></th><th></th></tr></table></div>`
    : `<p class="empty">${day === D.today ? 'Bugün' : esc(kisaT(day))} gider girilmedi.</p>`;
}

function renderAdv() {
  const act = D.staff.filter(x => x.active), cur = $('avS').value;
  $('avS').innerHTML = '<option value="">Çalışan seçin</option>' + act.map(x => `<option value="${x.id}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  if (!$('avD').value) { $('avD').value = D.today; $('avD').max = D.today; }
  const avThis = avWk === monday(new Date()), avLbl = `${kisaT(avWk)} – ${kisaT(addD(avWk, 6))}`;
  $('avMon').textContent = avThis ? 'Bu hafta' : avLbl;
  document.querySelector('[data-avm="1"]').disabled = avThis;
  const A = D.adv || [], tot = A.reduce((a, x) => a + x.amount, 0);
  const per = D.staff.filter(s => s.active || A.some(x => x.staff_id === s.id)).map(s => ({ n: s.name, v: A.filter(x => x.staff_id === s.id).reduce((a, x) => a + x.amount, 0), k: A.filter(x => x.staff_id === s.id).length }));
  $('avTot').innerHTML = `<div class="kpis" style="margin:10px 0"><div class="kpi hi"><span>${esc(avLbl)} haftası avans</span><b>${tl(tot)}</b><span>${A.length} kayıt</span></div></div>` +
    per.map(p => `<div class="dbt"><div><b>${esc(ilk(p.n))}</b><br><span class="note">${p.k} avans</span></div><b>${tl(p.v)}</b></div>`).join('');
  $('avList').innerHTML = A.length ? '<table><tr><th>Tarih</th><th>Çalışan</th><th>Not</th><th class="n">Tutar</th><th></th></tr>' + A.map(x => `<tr><td style="white-space:nowrap">${esc(kisaT(x.day))}</td><td>${esc(stName(x.staff_id))}${D.staff.some(t => t.user_id && t.user_id === x.created_by) ? '<br><span class="note">kendisi yazdı</span>' : ''}</td><td>${esc(x.note || '')}</td><td class="n">${tl(x.amount)}<br><span class="note">${esc(payLbl(x))}</span></td><td><button class="x" data-delav="${x.id}" aria-label="Avansı sil">✕</button></td></tr>`).join('') + `<tr><th colspan="3">Toplam</th><th class="n">${tl(tot)}</th><th></th></tr></table>` : `<p class="empty">${esc(avLbl)} haftasında avans yok.</p>`;
}

// Yedek: son indirme tarihi bu cihazda tutulur
const bkLast = () => { const v = +localStorage.getItem('thl-yedek') || 0; return v ? Math.floor((Date.now() - v) / 864e5) : null; };
function renderBackup() {
  const d = bkLast();
  $('bkInfo').innerHTML = d === null ? '<b class="down">Bu cihazdan henüz yedek indirilmedi.</b>' : d === 0 ? 'Son yedek: bugün ✓' : `Son yedek: ${d} gün önce${d >= 7 ? ' — <b class="down">yeni yedek indirin</b>' : ''}`;
}
async function doBackup() {
  const b = $('bkBtn'); b.disabled = true; b.textContent = 'Hazırlanıyor…'; $('bkErr').textContent = '';
  try {
    const { backup } = await import('./backup.js');
    const r = await backup();
    localStorage.setItem('thl-yedek', String(Date.now())); renderBackup();
    $('bkInfo').innerHTML += ` · ${esc(r.name)} indirildi (${r.counts.adisyon} adisyon, ${r.counts.randevu} randevu, ${r.counts.gider} gider, ${r.counts.avans} avans).`;
  } catch (err) { $('bkErr').textContent = 'Yedek alınamadı: ' + errText(err); }
  b.disabled = false; b.textContent = 'Yedek indir';
}

// Ardışık kapalı günleri aralık olarak gruplar: [[başlangıç, bitiş], ...]
function cdRanges(L) {
  const out = [];
  for (const d of [...new Set(L)].sort()) { const last = out[out.length - 1]; if (last && addD(last[1], 1) === d) last[1] = d; else out.push([d, d]); }
  return out;
}
const fxBox = () => `<div class="box" data-grp="para" id="fxSet"><h3>📌 Sabit giderler</h3>
    <p class="note" style="margin:0 0 10px">Çırak yemeği, haftalık, kira gibi her seferinde aynı olan giderler. Otomatik yazılmaz: ödeme günü Ciro → Giderler'de "Seçilenleri gidere yaz" kutusunda çıkar, tek tuşla yazarsınız.</p>
    ${FX().map((f, i) => fxRow(f, i)).join('')}
    <div class="btns" style="margin-top:8px"><button class="btn ghost sm" type="button" style="color:var(--ink)" data-fxadd>+ Sabit gider ekle</button><button class="btn sm" type="button" data-fxsave>Sabit giderleri kaydet</button></div>
    <p class="note" id="fxMsg" style="margin:6px 0 0"></p>
  </div>`;
function fxRow(f, i) {
  const o = (v, l, c) => `<option value="${v}" ${c ? 'selected' : ''}>${l}</option>`;
  return `<details class="tk fxr" data-fxi="${i}" data-fxid="${esc(f.id)}" ${f.name ? '' : 'open'}><summary><b>${esc(f.name || 'Yeni sabit gider')}</b> <span>${f.amount ? tl(f.amount) : ''}</span><small class="note">${f.name ? esc(fxWhen(f)) + ' · ' + esc(f.pay || 'Nakit') : ''}</small></summary>
    <div class="grid2" style="gap:0 12px"><div><label>Ad</label><input data-f="name" maxlength="60" value="${esc(f.name || '')}" placeholder="Örn. Kadir yemek"></div>
    <div><label>Tutar (₺)</label><input data-f="amount" inputmode="numeric" value="${f.amount || ''}"></div>
    <div><label>Sıklık</label><select data-f="freq">${o('gun', 'Günlük', f.freq === 'gun')}${o('hafta', 'Haftalık', f.freq === 'hafta')}${o('ay', 'Aylık', f.freq === 'ay')}</select></div>
    <div><label>Ödeme</label><select data-f="pay">${['Nakit', 'Kart', 'Havale'].map(p => o(p, p, (f.pay || 'Nakit') === p)).join('')}</select></div>
    <div><label>Kategori</label><select data-f="cat">${[...new Set([...(D.cats || []), f.cat].filter(Boolean))].map(c => o(esc(c), esc(c), c === f.cat)).join('')}</select></div>
    <div class="fxw"><label>${f.freq === 'gun' ? 'Geldiği günler' : f.freq === 'hafta' ? 'Ödeme günü' : 'Ayın kaçı'}</label>${f.freq === 'gun'
      ? `<div class="chips">${GUN.map((g, k) => `<label class="chk lyv"><input type="checkbox" data-fd="${k + 1}" ${(f.days || []).includes(k + 1) ? 'checked' : ''}><span>${g}</span></label>`).join('')}</div>`
      : f.freq === 'hafta' ? `<select data-f="dow">${['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'].map((g, k) => o(k + 1, g, (f.dow || 6) === k + 1)).join('')}</select>`
      : `<input data-f="dom" type="number" min="1" max="28" value="${f.dom || 1}">`}</div></div>
    <button class="linkdel" type="button" data-fxdel="${i}">Bu sabit gideri sil</button></details>`;
}
// Ayarlardaki sabit gider formlarını okur
function fxRead() {
  return [...document.querySelectorAll('#fxSet .fxr')].map(r => {
    const g = k => r.querySelector(`[data-f="${k}"]`)?.value, freq = g('freq');
    const prev = FX().find(x => x.id === r.dataset.fxid) || {};
    return { id: r.dataset.fxid, name: (g('name') || '').trim(), amount: num(g('amount') || ''), freq, pay: g('pay'), cat: g('cat'),
      days: r.querySelector('[data-fd]') ? [...r.querySelectorAll('[data-fd]:checked')].map(x => +x.dataset.fd) : prev.days || [1, 2, 3, 4, 5, 6],
      dow: +(g('dow') || prev.dow || 6), dom: Math.min(28, Math.max(1, +(g('dom') || prev.dom || 1))) };
  });
}

// Ayarlar alt sekmeleri: kutular data-grp ile gruplanır, seçilen grup görünür (değişiklikler gizli grupta da kaydedilir)
const AYG = [['salon', 'Salon ve saatler'], ['ekip', 'Çalışanlar'], ['hizmet', 'Hizmet ve ürün'], ['para', 'Para ve giderler'], ['sadakat', 'Sadakat'], ['yedek', 'Yedek']];
let ayG = localStorage.getItem('thl_ayg') || 'salon';
function ayGrp() {
  if (!AYG.some(([k]) => k === ayG)) ayG = 'salon';
  $('aySb').innerHTML = AYG.map(([k, l]) => `<button class="chip" type="button" role="tab" data-ayg="${k}" aria-pressed="${ayG === k}">${l}</button>`).join('');
  document.querySelectorAll('#t-ayar [data-grp]').forEach(el => { el.hidden = el.dataset.grp !== ayG; });
}
function renderSettings() {
  const sl = D.settings;
  const dayOpt = v => `<option value="-1" ${+v === -1 ? 'selected' : ''}>Yok</option>` + DAYS.map((d, i) => `<option value="${i}" ${+v === i ? 'selected' : ''}>${d}</option>`).join('');
  const inp = (k, label, extra = '') => `<label for="s-${k}">${label}</label><input id="s-${k}" data-k="${k}" value="${esc(sl[k] || '')}" ${extra}>`;
  $('ayar').innerHTML = `
  <div class="box" data-grp="salon"><h3>Salon bilgileri</h3>
    ${inp('addr', 'Adres')}
    ${inp('pn1', 'Birinci numaranın sahibi')}${inp('phone', 'Telefon ve WhatsApp', 'inputmode="tel"')}
    ${inp('pn2', 'İkinci numaranın sahibi')}${inp('phone2', 'İkinci telefon (boşsa sitede görünmez)', 'inputmode="tel"')}
    ${inp('ig', 'Instagram kullanıcı adı (boşsa sitede görünmez)')}
    ${inp('map_url', 'Google Haritalar linki')}
    ${inp('review_link', 'Google yorum linki')}
    <label for="s-msg_tpl">Memnuniyet mesajı ({ad} ve {link} otomatik dolar)</label><textarea id="s-msg_tpl" data-k="msg_tpl" rows="5">${esc(sl.msg_tpl || '')}</textarea>
    ${inp('ga_id', 'Google Analytics ölçüm kimliği (G-XXXXXXX; boşsa ölçüm kapalı)', 'autocapitalize="characters" placeholder="G-…"')}
    <h3 style="margin-top:22px">Salon çalışma saatleri</h3>
    ${(sl.hours || []).map((h, i) => `<div class="set h"><span>${DAYS[i]}</span><label class="chk" style="margin:0"><input type="checkbox" data-h="${i}:open" ${h.open ? 'checked' : ''} aria-label="${DAYS[i]} açık">Açık</label><input type="time" data-h="${i}:s" value="${esc(h.s)}" aria-label="${DAYS[i]} açılış"><input type="time" data-h="${i}:e" value="${esc(h.e)}" aria-label="${DAYS[i]} kapanış"></div>`).join('')}
    <h3 style="margin-top:22px">Özel kapalı günler</h3>
    <p class="note" style="margin:0 0 8px">Bayram, tatil veya izin günü. Bu günlere siteden randevu alınamaz.</p>
    <div class="cd-add rng2"><div><label for="cdDate">Başlangıç</label><input type="date" id="cdDate" min="${D.today}"></div><div><label for="cdEnd">Bitiş (tek gün için boş)</label><input type="date" id="cdEnd" min="${D.today}"></div><button class="btn sm" type="button" id="cdAdd">Ekle</button></div>
    <div class="cd-list">${cdRanges((sl.closed_days || []).filter(x => x >= D.today)).map(([a, b]) => `<span class="cd">${esc(a === b ? fmtD(a) : `${kisaT(a)} – ${fmtD(b)}`)}<button class="x" data-cdel="${a}|${b}" aria-label="${esc(a === b ? fmtD(a) : kisaT(a) + ' – ' + kisaT(b))} kaldır">✕</button></span>`).join('') || '<p class="empty">Özel kapalı gün yok.</p>'}</div>
  </div>
  <div class="box" data-grp="ekip"><h3>Çalışanlar</h3>
    ${D.staff.filter(s => s.active).map(s => `<div class="tk">
      <div class="set st" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto"><input data-st="${s.id}:name" value="${esc(s.name)}" aria-label="İsim"><input data-st="${s.id}:title" value="${esc(s.title)}" aria-label="Unvan"><button class="x" data-delst="${s.id}" aria-label="${esc(s.name)} çalışanını kaldır">✕</button></div>
      <div class="set st" style="grid-template-columns:7.5em 7.5em minmax(0,1fr)"><input type="time" data-st="${s.id}:start_time" value="${hm(s.start_time)}" aria-label="Mesai başlangıcı"><input type="time" data-st="${s.id}:end_time" value="${hm(s.end_time)}" aria-label="Mesai bitişi"><select data-st="${s.id}:off_day" aria-label="İzin günü">${dayOpt(s.off_day)}</select></div>
      <label for="em-${s.id}" style="margin-top:0">Giriş e-postası ${s.user_id ? '<span class="ok">(hesap bağlı)</span>' : ''}</label><input id="em-${s.id}" type="email" data-st="${s.id}:email" value="${esc(s.email || '')}">
    </div>`).join('')}
    <button class="btn sm" id="addSt">+ Çalışan ekle</button>
    <p class="note">Kaldırılan çalışanın geçmiş cirosu raporlarda kalır. Çalışanın giriş yapabilmesi için Supabase'de aynı e-postayla bir kullanıcı açılmalıdır (README).</p></div>
  <div class="box" data-grp="hizmet"><h3>Hizmetler ve fiyatlar</h3>
    <div class="set sv"><span class="hd">Hizmet</span><span class="hd">Fiyat ₺</span><span class="hd">En fazla ₺</span><span class="hd">Süre dk</span><span></span></div>
    ${D.services.map((s, i) => `<div class="set sv"><input data-sv="${s.id}:name" value="${esc(s.name)}" aria-label="Hizmet adı"><input type="text" inputmode="numeric" data-sv="${s.id}:price" value="${s.price}" aria-label="Fiyat"><input type="text" inputmode="numeric" data-sv="${s.id}:price_max" value="${s.price_max ?? ''}" placeholder="—" aria-label="En yüksek fiyat"><input type="number" min="5" step="5" data-sv="${s.id}:duration" value="${s.duration}" aria-label="Süre (dakika)"><span class="svb"><button class="x" type="button" data-svmv="${s.id}" data-d="-1" aria-label="${esc(s.name)} yukarı taşı" ${i === 0 ? 'disabled' : ''}>↑</button><button class="x" type="button" data-svmv="${s.id}" data-d="1" aria-label="${esc(s.name)} aşağı taşı" ${i === D.services.length - 1 ? 'disabled' : ''}>↓</button><button class="x" type="button" data-delsv="${s.id}" aria-label="${esc(s.name)} hizmetini kaldır">✕</button></span></div>`).join('')}
    <button class="btn sm" id="addSv">+ Hizmet ekle</button>
    <p class="note">"En fazla" doluysa fiyat aralık olarak gösterilir; gerçek tutarı berber adisyonda girer. ↑ ↓ ile sırayı değiştirin; sitede ve adisyonda bu sırayla görünür.</p></div>
  <div class="box" data-grp="sadakat"><h3>🎁 Sadakat: her ${esc(String(LY().every))}. gelişte hediye</h3>
    <p class="note" style="margin:0 0 10px">Telefon numarasına göre sayılır. Aşağıda işaretli hizmetlerden biri olan her geliş 1 sayılır (sadece sakal gibi işaretsiz gelişler sayılmaz). Hak doğunca adisyonda <b>🎁 Hediye</b> seçeneği çıkar; hediye 0 ₺ olarak eklenir. Kullanılmayan hak dönem sonuna kadar saklanır.</p>
    <label class="chk"><input type="checkbox" data-ly="on" ${LY().on ? 'checked' : ''}><span>Kampanya açık</span></label>
    <div class="grid2" style="gap:0 12px">
      <div><label for="lyF">Başlangıç</label><input id="lyF" type="date" data-ly="from" value="${esc(LY().from || '')}"></div>
      <div><label for="lyT">Bitiş</label><input id="lyT" type="date" data-ly="to" value="${esc(LY().to || '')}"></div>
      <div><label for="lyE">Kaçıncı gelişte hediye</label><input id="lyE" type="number" min="2" max="20" data-ly="every" value="${esc(String(LY().every || 5))}"></div>
      <div><label for="lyG">Hediye hizmeti</label><select id="lyG" data-ly="gift"><option value="">Seçin</option>${D.services.map(v => `<option value="${v.id}" ${v.id === LY().gift ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
    </div>
    <label style="margin-top:12px">Sayılan hizmetler</label>
    <div class="chips">${D.services.map(v => `<label class="chk lyv"><input type="checkbox" data-sv="${v.id}:loyalty" ${v.loyalty ? 'checked' : ''}><span>${esc(v.name)}</span></label>`).join('')}</div>
  </div>
  ${fxBox()}
  <div class="box" data-grp="para"><h3>💼 Para ve havale hesapları</h3>
    <p class="note" style="margin:0 0 10px">Para kimde toplanıyor? Raporlardaki "Para kimde" kutusu buna göre hesaplanır.</p>
    ${[['cash', 'Nakit (kasa)'], ['card', 'Kart ödemeleri'], ['card_exp', 'Kartla ödenen gider/avans'], ['hav_exp', 'Havaleyle ödenen gider/avans']].map(([k, l]) => `<div class="hvs"><span>${l}</span><select data-ma="${k}" aria-label="${l} kimde"><option value="">Seçin</option>${k.endsWith('_exp') ? `<option value="ortak" ${MA()[k] === 'ortak' ? 'selected' : ''}>Ortak (yarı yarıya)</option>` : ''}${D.staff.filter(y => y.active).map(y => `<option value="${y.id}" ${MA()[k] === y.id ? 'selected' : ''}>${esc(ilk(y.name))}${k.endsWith('_exp') ? '' : "'da"}</option>`).join('')}</select></div>`).join('')}
    <p class="note" style="margin:10px 0 6px"><b>Havale</b>: her çalışanın havalesi kimin hesabına yatıyor?</p>
    ${D.staff.filter(x => x.active).map(x => `<div class="hvs"><span>${esc(ilk(x.name))}</span><select data-hv="${x.id}" aria-label="${esc(ilk(x.name))} havalesi kimin hesabına" ><option value="">Seçin</option>${D.staff.filter(y => y.active).map(y => `<option value="${y.id}" ${HV()[x.id] === y.id ? 'selected' : ''}>${esc(ilk(y.name))} hesabı</option>`).join('')}</select></div>`).join('')}
  </div>
  <details class="box" data-grp="hizmet" open><summary><h3 style="display:inline">🛍 Ürünler ve stok</h3> <span class="note">(isteğe bağlı)</span></summary><p class="note">Gerek yok: adisyondaki <b>🛍 Ürün satışı (₺)</b> kutusuna tutarı yazmak yeterli. Buraya yalnızca stoğunu takip etmek istediğin ürünleri ekle.</p>
    ${D.products.length ? `<div class="set pd"><span class="hd">Ürün</span><span class="hd">Satış ₺</span><span class="hd">Alış ₺</span><span class="hd">Stok</span><span></span></div>` : ''}
    ${D.products.map(s => `<div class="set pd"><input data-pd="${s.id}:name" value="${esc(s.name)}" aria-label="Ürün adı" maxlength="60"><input type="text" inputmode="numeric" data-pd="${s.id}:price" value="${s.price}" aria-label="Satış fiyatı"><input type="text" inputmode="numeric" data-pd="${s.id}:cost" value="${s.cost ?? ''}" placeholder="—" aria-label="Alış fiyatı"><input type="text" inputmode="numeric" data-pd="${s.id}:stock" value="${s.stock}" aria-label="Stok adedi" class="${s.stock < 3 ? 'low' : ''}"><button class="x" type="button" data-delpd="${s.id}" aria-label="${esc(s.name)} ürününü kaldır">✕</button></div>`).join('') || '<p class="empty">Henüz ürün yok.</p>'}
    <button class="btn sm" id="addPd">+ Ürün ekle</button>
    <p class="note">Ürün, adisyona eklenir ve satışı yapan çalışanın adına yazılır; ama berber cirosuna ve haftalık hakedişe girmez, salon toplamında ayrı görünür. Stok adisyon kapanınca otomatik düşer; mal gelince Stok sütununu güncelleyin. Alış fiyatı yalnızca kâr hesabı içindir, personel görmez.</p></details>
  `;
  ayGrp();
}

const say = (t, err) => { $('saveMsg').textContent = t; $('saveMsg').className = err ? 'err' : 'note'; };
async function saveField(el) {
  const d = el.dataset, v = el.type === 'checkbox' ? el.checked : el.value;
  try {
    if (d.k === 'ga_id') {
      const g = v.trim().toUpperCase();
      if (g && !/^G-[A-Z0-9]{4,15}$/.test(g)) { say('Ölçüm kimliği G- ile başlamalı (örn. G-AB12CD34EF).', true); return false; }
      el.value = g; D.settings.ga_id = g; await must(sb.from('settings').update({ ga_id: g }).eq('id', 1));
    } else if (d.k) { D.settings[d.k] = v; await must(sb.from('settings').update({ [d.k]: v }).eq('id', 1)); }
    else if (d.ma) {
      const H = { ...MA(), [d.ma]: v || undefined };
      await must(sb.from('settings').update({ money_acct: H }).eq('id', 1)); D.settings.money_acct = JSON.parse(JSON.stringify(H));
    }
    else if (d.hv) {
      const H = { ...HV(), [d.hv]: v || undefined };
      await must(sb.from('settings').update({ havale_acct: H }).eq('id', 1)); D.settings.havale_acct = JSON.parse(JSON.stringify(H));
    }
    else if (d.ly) {
      const L = { ...LY(), [d.ly]: d.ly === 'on' ? !!v : d.ly === 'every' ? Math.max(2, Math.min(20, num(v) || 5)) : (v || null) };
      if (L.from && L.to && L.from > L.to) { say('Bitiş tarihi başlangıçtan önce olamaz.', true); return false; }
      await must(sb.from('settings').update({ loyalty: L }).eq('id', 1)); D.settings.loyalty = L;
    }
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
      const val = f === 'loyalty' ? !!v : f === 'name' ? v : f === 'price_max' ? (num(v) > 0 ? num(v) : null) : num(v);
      await must(sb.from('services').update({ [f]: val }).eq('id', id));
      Object.assign(D.services.find(s => s.id === id), { [f]: val });
    } else if (d.pd) {
      const [id, f] = d.pd.split(':');
      const val = f === 'name' ? v.trim() : f === 'cost' ? (v.trim() === '' ? null : num(v)) : num(v);
      if (f === 'name' && !val) { say('Ürün adı boş olamaz.', true); return false; }
      await must(sb.from('products').update({ [f]: val }).eq('id', id));
      Object.assign(D.products.find(s => s.id === id), { [f]: val });
    } else return true;
    return true;
  } catch (e) { say('Kaydedilemedi: ' + errText(e), true); return false; }
}

// Ayarlar: değişiklikler "Kaydet"e basınca kaydedilir
const dirty = new Set();
function markDirty(el) {
  if (!el.matches('[data-k],[data-h],[data-st],[data-sv],[data-pd],[data-ly],[data-hv],[data-ma]')) return;
  dirty.add(el); el.classList.add('dirty'); showSaveBar();
}
function showSaveBar() {
  $('saveBar').hidden = !dirty.size;
  $('saveCnt').textContent = `${dirty.size} değişiklik kaydedilmedi`;
}
async function saveAll() {
  if (!dirty.size) return true;
  $('saveAll').disabled = true; say('Kaydediliyor…');
  let okAll = true;
  for (const el of [...dirty]) { if (await saveField(el)) { dirty.delete(el); el.classList.remove('dirty'); } else okAll = false; }
  $('saveAll').disabled = false; showSaveBar();
  if (okAll) say('✓ Kaydedildi.');
  return okAll;
}
function discardAll() { dirty.clear(); showSaveBar(); say(''); renderSettings(); }
addEventListener('beforeunload', e => { if (dirty.size) { e.preventDefault(); e.returnValue = ''; } });

function bind() {
  // Sabit gider sıklığı değişince o satırın gün alanı yeniden çizilir (kaydetmek için düğme gerekir)
  document.addEventListener('change', e => {
    if (!e.target.matches('#fxSet [data-f="freq"]')) return;
    const L = fxRead(), i = +e.target.closest('.fxr').dataset.fxi; D.settings.fixed_exp = L;
    e.target.closest('.fxr').outerHTML = fxRow(L[i], i); document.querySelector(`#fxSet .fxr[data-fxi="${i}"]`).open = true; $('fxMsg').textContent = 'Kaydetmek için "Sabit giderleri kaydet"e basın.';
  });
  $('refresh').onclick = refresh;
  $('bkBtn').onclick = doBackup;
  $('tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (!b) return;
    if (tab === 'ayar' && b.dataset.tab !== 'ayar' && dirty.size) { if (!window.confirm('Ayarlarda kaydedilmemiş değişiklikler var. Kaydetmeden çıkılsın mı?')) return; discardAll(); }
    tab = b.dataset.tab; render(); if (tab === 'ayar') renderSettings(); if (tab === 'randevu') cal.render(); if (tab === 'musteri') loadCustomers(); });
  $('period').addEventListener('click', async e => { const b = e.target.closest('[data-p]'); if (!b) return; period = b.dataset.p; if (period === 'ozel' && !RG.pr) RG.pr = [monday(new Date()), D.today]; await refresh(); });
  $('allOpen').addEventListener('change', async e => {
    const s = e.target.closest('[data-addpr]'); if (!s || !s.value) return;
    s.disabled = true;
    try { await must(sb.rpc('add_ticket_product', { p_ticket: s.dataset.addpr, p_product: s.value })); } catch (err) { flash = { title: 'Ürün eklenemedi', note: errText(err), err: true }; }
    s.blur(); await refresh();
  });
  $('allOpen').addEventListener('input', e => {
    const el = e.target; if (!el.dataset.tid) return;
    const t = D.open.find(x => x.id === el.dataset.tid), i = t.ticket_items.find(x => x.id === el.dataset.iid);
    i.price = num(el.value); $('tt-' + t.id).textContent = tl(sum(t));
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
    const lc = await loyClick(e, err => { flash = { title: 'Hediye işlenemedi', note: errText(err), err: true }; });
    if (lc) { document.activeElement?.blur?.(); await refresh(); return; }
    const aur = e.target.closest('[data-addur]');
    if (aur) {
      const inp = document.querySelector(`[data-urin="${aur.dataset.addur}"]`), v = num(inp.value);
      if (!v) { inp.focus(); return; }
      aur.disabled = true;
      try { await must(sb.rpc('add_ticket_amount', { p_ticket: aur.dataset.addur, p_amount: v })); } catch (err) { flash = { title: 'Ürün eklenemedi', note: errText(err), err: true }; }
      document.activeElement?.blur?.(); await refresh(); return;
    }
    const rmp = e.target.closest('[data-rmpr]');
    if (rmp) {
      e.preventDefault();
      try { await must(sb.rpc('remove_ticket_product', { p_item: rmp.dataset.rmpr })); } catch (err) { flash = { title: 'Ürün çıkarılamadı', note: errText(err), err: true }; }
      await refresh(); return;
    }
    const w1 = e.target.closest('[data-wa1],[data-waskip]');
    if (w1) {
      const id = w1.dataset.wa1 || w1.dataset.waskip;
      D.msgs = D.msgs.filter(m => m.a.id !== id); setTimeout(render, 400);
      markWa(id, w1.dataset.wkind); return;
    }
    const kn = e.target.closest('[data-kn]');
    if (kn) { kO = Math.min(0, kO + +kn.dataset.kn); await refresh(); return; }
    const kd = e.target.closest('[data-kday]');
    if (kd) { exDay = kd.dataset.kday < D.today ? kd.dataset.kday : null; $('exD').value = kd.dataset.kday; sub = 'bugun'; await refresh(); $('exList')?.scrollIntoView({ block: 'center' }); return; }
    const dkx = e.target.closest('[data-dkx]');
    if (dkx) { const x = document.querySelector(`[data-dkrow="${dkx.dataset.dkx}"]`); if (x) x.hidden = !x.hidden; return; }
    const sb1 = e.target.closest('[data-sb]');
    if (sb1) { sub = sb1.dataset.sb; render(); await refresh(); return; }
    const dkb = e.target.closest('[data-dk]');
    if (dkb) { dkR = dkb.dataset.dk; if (dkR === 'ozel' && !RG.dk) RG.dk = [monday(new Date()), D.today]; renderDokum(); await refresh(); return; }
    const rgb = e.target.closest('[data-rng]');
    if (rgb) {
      const k = rgb.dataset.rng, f = $(k + 'F').value, t = $(k + 'T').value, err = m => { $(k + 'E').textContent = m; };
      if (!f || !t) return err('İki tarihi de seçin.');
      if (f > t) return err('Başlangıç, bitişten sonra olamaz.');
      if (t > D.today) return err('Bitiş bugünden ileri olamaz.');
      if (k === 'dk' && (pd(t) - pd(f)) / 864e5 > 370) return err('Gün gün ciro en fazla 1 yıl gösterir.');
      err(''); RG[k] = [f, t]; await refresh(); return;
    }
    const pd1 = e.target.closest('[data-paid]');
    if (pd1) {
      const r = D.wpay.find(x => x.staff_id === pd1.dataset.paid), amt = num($('pa-' + r.staff_id).value);
      if (!amt) { flash = { title: 'Ödenen tutarı yazın.', err: true }; render(); return; }
      if (!window.confirm(`${ilk(r.name)}: ${kisaT(wk)} – ${kisaT(addD(wk, 6))} haftası için ${tl(amt)} ${pd1.dataset.pay} ödendi olarak kaydedilsin mi?\n\nGiderlere "Maaş ve prim" olarak bugünün tarihiyle yazılır.`)) return;
      pd1.disabled = true;
      try { await must(sb.rpc('pay_staff', { p_staff: r.staff_id, p_monday: wk, p_amount: amt, p_pay: pd1.dataset.pay })); flash = { title: `${ilk(r.name)}: ${tl(amt)} ödeme kaydedildi (${pd1.dataset.pay}).`, note: 'Giderlere yazıldı; çalışan kendi panelinde görür.' }; }
      catch (err) { flash = { title: 'Ödeme kaydedilemedi', note: errText(err), err: true }; }
      await refresh(); return;
    }
    const up = e.target.closest('[data-unpay]');
    if (up) {
      if (!window.confirm(`${up.dataset.nm} ödemesi geri alınsın mı? Gider kaydı da silinir.`)) return;
      try { await must(sb.rpc('unpay_staff', { p_id: up.dataset.unpay })); flash = { title: `${up.dataset.nm} ödemesi geri alındı.` }; }
      catch (err) { flash = { title: 'Geri alınamadı', note: errText(err), err: true }; }
      await refresh(); return;
    }
    const ps = e.target.closest('[data-pset]');
    if (ps) {
      const id = ps.dataset.pset, w = $('pw-' + id).value.trim(), p = $('pp-' + id).value.trim().replace(',', '.');
      const pct = p === '' ? null : Number(p);
      if (pct !== null && !(pct >= 0 && pct <= 100)) { flash = { title: 'Ciro payı 0 ile 100 arasında olmalı.', err: true }; render(); return; }
      try { await must(sb.from('staff_pay_settings').upsert({ staff_id: id, weekly_wage: w === '' ? null : num(w), share_pct: pct, partner: !!$('po-' + id)?.checked, updated_at: new Date().toISOString() })); flash = { title: 'Ücret ayarı kaydedildi.' }; }
      catch (err) { flash = { title: 'Ayar kaydedilemedi', note: errText(err), err: true }; }
      await refresh(); return;
    }
    const wkb = e.target.closest('[data-wk]');
    if (wkb) { wk = addD(wk, 7 * +wkb.dataset.wk); if (wk > monday(new Date())) wk = monday(new Date()); await refresh(); return; }
    if (e.target.closest('[data-fxadd]')) {
      const L = fxRead(); L.push({ id: 'f' + Date.now().toString(36), name: '', amount: 0, freq: 'ay', pay: 'Nakit', cat: (D.cats || []).includes('Kira') ? 'Kira' : (D.cats || [])[0], dom: 1 });
      D.settings.fixed_exp = L; $('fxSet').outerHTML = fxBox(); document.querySelector('#fxSet .fxr:last-of-type [data-f="name"]')?.focus(); return;
    }
    const fdel = e.target.closest('[data-fxdel]');
    if (fdel) { const L = fxRead(); L.splice(+fdel.dataset.fxdel, 1); D.settings.fixed_exp = L; $('fxSet').outerHTML = fxBox(); $('fxMsg').textContent = 'Silindi. Kalıcı olması için "Sabit giderleri kaydet"e basın.'; return; }
    if (e.target.closest('[data-fxsave]')) {
      const L = fxRead();
      if (L.some(f => !f.name || !(f.amount > 0))) { $('fxMsg').textContent = 'Her sabit giderin adı ve tutarı olmalı.'; $('fxMsg').className = 'err'; return; }
      try { await must(sb.from('settings').update({ fixed_exp: L }).eq('id', 1)); D.settings.fixed_exp = L; $('fxSet').outerHTML = fxBox(); $('fxMsg').className = 'note'; $('fxMsg').textContent = '✓ Sabit giderler kaydedildi.'; }
      catch (err) { $('fxMsg').className = 'err'; $('fxMsg').textContent = 'Kaydedilemedi: ' + errText(err); }
      return;
    }
    const am = e.target.closest('[data-aym]');
    if (am) { const [y, mo] = ayM.split('-').map(Number); ayM = ds(new Date(y, mo - 1 + +am.dataset.aym, 1)).slice(0, 7); if (ayM > D.today.slice(0, 7)) ayM = D.today.slice(0, 7); await refresh(); return; }
    const ag = e.target.closest('[data-ayg]');
    if (ag) { ayG = ag.dataset.ayg; localStorage.setItem('thl_ayg', ayG); ayGrp(); scrollTo({ top: 0 }); return; }
    const fw = e.target.closest('[data-fxwrite]');
    if (fw) {
      const day = fw.dataset.fxwrite, rows = FX().filter(f => document.querySelector(`[data-fxon="${f.id}"]`)?.checked)
        .map(f => ({ amount: num(document.querySelector(`[data-fxa="${f.id}"]`).value), category: f.cat || 'Diğer', note: f.name, pay: f.pay || 'Nakit', day, fixed_id: f.id })).filter(x => x.amount > 0);
      if (!rows.length) return;
      fw.disabled = true;
      try { await must(sb.from('expenses').insert(rows)); flash = { title: `${rows.length} sabit gider yazıldı.`, note: rows.map(x => `${x.note} ${tl(x.amount)}`).join(' · ') }; }
      catch (err) { flash = { title: 'Sabit gider yazılamadı', note: errText(err), err: true }; }
      await refresh(); return;
    }
    if (e.target.closest('[data-closeday]')) {
      const r = D.dayRep, gD = exDay || D.today, fxl = fxDue(gD).filter(x => !x.done);
      if (fxl.length && !window.confirm(`Bugün yazılmamış sabit gider var:\n${fxl.map(x => `• ${x.f.name} ${tl(x.f.amount)}`).join('\n')}\n\nYine de günü kapatmak istiyor musunuz? (Vazgeç deyip Giderler'den yazabilirsiniz.)`)) return;
      if (!window.confirm(`${gD === D.today ? 'Bugünü' : kisaT(gD) + ' gününü'} kapatıyorsunuz.\n\nCiro: ${tl(r.total)} (nakit ${tl(r.cash)}, kart ${tl(r.card)}${r.havale ? `, havale ${tl(r.havale)}` : ''})\nGider: ${tl(r.exp_total)}\nKasada olması gereken nakit: ${tl(dayCash(r))}${r.adv_total ? `\n(Bugünkü avans ${tl(r.adv_total)} haftalık hesaptan düşer.)` : ''}\n\nKapatınca bugüne adisyon ve gider eklenemez. Devam edilsin mi?`)) return;
      try { await must(sb.rpc('close_day', { p_day: gD })); flash = { title: 'Gün kapatıldı.', note: `Ciro ${tl(r.total)} · Gider ${tl(r.exp_total)} · Kasada olması gereken nakit ${tl(dayCash(r))}` }; }
      catch (err) { flash = { title: 'Gün kapatılamadı', note: errText(err), err: true }; }
      await refresh(); scrollTo({ top: 0, behavior: 'smooth' }); return;
    }
    if (e.target.closest('[data-reopen]')) {
      if (!window.confirm('Gün yeniden açılsın mı? Adisyon ve gider eklenebilir hale gelir; işiniz bitince tekrar kapatın.')) return;
      try { await must(sb.rpc('reopen_day', { p_day: exDay || D.today })); } catch (err) { flash = { title: 'Açılamadı', note: errText(err), err: true }; }
      await refresh(); return;
    }
    const dex = e.target.closest('[data-delex]');
    if (dex) {
      const x = D.expenses.find(v => v.id === dex.dataset.delex);
      if (!window.confirm(`${x.category} ${tl(x.amount)} gideri silinsin mi?`)) return;
      try { await must(sb.from('expenses').delete().eq('id', x.id)); } catch (err) { flash = { title: 'Gider silinemedi', note: errText(err), err: true }; }
      await refresh(); return;
    }
    const exd = e.target.closest('[data-exd]');
    if (exd) { exDay = addD(exDay || D.today, +exd.dataset.exd); if (exDay >= D.today) exDay = null; edEx = null; clDay = exDay; $('exD').value = exDay || D.today; edTk = null; $('tkEd').innerHTML = ''; await refresh(); return; }
    const ede = e.target.closest('[data-edex]');
    if (ede) { edEx = ede.dataset.edex; renderExList(); $('xeA')?.focus(); return; }
    if (e.target.closest('[data-exx]')) { edEx = null; renderExList(); return; }
    const exs = e.target.closest('[data-exsave]');
    if (exs) {
      const amount = num($('xeA').value), category = $('xeC').value.trim(), day = $('xeD').value, err = m => { $('xeErr').textContent = m; };
      if (!amount) return err('Tutarı girin.');
      if (!category) return err('Kategori yazın.');
      if (!day || day > D.today) return err('Geçerli bir tarih seçin.');
      exs.disabled = true;
      try {
        const [pay, payer = null] = $('xeP').value.split(':');
        await must(sb.from('expenses').update({ amount, category, note: $('xeN').value.trim(), pay, payer, day }).eq('id', exs.dataset.exsave));
        flash = { title: `${category} ${tl(amount)} gideri düzeltildi.` }; edEx = null; await refresh();
      } catch (er) { err('Kaydedilemedi: ' + errText(er)); exs.disabled = false; }
      return;
    }
    const avm = e.target.closest('[data-avm]');
    if (avm) { avWk = addD(avWk, 7 * +avm.dataset.avm); if (avWk > monday(new Date())) avWk = monday(new Date()); await refresh(); return; }
    const dav = e.target.closest('[data-delav]');
    if (dav) {
      const x = D.adv.find(v => v.id === dav.dataset.delav);
      if (!window.confirm(`${stName(x.staff_id)} · ${tl(x.amount)} avans kaydı silinsin mi?`)) return;
      try { await must(sb.from('advances').delete().eq('id', x.id)); $('avErr').textContent = ''; } catch (err) { $('avErr').textContent = 'Silinemedi: ' + errText(err); }
      await refresh(); return;
    }
    const cs = e.target.closest('[data-csort]');
    if (cs) { cSort = cs.dataset.csort; localStorage.setItem('thl_csort', cSort); return loadCustomers(); }
    const lp = e.target.closest('[data-lp]');
    if (lp) { lpDays = +lp.dataset.lp; return loadLapsed(); }
    const et = e.target.closest('[data-edtk]');
    if (et) { const t = D.closed.find(x => x.id === et.dataset.edtk); if (t) openEdit(t); return; }
    if (e.target.closest('[data-edx]')) { $(edHost).innerHTML = ''; edTk = null; return; }
    const ep = e.target.closest('[data-edpay]');
    if (ep && edTk) {
      const prices = [...document.querySelectorAll('[data-edi]')].map(x => ({ id: x.dataset.edi, price: num(x.value) }));
      if (edHost !== 'dfxEd' && !window.confirm(`${edTk.customer_name} adisyonu düzeltilsin mi? Yeni toplam ${tl(prices.reduce((a, x) => a + x.price, 0))}, ödeme ${ep.dataset.edpay}.`)) return;
      ep.disabled = true;
      try {
        await must(sb.rpc('edit_ticket', { p_id: edTk.id, p_pay: ep.dataset.edpay, p_staff: $('edB').value, p_prices: prices }));
        if (edHost === 'dfxEd') { dOk = `${edTk.customer_name} borcu ${tl(prices.reduce((a, x) => a + x.price, 0))} olarak kaydedildi.`; dfxKey = null; dfx = null; }
        flash = { title: edHost === 'dfxEd' ? `${edTk.customer_name} borcu ${tl(prices.reduce((a, x) => a + x.price, 0))} olarak kaydedildi.` : `${edTk.customer_name} adisyonu düzeltildi.` }; $(edHost).innerHTML = ''; edTk = null; await refresh(); await reloadDebt();
      } catch (err) { $('edErr').textContent = errText(err); ep.disabled = false; }
      return;
    }
    if (e.target.closest('[data-eddel]') && edTk) {
      if (!window.confirm(`${edTk.customer_name} adisyonu (${tl(sum(edTk))}) tamamen silinsin mi? Ciro raporundan da çıkar. Geri alınamaz.`)) return;
      try { await must(sb.rpc('delete_ticket', { p_id: edTk.id })); flash = { title: `${edTk.customer_name} adisyonu silindi.` }; $(edHost).innerHTML = ''; edTk = null; await refresh(); if (dfxKey) await reloadDebt(); }
      catch (err) { $('edErr').textContent = errText(err); }
      return;
    }
    const dfb = e.target.closest('[data-dfix]');
    if (dfb) {
      if (dfxKey === dfb.dataset.dfix) { dfxKey = null; dfx = null; renderDebts(); return; }
      dfxKey = dfb.dataset.dfix; dfx = null; dOk = ''; renderDebts();
      try { dfx = await must(sb.rpc('debt_detail', { p_key: dfxKey })); } catch (err) { $('debtMsg').textContent = errText(err); dfx = { tickets: [], payments: [] }; }
      renderDebts(); if (dfx.tickets.length === 1) openEdit(dfx.tickets[0], 'dfxEd'); return;
    }
    const dtkB = e.target.closest('[data-dtk]');
    if (dtkB && dfx) { const t = dfx.tickets.find(x => x.id === dtkB.dataset.dtk); if (t) openEdit(t, 'dfxEd'); return; }
    const dun = e.target.closest('[data-dund]');
    if (dun && dfx) {
      const p = dfx.payments.find(x => x.id === dun.dataset.dund);
      if (!window.confirm(`${fmtT(p.paid_at)} tarihli ${tl(p.amount)} (${p.pay}) tahsilat geri alınsın mı?\n\nBorç bu kadar artar; o günün cirosundan ve kasasından da çıkar.`)) return;
      dun.disabled = true;
      try { await must(sb.rpc('undo_debt_payment', { p_id: p.id })); flash = { title: `${tl(p.amount)} tahsilat geri alındı.` }; await refresh(); await reloadDebt(); }
      catch (err) { $('dfxErr').textContent = errText(err); dun.disabled = false; }
      return;
    }
    const dp = e.target.closest('[data-dpay]');
    if (dp) {
      const d = debts.find(x => x.key === dp.dataset.dpay); if (!d) return;
      const amt = num(document.querySelector(`[data-damt="${CSS.escape(d.key)}"]`).value);
      if (!amt) { $('debtMsg').textContent = 'Tahsil edilen tutarı girin.'; return; }
      if (!window.confirm(`${d.name}: ${tl(amt)} ${dp.dataset.pay} olarak tahsil edildi mi?`)) return;
      dp.disabled = true;
      try {
        const left = await must(sb.rpc('pay_debt', { p_key: d.key, p_amount: amt, p_pay: dp.dataset.pay }));
        $('debtMsg').textContent = '';
        flash = { title: `${d.name}: ${tl(amt)} tahsil edildi (${dp.dataset.pay}).`, note: left ? `Kalan borç ${tl(left)}.` : 'Borcu kapandı.' };
        await refresh(); await loadCustomers(); scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) { $('debtMsg').textContent = errText(err); dp.disabled = false; }
      return;
    }
    const mc = e.target.closest('[data-cust]');
    if (mc) return showCustomer(mc.dataset.cust);
    if (e.target.closest('#mForget')) return forgetCustomer();
    if (e.target.closest('#mEdSave')) return editCustomer();
    if (e.target.closest('#mNoteSave')) {
      const c = custs.find(x => x.key === custKey); const b = $('mNoteSave');
      try { await must(sb.rpc('save_note', { p_phone: c.phone, p_note: $('mNote').value })); b.textContent = '✓ Kaydedildi'; setTimeout(() => { b.textContent = 'Kaydet'; }, 1800); }
      catch (err) { b.textContent = 'Kaydedilemedi'; }
      return;
    }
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
        flash = await closedFlashL(t, cl.dataset.pay);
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
  $('tUr').addEventListener('input', renderTkPrices);
  $('tPickP').addEventListener('click', e => {
    const b = e.target.closest('[data-tpp]'); if (!b) return;
    const v = D.products.find(x => x.id === b.dataset.tpp);
    picked = picked.some(x => x.pid === v.id) ? picked.filter(x => x.pid !== v.id) : [...picked, { pid: v.id, p: v.price, q: 1 }];
    renderTk();
  });
  $('tPr').addEventListener('input', e => {
    const d = e.target.dataset;
    const x = d.tp || d.tsq ? picked.find(v => !v.pid && v.id === (d.tp || d.tsq)) : picked.find(v => v.pid && v.pid === (d.tq || d.tpu));
    if (!x) return;
    if (d.tsq) x.q = Math.max(1, Math.min(6, num(e.target.value) || 1));
    else if (d.tq) x.q = Math.max(1, Math.min(20, num(e.target.value) || 1)); else x.p = num(e.target.value);
    renderTkPrices();
  });
  tLoy = loyWatch($('tP'), $('tLoy'), () => picked.some(x => !x.pid && D.services.find(s => s.id === x.id)?.loyalty));
  suggest({ name: $('tN'), phone: $('tP'), consent: $('tC'), onPick: c => { tLoy.load(); if (c.last_staff_id && D.staff.some(x => x.id === c.last_staff_id && x.active) && !$('tB').value) $('tB').value = c.last_staff_id; } });
  let busyTk = false;
  const openTk = async pay => {
    if (busyTk) return;
    const n = $('tN').value.trim(), p = $('tP').value.trim(), msg = t => { $('tMsg').textContent = t; };
    if (!$('tB').value) return msg('Berber seçin (ciro o berbere yazılır).');
    const ur = num($('tUr').value), hasSvc = picked.some(x => !x.pid);
    if (!picked.length && !ur) return msg('En az bir hizmet seçin ya da ürün tutarı yazın.');
    if (!n && hasSvc) return msg('Müşteri adı gerekli (sadece ürün satışında boş kalabilir).');
    if (p && p.replace(/\D/g, '').length < 10) return msg('Telefon numarası eksik görünüyor.');
    if ($('tC').checked && !p) return msg('Mesaj izni için telefon gerekli.');
    if (pay === 'Borç' && !p) return msg('Borç yazmak için müşterinin telefonu gerekli.');
    for (const x of picked.filter(y => !y.pid)) {
      const v = D.services.find(y => y.id === x.id);
      if (v.price_max && (x.p < v.price || x.p > v.price_max)) return msg(`${v.name} fiyatı ${pr(v)} aralığında olmalı.`);
    }
    busyTk = true; msg('Kaydediliyor…');
    try {
      const id = await must(sb.rpc('open_ticket', { p_name: n, p_phone: p, p_consent: $('tC').checked, p_items: [...picked.flatMap(x => x.pid ? Array.from({ length: x.q || 1 }, () => ({ product_id: x.pid, price: x.p })) : Array.from({ length: x.q || 1 }, () => ({ service_id: x.id, price: x.p }))), ...(ur ? [{ urun: ur }] : [])], p_appointment: null, p_staff: $('tB').value }));
      const t = { customer_name: n || 'Ürün satışı', phone: p, consent: $('tC').checked, ticket_items: [...picked.flatMap(x => Array.from({ length: x.q || 1 }, () => ({ price: x.p }))), ...(ur ? [{ price: ur }] : [])] };
      let gErr = '';
      if (tLoy.gift()) { try { await must(sb.rpc('add_gift', { p_ticket: id })); t.gift = true; } catch (err) { gErr = 'Hediye eklenemedi: ' + errText(err); } }
      if (pay) {
        const items = await must(sb.from('ticket_items').select('id,price').eq('ticket_id', id));
        await must(sb.rpc('close_ticket', { p_id: id, p_pay: pay, p_prices: items.map(i => ({ id: i.id, price: i.price })) }));
        flash = await closedFlashL(t, pay);
      } else flash = { title: `${t.customer_name} adisyonu açıldı.`, note: 'Aşağıdaki "Açık adisyonlar" listesinden Nakit, Kart veya Havale ile kapatabilirsiniz.' };
      if (gErr) flash.note = (flash.note ? flash.note + ' ' : '') + gErr;
      picked = []; $('tUr').value = ''; $('tN').value = ''; $('tP').value = ''; $('tC').checked = false; $('tkBox').hidden = true; tLoy.reset();
      msg('Müşteri hemen ödüyorsa "Aç ve kapat" düğmelerini kullanın; ciroya o anda işlenir.');
      document.activeElement?.blur?.();
      await refresh(); scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) { msg('Kaydedilemedi: ' + errText(err)); }
    busyTk = false;
  };
  $('aTk').addEventListener('submit', e => { e.preventDefault(); openTk(null); });
  $('clDay').addEventListener('change', () => { clDay = $('clDay').value || null; $('tkEd').innerHTML = ''; edTk = null; refresh(); });
  $('exLD').addEventListener('change', () => { const v = $('exLD').value; exDay = v && v < D.today ? v : null; edEx = null; clDay = exDay; $('exD').value = exDay || D.today; refresh(); });
  $('catAdd').addEventListener('click', async () => {
    const n = $('catNew').value.trim(), msg = t => { $('catMsg').textContent = t; };
    if (!n) return msg('Kategori adını yazın.');
    if (n.length > 40) return msg('En fazla 40 harf.');
    if ((D.cats || []).some(c => c.toLocaleLowerCase('tr-TR') === n.toLocaleLowerCase('tr-TR'))) return msg('Bu kategori zaten var.');
    try { await must(sb.from('expense_categories').insert({ name: n, sort: (D.cats || []).length + 1 })); $('catNew').value = ''; msg(`"${n}" eklendi.`); document.activeElement?.blur?.(); await refresh(); }
    catch (err) { msg('Eklenemedi: ' + errText(err)); }
  });
  $('catList').addEventListener('click', async e => {
    const b = e.target.closest('[data-catdel]'); if (!b) return;
    const n = b.dataset.catdel;
    if (!window.confirm(`"${n}" kategorisi listeden silinsin mi?\n\nBu kategoriyle girilmiş eski giderler silinmez, raporlarda aynen kalır.`)) return;
    try { await must(sb.from('expense_categories').delete().eq('name', n)); $('catMsg').textContent = `"${n}" silindi.`; await refresh(); }
    catch (err) { $('catMsg').textContent = 'Silinemedi: ' + errText(err); }
  });
  document.addEventListener('change', e => { if (e.target.matches('[data-payer]')) payerOpts(); });
  $('kartBox').addEventListener('change', async e => {
    if (!e.target.matches('#kCut')) return;
    const ma = { ...MA(), cut: +e.target.value || 0 };
    try { await must(sb.from('settings').update({ money_acct: ma }).eq('id', 1)); D.settings.money_acct = ma; kO = 0; await refresh(); }
    catch (err) { flash = { title: 'Kesim günü kaydedilemedi', note: errText(err), err: true }; render(); }
  });
  $('exC').addEventListener('change', () => { const y = $('exC').value === '__yaz'; $('exCx').hidden = !y; if (y) $('exCx').focus(); });
  $('exF').addEventListener('submit', async e => {
    e.preventDefault();
    const pay = e.submitter?.dataset.exp || 'Nakit', amount = num($('exA').value), msg = t => { $('exMsg').textContent = t; };
    if (!amount) return msg('Tutarı girin.');
    try {
      const cat = $('exC').value === '__yaz' ? $('exCx').value.trim() : $('exC').value;
      if (!cat) { msg('Gider adını yazın (örn. Yemek).'); $('exCx').focus(); return; }
      const payer = pay === 'Cepten' ? $('exW').value || null : null;
      if (pay === 'Cepten' && !payer) return msg('Ödeyeni seçin.');
      await must(sb.from('expenses').insert({ amount, category: cat, note: $('exN').value.trim(), pay, payer, day: $('exD').value || D.today }));
      $('exA').value = ''; $('exN').value = ''; msg(`${cat} ${tl(amount)} (${payLbl({ pay, payer })}) eklendi.`); $('exW').value = ''; payerOpts();
      { const gd = $('exD').value || D.today; exDay = gd < D.today ? gd : null; }
      if ($('exC').value === '__yaz') {
        if (!(D.cats || []).includes(cat)) { try { await must(sb.from('expense_categories').upsert({ name: cat, sort: 50 }, { onConflict: 'name', ignoreDuplicates: true })); D.cats = [...(D.cats || []), cat]; } catch { /* yoksay */ } }
        renderCats(); $('exC').value = cat; $('exCx').value = ''; $('exCx').hidden = true;
      }
      document.activeElement?.blur?.(); await refresh();
    } catch (err) { msg('Eklenemedi: ' + errText(err)); }
  });
  $('avF').addEventListener('submit', async e => {
    e.preventDefault();
    const pay = e.submitter?.dataset.av || 'Nakit', amount = num($('avA').value), sid = $('avS').value, msg = t => { $('avMsg').textContent = t; };
    if (!sid) return msg('Çalışanı seçin.');
    if (!amount) return msg('Tutarı girin.');
    const day = $('avD').value || D.today;
    const payer = pay === 'Cepten' ? $('avW').value || null : null;
    if (pay === 'Cepten' && !payer) return msg('Ödeyeni seçin.');
    if (!window.confirm(`${stName(sid)} çalışanına ${tl(amount)} avans (${payLbl({ pay, payer })}) yazılsın mı?`)) return;
    try {
      await must(sb.from('advances').insert({ staff_id: sid, amount, pay, payer, note: $('avN').value.trim(), day }));
      $('avA').value = ''; $('avN').value = ''; msg(`${stName(sid)}: ${tl(amount)} avans (${payLbl({ pay, payer })}) eklendi.`); $('avW').value = ''; payerOpts();
      avWk = monday(pd(day)); document.activeElement?.blur?.(); await refresh();
    } catch (err) { msg('Eklenemedi: ' + errText(err)); }
  });
  $('aTk').addEventListener('click', e => { const b = e.target.closest('[data-oc]'); if (b) openTk(b.dataset.oc); });
  $('ayar').addEventListener('input', e => markDirty(e.target));
  $('ayar').addEventListener('change', e => markDirty(e.target));
  $('saveAll').onclick = saveAll;
  const showTk = () => {
    if (tab !== 'randevu') { tab = 'randevu'; render(); cal.render(); }
    $('tkBox').hidden = false; $('tkBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('fabTk').onclick = showTk;
  $('tkClose').onclick = () => { $('tkBox').hidden = true; };
  $('fab').onclick = () => {
    if (tab !== 'randevu') { tab = 'randevu'; render(); cal.render(); }
    cal.add(); setTimeout(() => $('cForm').scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  $('undoAll').onclick = discardAll;
  $('ayar').addEventListener('click', async e => {
    const dst = e.target.closest('[data-delst]'), dsv = e.target.closest('[data-delsv]'), cdel = e.target.closest('[data-cdel]'), mv = e.target.closest('[data-svmv]'), dpd = e.target.closest('[data-delpd]');
    if (!(dst || dsv || cdel || mv || dpd || ['addSt', 'addSv', 'cdAdd', 'addPd'].includes(e.target.id))) return;
    if (dpd && !window.confirm('Bu ürün listeden kaldırılsın mı? Geçmiş satışları raporlarda kalır.')) return;
    if (dirty.size && !(await saveAll())) return;
    try {
      if (mv) {
        const L = [...D.services], i = L.findIndex(s => s.id === mv.dataset.svmv), j = i + +mv.dataset.d;
        if (i < 0 || j < 0 || j >= L.length) return;
        [L[i], L[j]] = [L[j], L[i]];
        await Promise.all(L.map((s, k) => s.sort === k + 1 ? null : must(sb.from('services').update({ sort: k + 1 }).eq('id', s.id))));
        say('✓ Sıra kaydedildi.'); await refresh(); renderSettings();
        document.querySelector(`[data-svmv="${CSS.escape(mv.dataset.svmv)}"][data-d="${mv.dataset.d}"]`)?.focus();
        return;
      }
      if (e.target.id === 'cdAdd' || cdel) {
        const v = $('cdDate').value, v2 = $('cdEnd').value || v, cur = (D.settings.closed_days || []).filter(x => x >= D.today);
        if (e.target.id === 'cdAdd' && !v) { say('Önce başlangıç tarihini seçin.', true); return; }
        if (!cdel && v2 < v) { say('Bitiş, başlangıçtan önce olamaz.', true); return; }
        const span = []; if (!cdel) for (let d = v; d <= v2 && span.length < 120; d = addD(d, 1)) span.push(d);
        const [ca, cb] = cdel ? cdel.dataset.cdel.split('|') : [];
        const next = cdel ? cur.filter(x => x < ca || x > cb) : [...new Set([...cur, ...span])].sort();
        const hit = cdel ? [] : D.approved.filter(a => span.includes(a.day));
        if (hit.length) say(`Dikkat: bu günlerde ${hit.length} onaylı randevu var (${[...new Set(hit.map(a => fmtD(a.day)))].join(', ')}). Randevular sekmesinden kontrol edin.`, true);
        await must(sb.from('settings').update({ closed_days: next }).eq('id', 1));
        D.settings.closed_days = next; renderSettings(); return;
      }
      if (e.target.id === 'addSt') await must(sb.from('staff').insert({ name: 'Yeni çalışan', sort: D.staff.length + 1 }));
      else if (e.target.id === 'addSv') await must(sb.from('services').insert({ name: 'Yeni hizmet', price: 0, duration: 30, sort: D.services.length + 1 }));
      else if (dst) await must(sb.from('staff').update({ active: false }).eq('id', dst.dataset.delst));
      else if (dsv) await must(sb.from('services').update({ active: false }).eq('id', dsv.dataset.delsv));
      else if (e.target.id === 'addPd') await must(sb.from('products').insert({ name: 'Yeni ürün', price: 0, stock: 0, sort: D.products.length + 1 }));
      else if (dpd) await must(sb.from('products').update({ active: false }).eq('id', dpd.dataset.delpd));
      else return;
      say('✓ Kaydedildi.');
    } catch (err) { say('Kaydedilemedi: ' + errText(err), true); }
    document.activeElement?.blur?.();
    await refresh(); renderSettings();
  });
}

async function markWa(id, kind) {
  try { await must(sb.rpc('mark_wa', { p_id: id, p_kind: kind })); D.msgs = D.msgs.filter(m => m.a.id !== id); render(); }
  catch (err) { flash = { title: 'Mesaj durumu kaydedilemedi', note: errText(err), err: true }; render(); }
}

// Yenileme: panel ve takvim verisi aynı anda (tek turda) gelir. Yenileme sürerken yeni istek gelirse
// (ör. bir işlemden sonra) sonuncusu bittiğinde bir kez daha yenilenir; üst üste yükleme olmaz.
let rP = null, rAgain = false;
async function refreshOnce() {
  await wake();
  const sh = shared();
  try {
    const [, calOk] = await Promise.all([load(sh), cal ? cal.fetch(sh) : false]);
    render(); if (calOk) cal.render();
  } catch (e) { flash = { title: 'Veriler yüklenemedi', note: errText(e), err: true }; render(); }
}
function refresh() {
  if (rP) { rAgain = true; return rP; }
  const b = $('refresh'); if (b) { b.disabled = true; b.textContent = 'Yenileniyor…'; }
  rP = (async () => { do { rAgain = false; await refreshOnce(); } while (rAgain); })()
    .finally(() => { rP = null; const x = $('refresh'); if (x) { x.disabled = false; x.textContent = 'Yenile'; } });
  return rP;
}

(async () => {
  if (!configured) return notConfigured(root);
  window.__thlStep = 'oturum';
  const session = await requireLogin(root, 'Yönetim girişi');
  window.__thlStep = 'yetki';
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
    closed: async (t, pay) => { flash = await closedFlashL(t, pay); render(); scrollTo({ top: 0, behavior: 'smooth' }); },
    changed: async () => { await load(); render(); },
  });
  if (location.hash === '#hafta') { tab = 'ciro'; sub = 'hafta'; }
  await refresh();
  if (location.hash === '#hafta') $('hafta').scrollIntoView({ block: 'start' });
  setInterval(() => { if (!document.hidden && !root.contains(document.activeElement)) refresh(); }, 30000);
  // Uygulamaya geri dönülünce hemen güncelle (telefonda arka plandan dönüş)
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !root.contains(document.activeElement)) refresh(); });
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
