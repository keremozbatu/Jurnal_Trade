/**
 * Backend opsional Jurnal Trading: simpan trade ke Google Sheet (rapi, siap cetak).
 * Pasang:
 *  1. Google Sheet baru > Extensions > Apps Script > hapus isi Code.gs, tempel file ini.
 *  2. Ganti TOKEN di bawah (min 16 karakter, bebas). Save.
 *  3. Pilih fungsi "setup" > Run > izinkan akses (sekali). Sheet "Jurnal" & "Ringkasan" dibuat.
 *  4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Deploy.
 *  5. Salin URL /exec + token ke tab Pengaturan di web.
 */
const TOKEN = 'GANTI-DENGAN-TOKEN-RAHASIA';
const SHEET_ID = '';  // kosong = script menempel di Sheet; isi ID Sheet bila script berdiri sendiri
function ss_() { return SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActive(); }

const SH_J = 'Jurnal', SH_R = 'Ringkasan';
const JUDUL = 'Jurnal Trading Crypto';
const HR = 3;                     // baris header (judul baris 1, kosong baris 2)
const FONT = 'Arial', TEKS = '#262626', FILL = '#D9D9D9', GARIS = '#7F7F7F';

// [header, fungsi ambil nilai dari trade, format angka, lebar px]
const L = {
  side: { long: 'Long', short: 'Short' }, mode: { paper: 'Paper', real: 'Real' },
  status: { open: 'Open', closed: 'Closed', avoided: 'Dihindari' },
  source: { sendiri: 'Analisa sendiri', medsos: 'Medsos/grup', teman: 'Teman', berita: 'Berita' },
  emotion: { tenang: 'Tenang', yakin: 'Sangat yakin', fomo: 'Takut ketinggalan', kesal: 'Kesal habis rugi', ragu: 'Ragu' },
  bias: { loss: 'Loss aversion', over: 'Overconfidence', fomo: 'FOMO', conf: 'Confirmation', anch: 'Anchoring', rec: 'Recency', sunk: 'Sunk cost', gamb: "Gambler's fallacy" }
};
const W = t => t.warnings || [];
const COLS = [
  ['No', t => '', '0', 40],
  ['Tanggal', t => t.date, 'yyyy-mm-dd', 90],
  ['Pair', t => t.pair, '@', 90],
  ['Arah', t => L.side[t.side] || t.side, '@', 55],
  ['Mode', t => L.mode[t.mode] || t.mode, '@', 55],
  ['Pasar', t => t.market === 'futures' ? 'Futures' : 'Spot', '@', 65],
  ['Leverage', t => t.lev || 1, '0"x"', 70],
  ['Status', t => L.status[t.status] || t.status, '@', 75],
  ['Entry', t => t.entry, '#,##0.00######', 90],
  ['SL', t => t.sl, '#,##0.00######', 90],
  ['TP', t => t.tp, '#,##0.00######', 90],
  ['Likuidasi', t => t.liq, '#,##0.00######', 90],
  ['Size (USDT)', t => t.size, '#,##0.00', 85],
  ['Margin (USDT)', t => t.margin != null ? t.margin : t.size, '#,##0.00', 95],
  ['Risiko (USDT)', t => t.risk, '#,##0.00', 90],
  ['Risiko (%)', t => t.riskPct, '0.00', 75],
  ['R:R', t => t.rr, '0.00', 50],
  ['Setup', t => t.setup, '@', 140],
  ['Alasan masuk', t => t.reason, '@', 220],
  ['Bisa salah karena', t => t.wrong, '@', 220],
  ['Sumber ide', t => L.source[t.source] || t.source, '@', 105],
  ['Emosi', t => L.emotion[t.emotion] || t.emotion, '@', 115],
  ['Ubah 7 hari (%)', t => t.chg7d, '0.00', 95],
  ['Warning tinggi', t => W(t).filter(w => w.lvl === 'high').length, '0', 95],
  ['Warning sedang', t => W(t).filter(w => w.lvl === 'med').length, '0', 100],
  ['Bias', t => [...new Set(W(t).map(w => L.bias[w.bias] || w.bias))].join(', '), '@', 220],
  ['Alasan override', t => t.override, '@', 200],
  ['Tgl exit', t => t.exitDate, 'yyyy-mm-dd', 90],
  ['Harga exit', t => t.exitPrice, '#,##0.00######', 90],
  ['P/L (USDT)', t => t.pnl, '#,##0.00', 85],
  ['Fee (USDT)', t => t.fee, '#,##0.00', 80],
  ['Funding (USDT)', t => t.funding, '#,##0.00', 100],
  ['R', t => t.r, '0.00', 50],
  ['Lama tahan (hari)', t => t.holdDays, '0', 110],
  ['SL digeser', t => t.status === 'closed' ? (t.slMoved ? 'Ya' : 'Tidak') : '', '@', 75],
  ['Catatan exit', t => t.exitNote, '@', 200],
  ['ID', t => t.id, '@', 105],
  ['Diperbarui', t => t.updatedAt, '@', 150],
  ['json', t => JSON.stringify(t), '@', 60]
];
const NC = COLS.length, CJ = NC;                       // kolom json (disembunyikan)
const col = name => COLS.findIndex(c => c[0] === name) + 1;
const letter = n => { let s = ''; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; } return s; };

/* ---------- setup sekali ---------- */
function setup() {
  const ss = ss_();
  let sh = ss.getSheetByName(SH_J) || ss.insertSheet(SH_J, 0);
  sh.getRange(1, 1).setValue(JUDUL).setFontFamily(FONT).setFontSize(12).setFontWeight('bold').setFontColor(TEKS);
  const h = sh.getRange(HR, 1, 1, NC);
  h.setValues([COLS.map(c => c[0])]).setFontFamily(FONT).setFontSize(10).setFontWeight('bold').setFontColor(TEKS)
   .setBackground(FILL).setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(false)
   .setBorder(true, true, true, true, true, true, GARIS, SpreadsheetApp.BorderStyle.SOLID);
  COLS.forEach((c, i) => sh.setColumnWidth(i + 1, c[3]));
  sh.setFrozenRows(HR); sh.setFrozenColumns(3);
  sh.setHiddenGridlines(true); sh.hideColumns(CJ);
  ['Sheet1', 'Lembar1'].forEach(nm => { const s1 = ss.getSheetByName(nm); if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1); });
  ringkasan_();
  rapikan_(sh);
}

function ringkasan_() {
  const ss = ss_();
  const sh = ss.getSheetByName(SH_R) || ss.insertSheet(SH_R);
  sh.clear();
  const r0 = HR + 1, rg = n => `${SH_J}!${letter(col(n))}${r0}:${letter(col(n))}`;
  const ST = rg('Status'), MD = rg('Mode'), PL = rg('P/L (USDT)'), RR = rg('R'), HD = rg('Lama tahan (hari)'), SG = rg('SL digeser');
  const k = m => `${MD},"${m}"`;                       // "*" = semua mode
  const n = m => `COUNTIFS(${ST},"Closed",${k(m)})`;
  const rows = [
    ['Trade closed', m => `=${n(m)}`, '0'],
    ['Trade open', m => `=COUNTIFS(${ST},"Open",${k(m)})`, '0'],
    ['Trade dihindari', m => `=COUNTIFS(${ST},"Dihindari",${k(m)})`, '0'],
    ['Total P/L (USDT)', m => `=SUMIFS(${PL},${ST},"Closed",${k(m)})`, '#,##0.00'],
    ['Expectancy (USDT/trade)', m => `=IFERROR(SUMIFS(${PL},${ST},"Closed",${k(m)})/${n(m)},"")`, '#,##0.00'],
    ['Rata-rata R', m => `=IFERROR(AVERAGEIFS(${RR},${ST},"Closed",${k(m)}),"")`, '0.00'],
    ['Profit factor', m => `=IFERROR(SUMIFS(${PL},${ST},"Closed",${k(m)},${PL},">0")/-SUMIFS(${PL},${ST},"Closed",${k(m)},${PL},"<0"),"")`, '0.00'],
    ['Win rate (%)', m => `=IFERROR(COUNTIFS(${ST},"Closed",${k(m)},${PL},">0")/${n(m)}*100,"")`, '0.0'],
    ['Lama tahan rugi (hari)', m => `=IFERROR(AVERAGEIFS(${HD},${ST},"Closed",${k(m)},${PL},"<=0"),"")`, '0.0'],
    ['Lama tahan untung (hari)', m => `=IFERROR(AVERAGEIFS(${HD},${ST},"Closed",${k(m)},${PL},">0"),"")`, '0.0'],
    ['SL digeser (trade)', m => `=COUNTIFS(${SG},"Ya",${k(m)})`, '0']
  ];
  sh.getRange(1, 1).setValue('Ringkasan Jurnal Trading').setFontFamily(FONT).setFontSize(12).setFontWeight('bold').setFontColor(TEKS);
  const head = ['Ukuran', 'Semua', 'Paper', 'Real'];
  sh.getRange(HR, 1, 1, 4).setValues([head]).setBackground(FILL).setFontWeight('bold').setHorizontalAlignment('center');
  const body = rows.map(r => [r[0], r[1]('*'), r[1]('Paper'), r[1]('Real')]);
  // label via setValues; rumus ditulis koma, bila Sheet ber-locale ';' otomatis ditulis ulang pakai ';'
  sh.getRange(HR + 1, 1, body.length, 1).setValues(body.map(b => [b[0]]));
  const fr = sh.getRange(HR + 1, 2, body.length, 3), fm = body.map(b => b.slice(1));
  fr.setFormulas(fm); SpreadsheetApp.flush();
  if (fr.getDisplayValues().some(r => r.some(v => v === '#ERROR!')))   // locale pemisah ';' (mis. Indonesia)
    fr.setFormulas(fm.map(r => r.map(f => f.replace(/("[^"]*")|,/g, (m, q) => q || ';'))));
  rows.forEach((r, i) => sh.getRange(HR + 1 + i, 2, 1, 3).setNumberFormat(r[2]).setHorizontalAlignment('right'));
  const all = sh.getRange(HR, 1, body.length + 1, 4);
  all.setFontFamily(FONT).setFontSize(10).setFontColor(TEKS)
     .setBorder(true, true, true, true, true, true, GARIS, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(HR + 1, 1, body.length, 1).setHorizontalAlignment('left');
  sh.setColumnWidth(1, 190); [2, 3, 4].forEach(c => sh.setColumnWidth(c, 95));
  sh.setHiddenGridlines(true);
}

/* ---------- format isi ---------- */
function rapikan_(sh) {
  const last = sh.getLastRow(), n = last - HR;
  if (n < 1) return;
  // urut tanggal, lalu ID; nomor ulang
  sh.getRange(HR + 1, 1, n, NC).sort([{ column: col('Tanggal'), ascending: true }, { column: col('ID'), ascending: true }]);
  sh.getRange(HR + 1, 1, n, 1).setValues([...Array(n)].map((_, i) => [i + 1]));
  const body = sh.getRange(HR + 1, 1, n, NC);
  body.setFontFamily(FONT).setFontSize(10).setFontWeight('normal').setFontColor(TEKS).setBackground(null)
      .setVerticalAlignment('middle').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP)
      .setBorder(true, true, true, true, true, true, GARIS, SpreadsheetApp.BorderStyle.SOLID);
  body.setNumberFormats([...Array(n)].map(() => COLS.map(c => c[2])));
  body.setHorizontalAlignments([...Array(n)].map(() => COLS.map((c, i) => i === 0 ? 'center' : c[2] === '@' ? 'left' : 'right')));
}

/* ---------- web app ---------- */
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function sheet_() { const sh = ss_().getSheetByName(SH_J); if (!sh) { setup(); return ss_().getSheetByName(SH_J); } return sh; }
function idx_(sh) {
  const n = sh.getLastRow() - HR, m = {};
  if (n > 0) sh.getRange(HR + 1, col('ID'), n, 1).getValues().forEach((r, i) => { if (r[0]) m[r[0]] = HR + 1 + i; });
  return m;
}

// format dulu, baru isi: kolom teks tetap teks (ID/waktu/json tidak diubah jadi tanggal/angka)
function put_(rg, rows) { rg.setNumberFormats(rows.map(() => COLS.map(c => c[2]))); rg.setValues(rows); }

function doGet(e) {
  if ((e.parameter.token || '') !== TOKEN) return out_({ ok: false, error: 'token salah' });
  const sh = sheet_(), n = sh.getLastRow() - HR;
  const v = n > 0 ? sh.getRange(HR + 1, CJ, n, 1).getValues() : [];
  return out_({ ok: true, trades: v.filter(r => r[0]).map(r => JSON.parse(r[0])) });
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'body bukan JSON' }); }
  if (b.token !== TOKEN) return out_({ ok: false, error: 'token salah' });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheet_(), idx = idx_(sh);
    if (b.action === 'upsert') {
      const add = [];
      (b.trades || []).forEach(t => {
        const row = COLS.map(c => { const v = c[1](t); return v == null ? '' : v; });
        if (idx[t.id]) put_(sh.getRange(idx[t.id], 1, 1, NC), [row]); else add.push(row);
      });
      if (add.length) put_(sh.getRange(sh.getLastRow() + 1, 1, add.length, NC), add);
    } else if (b.action === 'delete') {
      (b.ids || []).map(id => idx[id]).filter(Boolean).sort((a, c) => c - a).forEach(r => sh.deleteRow(r));
    } else return out_({ ok: false, error: 'action tidak dikenal' });
    rapikan_(sh);
    return out_({ ok: true, count: Math.max(sh.getLastRow() - HR, 0) });
  } finally { lock.releaseLock(); }
}
