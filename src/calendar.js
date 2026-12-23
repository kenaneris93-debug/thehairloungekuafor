// Günlük / haftalık randevu takvimi. Yönetim ve çalışan panelinde ortak kullanılır.
import { loyWatch } from './loyalty.js';
import { sb, $, num, DAYS, esc, hm, toM, fromM, ds, pd, wd, fmtD, first, pr, errText, must, suggest, phoneKey, debtTag, tl, hitap } from './lib.js';

const PX = 1.3;           // dakika başına piksel
const SNAP = 15;          // boş alana tıklayınca saat 15 dakikaya yuvarlanır

// "Saç kesimi ×2 + Sakal kesimi" (veritabanındaki etiketle aynı)
export function svcLabel(ids, services) {
  const m = new Map(); for (const id of ids) m.set(id, (m.get(id) || 0) + 1);
  return [...m].map(([id, n]) => ((services.find(s => s.id === id) || {}).name || '') + (n > 1 ? ' ×' + n : '')).join(' + ');
}
export function calendar(host, opt) {
  // opt: { admin: bool, myStaff: id|null, ctx: () => ({ settings, services, staff }), notify: flash => void, changed: () => Promise }
  const st = { view: 'gun', cur: new Date(), who: opt.myStaff || 'all', appts: [], edit: null, paid: new Set(), tk: new Map(), ns: new Map(), walk: [], blk: [] };
  st.cur.setHours(0, 0, 0, 0);

  host.innerHTML = `
    <div class="calbar">
      <div class="seg" id="cView" role="group" aria-label="Görünüm"><button class="chip" data-v="gun">Günlük</button><button class="chip" data-v="hafta">Haftalık</button></div>
      <div class="calnav"><button class="x" id="cPrev" aria-label="Önceki">‹</button><button class="chip" id="cToday">Bugün</button><button class="x" id="cNext" aria-label="Sonraki">›</button></div>
      <b id="cTitle"></b>
      <select id="cWho" aria-label="Berber" ${opt.myStaff ? 'hidden' : ''}></select>
      <button class="chip blkbtn" type="button" id="cBlk">⛔ Saat kapat</button>
    </div>
    <div id="cForm"></div>
    <div class="scroll"><div class="cal" id="cGrid"></div></div>
    <p class="note">Boş bir saate dokunarak ya da sağ alttaki <b>+ Randevu</b> düğmesiyle randevu ekleyin; bir randevuya dokunarak düzenleyin veya silin. Kesikli çerçeveli: onay bekliyor · sarı: adisyon açık · yeşil ✓: tamamlandı · üstü çizili: gelmedi. Randevusuz (kapıdan) adisyonlar da açıldığı saatte görünür. Gri taralı: kapatılan saat (özel iş); sitede dolu görünür.</p>`;

  const range = () => {
    if (st.view === 'gun') return [new Date(st.cur)];
    const m = new Date(st.cur); m.setDate(m.getDate() - wd(m));
    return [...Array(7)].map((_, i) => { const d = new Date(m); d.setDate(m.getDate() + i); return d; });
  };
  const staffList = () => opt.ctx().staff.filter(s => s.active && (!opt.myStaff || s.id === opt.myStaff));
  const name = id => (opt.ctx().staff.find(s => s.id === id) || { name: '?' }).name;

  // sh: panelin zaten çektiği veriler (gelmedi sayıları, borçlar) — aynı isteği iki kez atmamak için
  async function load(sh = {}) {
    const days = range();
    const d0 = new Date(days[0]); d0.setHours(0, 0, 0, 0); const d1 = new Date(days[days.length - 1]); d1.setHours(24, 0, 0, 0);
    const soft = (p, f) => Promise.resolve(p).then(f, () => f([]));
    const [appts, ns, debt, walk, blk] = await Promise.all([
      must(sb.from('appointments').select('*')
        .gte('day', ds(days[0])).lte('day', ds(days[days.length - 1]))
        .in('status', ['approved', 'pending', 'noshow']).order('at')),
      soft(sh.ns || must(sb.rpc('noshow_counts')), L => new Map(L.map(r => [r.key, r.n]))),
      soft(sh.debt || must(sb.rpc('debt_keys')), L => new Map(L.map(r => [r.key, r.debt]))),
      // Randevusuz (kapıdan gelen) adisyonlar: açıldığı saatte takvimde gösterilir
      soft(must(sb.from('tickets').select('id,customer_name,staff_id,status,opened_at,ticket_items(service_name)')
        .is('appointment_id', null).gte('opened_at', d0.toISOString()).lt('opened_at', d1.toISOString()).order('opened_at')), L => L),
      // Kapatılan saatler (çalışanın özel işi)
      soft(must(sb.from('time_blocks').select('*').gte('day', ds(days[0])).lte('day', ds(days[days.length - 1])).order('at')), L => L),
    ]);
    st.blk = blk;
    st.appts = appts; st.ns = ns; st.debt = debt;
    st.walk = walk.map(t => { const o = new Date(t.opened_at);
      return { ...t, day: ds(o), m: o.getHours() * 60 + o.getMinutes(),
        get duration() { const sv = opt.ctx().services || []; return t.ticket_items.reduce((a, i) => a + ((sv.find(s => s.name === i.service_name) || {}).duration || 30), 0) || 30; } }; });
    const ids = st.appts.map(x => x.id);
    // Randevunun adisyonu: açık ya da kapalı. Kapalı = tamamlandı.
    st.tk = new Map(ids.length ? (await must(sb.from('tickets').select('appointment_id,status').in('appointment_id', ids))).map(t => [t.appointment_id, t.status]) : []);
    st.paid = new Set([...st.tk].filter(([, s]) => s === 'closed').map(([id]) => id));
  }

  function render() {
    const { settings } = opt.ctx(), days = range(), staff = staffList();
    host.querySelectorAll('#cView [data-v]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === st.view));
    $('cWho').innerHTML = `<option value="all">Tüm berberler</option>` + staff.map(s => `<option value="${s.id}" ${st.who === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
    $('cTitle').textContent = st.view === 'gun' ? fmtD(ds(st.cur))
      : `${days[0].toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    if (!staff.length) { $('cGrid').innerHTML = '<p class="empty" style="padding:16px">Takvim için önce Ayarlar\'dan çalışan ekleyin.</p>'; return; }

    const lanes = st.who === 'all' || !staff.some(s => s.id === st.who) ? staff : staff.filter(s => s.id === st.who);
    const cols = st.view === 'gun' ? lanes.map(s => ({ day: days[0], lanes: [s], label: s.name })) :
      days.map(d => ({ day: d, lanes, label: d.toLocaleDateString('tr-TR', { weekday: 'short', day: 'numeric' }) }));
    // Görünür saat aralığı: açık günlerin en erken açılışı ile en geç kapanışı, dışarıda kalan randevular dahil
    let a = 24 * 60, b = 0;
    for (const d of days) { const h = settings.hours[wd(d)]; if (h && h.open) { a = Math.min(a, toM(h.s)); b = Math.max(b, toM(h.e)); } }
    if (a >= b) { a = 9 * 60; b = 21 * 60; }
    for (const x of st.appts) { a = Math.min(a, toM(x.at)); b = Math.max(b, toM(x.at) + x.duration); }
    for (const x of st.walk) { a = Math.min(a, x.m); b = Math.max(b, x.m + x.duration); }
    for (const x of st.blk) { a = Math.min(a, toM(x.at)); b = Math.max(b, toM(x.at) + x.duration); }
    a = Math.floor(a / 60) * 60; b = Math.ceil(b / 60) * 60;
    st.a = a;
    const H = (b - a) * PX, today = ds(new Date());
    const hours = []; for (let m = a; m <= b; m += 30) hours.push(m);

    $('cGrid').style.setProperty('--n', cols.length);
    $('cGrid').innerHTML =
      `<div class="ch"></div>` + cols.map(c => `<div class="ch ${ds(c.day) === today ? 'now' : ''}">${esc(c.label)}</div>`).join('') +
      `<div class="ct" style="height:${H}px">${hours.map(m => `<span${m % 60 ? ' class="hh"' : ''} style="top:${(m - a) * PX}px">${fromM(m)}</span>`).join('')}</div>` +
      cols.map(c => {
        const k = ds(c.day), h = settings.hours[wd(c.day)];
        const off = !h || !h.open;
        const evs = st.appts.filter(x => x.day === k && c.lanes.some(l => l.id === x.staff_id));
        const nw = new Date(), nm = nw.getHours() * 60 + nw.getMinutes();
        const nowLine = k === today && nm >= a && nm <= b ? `<i class="nowl" style="top:${(nm - a) * PX}px" aria-hidden="true"></i>` : '';
        return `<div class="cc ${off ? 'off' : ''}" style="height:${H}px;background-size:100% ${30 * PX}px" data-day="${k}" data-lanes="${c.lanes.map(l => l.id).join(',')}">` + nowLine +
          st.blk.filter(x => x.day === k && c.lanes.some(l => l.id === x.staff_id)).map(x => {
            const li = c.lanes.findIndex(l => l.id === x.staff_id), n = c.lanes.length;
            return `<button class="ev blk" data-blk="${x.id}" style="top:${(toM(x.at) - a) * PX}px;height:${Math.max(x.duration * PX - 2, 18)}px;left:calc(${li / n * 100}% + 2px);width:calc(${100 / n}% - 4px)"><b>${esc(hm(x.at))}–${esc(fromM(toM(x.at) + x.duration))}</b> Kapalı<small>${esc(x.note || 'özel iş')}${n > 1 ? ' · ' + esc(name(x.staff_id)) : ''}</small></button>`;
          }).join('') +
          evs.map(x => {
            const li = c.lanes.findIndex(l => l.id === x.staff_id), n = c.lanes.length;
            const top = (toM(x.at) - a) * PX, ht = Math.max(x.duration * PX - 2, 18);
            const [si, sn] = sub_(x, evs), w = 100 / n / sn, lf = li / n * 100 + si * w;
            return `<button class="ev ${x.status} ${st.paid.has(x.id) ? 'paid' : st.tk.has(x.id) ? 'tkopen' : ''}" data-ev="${x.id}" style="top:${top}px;height:${ht}px;left:calc(${lf}% + 2px);width:calc(${w}% - 4px)">
              <b>${esc(hm(x.at))}</b> ${esc(x.customer_name)}${dbOf(x.phone)}<small>${esc(x.service_name)}${n > 1 ? ' · ' + esc(name(x.staff_id)) : ''}${x.status === 'pending' ? ' · onay bekliyor' : ''}${x.status === 'noshow' ? ' · gelmedi' : ''}${st.paid.has(x.id) ? ' · tamamlandı ✓' : st.tk.has(x.id) ? ' · adisyon açık' : ''}${x.status !== 'noshow' && nsOf(x.phone) ? ` · ⚠ ${nsOf(x.phone)} kez gelmedi` : ''}</small></button>`;
          }).join('') + st.walk.filter(x => x.day === k && c.lanes.some(l => l.id === x.staff_id)).map(x => {
            const li = c.lanes.findIndex(l => l.id === x.staff_id), n = c.lanes.length;
            return `<div class="ev walk ${x.status === 'closed' ? 'paid' : 'tkopen'}" data-walk="${x.id}" style="top:${(x.m - a) * PX}px;height:${Math.max(x.duration * PX - 2, 18)}px;left:calc(${li / n * 100}% + 2px);width:calc(${100 / n}% - 4px)">
              <b>${esc(fromM(x.m))}</b> ${esc(x.customer_name)}<small>${esc(x.ticket_items.map(i => i.service_name).join(', '))} · kapıdan${n > 1 ? ' · ' + esc(name(x.staff_id)) : ''} · ${x.status === 'closed' ? 'tamamlandı ✓' : 'adisyon açık'}</small></div>`;
          }).join('') + '</div>';
      }).join('');
  }

  // Aynı berberin üst üste binen randevuları (bekleme süresinde yazılan) için alt sütun: [sıra, adet]
  function sub_(x, evs) {
    const s0 = toM(x.at), e0 = s0 + x.duration;
    const ov = evs.filter(y => y.staff_id === x.staff_id && y.status !== 'cancelled' && toM(y.at) < e0 && s0 < toM(y.at) + y.duration)
      .sort((p, q) => toM(p.at) - toM(q.at) || (p.id < q.id ? -1 : 1));
    return ov.length < 2 ? [0, 1] : [ov.indexOf(x), ov.length];
  }
  const dbOf = ph => { const k = phoneKey(ph); return k && st.debt?.has(k) ? debtTag(st.debt.get(k), tl) : ''; };
  const nsOf = ph => st.ns.get(phoneKey(ph)) || 0;
  const nsText = n => n ? `⚠ Bu müşteri daha önce ${n} kez randevusuna gelmedi.` : '';

  // Gelmedi olarak işaretli randevu: sadece bilgi ve geri alma
  function noshowBox(x) {
    st.edit = x;
    $('cForm').innerHTML = `<div class="box" style="margin-bottom:16px">
      <h3>Gelmedi olarak işaretli</h3>
      <p style="margin:0 0 4px"><b>${esc(x.customer_name)}</b> · ${esc(fmtD(x.day))} ${esc(hm(x.at))}</p>
      <p class="note" style="margin:0 0 12px">${esc(x.service_name)} · Berber: ${esc(name(x.staff_id))}</p>
      <div class="btns"><button class="btn" type="button" id="aNoUndo">Geri al (müşteri geldi)</button><button class="btn ghost" type="button" id="aX" style="color:var(--ink)">Kapat</button></div>
      <p class="err" id="aErr"></p></div>`;
    $('cForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function openForm(x) {
    if (x && x.status === 'noshow') return noshowBox(x);
    const { services } = opt.ctx(), staff = staffList();
    st.edit = x; st.slotStaff = false;
    const v = x || {};
    $('cForm').innerHTML = `<form class="box" id="apF" style="margin-bottom:16px">
      <h3>${x ? 'Randevuyu düzenle' : 'Yeni randevu'}</h3>
      <div class="frm">
        <div><label for="aN">Müşteri adı</label><input id="aN" required value="${esc(v.customer_name || '')}" autocomplete="off"></div>
        <div><label for="aP">Telefon</label><input id="aP" inputmode="tel" placeholder="05xx xxx xx xx" value="${esc(v.phone || '')}"></div>
        <div><label for="aS">Hizmet</label><select id="aS">${services.map(s => `<option value="${s.id}" ${s.id === v.service_id ? 'selected' : ''}>${esc(s.name)} · ${s.duration} dk</option>`).join('')}</select>
          <div id="aEx"></div><div class="exadd"><button type="button" class="btn ghost sm" id="aExAdd" style="color:var(--ink)">+ İşlem ekle</button><span class="note" id="aDur"></span></div></div>
        <div><label for="aB">Berber</label><select id="aB" ${opt.myStaff ? 'disabled' : ''}>${staff.map(s => `<option value="${s.id}" ${s.id === v.staff_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
        <div><label for="aD">Gün</label><input id="aD" type="date" required value="${esc(v.day || ds(st.cur))}"></div>
        <div><label for="aT">Saat</label><input id="aT" type="time" step="300" required value="${esc(hm(v.at) || '10:00')}"></div>
      </div>
      <p class="err" id="aWarn" style="margin:10px 0 0">${x ? esc([st.debt?.has(phoneKey(x.phone)) ? 'Bu müşterinin ödenmemiş borcu var.' : '', nsText(nsOf(x.phone))].filter(Boolean).join(' ')) : ''}</p>
      <label for="aNote">Müşteri notu <span class="note">(telefona bağlı, her ziyarette görünür)</span></label>
      <input id="aNote" maxlength="500" placeholder="Örn. yanlar 0 numara, sakal kısa" autocomplete="off">
      <label class="chk" for="aC" style="margin-top:12px"><input type="checkbox" id="aC" ${v.consent ? 'checked' : ''}><span>Müşteri memnuniyet ve yorum mesajı almayı kabul etti.</span></label>
      <div class="btns" style="margin-top:14px">
        <button class="btn" type="submit">Kaydet</button>
        <button class="btn ghost" type="button" id="aX" style="color:var(--ink)">Vazgeç</button>
        ${x && x.status === 'pending' && opt.admin ? '<button class="btn" type="button" id="aOk">Onayla</button>' : ''}
        ${x && x.status === 'approved' && opt.admin && !st.tk.has(x.id) ? '<button class="btn" type="button" id="aPay" style="background:#1d7a3c;color:#fff">Adisyonu kapat</button>' : ''}
        ${x && x.status === 'approved' && x.day <= ds(new Date()) && !st.tk.has(x.id) ? '<button class="btn" type="button" id="aNo" style="background:#6b6b6b;color:#fff">Gelmedi</button>' : ''}
        ${x ? '<button class="btn" type="button" id="aDel" style="background:#c8202f;color:#fff">Randevuyu sil</button>' : ''}
      </div>
      <p class="err" id="aErr"></p>
    </form>`;
    $('cForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    // Ek işlemler (aynı işlem tekrar seçilebilir: baba + çocuk iki saç kesimi)
    st.ex = (v.extra_services || []).filter(id => services.some(s => s.id === id));
    const opts = id => services.map(s => `<option value="${s.id}" ${s.id === id ? 'selected' : ''}>${esc(s.name)} · ${s.duration} dk</option>`).join('');
    const exDraw = () => {
      $('aEx').innerHTML = st.ex.map((id, i) => `<div class="exrow"><select data-exi="${i}" aria-label="${i + 2}. işlem">${opts(id)}</select><button class="x" type="button" data-exrm="${i}" aria-label="${i + 2}. işlemi kaldır">✕</button></div>`).join('');
      const dur = [$('aS').value, ...st.ex].reduce((a, id) => a + ((services.find(s => s.id === id) || {}).duration || 0), 0);
      $('aDur').textContent = st.ex.length ? `${st.ex.length + 1} işlem · toplam ${dur} dk` : '';
      $('aExAdd').hidden = st.ex.length >= 5;
    };
    exDraw();
    $('aExAdd').onclick = () => { st.ex.push($('aS').value); exDraw(); };
    $('aEx').addEventListener('change', e => { const i = e.target.dataset.exi; if (i !== undefined) { st.ex[+i] = e.target.value; exDraw(); } });
    $('aEx').addEventListener('click', e => { const b = e.target.closest('[data-exrm]'); if (b) { st.ex.splice(+b.dataset.exrm, 1); exDraw(); } });
    $('aS').addEventListener('change', exDraw);
    suggest({ name: $('aN'), phone: $('aP'), consent: $('aC'), onPick: c => {
      if (!x && c.last_service_id && services.some(s => s.id === c.last_service_id)) $('aS').value = c.last_service_id;
      if (!x && !opt.myStaff && c.last_staff_id && staff.some(s => s.id === c.last_staff_id) && !st.slotStaff) $('aB').value = c.last_staff_id;
    } });
    // Müşteri notu: telefon girilince yüklenir
    let noteFor = null;
    const loadNote = async () => {
      const ph = $('aP')?.value.trim() || '';
      if (ph.replace(/\D/g, '').length < 10 || ph === noteFor) return;
      noteFor = ph;
      if ($('aWarn')) $('aWarn').textContent = [st.debt?.has(phoneKey(ph)) ? 'Bu müşterinin ödenmemiş borcu var.' : '', nsText(nsOf(ph))].filter(Boolean).join(' ');
      try { const n = await must(sb.rpc('get_note', { p_phone: ph })); if ($('aNote') && noteFor === ph) { $('aNote').value = n || ''; $('aNote').dataset.orig = n || ''; } } catch { /* yoksay */ }
    };
    $('aP').addEventListener('change', loadNote); $('aP').addEventListener('blur', loadNote);
    $('aN').addEventListener('change', () => setTimeout(loadNote, 50));
    loadNote();
    $('aN').focus();
  }

  function checkout(x) {
    const svs = opt.ctx().services, sv = svs.find(s => s.id === x.service_id);
    const ids = [x.service_id, ...(x.extra_services || [])];
    st.edit = x;
    $('cForm').innerHTML = `<div class="box" id="coF" style="margin-bottom:16px">
      <h3>Adisyonu kapat</h3>
      <p style="margin:0 0 4px"><b>${esc(x.customer_name)}</b>${dbOf(x.phone)} · ${esc(fmtD(x.day))} ${esc(hm(x.at))}</p>
      <p class="note" style="margin:0 0 12px">${esc(x.service_name)} · Berber: <b>${esc(name(x.staff_id))}</b> (ciro bu berbere yazılır)</p>
      ${ids.length > 1 ? `<p class="note" style="margin:0 0 6px">Her işlemin ücreti ayrı yazılır:</p>${ids.map((id, i) => { const s1 = svs.find(s => s.id === id); return `<label class="it" for="coP${i}"><span>${esc(s1?.name || 'Hizmet')}${s1?.price_max ? `<small>liste ${pr(s1)}</small>` : ''}</span><input id="coP${i}" data-cop="${i}" type="text" inputmode="numeric" value="${s1 ? s1.price : ''}"></label>`; }).join('')}<input id="coP" type="hidden" value="0">`
        : `<label for="coP">Tahsil edilen ücret (₺)${sv && sv.price_max ? ` · liste ${pr(sv)}` : ''}</label>
      <input id="coP" type="text" inputmode="numeric" value="${sv ? sv.price : ''}">`}
      <label for="coU">🛍 Ürün satışı (₺) <span class="note">— varsa; berber cirosuna girmez</span></label>
      <input id="coU" type="text" inputmode="numeric" placeholder="Ürün sattıysan tutarı yaz" autocomplete="off">
      <div class="tot" style="margin:10px 0 0"><span>Toplam</span><span class="price" id="coT">${tl(ids.reduce((a, id) => a + ((svs.find(s => s.id === id) || {}).price || 0), 0))}</span></div>
      <div id="coL" hidden></div>
      <p class="note" style="margin:14px 0 6px">Ödeme nasıl yapıldı?</p>
      <div class="paybar"><button class="btn" type="button" data-co="Nakit">Nakit</button><button class="btn" type="button" data-co="Kart">Kart</button><button class="btn" type="button" data-co="Havale">Havale</button><button class="btn borc" type="button" data-co="Borç">Borç yaz</button></div>
      <div class="btns" style="margin-top:10px"><button class="btn ghost" type="button" id="aX" style="color:var(--ink)">Vazgeç</button></div>
      <p class="err" id="aErr"></p>
    </div>`;
    $('cForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    const coSum = () => (ids.length > 1 ? [...document.querySelectorAll('[data-cop]')].reduce((a, el) => a + num(el.value), 0) : num($('coP').value));
    $('coF').addEventListener('input', () => { $('coT').textContent = tl(coSum() + num($('coU').value)); });
    const f0 = ids.length > 1 ? $('coP0') : $('coP'); f0.focus(); f0.select();
    // Sadakat: randevunun telefonuna göre hediye hakkı
    st.coLoy = loyWatch({ value: x.phone || '', addEventListener() {} }, $('coL'), () => ids.some(id => svs.find(s => s.id === id)?.loyalty));
    st.coLoy.load();
  }

  const msgOk = x => `Merhaba ${hitap(x.customer_name)}, ${fmtD(x.day)} saat ${hm(x.at)} için ${x.service_name} randevunuz oluşturuldu (berber: ${name(x.staff_id)}). The Hair Lounge, ${opt.ctx().settings.addr}`;
  const msgCancel = x => `Merhaba ${hitap(x.customer_name)}, ${fmtD(x.day)} saat ${hm(x.at)} randevunuz iptal edilmiştir. Yeni bir saat için bize yazabilirsiniz. The Hair Lounge`;
  const tell = (title, x, text, kind = 'ok') => opt.notify(x.phone ? { title, text, phone: x.phone, id: x.id, kind } : { title, note: 'Telefon numarası olmadığı için mesaj hazırlanmadı.' });

  async function reload() {
    try { await load(); } catch (e) { opt.notify({ title: 'Takvim yüklenemedi', note: errText(e), err: true }); }
    render();
  }
  // Panel yenilemesi için: yalnızca veriyi getirir (çizimi panel kendi verisi gelince yapar)
  async function fetch(sh) {
    try { await load(sh); return true; } catch (e) { opt.notify({ title: 'Takvim yüklenemedi', note: errText(e), err: true }); return false; }
  }

  host.addEventListener('click', async e => {
    const t = e.target;
    const v = t.closest('[data-v]');
    if (v) { st.view = v.dataset.v; return reload(); }
    if (t.closest('#cPrev') || t.closest('#cNext')) {
      st.cur.setDate(st.cur.getDate() + (t.closest('#cNext') ? 1 : -1) * (st.view === 'gun' ? 1 : 7)); return reload();
    }
    if (t.closest('#cToday')) { st.cur = new Date(); st.cur.setHours(0, 0, 0, 0); return reload(); }
    if (t.closest('#aX')) { $('cForm').innerHTML = ''; st.edit = null; return; }
    if (t.closest('#aForce')) { st.force = true; return $('apF')?.requestSubmit(); }
    if (t.closest('[data-walk]')) return;
    if (t.closest('#cBlk')) return blockForm();
    const bk = t.closest('[data-blk]');
    if (bk) return blockBox(st.blk.find(x => x.id === bk.dataset.blk));
    if (t.closest('#bDel') && st.bEdit) {
      const x = st.bEdit;
      if (!window.confirm(`${fmtD(x.day)} ${hm(x.at)} kapatması kaldırılsın mı? Saat sitede yeniden boş görünür.`)) return;
      try { await must(sb.from('time_blocks').delete().eq('id', x.id)); opt.notify({ title: 'Kapatılan saat açıldı.', note: `${fmtD(x.day)} ${hm(x.at)} artık randevuya açık.` }); $('cForm').innerHTML = ''; st.bEdit = null; }
      catch (err) { $('aErr').textContent = errText(err); return; }
      return reload();
    }
    const ev = t.closest('[data-ev]');
    if (ev) return openForm(st.appts.find(x => x.id === ev.dataset.ev));
    const col = t.closest('.cc');
    if (col) {
      const r = col.getBoundingClientRect(), y = e.clientY - r.top;
      const lanes = col.dataset.lanes.split(','), li = Math.min(lanes.length - 1, Math.floor((e.clientX - r.left) / r.width * lanes.length));
      const m = st.a + Math.floor(y / PX / SNAP) * SNAP;
      openForm(null);
      $('aD').value = col.dataset.day; $('aT').value = fromM(m); $('aB').value = lanes[li]; st.slotStaff = true;
      return;
    }
    const x = st.edit;
    if (t.closest('#aDel') && x) {
      if (!window.confirm(`${x.customer_name} randevusu silinsin mi? Saat boşa çıkar.`)) return;
      try { await must(sb.rpc('cancel_appointment', { p_id: x.id })); tell(`${x.customer_name} randevusu silindi.`, x, msgCancel(x), 'iptal'); $('cForm').innerHTML = ''; await opt.changed(); }
      catch (err) { $('aErr').textContent = errText(err); }
      return reload();
    }
    if (t.closest('#aPay') && x) return checkout(x);
    if ((t.closest('#aNo') || t.closest('#aNoUndo')) && x) {
      const on = !!t.closest('#aNo');
      if (on && !window.confirm(`${x.customer_name} randevusuna gelmedi olarak işaretlensin mi?`)) return;
      try {
        await must(sb.rpc('set_noshow', { p_id: x.id, p_on: on }));
        opt.notify({ title: on ? `${x.customer_name} gelmedi olarak işaretlendi.` : `${x.customer_name} için gelmedi işareti kaldırıldı.` });
        $('cForm').innerHTML = ''; st.edit = null; await opt.changed();
      } catch (err) { $('aErr').textContent = errText(err); return; }
      return reload();
    }
    const co = t.closest('[data-co]');
    if (co && x) {
      const multi = (x.extra_services || []).length > 0;
      const prices = multi ? [...document.querySelectorAll('[data-cop]')].map(el => el.value) : null;
      if (multi ? prices.some(v => !/\d/.test(v)) : !/\d/.test($('coP').value)) { $('aErr').textContent = 'Ücreti girin.'; return; }
      const price = multi ? prices.reduce((a, v) => a + num(v), 0) : num($('coP').value), urun = num($('coU').value);
      host.querySelectorAll('[data-co]').forEach(b => { b.disabled = true; });
      try {
        const gf = !!st.coLoy?.gift();
        await must(sb.rpc('checkout_appointment', { p_id: x.id, p_pay: co.dataset.co, p_price: price, p_urun: urun, ...(multi ? { p_prices: prices.map(num) } : {}), ...(gf ? { p_gift: true } : {}) }));
        $('cForm').innerHTML = ''; st.edit = null;
        opt.closed?.({ customer_name: x.customer_name, phone: x.phone, consent: x.consent, gift: gf, ticket_items: [{ price }, ...(urun ? [{ price: urun }] : [])] }, co.dataset.co);
        await opt.changed();
      } catch (err) { $('aErr').textContent = errText(err); host.querySelectorAll('[data-co]').forEach(b => { b.disabled = false; }); return; }
      return reload();
    }
    if (t.closest('#aOk') && x) {
      try { await must(sb.rpc('approve_appointment', { p_id: x.id })); tell(`${x.customer_name} randevusu onaylandı.`, x, msgOk(x)); $('cForm').innerHTML = ''; await opt.changed(); }
      catch (err) { $('aErr').textContent = errText(err); }
      return reload();
    }
  });

  host.addEventListener('change', e => { if (e.target.id === 'cWho') { st.who = e.target.value; render(); } });

  host.addEventListener('submit', async e => {
    if (e.target.id === 'blF') {
      e.preventDefault();
      const sid = opt.myStaff || $('bB').value, day = $('bD').value, f = toM($('bS').value), to = toM($('bE').value), err = m => { $('aErr').textContent = m; };
      if (!sid) return err('Berber seçin.');
      if (!day || !$('bS').value || !$('bE').value) return err('Gün ve saatleri girin.');
      if (day < ds(new Date())) return err('Geçmiş bir gün kapatılamaz.');
      if (to <= f) return err('Bitiş saati başlangıçtan sonra olmalı.');
      const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
      try {
        await must(sb.from('time_blocks').insert({ staff_id: sid, day, at: fromM(f), duration: to - f, note: $('bN').value.trim() }));
        opt.notify({ title: `${fmtD(day)} ${fromM(f)}–${fromM(to)} kapatıldı.`, note: 'Bu saatler sitede dolu görünür; müşteri talep oluşturamaz.' });
        $('cForm').innerHTML = ''; st.cur = pd(day); return reload();
      } catch (er) { err(errText(er)); btn.disabled = false; }
      return;
    }
    e.preventDefault();
    const x = st.edit;
    const p = {
      p_id: x ? x.id : null, p_name: $('aN').value.trim(), p_phone: $('aP').value.trim(), p_service: $('aS').value,
      p_staff: opt.myStaff || $('aB').value, p_day: $('aD').value, p_at: $('aT').value, p_consent: $('aC').checked,
      p_extra: st.ex || [], p_force: !!st.force,
    };
    st.force = false;
    if (p.p_phone && p.p_phone.replace(/\D/g, '').length < 10) { $('aErr').textContent = 'Telefon numarası eksik görünüyor (boş da bırakabilirsiniz).'; return; }
    try {
      const newId = await must(sb.rpc('save_appointment', p));
      const nt = $('aNote').value.trim();
      if (p.p_phone && nt !== ($('aNote').dataset.orig || '')) { try { await must(sb.rpc('save_note', { p_phone: p.p_phone, p_note: nt })); } catch { /* not kaydedilemezse randevu yine kaydedilir */ } }
      const saved = { id: newId || x?.id, customer_name: p.p_name, phone: p.p_phone, day: p.p_day, at: p.p_at, service_name: svcLabel([p.p_service, ...p.p_extra], opt.ctx().services), staff_id: p.p_staff };
      tell(x ? `${p.p_name} randevusu güncellendi.` : `${p.p_name} randevusu takvime eklendi.`, saved, msgOk(saved));
      $('cForm').innerHTML = ''; st.edit = null;
      st.cur = pd(p.p_day);
      await opt.changed();
    } catch (err) {
      const m = errText(err);
      if (/başka randevusu var/.test(m)) {
        $('aErr').innerHTML = `${esc(m)}.<br>İşlemin bekleme süresinde (boya, perma, keratin…) bu müşteriyi alacaksanız ekleyebilirsiniz; takvimde yan yana görünür. <button type="button" class="btn sm" id="aForce">Yine de ekle</button>`;
      } else $('aErr').textContent = m;
      return;
    }
    reload();
  });

  // Saat kapatma: çalışanın özel işi (banka, doktor vb.). Sitede dolu görünür.
  function blockForm() {
    const staff = staffList(), n = new Date(), m = Math.ceil((n.getHours() * 60 + n.getMinutes() + 1) / 30) * 30;
    const day = ds(st.cur) >= ds(n) ? ds(st.cur) : ds(n), s0 = day === ds(n) && m < 23 * 60 ? m : 12 * 60;
    $('cForm').innerHTML = `<form class="box" id="blF" style="margin-bottom:16px">
      <h3>Saat kapat</h3>
      <p class="note" style="margin:0 0 10px">Özel işiniz olduğunda (banka, doktor…) seçtiğiniz saatler sitede <b>dolu</b> görünür, müşteri o saate randevu talebi oluşturamaz.</p>
      <div class="frm">
        ${opt.myStaff ? '' : `<div><label for="bB">Berber</label><select id="bB">${staff.map(s => `<option value="${s.id}" ${st.who === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>`}
        <div><label for="bD">Gün</label><input id="bD" type="date" required min="${ds(n)}" value="${day}"></div>
        <div><label for="bS">Başlangıç</label><input id="bS" type="time" step="900" required value="${fromM(s0)}"></div>
        <div><label for="bE">Bitiş</label><input id="bE" type="time" step="900" required value="${fromM(Math.min(s0 + 60, 23 * 60 + 45))}"></div>
        <div><label for="bN">Not (isteğe bağlı)</label><input id="bN" maxlength="120" placeholder="Örn. banka" autocomplete="off"></div>
      </div>
      <div class="btns" style="margin-top:14px"><button class="btn" type="submit">Saatleri kapat</button><button class="btn ghost" type="button" id="aX" style="color:var(--ink)">Vazgeç</button></div>
      <p class="err" id="aErr"></p></form>`;
    $('cForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function blockBox(x) {
    if (!x) return;
    st.bEdit = x;
    const mine = opt.admin || x.staff_id === opt.myStaff, past = x.day < ds(new Date());
    $('cForm').innerHTML = `<div class="box" style="margin-bottom:16px"><h3>Kapatılan saat</h3>
      <p style="margin:0 0 4px"><b>${esc(fmtD(x.day))} · ${esc(hm(x.at))}–${esc(fromM(toM(x.at) + x.duration))}</b></p>
      <p class="note" style="margin:0 0 12px">${esc(name(x.staff_id))}${x.note ? ' · ' + esc(x.note) : ''} · sitede dolu görünüyor</p>
      <div class="btns">${mine && (opt.admin || !past) ? '<button class="btn" type="button" id="bDel" style="background:#c8202f;color:#fff">Kapatmayı kaldır</button>' : ''}<button class="btn ghost" type="button" id="aX" style="color:var(--ink)">Kapat</button></div>
      <p class="err" id="aErr"></p></div>`;
    $('cForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // Köşedeki "+ Randevu" düğmesi: bugünün bir sonraki yarım saatiyle yeni randevu formu
  function add() {
    openForm(null);
    const n = new Date(), m = Math.ceil((n.getHours() * 60 + n.getMinutes() + 1) / 30) * 30;
    if (m < 24 * 60) { $('aD').value = ds(n); $('aT').value = fromM(m); }
  }
  return { reload, fetch, render, checkout, add, isPaid: id => st.tk.has(id) };
}
