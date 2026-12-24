import { sb, configured, $, tl, num, esc, hm, fmtD, fmtT, pr, ds, sum, since, errText, must, notConfigured, requireLogin, logout, passwordButton, panelSwitch, wrongAccount, wake, suggest, pushBar, phoneKey, debtTag } from './lib.js';
import { calendar } from './calendar.js';
import { loyWatch, loyOpen, loyTag, loyClick } from './loyalty.js';
import './panel.css';

const root = $('root');
let debtSet = new Set(), cp = 'gun';
const bt = ph => debtSet.has(phoneKey(ph)) ? debtTag(null, tl) : '';
let advs = [], cols = [], pays = [];
let products = [];
let lo = new Map(), cLoy = null;
let me = null, services = [], tickets = [], appts = [], picked = [], fromAppt = null, settings = null, staffAll = [], cal = null;

async function load(sh = {}) {
  const monthStart = since('ay').toISOString();
  const n = new Date(), pm = ds(new Date(n.getFullYear(), n.getMonth() - 1, 1));
  const [sv, tk, ap, se, sa, av, dk, co, sp, pd, lm] = await Promise.all([
    must(sb.from('services').select('id,name,price,price_max,duration,loyalty').eq('active', true).order('sort')),
    must(sb.from('tickets').select('id,appointment_id,customer_name,status,pay,opened_at,closed_at,phone,ticket_items(id,service_name,price,product_id,gift)')
      .eq('staff_id', me.id).or(`status.eq.open,closed_at.gte."${monthStart}"`).order('opened_at', { ascending: false })),
    must(sb.from('appointments').select('id,customer_name,phone,service_id,extra_services,service_name,day,at,duration,consent')
      .eq('staff_id', me.id).eq('status', 'approved').gte('day', ds(new Date())).order('day').order('at').limit(20)),
    must(sb.from('settings').select('hours,addr').eq('id', 1).single()),
    must(sb.from('staff').select('id,name,active').order('sort')),
    // Kendi avanslarım: bu hafta ve geçen hafta (RLS: çalışan yalnızca kendi kayıtlarını görür)
    must(sb.from('advances').select('id,day,amount,pay,note').eq('staff_id', me.id).gte('day', pm).order('day', { ascending: false })).catch(() => []),
    (sh.debt || must(sb.rpc('debt_keys'))).catch(() => []),
    // Borcu tahsil edilen adisyonlarım: tahsil edildiği gün ciroma girer
    must(sb.rpc('my_collections', { p_from: monthStart })).catch(() => []),
    // Yönetimin yaptığı haftalık ödemeler (son 12 kayıt; RLS: yalnızca kendi kayıtlarım)
    must(sb.from('staff_payments').select('id,week,amount,pay,note,created_at').eq('staff_id', me.id).order('week', { ascending: false }).limit(12)).catch(() => []),
    // Satılan ürünler (alış fiyatı personele kapalı; yalnızca bu sütunlar)
    must(sb.from('products').select('id,name,price,stock').eq('active', true).order('sort').order('name')).catch(() => []),
    loyOpen(),
  ]);
  products = pd; lo = lm;
  pays = sp; advs = av; cols = co; debtSet = new Set(dk.map(r => r.key));
  const used = new Set(tk.map(t => t.appointment_id).filter(Boolean));
  services = sv; tickets = tk; appts = ap.filter(a => !used.has(a.id)); settings = se; staffAll = sa;
}

function renderPicked() {
  const svc = id => services.find(s => s.id === id) || {};
  if (!$('pickPr').contains(document.activeElement)) {
    $('pickPr').innerHTML = picked.filter(x => !x.pid).map(x => {
      const s = svc(x.id);
      return `<div class="set pq"><span>${esc(s.name)}${s.price_max ? `<small class="note"> (${pr(s)})</small>` : ''}</span><input type="number" min="1" max="6" value="${x.q || 1}" data-psq="${s.id}" aria-label="${esc(s.name)} adet">${s.price_max ? `<input id="pp-${s.id}" type="text" inputmode="numeric" value="${x.p}" data-pp="${s.id}" aria-label="${esc(s.name)} fiyatı">` : `<span class="note">${tl(x.p)}</span>`}<span class="note">adet</span></div>`;
    }).join('') + picked.filter(x => x.pid).map(x => {
      const v = products.find(y => y.id === x.pid);
      return `<div class="set pq" style="grid-template-columns:minmax(0,1fr) 4.5em auto"><span>🛍 ${esc(v.name)}</span><input type="number" min="1" max="20" value="${x.q}" data-pq="${v.id}" aria-label="${esc(v.name)} adet"><span class="note">× ${tl(v.price)}</span></div>`;
    }).join('');
  }
  $('pickTot').textContent = tl(picked.reduce((a, x) => a + x.p * (x.q || 1), 0) + num($('cUr').value));
  cLoy?.redraw();
}

function render() {
  $('me').textContent = me.name;
  $('pick').innerHTML = services.map(s => `<button type="button" class="chip sv2" data-s="${s.id}" aria-pressed="${picked.some(x => x.id === s.id)}"><span>${esc(s.name)}</span><small>${pr(s)}</small></button>`).join('');
  $('pickPW').hidden = !products.length;
  $('pickP').innerHTML = products.map(v => `<button type="button" class="chip sv2" data-pr="${v.id}" aria-pressed="${picked.some(x => x.pid === v.id)}"><span>🛍 ${esc(v.name)}</span><small>${tl(v.price)}${v.stock < 1 ? ' · stokta yok' : ''}</small></button>`).join('');
  renderPicked();
  const urunOf = t => t.ticket_items.filter(i => i.product_id).reduce((a, i) => a + i.price, 0);
  const k = p => tickets.filter(t => t.status === 'closed' && new Date(t.closed_at) >= since(p));
  $('myKpi').innerHTML = [['Bugün', 'gun'], ['Bu hafta', 'hafta'], ['Bu ay', 'ay']].map(([l, p]) => {
    const a = k(p);
    const cp1 = cols.filter(x => new Date(x.paid_at) >= since(p));
    const pa = a.filter(t => t.pay !== 'Borç'), u = pa.reduce((x, t) => x + urunOf(t), 0) + cp1.reduce((x, y) => x + (y.urun || 0), 0);
    const paid = pa.reduce((x, t) => x + sum(t), 0), c = cp1.reduce((x, y) => x + y.amount, 0);
    const dbt = a.filter(t => t.pay === 'Borç').reduce((x, t) => x + sum(t), 0);
    const by = w => pa.filter(t => t.pay === w).reduce((x, t) => x + sum(t), 0) + cp1.filter(y => y.pay === w).reduce((x, y) => x + y.amount, 0);
    const ka = by('Kart'), hv = by('Havale'), na = paid + c - ka - hv;
    return `<div class="kpi"><span>${l} · hizmet cirom</span><b>${tl(paid + c - u)}</b><span>🛍 Ürün satışım: <span style="font-weight:600;color:var(--ink)">${tl(u)}</span></span><span class="pyl"><i>Nakit</i><b>${tl(na)}</b><i>Kart</i><b>${tl(ka)}</b><i>Havale</i><b>${tl(hv)}</b></span><span>${a.length} adisyon${c ? ` · tahsil edilen borç ${tl(c)}` : ''}${dbt ? ` · borç bekleyen ${tl(dbt)}` : ''}</span></div>`;
  }).join('');
  $('myAppts').innerHTML = appts.length ? appts.map(a => `<div class="tk"><header><b>${esc(hm(a.at))} · ${esc(a.customer_name)}${bt(a.phone)}</b><span class="tag">${esc(fmtD(a.day))}</span></header><p class="note" style="margin:6px 0 8px">${esc(a.service_name)} · ${a.duration} dk</p><button class="btn sm" data-fill="${a.id}">Bu randevudan adisyon aç</button></div>`).join('') : '<p class="empty">Onaylı randevun yok.</p>';
  const CP = [['gun', 'Bugün'], ['hafta', 'Bu hafta'], ['ay', 'Bu ay']];
  $('myCp').innerHTML = CP.map(([k, l]) => `<button class="chip" data-cp="${k}" aria-pressed="${cp === k}">${l}</button>`).join('');
  const cl = k(cp).sort((a, b) => new Date(b.closed_at) - new Date(a.closed_at));
  $('myClosed').innerHTML = cl.length ? '<div class="scroll"><table><tr><th>Zaman</th><th>Müşteri</th><th>Hizmet</th><th class="n">Tutar</th></tr>' +
    cl.map(t => `<tr><td style="white-space:nowrap">${esc(fmtT(t.closed_at))}</td><td>${esc(t.customer_name)}</td><td>${esc(t.ticket_items.map(i => (i.product_id ? '🛍 ' : '') + i.service_name).join(', '))}</td><td class="n">${tl(sum(t))}<br><span class="note">${t.pay === 'Borç' ? 'Borç (ciroya tahsil edilince girer)' : esc(t.pay || '')}</span></td></tr>`).join('') +
    `<tr><td colspan="3"><b>Toplam (${cl.length} adisyon)</b></td><td class="n"><b>${tl(cl.filter(t => t.pay !== 'Borç').reduce((a, t) => a + sum(t), 0))}</b>${cl.some(t => t.pay === 'Borç') ? `<br><small class="note">+ borç ${tl(cl.filter(t => t.pay === 'Borç').reduce((a, t) => a + sum(t), 0))}</small>` : ''}</td></tr></table></div>`
    : `<p class="empty">${CP.find(x => x[0] === cp)[1]} kapanan adisyonun yok.</p>`;
  const mon = (() => { const x = new Date(); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return ds(x); })();
  const pmon = (() => { const x = new Date(mon + 'T12:00'); x.setDate(x.getDate() - 7); return ds(x); })();
  const cur = advs.filter(a => a.day >= mon), prev = advs.filter(a => a.day >= pmon && a.day < mon), tot = a => a.reduce((x, y) => x + y.amount, 0);
  $('myAdv').innerHTML = `<div class="kpis" style="margin:6px 0 10px"><div class="kpi hi"><span>Bu hafta avansım</span><b>${tl(tot(cur))}</b><span>${cur.length} kayıt</span></div>${prev.length ? `<div class="kpi"><span>Geçen hafta</span><b>${tl(tot(prev))}</b><span>${prev.length} kayıt</span></div>` : ''}</div>` +
    (cur.length ? '<div class="scroll"><table><tr><th>Tarih</th><th>Not</th><th class="n">Tutar</th></tr>' + cur.map(a => `<tr><td style="white-space:nowrap">${esc(fmtD(a.day))}</td><td>${esc(a.note || '')}</td><td class="n">${tl(a.amount)}</td></tr>`).join('') + '</table></div>' : '<p class="empty">Bu hafta avans almadın.</p>') +
    '<p class="note" style="margin-top:8px">Yanlış yazılan bir avans varsa yönetime söyle; silme yalnızca yönetimde.</p>';
  const wkL = w => { const a = new Date(w + 'T12:00'), b = new Date(a); b.setDate(b.getDate() + 6); const f = d => d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }); return `${f(a)} – ${f(b)}`; };
  $('myPay').innerHTML = pays.length ? '<div class="scroll"><table><tr><th>Hafta</th><th>Ödenme</th><th class="n">Tutar</th></tr>' + pays.map(p => `<tr><td style="white-space:nowrap">${esc(wkL(p.week))}${p.note ? `<br><span class="note">${esc(p.note)}</span>` : ''}</td><td style="white-space:nowrap">${esc(fmtT(p.created_at))}</td><td class="n"><b>${tl(p.amount)}</b><br><span class="note">${esc(p.pay)}</span></td></tr>`).join('') + '</table></div>'
    : '<p class="empty">Henüz yönetim tarafından kaydedilmiş haftalık ödeme yok.</p>';
  const op = tickets.filter(t => t.status === 'open');
  $('myOpen').innerHTML = op.length ? op.map(t => `<div class="tk"><header><b>${esc(t.customer_name)}${bt(t.phone)}</b><span class="tag">Açık · ${fmtT(t.opened_at)}</span></header>${loyTag(lo, t.id)}<ul>${t.ticket_items.map(i => `<li>${i.gift ? '🎁 ' : i.product_id ? '🛍 ' : ''}${esc(i.service_name)} – ${tl(i.price)}${i.product_id && t.ticket_items.length > 1 ? ` <button class="x" type="button" data-rmpr="${i.id}" aria-label="${esc(i.service_name)} ürününü çıkar" style="min-height:28px;min-width:28px">✕</button>` : ''}</li>`).join('')}</ul>${products.length ? `<select class="addpr" data-addpr="${t.id}" aria-label="Adisyona ürün ekle"><option value="">🛍 + Ürün ekle…</option>${products.map(v => `<option value="${v.id}">${esc(v.name)} · ${tl(v.price)}</option>`).join('')}</select>` : ''}<div class="addur"><input inputmode="numeric" data-urin="${t.id}" placeholder="🛍 Ürün tutarı ₺" aria-label="Adisyona ürün tutarı ekle"><button class="btn sm" type="button" data-addur="${t.id}">Ürün ekle</button></div><div class="tot" style="margin:0"><span>Toplam</span><span class="price">${tl(sum(t))}</span></div><p class="note" style="margin:6px 0 0">Kapatılması için yönetimde bekliyor.</p></div>`).join('') : '<p class="empty">Açık adisyonun yok.</p>';
}

function bind() {
  $('advF').addEventListener('submit', async e => {
    e.preventDefault();
    const pay = e.submitter?.dataset.adv || 'Nakit', amount = num($('advA').value), msg = t => { $('advMsg').textContent = t; };
    if (!amount) return msg('Tutarı yaz.');
    if (!window.confirm(`${tl(amount)} avans (${pay === 'Nakit' ? 'kasadan nakit' : pay === 'Kart' ? 'kart' : 'havale'}) kendi adına yazılsın mı?\n\nKaydettikten sonra yalnızca yönetim silebilir.`)) return;
    const b = e.submitter; if (b) b.disabled = true;
    try {
      await must(sb.from('advances').insert({ staff_id: me.id, amount, pay, note: $('advN').value.trim() }));
      $('advA').value = ''; $('advN').value = ''; msg(`${tl(amount)} avans kaydedildi. Yönetime bildirim gitti.`);
      document.activeElement?.blur?.(); await refresh();
    } catch (err) { msg('Kaydedilemedi: ' + errText(err)); }
    if (b) b.disabled = false;
  });
  $('myCp').addEventListener('click', e => { const b = e.target.closest('[data-cp]'); if (b) { cp = b.dataset.cp; render(); } });
  $('pick').addEventListener('click', e => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    const s = services.find(x => x.id === b.dataset.s);
    picked = picked.some(x => x.id === s.id) ? picked.filter(x => x.id !== s.id) : [...picked, { id: s.id, p: s.price }];
    render();
  });
  $('pickP').addEventListener('click', e => {
    const b = e.target.closest('[data-pr]'); if (!b) return;
    const v = products.find(x => x.id === b.dataset.pr);
    picked = picked.some(x => x.pid === v.id) ? picked.filter(x => x.pid !== v.id) : [...picked, { pid: v.id, p: v.price, q: 1 }];
    render();
  });
  $('pickPr').addEventListener('input', e => {
    const d = e.target.dataset;
    if (d.pq) { const x = picked.find(v => v.pid === d.pq); if (x) { x.q = Math.max(1, Math.min(20, num(e.target.value) || 1)); renderPicked(); } return; }
    if (d.psq) { const x = picked.find(v => !v.pid && v.id === d.psq); if (x) { x.q = Math.max(1, Math.min(6, num(e.target.value) || 1)); renderPicked(); } return; }
    const x = picked.find(v => !v.pid && v.id === d.pp);
    if (x) { x.p = num(e.target.value); renderPicked(); }
  });
  $('myOpen').addEventListener('change', async e => {
    const s = e.target.closest('[data-addpr]'); if (!s || !s.value) return;
    s.disabled = true;
    try { await must(sb.rpc('add_ticket_product', { p_ticket: s.dataset.addpr, p_product: s.value })); } catch (err) { window.alert('Ürün eklenemedi: ' + errText(err)); }
    s.blur(); await refresh();
  });
  $('cUr').addEventListener('input', renderPicked);
  $('myOpen').addEventListener('click', async e => {
    const lc = await loyClick(e, err => window.alert('Hediye işlenemedi: ' + errText(err)));
    if (lc) { document.activeElement?.blur?.(); await refresh(); return; }
    const au = e.target.closest('[data-addur]');
    if (au) {
      const inp = document.querySelector(`[data-urin="${au.dataset.addur}"]`), v = num(inp.value);
      if (!v) { inp.focus(); return; }
      au.disabled = true;
      try { await must(sb.rpc('add_ticket_amount', { p_ticket: au.dataset.addur, p_amount: v })); } catch (err) { window.alert('Ürün eklenemedi: ' + errText(err)); }
      document.activeElement?.blur?.(); await refresh(); return;
    }
    const b = e.target.closest('[data-rmpr]'); if (!b) return;
    try { await must(sb.rpc('remove_ticket_product', { p_item: b.dataset.rmpr })); } catch (err) { window.alert('Ürün çıkarılamadı: ' + errText(err)); }
    await refresh();
  });
  $('myAppts').addEventListener('click', e => {
    const b = e.target.closest('[data-fill]'); if (!b) return;
    const a = appts.find(x => x.id === b.dataset.fill);
    fromAppt = a.id;
    $('cName').value = a.customer_name; $('cPhone').value = a.phone; $('cMk').checked = !!a.consent; cLoy.load();
    for (const id of [a.service_id, ...(a.extra_services || [])]) {
      const s = services.find(x => x.id === id); if (!s) continue;
      const y = picked.find(x => !x.pid && x.id === s.id);
      if (y) y.q = (y.q || 1) + 1; else picked.push({ id: s.id, p: s.price, q: 1 });
    }
    render(); $('tkBox').hidden = false; $('tkBox').scrollIntoView({ behavior: 'smooth' });
  });
  cLoy = loyWatch($('cPhone'), $('cLoy'), () => picked.some(x => !x.pid && services.find(s => s.id === x.id)?.loyalty));
  suggest({ name: $('cName'), phone: $('cPhone'), consent: $('cMk'), onPick: () => cLoy.load() });
  let busy = false;
  $('newTk').addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const n = $('cName').value.trim(), p = $('cPhone').value.trim();
    const ur = num($('cUr').value);
    if (!picked.length && !ur) { $('formMsg').textContent = 'En az bir hizmet seç ya da ürün tutarı yaz.'; return; }
    if (!n && picked.some(x => !x.pid)) { $('formMsg').textContent = 'Müşteri adı gerekli (sadece ürün satışında boş kalabilir).'; return; }
    if (p && p.replace(/\D/g, '').length < 10) { $('formMsg').textContent = 'Telefon numarası eksik görünüyor (boş da bırakabilirsiniz).'; return; }
    if ($('cMk').checked && !p) { $('formMsg').textContent = 'Mesaj izni için telefon gerekli.'; return; }
    for (const x of picked.filter(y => !y.pid)) {
      const s = services.find(v => v.id === x.id);
      if (s.price_max && (x.p < s.price || x.p > s.price_max)) { $('formMsg').textContent = `${s.name} fiyatı ${pr(s)} aralığında olmalı.`; return; }
    }
    busy = true; $('formMsg').textContent = 'Kaydediliyor…';
    const { data: newId, error } = await sb.rpc('open_ticket', {
      p_name: n, p_phone: p, p_consent: $('cMk').checked,
      p_items: [...picked.flatMap(x => x.pid ? Array.from({ length: x.q || 1 }, () => ({ product_id: x.pid })) : Array.from({ length: x.q || 1 }, () => ({ service_id: x.id, price: x.p }))), ...(ur ? [{ urun: ur }] : [])], p_appointment: fromAppt,
    });
    if (error) { busy = false; $('formMsg').textContent = errText(error); return; }
    let gErr = '';
    if (cLoy.gift()) { const r = await sb.rpc('add_gift', { p_ticket: newId }); if (r.error) gErr = ' Hediye eklenemedi: ' + errText(r.error); }
    busy = false;
    picked = []; fromAppt = null; $('cUr').value = ''; $('cName').value = ''; $('cPhone').value = ''; $('cMk').checked = false; cLoy.reset();
    $('formMsg').textContent = 'Adisyon açıldı. Kapatma yönetimde.' + gErr;
    await refresh();
    setTimeout(() => { $('tkBox').hidden = true; $('formMsg').textContent = 'Adisyonu yalnızca yönetim kapatabilir.'; }, 1500);
  });
}

// Panel ve takvim verisi aynı anda gelir; yenileme sürerken gelen istek bittikten sonra bir kez daha çalışır
let rP = null, rAgain = false;
async function refreshOnce() {
  await wake();
  const sh = { debt: must(sb.rpc('debt_keys')) }; sh.debt.catch(() => {});
  try {
    const [, calOk] = await Promise.all([load(sh), cal ? cal.fetch(sh) : false]);
    render(); if (calOk) cal.render();
  } catch (e) { $('formMsg').textContent = 'Yenilenemedi: ' + errText(e); }
}
function refresh() {
  if (rP) { rAgain = true; return rP; }
  rP = (async () => { do { rAgain = false; await refreshOnce(); } while (rAgain); })().finally(() => { rP = null; });
  return rP;
}

(async () => {
  if (!configured) return notConfigured(root);
  window.__thlStep = 'oturum';
  await requireLogin(root, 'Çalışan girişi');
  window.__thlStep = 'yetki';
  $('out').hidden = false; $('out').onclick = logout; passwordButton($('out').parentElement); panelSwitch($('out').parentElement);
  const { data: sid, error } = await sb.rpc('claim_staff');
  if (error || !sid) {
    const { data: { user } } = await sb.auth.getUser();
    wrongAccount(root, 'Hesabınız bir çalışana bağlı değil', `${user?.email || 'Bu'} hesabı çalışan listesinde yok. Yönetim, Ayarlar > Çalışanlar bölümünde bu e-postayı girmeli; ya da çalışan hesabınızla girin.`);
    return;
  }
  me = await must(sb.from('staff').select('id,name').eq('id', sid).single());
  root.innerHTML = $('ui').innerHTML;
  pushBar($('pushHost'));
  bind();
  await load();
  cal = calendar($('calHost'), {
    admin: false, myStaff: me.id, ctx: () => ({ settings, services, staff: staffAll }),
    notify: f => {
      $('formMsg').textContent = '';
      const box = document.createElement('div');
      // Müşteriye WhatsApp mesajı personelden gitmez; yönetim salon hattından gönderir.
      if (f.text) f = { title: f.title, note: 'Müşteriye bilgi mesajı yönetim tarafından salon hattından gönderilecek.' };
      box.innerHTML = `<div class="alert" style="background:var(--card);border-color:var(--line)"><button class="ax" data-fx aria-label="Kapat">✕</button><b>${esc(f.title)}</b>${f.note ? `<p>${esc(f.note)}</p>` : ''}</div>`;
      $('flashS')?.remove(); box.id = 'flashS'; $('calHost').before(box);
      box.addEventListener('click', e => {
        if (e.target.closest('[data-fx]')) box.remove();
      });
    },
    changed: async () => { await load(); render(); },
  });
  $('fabTk').onclick = () => { $('tkBox').hidden = false; $('tkBox').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  $('tkClose').onclick = () => { $('tkBox').hidden = true; };
  $('fab').onclick = () => { cal.add(); setTimeout(() => $('cForm').scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
  await refresh();
  setInterval(() => { if (!document.hidden && !root.contains(document.activeElement)) refresh(); }, 60000);
  // Uygulamaya geri dönülünce hemen güncelle (telefonda arka plandan dönüş)
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !root.contains(document.activeElement)) refresh(); });
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
