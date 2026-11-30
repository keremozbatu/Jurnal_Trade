/**
 * Backend opsional Jurnal Trading: simpan trade ke Google Sheet.
 * Pasang: buka Google Sheet baru > Extensions > Apps Script > tempel file ini.
 * Ganti TOKEN, lalu Deploy > New deployment > Web app
 *   Execute as: Me, Who has access: Anyone.
 * Salin URL /exec ke tab Pengaturan di web, isi token yang sama.
 */
const TOKEN = 'GANTI-DENGAN-TOKEN-RAHASIA';
const SHEET = 'trades';
const HEAD = ['id', 'updatedAt', 'date', 'pair', 'side', 'mode', 'status', 'pnl', 'r', 'warnings', 'json'];

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) { sh = ss.insertSheet(SHEET); sh.appendRow(HEAD); sh.setFrozenRows(1); }
  return sh;
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet(e) {
  if ((e.parameter.token || '') !== TOKEN) return out_({ ok: false, error: 'token salah' });
  const v = sheet_().getDataRange().getValues().slice(1);
  return out_({ ok: true, trades: v.filter(r => r[0]).map(r => JSON.parse(r[10])) });
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'body bukan JSON' }); }
  if (b.token !== TOKEN) return out_({ ok: false, error: 'token salah' });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheet_();
    const vals = sh.getDataRange().getValues();
    const idx = {}; vals.forEach((r, i) => { if (i && r[0]) idx[r[0]] = i + 1; });
    if (b.action === 'upsert') {
      const add = [];
      (b.trades || []).forEach(t => {
        const row = [t.id, t.updatedAt, t.date, t.pair, t.side, t.mode, t.status, t.pnl, t.r,
          (t.warnings || []).map(w => w.bias + ':' + w.lvl).join(' '), JSON.stringify(t)];
        if (idx[t.id]) sh.getRange(idx[t.id], 1, 1, row.length).setValues([row]); else add.push(row);
      });
      if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, HEAD.length).setValues(add);
    } else if (b.action === 'delete') {
      (b.ids || []).map(id => idx[id]).filter(Boolean).sort((a, c) => c - a).forEach(r => sh.deleteRow(r));
    } else return out_({ ok: false, error: 'action tidak dikenal' });
    return out_({ ok: true, count: Math.max(sh.getLastRow() - 1, 0) });
  } finally { lock.releaseLock(); }
}
