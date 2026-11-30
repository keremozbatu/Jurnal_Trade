'use strict';
/* ============ Penyimpanan ============ */
const LS_T = 'jt_trades_v1', LS_S = 'jt_settings_v1';
const DEF = { modal: 1000, maxRisk: 1, fee: 0.1, maxTrades7d: 5, slPct: 1, rrTarget: 2, feeFut: 0.05, lev: 5, mmr: 0.5, gasUrl: '', gasToken: '' };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('Gagal simpan ke browser: ' + e.message); return false; } };
let S = Object.assign({}, DEF, lsGet(LS_S, {}));
let T = lsGet(LS_T, []);
const saveT = () => lsSet(LS_T, T);

/* ============ Util ============ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { if (v === '' || v == null) return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const f = (v, d = 2) => v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
const fp = v => { if (v == null) return '—'; const a = Math.abs(v); return f(v, a >= 100 ? 2 : a >= 1 ? 4 : 6); };
const sgn = v => v == null ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '';
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const dayDiff = (a, b) => (new Date(a + 'T00:00:00') - new Date(b + 'T00:00:00')) / 864e5;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const QUOTES = ['FDUSD', 'USDT', 'USDC', 'BUSD', 'BTC', 'ETH', 'BNB'];
const normPair = p => { p = String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (p && !QUOTES.some(q => p.length > q.length && p.endsWith(q))) p += 'USDT'; return p; };
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3500); }

/* ============ Definisi 8 bias ============ */
const BIAS = {
  loss: { nama: 'Loss aversion / disposition',
    awam: 'Rasa sakit rugi terasa ~2× lebih besar dari senangnya untung. Akibatnya posisi rugi ditahan ("nanti balik"), SL digeser, posisi untung buru-buru ditutup.',
    tangkal: 'Pasang SL sebelum masuk dan jangan digeser menjauh. Ukur hasil dalam R, bukan rupiah. Jeda dulu setelah rugi.' },
  over: { nama: 'Overconfidence',
    awam: 'Merasa lebih jago dari kenyataan, apalagi setelah beberapa kali menang. Size membesar, frekuensi trade naik, risiko diremehkan.',
    tangkal: 'Patuh batas risiko % per trade dan batas jumlah trade. Size dihitung dari jarak SL, bukan dari rasa yakin.' },
  fomo: { nama: 'FOMO / herding',
    awam: 'Ikut-ikutan karena takut ketinggalan: harga sudah lari jauh atau ramai di medsos/grup. Biasanya masuk di dekat puncak.',
    tangkal: 'Hanya masuk dari setup sendiri yang tertulis. Kalau harga sudah lari, tunggu pullback atau lewatkan; peluang lain selalu ada.' },
  conf: { nama: 'Confirmation bias',
    awam: 'Hanya mencari info yang mendukung keputusan, mengabaikan tanda bahaya.',
    tangkal: 'Tulis alasan masuk dan minimal satu skenario konkret yang membuat trade salah, plus level harga invalidasinya.' },
  anch: { nama: 'Anchoring',
    awam: 'Menilai harga dari patokan lama (ATH, harga beli dulu, angka bulat), bukan dari kondisi pasar sekarang.',
    tangkal: 'Nilai dari struktur harga sekarang dan rencana SL/TP. "Sudah turun 50% dari ATH" bukan alasan murah.' },
  rec: { nama: 'Recency bias',
    awam: 'Kejadian beberapa hari terakhir dianggap akan terus berlanjut, padahal sampel sangat pendek.',
    tangkal: 'Lihat konteks timeframe lebih panjang dan data riwayat setup, bukan 2–3 candle terakhir.' },
  sunk: { nama: 'Sunk cost / averaging down',
    awam: 'Menambah posisi yang sedang rugi supaya "harga rata-rata turun". Rugi kecil berubah jadi rugi besar.',
    tangkal: 'Posisi rugi tidak ditambah. Kalau tesis masih valid, buat trade baru dengan SL & size sendiri, bukan menambal.' },
  gamb: { nama: "Gambler's fallacy / illusion of control",
    awam: 'Merasa "sudah waktunya" berbalik setelah beberapa candle searah, atau merasa bisa mengendalikan hasil acak.',
    tangkal: 'Pasar tidak punya ingatan. Masuk hanya bila setup terpenuhi; tiap trade adalah satu sampel dari distribusi.' }
};
const BIAS_KEYS = Object.keys(BIAS);

/* ============ Hitung risiko ============ */
function calc(d, s = S) {
  const r = {};
  if (d.entry > 0 && d.size > 0) {
    r.qty = d.size / d.entry;
    if (d.market === 'futures') {
      const lev = d.lev > 0 ? d.lev : 1;
      r.margin = d.size / lev; r.marginPct = r.margin / s.modal * 100;
      // perkiraan likuidasi isolated (tanpa fee & funding): long e×(1−1/lev+mmr), short e×(1+1/lev−mmr)
      r.liq = d.side === 'long' ? d.entry * (1 - 1 / lev + s.mmr / 100) : d.entry * (1 + 1 / lev - s.mmr / 100);
      if (r.liq <= 0) r.liq = null; else r.liqDist = Math.abs(d.entry - r.liq) / d.entry;
    }
    if (d.sl > 0) {
      r.slDist = Math.abs(d.entry - d.sl) / d.entry;            // fraksi
      r.riskPrice = d.size * r.slDist;                            // USDT, tanpa fee
      const L = pnlOf(d, d.sl, s);                                // kena SL: rugi bersih incl. fee masuk+keluar
      r.feeRT = L.fee; r.lossSl = L.pnl; r.risk = -L.pnl;
      r.riskPct = r.risk / s.modal * 100;
      r.maxSize = (s.modal * s.maxRisk / 100) / (r.slDist + feeRate(d, s) / 100 * (1 + d.sl / d.entry));
      r.slWrong = d.side === 'long' ? d.sl >= d.entry : d.sl <= d.entry;
    }
    if (d.tp > 0) {
      r.tpWrong = d.side === 'long' ? d.tp <= d.entry : d.tp >= d.entry;
      if (d.sl > 0 && d.entry !== d.sl) r.rr = Math.abs(d.tp - d.entry) / Math.abs(d.entry - d.sl);
      const G = pnlOf(d, d.tp, s); r.gainTp = G.pnl;              // kena TP: untung bersih incl. fee
      if (r.risk > 0) r.rrNet = r.gainTp / r.risk;
    }
  }
  return r;
}
function feeRate(t, s = S) { return t.feeRate != null ? t.feeRate : (t.market === 'futures' ? s.feeFut : s.fee); }
function pnlOf(t, exit, s = S) {
  const gross = t.side === 'long' ? t.size * (exit - t.entry) / t.entry : t.size * (t.entry - exit) / t.entry;
  const fee = (t.size + t.size * exit / t.entry) * feeRate(t, s) / 100;
  return { gross, fee, pnl: gross - fee };
}

/* ============ Aturan warning ============ */
const W = (bias, lvl, msg, tip) => ({ bias, lvl, msg, tip });
const active = () => T.filter(t => t.status !== 'avoided');
const closedSorted = (list = T) => list.filter(t => t.status === 'closed').sort((a, b) => (a.exitDate + a.closedAt).localeCompare(b.exitDate + b.closedAt));

function evaluate(d, trades = T, s = S) {
  const w = [], c = calc(d, s);
  const closed = closedSorted(trades);
  const last = closed.slice(-3);
  // --- loss aversion
  if (!(d.sl > 0)) w.push(W('loss', 'high', 'Tanpa stop loss', 'Tentukan level invalidasi dan pasang SL sebelum masuk.'));
  else if (c.slWrong) w.push(W('loss', 'high', 'SL di sisi yang salah dari entry', 'Long: SL di bawah entry. Short: SL di atas entry.'));
  if (c.rr != null && c.rr < 1) w.push(W('loss', 'med', `R:R ${f(c.rr)} (< 1)`, 'Cari TP yang realistis ≥ 1R, atau lewatkan trade ini.'));
  if (c.liq != null && d.sl > 0 && !c.slWrong && (d.side === 'long' ? d.sl <= c.liq : d.sl >= c.liq))
    w.push(W('loss', 'high', `Likuidasi ≈ ${fp(c.liq)} kena sebelum SL ${fp(d.sl)}`, 'Turunkan leverage atau rapatkan SL sampai SL jauh sebelum harga likuidasi.'));
  if (c.tpWrong) w.push(W('loss', 'med', 'TP di sisi yang salah dari entry', 'Periksa lagi arah dan level TP.'));
  const l2 = closed.slice(-2);
  if (l2.length === 2 && l2.every(t => t.pnl < 0) && d.emotion === 'kesal')
    w.push(W('loss', 'high', '2 trade terakhir rugi dan kamu sedang kesal → rawan revenge trade', 'Berhenti minimal 1 hari. Tulis evaluasi 2 trade rugi itu dulu.'));
  const lastLoss = [...closed].reverse().find(t => t.pnl < 0);
  if (lastLoss && d.date) { const dd = dayDiff(d.date, lastLoss.exitDate); if (dd >= 0 && dd <= 1) w.push(W('loss', 'med', `Masuk ${dd === 0 ? 'di hari yang sama' : '1 hari'} setelah rugi (${lastLoss.pair})`, 'Pastikan ini setup terencana, bukan ingin cepat balik modal.')); }
  // --- overconfidence
  if (c.riskPct != null && c.riskPct > s.maxRisk) w.push(W('over', 'high', `Risiko ${f(c.riskPct)}% modal > batas ${f(s.maxRisk)}%`, `Kecilkan size ke ≤ ${f(c.maxSize)} USDT atau rapatkan SL secara wajar.`));
  if (last.length === 3 && last.every(t => t.pnl > 0)) {
    const sizes = active().map(t => t.size).filter(x => x > 0);
    const avg = sizes.length ? sizes.reduce((a, b) => a + b, 0) / sizes.length : 0;
    if (avg && d.size > 1.5 * avg) w.push(W('over', 'high', `3 menang beruntun dan size ${f(d.size / avg, 1)}× rata-rata`, 'Menang beruntun bukan bukti edge membesar. Kembali ke size standar.'));
  }
  if (d.date) {
    const n7 = active().filter(t => t.id !== d.id && t.date && dayDiff(d.date, t.date) >= 0 && dayDiff(d.date, t.date) < 7).length;
    if (n7 >= s.maxTrades7d) w.push(W('over', 'med', `Ini trade ke-${n7 + 1} dalam 7 hari (batas ${s.maxTrades7d})`, 'Overtrading menggerus modal lewat fee & keputusan buruk. Pilih hanya setup terbaik.'));
  }
  if (d.market === 'futures' && d.lev > 10) w.push(W('over', 'med', `Leverage tinggi (${f(d.lev, 0)}×)`, 'Leverage tidak mengubah risiko per trade bila size dari SL, tapi mendekatkan likuidasi dan menggoda size besar. Pakai leverage serendah mungkin.'));
  if (c.margin != null && c.margin > s.modal) w.push(W('over', 'high', `Margin ${f(c.margin)} USDT > modal ${f(s.modal)} USDT`, 'Kecilkan size atau naikkan leverage seperlunya saja.'));
  if (d.market !== 'futures' && d.size > s.modal) w.push(W('over', 'high', `Size ${f(d.size)} USDT > modal (spot tanpa leverage)`, 'Kecilkan size, atau pilih Futures bila memang pakai leverage.'));
  if (d.emotion === 'yakin') w.push(W('over', 'med', 'Merasa sangat yakin', 'Rasa yakin tidak menambah peluang. Cek lagi skenario salahnya.'));
  // --- fomo
  if (d.source === 'medsos' || d.source === 'teman') w.push(W('fomo', 'high', `Ide dari ${d.source === 'medsos' ? 'medsos/grup' : 'teman'}`, 'Verifikasi dengan setup sendiri. Kalau tidak cocok dengan aturanmu, lewatkan.'));
  if (d.emotion === 'fomo') w.push(W('fomo', 'high', 'Takut ketinggalan', 'Tunggu 1 candle harian. Kalau setup masih valid besok, baru masuk.'));
  if (d.chg7d != null) {
    if (d.side === 'long' && d.chg7d >= 20) w.push(W('fomo', 'med', `Long setelah naik ${f(d.chg7d, 1)}% dalam 7 hari`, 'Risiko masuk di pucuk. Tunggu pullback / konsolidasi.'));
    if (d.side === 'short' && d.chg7d <= -20) w.push(W('fomo', 'med', `Short setelah turun ${f(d.chg7d, 1)}% dalam 7 hari`, 'Risiko masuk di dasar. Tunggu pantulan / konsolidasi.'));
  }
  // --- confirmation
  if (!String(d.reason || '').trim()) w.push(W('conf', 'high', 'Alasan masuk kosong', 'Tulis alasan masuk spesifik (setup, level, pemicu).'));
  if (String(d.wrong || '').trim().length < 15) w.push(W('conf', 'med', '"Apa yang bisa bikin salah" belum diisi serius (< 15 karakter)', 'Tulis skenario konkret + level harga yang membatalkan tesis.'));
  // --- toggles
  if (d.tAnchor) w.push(W('anch', 'med', 'Menilai harga dari patokan lama', BIAS.anch.tangkal));
  if (d.tRecency) w.push(W('rec', 'med', 'Keputusan didorong kejadian beberapa hari terakhir', BIAS.rec.tangkal));
  if (d.tGambler) w.push(W('gamb', 'med', 'Merasa "sudah waktunya" berbalik', BIAS.gamb.tangkal));
  // --- sunk cost
  const pair = normPair(d.pair);
  const worse = trades.find(t => t.status === 'open' && t.id !== d.id && t.pair === pair && t.side === d.side && d.entry > 0 &&
    (d.side === 'long' ? d.entry < t.entry : d.entry > t.entry));
  if (worse) w.push(W('sunk', 'high', `Ada posisi ${pair} ${d.side} open di ${fp(worse.entry)}; entry baru lebih buruk → averaging down`, 'Jangan tambah posisi rugi. Tutup/biarkan SL lama bekerja.'));
  if (d.tAddLoser) w.push(W('sunk', 'high', 'Menambah posisi yang sedang rugi', BIAS.sunk.tangkal));
  return { w, c };
}

/* ============ Form checklist ============ */
const F = $('#f');
function readForm() {
  const g = n => F.elements[n];
  return {
    pair: normPair(g('pair').value), side: g('side').value, mode: g('mode').value, date: g('date').value,
    market: g('market').value, lev: g('market').value === 'futures' ? (num(g('lev').value) || 1) : 1,
    feeRate: g('market').value === 'futures' ? S.feeFut : S.fee,
    entry: num(g('entry').value), sl: num(g('sl').value), tp: num(g('tp').value), size: num(g('size').value),
    setup: g('setup').value.trim(), reason: g('reason').value.trim(), wrong: g('wrong').value.trim(),
    source: g('source').value, emotion: g('emotion').value, chg7d: num(g('chg7d').value),
    tAnchor: g('tAnchor').checked, tRecency: g('tRecency').checked, tGambler: g('tGambler').checked, tAddLoser: g('tAddLoser').checked,
    override: g('override').value.trim()
  };
}
function renderWarn(list, el) {
  if (!list.length) { el.innerHTML = '<p class="ok">✓ Tidak ada warning. Tetap patuhi rencana.</p>'; return; }
  el.innerHTML = list.map(x => `<div class="w ${x.lvl}"><div class="h"><span class="lvl ${x.lvl}">${x.lvl === 'high' ? '▲ TINGGI' : '● SEDANG'}</span><span class="muted">${esc(BIAS[x.bias].nama)}</span></div>
    <div class="msg">${esc(x.msg)}</div>
    <details><summary>Penjelasan & cara menangkal</summary><p>${esc(BIAS[x.bias].awam)}</p><p><b>Tangkal:</b> ${esc(x.tip || BIAS[x.bias].tangkal)}</p></details></div>`).join('');
}
function refresh() {
  const d = readForm(), { w, c } = evaluate(d);
  w.sort((a, b) => (a.lvl === 'high' ? 0 : 1) - (b.lvl === 'high' ? 0 : 1));
  renderWarn(w, $('#wList'));
  const nh = w.filter(x => x.lvl === 'high').length;
  $('#wCount').textContent = w.length ? `(${nh} tinggi, ${w.length - nh} sedang)` : '';
  $('#ovWrap').hidden = nh === 0;
  $('#wSum').innerHTML = w.length ? `<span class="lvl high">▲ ${nh} tinggi</span> <span class="lvl med">● ${w.length - nh} sedang</span> — detail di panel Warning bias` : '<span class="ok">✓ Tidak ada warning</span>';
  const paperDone = T.filter(t => t.status === 'closed' && t.mode === 'paper').length;
  $('#riskBox').innerHTML = `<h2>Risiko</h2><div class="kv">
    <span>Qty</span><b>${c.qty != null ? f(c.qty, 6) : '—'}</b>
    <span>Jarak SL</span><b>${c.slDist != null ? f(c.slDist * 100) + '%' : '—'}</b>
    <span>Potensi rugi (kena SL)</span><b class="${c.lossSl != null ? 'neg' : ''}">${c.lossSl != null ? f(c.lossSl) + ' USDT' : '—'}</b>
    <span>Potensi untung (kena TP)</span><b class="${c.gainTp != null ? 'pos' : ''}">${c.gainTp != null ? '+' + f(c.gainTp) + ' USDT (+' + f(c.gainTp / S.modal * 100) + '%)' : '—'}</b>
    <span>Fee (masuk + keluar di SL)</span><b>${c.feeRT != null ? f(c.feeRT) + ' USDT' : '—'}</b>
    <span>Risiko % modal (batas ${f(S.maxRisk, 1)}%)</span><b class="${c.riskPct > S.maxRisk ? 'neg' : ''}">${c.riskPct != null ? f(c.riskPct) + '%' : '—'}</b>
    <span>R:R harga / bersih fee</span><b>${c.rr != null ? f(c.rr) : '—'} / ${c.rrNet != null ? f(c.rrNet) : '—'}</b>
    ${d.market === 'futures' ? `<span>Margin (${f(d.lev, 0)}×)</span><b>${c.margin != null ? f(c.margin) + ' USDT (' + f(c.marginPct, 1) + '% modal)' : '—'}</b>
    <span>Likuidasi ≈ (isolated)</span><b class="${c.liq != null ? 'neg' : ''}">${c.liq != null ? fp(c.liq) + ' (' + f(c.liqDist * 100) + '%)' : '—'}</b>` : ''}
    <span>Size maks (risiko ${f(S.maxRisk, 1)}%)</span><b>${c.maxSize != null ? f(c.maxSize) + ' USDT' : '—'}</b>
  </div>
  <div class="note">${d.market === 'futures' ? 'Futures' : 'Spot'} · modal ${f(S.modal)} USDT · fee ${f(feeRate(d))}%/sisi${d.market === 'futures' ? ' · MMR ' + f(S.mmr) + '% · funding dicatat saat tutup' : ''} · paper closed: ${paperDone}/30${d.mode === 'real' && paperDone < 30 ? ' — <b class="neg">belum 30 trade paper, disarankan tetap paper</b>' : ''}</div>`;
  return { d, w, c };
}
/* ---- isi otomatis SL / TP / size ---- */
const rndP = (x, e) => +x.toFixed(e >= 100 ? 2 : e >= 1 ? 4 : e >= 0.01 ? 6 : 8);
function autoFill() {
  const g = n => F.elements[n];
  if (!g('auto').checked) { $('#autoInfo').textContent = 'Isi otomatis mati: SL, TP, size diisi manual.'; return; }
  const e = num(g('entry').value), p = num(g('slPct').value), rr = num(g('rrT').value);
  if (!(e > 0) || !(p > 0)) { $('#autoInfo').textContent = 'Isi entry (atau Ambil harga) → SL, TP, size terisi otomatis.'; return; }
  const dir = g('side').value === 'long' ? 1 : -1;
  g('sl').value = rndP(e * (1 - dir * p / 100), e);
  g('tp').value = rr > 0 ? rndP(e * (1 + dir * p / 100 * rr), e) : '';
  const fut = g('market').value === 'futures', lev = fut ? (num(g('lev').value) || 1) : 1, fr = fut ? S.feeFut : S.fee;
  let size = (S.modal * S.maxRisk / 100) / (p / 100 + fr / 100 * (2 - dir * p / 100)), cap = false;   // fee keluar dihitung di harga SL
  const capV = S.modal * lev;                               // spot: modal; futures: margin ≤ modal
  if (size > capV) { size = capV; cap = true; }
  g('size').value = Math.floor(size * 100) / 100;          // dibulatkan ke bawah → risiko tidak lewat batas
  $('#autoInfo').textContent = `SL ${f(p)}% · TP ${rr > 0 ? f(rr) + 'R = ' + f(p * rr) + '%' : '—'} · size = risiko ${f(S.maxRisk, 1)}% modal ÷ (jarak SL + fee 2 sisi)` +
    (cap ? (fut ? ` → dibatasi margin = modal (${f(lev, 0)}× → ${f(capV)} USDT)` : ` → dibatasi modal ${f(S.modal)} USDT (tanpa leverage)`) : '');
}
F.addEventListener('input', e => {
  const n = e.target.name;
  if (['sl', 'tp', 'size'].includes(n) && F.elements.auto.checked) { F.elements.auto.checked = false; autoFill(); }  // diketik manual → auto mati
  if (['entry', 'slPct', 'rrT', 'lev'].includes(n)) autoFill();
  refresh();
});
function setMarketUI() { const fut = F.elements.market.value === 'futures'; F.elements.lev.disabled = !fut; F.elements.lev.value = fut ? (num(F.elements.lev.value) > 1 ? F.elements.lev.value : S.lev) : 1; }
F.addEventListener('change', e => { if (e.target.name === 'market') setMarketUI(); if (['side', 'auto', 'market'].includes(e.target.name)) autoFill(); refresh(); });
function fillAutoDefaults() { F.elements.slPct.value = S.slPct; F.elements.rrT.value = S.rrTarget; F.elements.auto.checked = true; autoFill(); }

function validate(d, needPrice = true) {
  if (!d.pair) return 'Pair wajib diisi.';
  if (!d.date) return 'Tanggal wajib diisi.';
  if (needPrice) {
    if (!(d.entry > 0)) return 'Entry harus > 0.';
    if (!(d.size > 0)) return 'Size harus > 0.';
  }
  return '';
}
function resetForm() {
  const keep = { mode: F.elements.mode.value, market: F.elements.market.value, lev: F.elements.lev.value };
  F.reset(); F.elements.date.value = today(); F.elements.mode.value = keep.mode; F.elements.market.value = keep.market; F.elements.lev.value = keep.lev; setMarketUI(); fillAutoDefaults();
  $('#fErr').textContent = ''; $('#hargaInfo').textContent = 'Ambil harga = close candle harian terakhir (Binance, UTC) + perubahan 7 hari. Kalau gagal, isi manual.';
  refresh();
}
function buildTrade(d, w, c, status) {
  const now = new Date().toISOString();
  return Object.assign({}, d, { id: uid(), createdAt: now, updatedAt: now, status,
    warnings: w, risk: c.risk ?? null, riskPct: c.riskPct ?? null, rr: c.rr ?? null, margin: c.margin ?? null, liq: c.liq ?? null, funding: null,
    exitDate: '', exitPrice: null, exitNote: '', closedAt: '', pnl: null, r: null, holdDays: null, slMoved: false });
}
F.addEventListener('submit', e => {
  e.preventDefault();
  const { d, w, c } = refresh();
  const err = validate(d);
  if (err) { $('#fErr').textContent = err; return; }
  if (w.some(x => x.lvl === 'high') && d.override.length < 10) { $('#fErr').textContent = 'Ada warning TINGGI. Isi alasan override (min 10 karakter) atau tekan "Batal trade".'; F.elements.override.focus(); return; }
  const t = buildTrade(d, w, c, 'open');
  T.push(t); saveT(); sync('upsert', [t]);
  toast(`Trade ${t.pair} disimpan (${w.length} warning).`); resetForm(); renderJurnal();
});
$('#btnBatal').addEventListener('click', () => {
  const { d, w, c } = refresh();
  const err = validate(d, false);
  if (err) { $('#fErr').textContent = err; return; }
  const t = buildTrade(d, w, c, 'avoided');
  T.push(t); saveT(); sync('upsert', [t]);
  toast(`Dicatat sebagai "dihindari". Disiplin juga dihitung.`); resetForm(); renderJurnal();
});
$('#btnReset').addEventListener('click', resetForm);

/* ============ Harga Binance ============ */
async function klines(sym) {
  const urls = [`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=1d&limit=8`,
                `https://api.binance.com/api/v3/klines?symbol=${sym}&interval=1d&limit=8`];
  let last;
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: 'no-store' });
      const j = await r.json();
      if (r.ok && Array.isArray(j) && j.length >= 2) return j;
      last = new Error(j && j.msg ? j.msg : 'HTTP ' + r.status);
    } catch (e) { last = e; }
  }
  throw last || new Error('tidak ada data');
}
async function getPrice(sym) {
  const k = await klines(sym);
  const close = +k[k.length - 1][4], base = +k[0][4];
  const day = new Date(+k[k.length - 1][0]).toISOString().slice(0, 10);
  return { close, chg7d: k.length >= 8 ? (close / base - 1) * 100 : null, day, n: k.length };
}
$('#btnHarga').addEventListener('click', async () => {
  const sym = normPair(F.elements.pair.value);
  if (!sym) { $('#fErr').textContent = 'Isi pair dulu.'; return; }
  F.elements.pair.value = sym;
  $('#hargaInfo').textContent = 'Mengambil harga ' + sym + '…';
  try {
    const p = await getPrice(sym);
    if (!F.elements.entry.value) F.elements.entry.value = p.close;
    autoFill();
    if (p.chg7d != null) F.elements.chg7d.value = p.chg7d.toFixed(2);
    $('#hargaInfo').textContent = `${sym}: close ${fp(p.close)} (candle ${p.day} UTC, berjalan) · 7 hari ${p.chg7d != null ? f(p.chg7d) + '%' : 'data < 8 hari'}`;
    refresh();
  } catch (e) {
    $('#hargaInfo').textContent = `Gagal ambil harga ${sym} (${e.message}). Isi entry & perubahan 7 hari manual.`;
  }
});

/* ============ Jurnal ============ */
const ST = { open: 'Open', closed: 'Closed', avoided: 'Dihindari' };
function wBadge(t) {
  const h = (t.warnings || []).filter(x => x.lvl === 'high').length, m = (t.warnings || []).length - h;
  return (h ? `<span class="lvl high">▲${h}</span> ` : '') + (m ? `<span class="lvl med">●${m}</span>` : '') || '<span class="muted">—</span>';
}
function renderJurnal() {
  const fs = $('#jStatus').value, fm = $('#jMode').value;
  const list = T.filter(t => (!fs || t.status === fs) && (!fm || t.mode === fm))
    .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  if (!list.length) { $('#jTable').innerHTML = '<tr><td class="muted">Belum ada trade.</td></tr>'; return; }
  $('#jTable').innerHTML = `<thead><tr><th>Tanggal</th><th>Pair</th><th>Arah</th><th>Mode</th><th>Pasar</th><th class="n">Entry</th><th class="n">SL</th><th class="n">TP</th><th class="n">Size</th><th class="n">Risk %</th><th>Warning</th><th>Status</th><th class="n">Exit</th><th class="n">P/L USDT</th><th class="n">R</th><th></th></tr></thead><tbody>` +
    list.map(t => `<tr><td>${esc(t.date)}</td><td>${esc(t.pair)}</td><td>${t.side === 'long' ? 'Long' : 'Short'}</td><td>${t.mode === 'real' ? 'Real' : 'Paper'}</td><td>${t.market === 'futures' ? 'Fut ' + f(t.lev, 0) + '×' : 'Spot'}</td>
      <td class="n">${fp(t.entry)}</td><td class="n">${fp(t.sl)}</td><td class="n">${fp(t.tp)}</td><td class="n">${f(t.size)}</td><td class="n">${f(t.riskPct)}</td>
      <td>${wBadge(t)}${t.slMoved ? ' <span class="lvl high">SL digeser</span>' : ''}</td><td><span class="st">${ST[t.status]}</span></td>
      <td class="n">${t.exitPrice != null ? fp(t.exitPrice) : ''}</td><td class="n ${sgn(t.pnl)}">${t.pnl != null ? f(t.pnl) : ''}</td><td class="n ${sgn(t.r)}">${t.r != null ? f(t.r) : ''}</td>
      <td>${t.status === 'open' ? `<button class="ghost" data-close="${t.id}">Tutup</button> ` : ''}<button class="ghost" data-det="${t.id}">Detail</button></td></tr>`).join('') + '</tbody>';
}
$('#jStatus').addEventListener('change', renderJurnal);
$('#jMode').addEventListener('change', renderJurnal);
$('#jTable').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.close) openClose(b.dataset.close);
  if (b.dataset.det) openDetail(b.dataset.det);
});
const dlg = $('#dlg');
function openClose(id) {
  const t = T.find(x => x.id === id); if (!t) return;
  $('#dlgBody').innerHTML = `<h2>Tutup ${esc(t.pair)} ${t.side}</h2><p class="hint">Entry ${fp(t.entry)} · SL ${fp(t.sl)} · TP ${fp(t.tp)} · size ${f(t.size)} USDT</p>
   <form id="fc"><div class="row2"><label>Tanggal exit<input type="date" name="exitDate" value="${today()}" required></label>
   <label>Harga exit<input type="number" inputmode="decimal" step="any" name="exitPrice" required></label></div>
   <div class="actions" style="margin:-4px 0 10px"><button type="button" class="ghost" id="cHarga">Ambil harga terakhir</button></div>
   ${t.market === 'futures' ? '<label>Funding total (USDT): + diterima, − dibayar<input type="number" inputmode="decimal" step="any" name="funding" value="0"></label>' : ''}
   <label>Catatan exit<textarea name="exitNote" rows="2" placeholder="kena SL / TP / exit manual karena..."></textarea></label>
   <p class="err" id="cErr"></p><p id="cPrev" class="hint"></p>
   <div class="actions"><button class="primary">Simpan exit</button><button type="button" class="ghost" id="cX">Batal</button></div></form>`;
  const fc = $('#fc');
  const prev = () => {
    const x = num(fc.elements.exitPrice.value); if (!(x > 0)) { $('#cPrev').textContent = ''; return; }
    const p = pnlOf(t, x), rp = t.sl > 0 ? t.size * Math.abs(t.entry - t.sl) / t.entry : null;
    const fd = fc.elements.funding ? (num(fc.elements.funding.value) || 0) : 0; p.pnl += fd;
    $('#cPrev').innerHTML = `P/L bersih: <b class="${sgn(p.pnl)}">${f(p.pnl)} USDT</b> (fee ${f(p.fee)}${fc.elements.funding ? ', funding ' + f(fd) : ''}) · R: ${rp ? f(p.pnl / rp) : '—'}`;
  };
  fc.addEventListener('input', prev);
  $('#cX').onclick = () => dlg.close();
  $('#cHarga').onclick = async () => {
    try { const p = await getPrice(t.pair); fc.elements.exitPrice.value = p.close; prev(); }
    catch (e) { $('#cErr').textContent = 'Gagal ambil harga: ' + e.message; }
  };
  fc.addEventListener('submit', e => {
    e.preventDefault();
    const x = num(fc.elements.exitPrice.value), ed = fc.elements.exitDate.value;
    if (!(x > 0)) { $('#cErr').textContent = 'Harga exit harus > 0.'; return; }
    if (dayDiff(ed, t.date) < 0) { $('#cErr').textContent = 'Tanggal exit sebelum tanggal entry.'; return; }
    if (Math.abs(x / t.entry - 1) > 0.5 && !confirm(`Harga exit ${fp(x)} beda > 50% dari entry ${fp(t.entry)}. Yakin tidak salah ketik?`)) return;
    const p = pnlOf(t, x), rp = t.sl > 0 ? t.size * Math.abs(t.entry - t.sl) / t.entry : null;
    const funding = fc.elements.funding ? (num(fc.elements.funding.value) || 0) : null; p.pnl += funding || 0;
    const slMoved = t.sl > 0 && (t.side === 'long' ? x < t.sl * (1 - 0.003) : x > t.sl * (1 + 0.003));
    Object.assign(t, { status: 'closed', exitDate: ed, exitPrice: x, exitNote: fc.elements.exitNote.value.trim(), closedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(), pnl: p.pnl, fee: p.fee, funding, r: rp ? p.pnl / rp : null, holdDays: dayDiff(ed, t.date), slMoved });
    if (slMoved) t.warnings = (t.warnings || []).concat([W('loss', 'high', 'SL digeser: exit lewat SL > 0,3%', 'SL adalah janji ke diri sendiri. Pasang SL di exchange, bukan mental stop.')]);
    saveT(); sync('upsert', [t]); dlg.close(); renderJurnal();
    toast(slMoved ? '⚠ Exit lewat SL > 0,3% → ditandai "SL digeser" (loss aversion).' : `Trade ditutup: ${f(p.pnl)} USDT.`);
  });
  dlg.showModal();
}
function openDetail(id) {
  const t = T.find(x => x.id === id); if (!t) return;
  const src = { sendiri: 'Analisa sendiri', medsos: 'Medsos / grup', teman: 'Teman', berita: 'Berita' }[t.source];
  const emo = { tenang: 'Tenang', yakin: 'Sangat yakin', fomo: 'Takut ketinggalan', kesal: 'Kesal habis rugi', ragu: 'Ragu' }[t.emotion];
  $('#dlgBody').innerHTML = `<h2>${esc(t.pair)} ${t.side} · ${ST[t.status]}</h2>
   <div class="kv"><span>Tanggal</span><b>${esc(t.date)}</b><span>Mode / pasar</span><b>${t.mode} / ${t.market === 'futures' ? 'Futures ' + f(t.lev, 0) + '× · margin ' + f(t.margin) + ' · likuidasi ≈ ' + fp(t.liq) : 'Spot'}</b><span>Setup</span><b>${esc(t.setup) || '—'}</b>
   <span>Sumber / emosi</span><b>${src} / ${emo}</b><span>Perubahan 7 hari</span><b>${t.chg7d != null ? f(t.chg7d) + '%' : '—'}</b>
   <span>Risiko</span><b>${f(t.risk)} USDT (${f(t.riskPct)}%)</b><span>R:R</span><b>${f(t.rr)}</b>
   ${t.status === 'closed' ? `<span>Exit</span><b>${esc(t.exitDate)} @ ${fp(t.exitPrice)}</b>${t.funding != null ? `<span>Funding</span><b>${f(t.funding)} USDT</b>` : ''}<span>P/L · R · tahan</span><b class="${sgn(t.pnl)}">${f(t.pnl)} USDT · ${f(t.r)} R · ${t.holdDays} hari</b>` : ''}</div>
   <h3>Alasan masuk</h3><p>${esc(t.reason) || '<span class="muted">—</span>'}</p>
   <h3>Yang bisa bikin salah</h3><p>${esc(t.wrong) || '<span class="muted">—</span>'}</p>
   ${t.override ? `<h3>Alasan override</h3><p>${esc(t.override)}</p>` : ''}
   ${t.exitNote ? `<h3>Catatan exit</h3><p>${esc(t.exitNote)}</p>` : ''}
   <h3>Warning saat itu</h3><div id="dW"></div>
   <div class="actions"><button class="ghost" id="dX">Tutup</button><button class="link" id="dDel">Hapus trade</button></div>`;
  renderWarn(t.warnings || [], $('#dW'));
  $('#dX').onclick = () => dlg.close();
  $('#dDel').onclick = () => {
    if (!confirm(`Hapus trade ${t.pair} ${t.date}? Tidak bisa dibatalkan.`)) return;
    T = T.filter(x => x.id !== t.id); saveT(); sync('delete', [t]); dlg.close(); renderJurnal(); toast('Trade dihapus.');
  };
  dlg.showModal();
}

/* ============ Analisa ============ */
function stats(list) {
  const n = list.length, wins = list.filter(t => t.pnl > 0), loss = list.filter(t => t.pnl <= 0);
  const sum = a => a.reduce((x, y) => x + y, 0);
  const gw = sum(wins.map(t => t.pnl)), gl = -sum(loss.map(t => t.pnl));
  const rs = list.map(t => t.r).filter(v => v != null);
  return { n, wr: n ? wins.length / n * 100 : null, total: sum(list.map(t => t.pnl)), exp: n ? sum(list.map(t => t.pnl)) / n : null,
    avgR: rs.length ? sum(rs) / rs.length : null, pf: gl > 0 ? gw / gl : (gw > 0 ? Infinity : null),
    holdW: wins.length ? sum(wins.map(t => t.holdDays)) / wins.length : null, holdL: loss.length ? sum(loss.map(t => t.holdDays)) / loss.length : null,
    nW: wins.length, nL: loss.length };
}
function renderAnalisa() {
  const fm = $('#aMode').value, fk = $('#aMarket').value;
  const all = T.filter(t => (!fm || t.mode === fm) && (!fk || (t.market || 'spot') === fk));
  const cl = closedSorted(all);
  const s = stats(cl);
  // equity & DD
  let eq = S.modal, peak = S.modal, mdd = 0, mddPct = 0; const pts = [{ x: 0, y: eq, t: null }];
  cl.forEach((t, i) => { eq += t.pnl; peak = Math.max(peak, eq); const dd = peak - eq; if (dd > mdd) { mdd = dd; mddPct = dd / peak * 100; } pts.push({ x: i + 1, y: eq, t }); });
  const nOpen = all.filter(t => t.status === 'open').length, nAv = all.filter(t => t.status === 'avoided').length;
  const tile = (k, v, sub = '', cls = '') => `<div class="tile"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="s">${sub}</div></div>`;
  let h = '';
  if (s.n < 20) h += `<div class="warnbanner">⚠ Sampel ${s.n} trade closed (&lt; 20) — belum bisa disimpulkan. Angka di bawah hanya gambaran.</div>`;
  h += `<div class="tiles">
    ${tile('Trade closed', s.n, `${nOpen} open · ${nAv} dihindari`)}
    ${tile('Expectancy', s.exp != null ? f(s.exp) : '—', 'USDT per trade, setelah fee', sgn(s.exp))}
    ${tile('Rata-rata R', s.avgR != null ? f(s.avgR) : '—', 'P/L ÷ risiko awal', sgn(s.avgR))}
    ${tile('Profit factor', s.pf == null ? '—' : s.pf === Infinity ? '∞' : f(s.pf), 'untung kotor ÷ rugi kotor')}
    ${tile('Total P/L', f(s.total), 'USDT setelah fee', sgn(s.total))}
    ${tile('Max drawdown', f(mdd), `USDT · ${f(mddPct)}% dari puncak`, mdd > 0 ? 'neg' : '')}
    ${tile('Win rate', s.wr != null ? f(s.wr, 1) + '%' : '—', `${s.nW} menang / ${s.nL} kalah — bukan ukuran utama`)}
    ${tile('Lama tahan', `${s.holdL != null ? f(s.holdL, 1) : '—'} / ${s.holdW != null ? f(s.holdW, 1) : '—'}`, 'hari: posisi rugi / untung')}
  </div>`;
  h += `<div class="card"><h2>Equity curve <span class="muted">(USDT, modal awal ${f(S.modal)})</span></h2>${cl.length ? '<div class="chartwrap" id="eqWrap"></div>' : '<p class="muted">Belum ada trade closed.</p>'}</div>`;
  // bias impact
  const clean = cl.filter(t => !(t.warnings || []).length), sc = stats(clean);
  const rows = BIAS_KEYS.map(k => ({ k, s: stats(cl.filter(t => (t.warnings || []).some(x => x.bias === k))), av: all.filter(t => t.status === 'avoided' && (t.warnings || []).some(x => x.bias === k)).length }));
  const ovr = stats(cl.filter(t => (t.warnings || []).some(x => x.lvl === 'high')));
  const row = (name, x, av = '') => `<tr><td>${name}</td><td class="n">${x.n}</td><td class="n">${x.wr != null ? f(x.wr, 1) + '%' : '—'}</td><td class="n ${sgn(x.exp)}">${x.exp != null ? f(x.exp) : '—'}</td><td class="n ${sgn(x.avgR)}">${x.avgR != null ? f(x.avgR) : '—'}</td><td class="n ${sgn(x.total)}">${x.n ? f(x.total) : '—'}</td><td class="n">${av}</td></tr>`;
  h += `<div class="card"><h2>Dampak per bias <span class="muted">(trade closed yang kena warning bias tsb vs trade bersih)</span></h2><div class="tw"><table>
    <thead><tr><th>Bias</th><th class="n">n</th><th class="n">Win rate</th><th class="n">Expectancy</th><th class="n">Avg R</th><th class="n">Total P/L</th><th class="n">Dihindari</th></tr></thead><tbody>
    ${rows.map(r => row(BIAS[r.k].nama, r.s, r.av)).join('')}
    ${row('<b>Ada warning TINGGI (override)</b>', ovr)}
    ${row('<b>Bersih (tanpa warning)</b>', sc)}
    </tbody></table></div><p class="hint" style="margin-top:8px">Satu trade bisa kena beberapa bias, jadi baris tidak dijumlahkan. Bandingkan Expectancy/Avg R tiap bias dengan baris "Bersih".</p></div>`;
  // temuan
  const tm = [];
  if (s.holdL != null && s.holdW != null && s.nL >= 3 && s.nW >= 3 && s.holdL > 1.5 * s.holdW) tm.push(`Posisi rugi ditahan ${f(s.holdL / Math.max(s.holdW, 0.01), 1)}× lebih lama dari posisi untung → indikasi <b>disposition effect</b>.`);
  const nSl = cl.filter(t => t.slMoved).length; if (nSl) tm.push(`${nSl} trade exit lewat SL > 0,3% (<b>SL digeser</b>).`);
  rows.forEach(r => { if (r.s.n >= 5 && sc.n >= 5 && r.s.avgR != null && sc.avgR != null && r.s.avgR < sc.avgR - 0.25) tm.push(`Trade dengan warning <b>${BIAS[r.k].nama}</b> rata-rata ${f(r.s.avgR)} R vs bersih ${f(sc.avgR)} R.`); });
  if (ovr.n >= 5 && ovr.exp != null && ovr.exp < 0) tm.push(`Override warning TINGGI (${ovr.n} trade) hasilnya negatif (${f(ovr.exp)} USDT/trade) → pertimbangkan jadikan warning TINGGI sebagai larangan.`);
  const nNoSl = cl.filter(t => !(t.sl > 0)).length; if (nNoSl) tm.push(`${nNoSl} trade closed tanpa SL (R tidak bisa dihitung).`);
  if (nAv) tm.push(`${nAv} trade dihindari tercatat. Hasil hipotetisnya belum dihitung (fase 2).`);
  const paper = T.filter(t => t.status === 'closed' && t.mode === 'paper').length;
  tm.push(`Trade paper closed: ${paper}. Target minimal 30–50 sebelum uang asli, dan nilai dari expectancy/PF/max DD setelah fee, bukan win rate.`);
  h += `<div class="card"><h2>Temuan dari riwayat</h2><ul class="temuan">${tm.map(x => `<li>${x}</li>`).join('')}</ul></div>`;
  $('#aBody').innerHTML = h;
  if (cl.length) drawEquity($('#eqWrap'), pts);
}
function drawEquity(wrap, pts) {
  const W0 = 800, H0 = 260, m = { l: 64, r: 16, t: 12, b: 28 };
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  let y0 = Math.min(...ys, S.modal), y1 = Math.max(...ys, S.modal); if (y0 === y1) { y0 -= 1; y1 += 1; }
  const pad = (y1 - y0) * 0.08; y0 -= pad; y1 += pad;
  const X = x => m.l + (x - xs[0]) / Math.max(1, xs[xs.length - 1] - xs[0]) * (W0 - m.l - m.r);
  const Y = y => m.t + (1 - (y - y0) / (y1 - y0)) * (H0 - m.t - m.b);
  const ticks = 4, tk = [...Array(ticks + 1)].map((_, i) => y0 + (y1 - y0) * i / ticks);
  const xt = [...new Set([0, Math.round(xs.length / 2), xs.length - 1].map(i => xs[Math.min(i, xs.length - 1)]))];
  const d = pts.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join(' ');
  wrap.innerHTML = `<svg viewBox="0 0 ${W0} ${H0}" role="img" aria-label="Equity curve">
    ${tk.map(v => `<line x1="${m.l}" x2="${W0 - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grid)"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${f(v, 0)}</text>`).join('')}
    <line x1="${m.l}" x2="${W0 - m.r}" y1="${Y(S.modal)}" y2="${Y(S.modal)}" stroke="var(--muted)" stroke-dasharray="4 4"/>
    ${xt.map((v, i) => `<text x="${X(v)}" y="${H0 - 8}" text-anchor="${i === 0 ? 'start' : i === xt.length - 1 ? 'end' : 'middle'}" font-size="11" fill="var(--muted)">trade ${v}</text>`).join('')}
    <path d="${d}" fill="none" stroke="var(--chart)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <line id="cx" y1="${m.t}" y2="${H0 - m.b}" stroke="var(--muted)" visibility="hidden"/>
    <circle id="cd" r="4.5" fill="var(--chart)" stroke="var(--card)" stroke-width="2" visibility="hidden"/>
    <rect x="${m.l}" y="${m.t}" width="${W0 - m.l - m.r}" height="${H0 - m.t - m.b}" fill="transparent" id="hit"/>
  </svg><div class="tip" id="tip"></div>`;
  const svg = $('svg', wrap), tip = $('#tip', wrap), cx = $('#cx', wrap), cd = $('#cd', wrap);
  const move = e => {
    const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width * W0;
    let best = pts[0]; pts.forEach(p => { if (Math.abs(X(p.x) - sx) < Math.abs(X(best.x) - sx)) best = p; });
    cx.setAttribute('x1', X(best.x)); cx.setAttribute('x2', X(best.x)); cd.setAttribute('cx', X(best.x)); cd.setAttribute('cy', Y(best.y));
    cx.setAttribute('visibility', 'visible'); cd.setAttribute('visibility', 'visible');
    tip.innerHTML = best.t ? `<b>Trade ${best.x}</b> · ${esc(best.t.exitDate)}<br>${esc(best.t.pair)} ${best.t.side}: <span class="${sgn(best.t.pnl)}">${f(best.t.pnl)} USDT</span><br>Equity ${f(best.y)}` : `Modal awal ${f(best.y)}`;
    tip.style.display = 'block';
    const px = X(best.x) / W0 * r.width, py = Y(best.y) / H0 * r.height;
    tip.style.left = Math.min(px + 12, r.width - tip.offsetWidth - 4) + 'px'; tip.style.top = Math.max(py - tip.offsetHeight - 8, 0) + 'px';
  };
  const hide = () => { tip.style.display = 'none'; cx.setAttribute('visibility', 'hidden'); cd.setAttribute('visibility', 'hidden'); };
  $('#hit', wrap).addEventListener('pointermove', move);
  $('#hit', wrap).addEventListener('pointerleave', hide);
}
$('#aMode').addEventListener('change', renderAnalisa);
$('#aMarket').addEventListener('change', renderAnalisa);

/* ============ Pengaturan & data ============ */
const FS = $('#fs');
function fillSettings() { for (const k of Object.keys(DEF)) if (FS.elements[k]) FS.elements[k].value = S[k]; }
FS.addEventListener('submit', e => {
  e.preventDefault();
  const n = {};
  for (const k of ['modal', 'maxRisk', 'fee', 'maxTrades7d', 'slPct', 'rrTarget', 'feeFut', 'lev', 'mmr']) { const v = num(FS.elements[k].value); if (v == null || v < 0 || (!['fee', 'feeFut', 'mmr'].includes(k) && v === 0) || (k === 'lev' && v < 1)) { $('#setMsg').textContent = `Nilai ${k} tidak valid.`; return; } n[k] = v; }
  n.gasUrl = FS.elements.gasUrl.value.trim(); n.gasToken = FS.elements.gasToken.value;
  if (n.gasUrl && !/^https:\/\/script\.google(usercontent)?\.com\//.test(n.gasUrl)) { $('#setMsg').textContent = 'URL harus URL Web App script.google.com.'; return; }
  const urlBaru = n.gasUrl && (n.gasUrl !== S.gasUrl || n.gasToken !== S.gasToken);
  S = Object.assign(S, n); lsSet(LS_S, S); $('#setMsg').textContent = 'Tersimpan.'; if (!F.elements.entry.value) fillAutoDefaults(); refresh();
  if (urlBaru) testSheet();
});
const COLS = ['id', 'date', 'pair', 'side', 'mode', 'market', 'lev', 'status', 'entry', 'sl', 'tp', 'liq', 'size', 'margin', 'feeRate', 'risk', 'riskPct', 'rr', 'setup', 'reason', 'wrong', 'source', 'emotion', 'chg7d',
  'tAnchor', 'tRecency', 'tGambler', 'tAddLoser', 'override', 'warnHigh', 'warnMed', 'biases', 'warnings', 'exitDate', 'exitPrice', 'exitNote', 'pnl', 'fee', 'funding', 'r', 'holdDays', 'slMoved', 'createdAt', 'updatedAt'];
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
$('#btnCsv').addEventListener('click', () => {
  const q = v => { if (typeof v === 'number') v = Number.isFinite(v) ? +v.toFixed(8) : ''; v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const rows = T.map(t => { const w = t.warnings || []; const x = Object.assign({}, t, { warnHigh: w.filter(a => a.lvl === 'high').length, warnMed: w.filter(a => a.lvl === 'med').length,
    biases: [...new Set(w.map(a => a.bias))].join('|'), warnings: w.map(a => `${a.bias}:${a.lvl}:${a.msg}`).join(' | ') }); return COLS.map(c => q(x[c])).join(','); });
  download(`Jurnal Trading Crypto ${today()}.csv`, '﻿' + COLS.join(',') + '\n' + rows.join('\n'), 'text/csv;charset=utf-8');
});
$('#btnJson').addEventListener('click', () => download(`Backup Jurnal Trading ${today()}.json`, JSON.stringify({ v: 1, exported: new Date().toISOString(), settings: Object.assign({}, S, { gasToken: '' }), trades: T }, null, 1), 'application/json'));
function merge(incoming) {
  let add = 0, upd = 0; const map = new Map(T.map(t => [t.id, t]));
  for (const t of incoming) { if (!t || !t.id) continue; const o = map.get(t.id);
    if (!o) { map.set(t.id, t); add++; } else if ((t.updatedAt || '') > (o.updatedAt || '')) { map.set(t.id, t); upd++; } }
  T = [...map.values()]; saveT(); return { add, upd };
}
$('#fJson').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  try { const j = JSON.parse(await file.text()); const tr = Array.isArray(j) ? j : j.trades; if (!Array.isArray(tr)) throw new Error('format tidak dikenal');
    const r = merge(tr); $('#dataMsg').textContent = `Restore: ${r.add} baru, ${r.upd} diperbarui.`; renderJurnal(); refresh();
  } catch (err) { $('#dataMsg').textContent = 'Gagal restore: ' + err.message; }
  e.target.value = '';
});

/* ============ Sinkron Apps Script (opsional) ============ */
async function gasPost(body) {
  const r = await fetch(S.gasUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ token: S.gasToken }, body)) });
  const j = await r.json(); if (!j.ok) throw new Error(j.error || 'gagal'); return j;
}
async function sync(action, trades) {
  if (!S.gasUrl) return;
  try { await gasPost(action === 'delete' ? { action: 'delete', ids: trades.map(t => t.id) } : { action: 'upsert', trades }); }
  catch (e) { toast('Sinkron Sheet gagal (data tetap aman di browser): ' + e.message); }
}
async function testSheet() {
  $('#setMsg').textContent = 'Tersimpan. Tes koneksi Sheet…';
  try {
    const r = await fetch(S.gasUrl + '?token=' + encodeURIComponent(S.gasToken)); const j = await r.json(); if (!j.ok) throw new Error(j.error || 'gagal');
    const m = merge(j.trades);
    if (T.length) await gasPost({ action: 'upsert', trades: T });
    $('#setMsg').textContent = `Sheet terhubung ✓ — tarik ${m.add} baru, kirim ${T.length} trade. Selanjutnya sinkron otomatis tiap simpan/tutup/hapus.`;
    renderJurnal(); refresh();
  } catch (e) { $('#setMsg').textContent = 'Tersimpan, tapi koneksi Sheet gagal: ' + e.message + '. Cek URL /exec, token, dan akses "Anyone".'; }
}
$('#btnPush').addEventListener('click', async () => {
  if (!S.gasUrl) { $('#dataMsg').textContent = 'Isi URL Web App dulu di Pengaturan.'; return; }
  $('#dataMsg').textContent = 'Mengirim…';
  try { const j = await gasPost({ action: 'upsert', trades: T }); $('#dataMsg').textContent = `Terkirim ${T.length} trade (Sheet: ${j.count} baris).`; }
  catch (e) { $('#dataMsg').textContent = 'Gagal: ' + e.message; }
});
$('#btnPull').addEventListener('click', async () => {
  if (!S.gasUrl) { $('#dataMsg').textContent = 'Isi URL Web App dulu di Pengaturan.'; return; }
  $('#dataMsg').textContent = 'Menarik…';
  try { const r = await fetch(S.gasUrl + '?token=' + encodeURIComponent(S.gasToken)); const j = await r.json(); if (!j.ok) throw new Error(j.error || 'gagal');
    const m = merge(j.trades); $('#dataMsg').textContent = `Tarik: ${m.add} baru, ${m.upd} diperbarui (Sheet ${j.trades.length} baris).`; renderJurnal(); refresh();
  } catch (e) { $('#dataMsg').textContent = 'Gagal: ' + e.message; }
});

/* ============ Tab & init ============ */
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#tabs button').forEach(x => x.classList.toggle('on', x === b));
  $$('.tab').forEach(x => x.classList.toggle('on', x.id === 'tab-' + b.dataset.tab));
  if (b.dataset.tab === 'jurnal') renderJurnal();
  if (b.dataset.tab === 'analisa') renderAnalisa();
});
fillSettings(); F.elements.date.value = today(); setMarketUI(); fillAutoDefaults(); refresh(); renderJurnal();
