# Jurnal Trading Crypto — fase 1

Web pribadi (GitHub Pages, statis) untuk checklist pre-trade dengan warning 8 bias, jurnal, analisa bias dari riwayat, ekspor CSV.

## Fitur
- **Checklist**: risiko (qty, jarak SL, risiko USDT incl. fee, % modal, R:R, size maks), warning bias live. Ada warning TINGGI → wajib alasan override. "Batal trade" dicatat status *dihindari*.
- **Jurnal**: daftar trade, tutup posisi (P/L setelah fee, R, lama tahan), flag "SL digeser" bila exit lewat SL > 0,3%.
- **Analisa**: expectancy, avg R, profit factor, total P/L, max DD, win rate, equity curve, dampak per bias vs trade bersih, lama tahan rugi vs untung, temuan otomatis. Label sampel < 20.
- **Data**: localStorage (utama), ekspor CSV, backup/restore JSON, sinkron Google Sheet opsional (`apps-script/Code.gs`).
- **Harga**: candle harian Binance (`data-api.binance.vision`, cadangan `api.binance.com`). Gagal → isi manual.

## Default
Modal 1000 USDT · risiko maks 1%/trade · fee 0,1%/sisi · maks 5 trade/7 hari. Mode default paper; target 30–50 trade paper sebelum uang asli.

## Catatan hitungan
- Risiko = size × |entry − SL| / entry + fee 2 sisi (fee dihitung dari size entry).
- P/L = gross − fee (fee masuk dari size, fee keluar dari nilai posisi saat exit).
- R = P/L bersih ÷ risiko harga awal (tanpa fee).
- Max DD dari equity curve trade closed, urut tanggal exit, mulai dari modal.
- CSV: pemisah koma, desimal titik, UTF-8 (cocok Google Sheets; Excel lokal Indonesia pakai Data > From Text/CSV).

## Sinkron Google Sheet (opsional)
1. Buat Google Sheet baru → Extensions → Apps Script → hapus isi `Code.gs`, tempel `apps-script/Code.gs`.
2. Ganti `TOKEN` (min 16 karakter, bebas) → Save.
3. Pilih fungsi `setup` → Run → izinkan akses. Terbentuk sheet **Jurnal** (1 baris per trade) dan **Ringkasan** (rumus: closed/open/dihindari, total P/L, expectancy, avg R, PF, win rate, lama tahan, SL digeser; kolom Semua/Paper/Real).
4. Deploy → New deployment → Web app. Execute as: Me, Who has access: Anyone → Deploy, salin URL `/exec`.
5. Web → Pengaturan → tempel URL + token → Simpan. Web otomatis tes koneksi dan mengirim semua trade. Selanjutnya sinkron otomatis tiap simpan/tutup/hapus.

Catatan: token jangan ditulis di repo (repo public). Ganti kode `Code.gs` → Deploy → Manage deployments → edit → Version: New version (URL tetap).
