// Sadakat (her N. saç kesimli gelişte hediye hizmet): panel yardımcıları
import { sb, esc, must } from './lib.js';

const status = async p => {
  if ((p || '').replace(/\D/g, '').length < 10) return null;
  try { return await must(sb.rpc('loyalty_status', { p_phone: p })); } catch { return null; }
};

// Telefon alanını izler, sadakat durumunu host içinde gösterir.
// hasHair(): seçili işlemlerde sayılan (saç kesimli) hizmet var mı. gift(): hediye eklenecek mi.
export function loyWatch(phoneEl, host, hasHair) {
  let st = null, seq = 0, tm, off = false; // off: kullanıcı hediye işaretini kaldırdı
  const draw = () => {
    if (!st || !st.active) { host.innerHTML = ''; host.hidden = true; return; }
    host.hidden = false;
    if (st.avail > 0) {
      const ok = hasHair();
      host.innerHTML = `<label class="loy on"><input type="checkbox" data-loyg ${ok ? (off ? '' : 'checked') : 'disabled'}><span>🎁 <b>Hediye hakkı var:</b> ${esc(st.gift)} ücretsiz${ok ? '' : ' <small>(saç kesimi seçilince eklenebilir)</small>'}</span></label>`;
    } else host.innerHTML = `<p class="loy">🎁 Sadakat: bu, müşterinin ${st.visits % st.every + 1}. gelişi · ${st.every}. gelişte ${esc(st.gift)} hediye</p>`;
  };
  const load = async () => {
    const my = ++seq, r = await status(phoneEl.value);
    if (my === seq) { st = r; draw(); }
  };
  host.addEventListener('change', e => { if (e.target.matches('[data-loyg]')) off = !e.target.checked; });
  phoneEl.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(load, 350); });
  phoneEl.addEventListener('change', load);
  return {
    gift: () => !!(st && st.avail > 0 && hasHair() && host.querySelector('[data-loyg]')?.checked),
    redraw: draw, load, reset: () => { seq++; st = null; off = false; draw(); },
  };
}

// Memnuniyet mesajına eklenen satır (adisyon kapandıktan sonraki duruma göre). gifted: bu adisyonda hediye verildi
export async function loyLine(phone, gifted = false) {
  const st = await status(phone);
  if (!st || !st.active) return '';
  if (gifted && st.avail < 1) return '\n\n🎁 Hediyenizi aldınız, yeni kartınız başladı!';
  if (st.avail > 0) return `\n\n🎁 Bir sonraki gelişinizde ${st.gift} bizden hediye!`;
  const n = st.visits % st.every;
  return n ? `\n\n🎁 Sadakat kartınız: ${n}/${st.every}. ${st.every}. gelişinizde ${st.gift} bizden hediye.` : '';
}

// Açık adisyonların durumu: Map(ticket_id → satır)
export const loyOpen = async () => {
  try { return new Map((await must(sb.rpc('loyalty_open'))).map(r => [r.ticket_id, r])); } catch { return new Map(); }
};

// Açık adisyon kartındaki satır
export function loyTag(lo, tid) {
  const r = lo && lo.get(tid);
  if (!r) return '';
  if (r.has_gift) return `<p class="loy on">🎁 Hediye eklendi <button class="linkdel" type="button" data-rmgift="${tid}">kaldır</button></p>`;
  if (r.avail > 0 && r.eligible) return `<p class="loy on"><span>🎁 <b>Hediye hakkı var</b></span><button class="btn sm" type="button" data-addgift="${tid}">🎁 Hediye ekle</button></p>`;
  if (r.avail > 0) return '<p class="loy">🎁 Hediye hakkı var (saç kesimi eklenince verilebilir)</p>';
  return `<p class="loy">🎁 ${r.visits % r.every + 1}. geliş · ${r.every}. gelişte hediye</p>`;
}

// Açık adisyonda hediye ekle / kaldır düğmeleri. İşlendiyse true döner.
export async function loyClick(e, onErr) {
  const a = e.target.closest('[data-addgift]'), r = e.target.closest('[data-rmgift]');
  if (!a && !r) return false;
  (a || r).disabled = true;
  try { await must(sb.rpc(a ? 'add_gift' : 'remove_gift', { p_ticket: (a || r).dataset[a ? 'addgift' : 'rmgift'] })); }
  catch (err) { onErr(err); (a || r).disabled = false; return 'err'; }
  return true;
}
