// Yedek indir: tüm kayıtları tek bir Excel dosyasına (her tablo ayrı sayfa) yazar.
// Yalnızca yönetim panelinden, ihtiyaç anında yüklenir.
import { zipSync, strToU8 } from 'fflate';
import { sb, must } from './lib.js';

// PostgREST bir istekte en çok 1000 satır döndürür: sayfa sayfa çek
async function all(table, select = '*', order = 'id') {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await must(sb.from(table).select(select).order(order).range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

const tr = v => (v ? new Date(v).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) : '');
const gun = v => (v ? v.split('-').reverse().join('.') : '');
const evet = v => (v ? 'Evet' : 'Hayır');

const x = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const col = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
function sheetXml(head, rows) {
  const cell = (v, r, c) => {
    const ref = col(c) + r;
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    if (v === null || v === undefined || v === '') return '';
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  };
  const line = (vals, r, bold) => `<row r="${r}">${vals.map((v, c) => bold ? cell(v, r, c).replace('<c ', '<c s="1" ') : cell(v, r, c)).join('')}</row>`;
  const widths = head.map((h, c) => Math.min(45, Math.max(8, String(h).length + 2, ...rows.slice(0, 200).map(r => String(r[c] ?? '').length + 1))));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${line(head, 1, true)}${rows.map((r, i) => line(r, i + 2)).join('')}</sheetData></worksheet>`;
}
function xlsx(sheets) {
  const f = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
  sheets.forEach((s, i) => { f[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s.head, s.rows); });
  const files = {}; for (const [k, v] of Object.entries(f)) files[k] = strToU8(v);
  return zipSync(files, { level: 6 });
}

export async function backup() {
  const [staff, services, tickets, items, appts, exps, advs, dps, notes, closings, debts, prods] = await Promise.all([
    all('staff', 'id,name,title,email,active,start_time,end_time,off_day'),
    all('services', 'id,name,price,price_max,duration,active'),
    all('tickets'),
    all('ticket_items'),
    all('appointments'),
    all('expenses'),
    all('advances'),
    all('debt_payments'),
    all('customer_notes', '*', 'key'),
    all('day_closings', '*', 'day'),
    must(sb.rpc('debt_list')),
    must(sb.rpc('product_list')).catch(() => []),
  ]);
  const sn = id => (staff.find(s => s.id === id) || {}).name || '';
  const byT = new Map(); for (const i of items) { if (!byT.has(i.ticket_id)) byT.set(i.ticket_id, []); byT.get(i.ticket_id).push(i); }
  const tsort = (a, b) => (a.opened_at < b.opened_at ? 1 : -1);
  const sheets = [
    { name: 'Adisyonlar', head: ['Açılış', 'Kapanış', 'Durum', 'Müşteri', 'Telefon', 'Mesaj izni', 'Berber', 'Hizmetler', 'Liste tutarı', 'Tutar', 'Ödeme', 'Düzeltildi', 'Kayıt no'],
      rows: [...tickets].sort(tsort).map(t => { const L = byT.get(t.id) || [];
        return [tr(t.opened_at), tr(t.closed_at), t.status === 'closed' ? 'Kapalı' : 'Açık', t.customer_name, t.phone, evet(t.consent), sn(t.staff_id), L.map(i => i.service_name).join(', '),
          L.reduce((a, i) => a + (i.list_price || 0), 0), L.reduce((a, i) => a + (i.price || 0), 0), t.pay || '', t.edited_at ? tr(t.edited_at) : '', t.id]; }) },
    { name: 'Adisyon kalemleri', head: ['Adisyon kayıt no', 'Hizmet / ürün', 'Tür', 'Liste fiyatı', 'Alınan fiyat'],
      rows: items.map(i => [i.ticket_id, i.service_name, i.product_id ? 'Ürün' : 'Hizmet', i.list_price, i.price]) },
    { name: 'Randevular', head: ['Gün', 'Saat', 'Müşteri', 'Telefon', 'Hizmet', 'Berber', 'Süre (dk)', 'Durum', 'Mesaj izni', 'Oluşturulma', 'Kayıt no'],
      rows: [...appts].sort((a, b) => (a.day + a.at < b.day + b.at ? 1 : -1)).map(a => [gun(a.day), (a.at || '').slice(0, 5), a.customer_name, a.phone, a.service_name, sn(a.staff_id), a.duration,
        { approved: 'Onaylı', pending: 'Onay bekliyor', cancelled: 'İptal', rejected: 'Reddedildi', noshow: 'Gelmedi' }[a.status] || a.status, evet(a.consent), tr(a.created_at), a.id]) },
    { name: 'Giderler', head: ['Gün', 'Kategori', 'Açıklama', 'Tutar', 'Ödeme', 'Kayıt no'],
      rows: [...exps].sort((a, b) => (a.day < b.day ? 1 : -1)).map(e => [gun(e.day), e.category, e.note, e.amount, e.pay, e.id]) },
    { name: 'Avanslar', head: ['Gün', 'Çalışan', 'Not', 'Tutar', 'Ödeme', 'Kayıt no'],
      rows: [...advs].sort((a, b) => (a.day < b.day ? 1 : -1)).map(v => [gun(v.day), sn(v.staff_id), v.note, v.amount, v.pay, v.id]) },
    { name: 'Açık borçlar', head: ['Müşteri', 'Telefon', 'Kalan borç', 'Adisyon sayısı', 'İlk borç'],
      rows: debts.map(d => [d.name, d.phone, d.debt, d.tickets, tr(d.since)]) },
    { name: 'Borç tahsilatları', head: ['Tarih', 'Müşteri telefonu (anahtar)', 'Tutar', 'Ödeme', 'Kayıt no'],
      rows: [...dps].sort((a, b) => (a.paid_at < b.paid_at ? 1 : -1)).map(p => [tr(p.paid_at), p.key, p.amount, p.pay, p.id]) },
    { name: 'Müşteri notları', head: ['Müşteri telefonu (anahtar)', 'Not', 'Güncellenme'],
      rows: notes.map(n => [n.key, n.note, tr(n.updated_at)]) },
    { name: 'Gün kapanışları', head: ['Gün', 'Kapanış', 'Ciro', 'Nakit', 'Kart', 'Gider', 'Kasada olması gereken'],
      rows: [...closings].reverse().map(c => [gun(c.day), tr(c.closed_at), c.totals?.total, c.totals?.cash, c.totals?.card, c.totals?.exp_total, c.totals?.cash_net]) },
    { name: 'Hizmetler', head: ['Hizmet', 'Fiyat', 'En fazla', 'Süre (dk)', 'Aktif'],
      rows: services.map(s => [s.name, s.price, s.price_max, s.duration, evet(s.active)]) },
    { name: 'Ürünler', head: ['Ürün', 'Satış fiyatı', 'Alış fiyatı', 'Stok', 'Aktif'],
      rows: prods.map(p => [p.name, p.price, p.cost, p.stock, evet(p.active)]) },
    { name: 'Çalışanlar', head: ['Ad', 'Unvan', 'E-posta', 'Aktif'],
      rows: staff.map(s => [s.name, s.title, s.email, evet(s.active)]) },
  ];
  const blob = new Blob([xlsx(sheets)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const d = new Date(), name = `THL-yedek-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.xlsx`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return { name, counts: { adisyon: tickets.length, randevu: appts.length, gider: exps.length, avans: advs.length } };
}
