# Changelog — CBT Teladan

## v5.2.3

- **Aplikasi lain yang terbuka kini hanya peringatan.** Bila browser, PDF, atau Office terdeteksi masih terbuka, baris "Aplikasi lain" tampil kuning ("Sebaiknya ditutup: …") dan tombol **MULAI UJIAN tetap menyala**; ujian tetap bisa dimulai. Peringatan hilang sendiri saat aplikasinya ditutup. Server aplikasi tidak lagi menolak peluncuran karena aplikasi lain.

## v5.2.2

- **Perbaikan "Unduh & Pasang".** Di 5.2.0 dan 5.2.1 tombol selalu gagal dengan pesan "Daftar checksum rilis tidak bisa diambil" karena Electron menolak pengambilan dengan alihan manual (GitHub selalu mengalihkan unduhan ke CDN-nya). Kini memakai `net.request` (`net-fetch.js`) yang tetap memeriksa tiap lompatan alihan dan mengikuti proxy sistem. Dicoba di Electron asli terhadap server lokal dan rilis GitHub sungguhan (daftar checksum berhasil diambil). **Perangkat 5.2.0/5.2.1 perlu diperbarui manual sekali lagi ke 5.2.2**; setelah itu tombol berfungsi.

## v5.2.1

- **Pengecekan aplikasi lain disederhanakan.** Hanya browser, PDF, Word/Excel/PowerPoint, dan sejenisnya yang diminta ditutup; aplikasi latar belakang (WhatsApp, Telegram, Discord, AnyDesk, TeamViewer, RustDesk) tidak lagi diperiksa karena sering masih berjalan di tray tanpa disadari siswa. Tombol "Tutup aplikasi ini" dan "Tutup paksa" dihapus: aplikasi hanya menampilkan peringatan dan siswa menutupnya sendiri. Kotak penjelasan kamera di halaman pengecekan dihapus (disosialisasikan panitia).

## v5.2.0

### ✨ Features


- **Pembaruan langsung di aplikasi: "Unduh & Pasang".** Tombol pembaruan di halaman pengecekan tidak lagi membuka browser. Aplikasi mengunduh pemasang dari rilis resmi di GitHub dengan bar kemajuan, memeriksa SHA-256-nya terhadap `SHA256SUMS.txt` rilis yang sama, lalu memasangnya: **Windows** memasang senyap dan membuka kembali aplikasi, **Linux (AppImage)** mengganti berkasnya sendiri dan membuka kembali, **macOS** mengunduh lalu membuka DMG (seret ke Applications; tidak senyap). Bila unduhan gagal atau checksum tidak cocok, tidak ada yang dipasang; tersedia tombol **Coba lagi** dan **Unduh manual lewat browser** (aplikasi ditutup dulu setelah konfirmasi agar browser tidak tertutup layar kunci). Linux `.deb` dan mode pengembangan tetap manual.
- **Hanya diminta dari halaman pengecekan.** Versi yang dipasang selalu versi dari server ujian (harus lebih baru dari yang terpasang), dan hanya alamat `github.com` lewat https (termasuk alihan) yang diterima.

- **Tombol "Tutup Aplikasi" di halaman pengecekan.** Bila masih ada aplikasi lain yang tak bisa ditutup, siswa kini punya jalan keluar (dengan konfirmasi) alih-alih terjebak di halaman pengecekan. Ujian yang sedang berjalan tetap memakai kunci keluar.

- **Ikon Windows diperbaiki.** Pintasan desktop dan taskbar sebelumnya bisa menampilkan ikon Electron karena .exe tidak pernah diberi ikon aplikasi; kini ikon CBT Teladan dipasang ke .exe saat build (rcedit). Berlaku setelah memasang versi ini; bila ikon lama masih tampil, itu cache ikon Windows (restart Explorer atau komputer).

### 🔧 Perubahan teknis

- Berkas baru `self-update.js` (masuk `build.files`) dengan tes `test/self-update.test.js`. Workflow rilis kini juga mengunggah `SHA256SUMS.txt`.
- Versi 5.1.0 dan lebih lama tetap harus diperbarui manual satu kali.

## v5.1.0

### ✨ Features

- **Aplikasi lain ditutup sebelum ujian.** Halaman pengecekan sistem kini punya baris "Aplikasi lain": browser (Chrome, Edge, Firefox, Safari, dan lainnya), Word/Excel/PowerPoint/WPS/LibreOffice, pembaca PDF, aplikasi chat (WhatsApp, Telegram, Discord), dan remote desktop (AnyDesk, TeamViewer) yang masih terbuka ditampilkan, dan tombol **MULAI UJIAN** terkunci sampai semuanya tertutup. Tombol **Tutup aplikasi ini** meminta konfirmasi lewat dialog sistem lalu menutup baik-baik (ada kesempatan menyimpan); bila ada yang bertahan muncul **Tutup paksa** dengan konfirmasi kedua. Status diperbarui otomatis tiap 3 detik, dan server aplikasi memeriksa ulang saat tombol mulai ditekan. Aplikasi ini sendiri tidak pernah ditutup.

- **Deteksi aktivitas peserta lewat kamera, sepenuhnya di komputer.** Tiap 1–5 menit (acak), 2–3 gambar kecil dari preview kamera dianalisis di jendela tersembunyi tanpa akses jaringan (model wajah kecil, offline), lalu langsung dibuang. Hanya bila gambar berturut-turut sepakat, satu temuan dilaporkan ke guru: **tampak tertidur**, **tidak fokus ke layar**, **lebih dari satu wajah**, atau **wajah tidak terdeteksi**. Tidak ada gambar yang disimpan atau dikirim ke server; temuan hanya dicatat untuk ditinjau guru dan tidak menghitung ke batas pelanggaran. Perangkat lambat otomatis memakai 2 gambar atau menonaktifkan deteksi agar ujian tidak terganggu. Kamera tidak tersedia atau ditolak: ujian tetap berjalan. Halaman pengecekan menampilkan pemberitahuan yang menjelaskan hal ini kepada siswa.

- **Kunci keluar.** Bila ujian mewajibkannya (diatur guru atau admin), siswa harus memasukkan kunci dari pengawas untuk menutup aplikasi, baik lewat tombol Keluar maupun pintasan rahasia. Kunci diperiksa di server; lima kali salah mengunci sementara 60 detik dan setiap percobaan salah tercatat untuk guru. Tanpa koneksi, aplikasi tidak bisa memeriksa kunci sehingga tidak bisa ditutup sampai terhubung lagi. Tanpa ujian yang mewajibkan kunci, keluar seperti biasa. **Butuh server dengan fitur kunci keluar** (server lama tidak mewajibkan apa pun).

### 🔧 Perubahan teknis

- Berkas baru: `apps-guard.js`, `camera-analysis.js`, `camera-monitor.js`, `detector.html`, `detector.js`, `detector-preload.js`, `vendor/face-api.js`, dan `models/` (pustaka `@vladmandic/face-api` 1.7.15, MIT, lihat `vendor/README.md`). Ukuran installer bertambah sekitar 1,6 MB.
- Pintasan rahasia Ctrl+C lalu Ctrl+B di halaman ujian kini memakai alur taskbar (konfirmasi lalu kunci keluar). Dialog bawaan hanya dipakai di luar halaman ujian atau bila taskbar tidak menjawab.
- Pengujian otomatis (`npm test`) mencakup analisis kamera dan penutupan aplikasi.

## v5.0.2

### ✨ Features

- **Pemberitahuan versi baru.** Halaman pengecekan sistem menampilkan kartu "Versi baru tersedia" dengan tombol **Unduh versi baru** (membuka link di browser) bila admin sudah mengisi versi terbaru di server (`/app-update`). Selama ujian hanya ada penanda kecil "ada versi baru" di taskbar bawah. Versi di bawah minimum server menampilkan kartu merah (login memang ditolak server sampai diperbarui).
- Gagal memeriksa (offline atau server bermasalah) tidak menampilkan apa pun dan tidak mengganggu ujian. Aplikasi hanya memberi tahu; pemasangan tetap manual. Link hanya dibuka bila https dan berasal dari server.

## v5.0.1

### 🐛 Bug Fixes

- **macOS Apple Silicon: pesan '"CBT Teladan" is damaged and can't be opened'.** Aplikasi macOS kini ditandatangani ad-hoc saat build (`scripts/adhoc-sign.js`) dan tanda tangannya diverifikasi di CI. Pada pembukaan pertama tetap klik kanan > Open, atau jalankan `xattr -dr com.apple.quarantine "/Applications/CBT Teladan.app"`.

## v5.0.0

### ✨ Features

- **Domain ujian pindah ke `https://cbtteladan.com`** (server baru).

- **Pengecekan sistem menampilkan koneksi ke server ujian** (lulus, lambat, atau gagal beserta waktu respons), seperti di aplikasi Android.

- **Taskbar bawah dirombak mengikuti aplikasi Android:** logo dan nama aplikasi dua baris, ikon jaringan dan baterai (tanpa emoji), jam di atas tanggal, serta tombol Refresh dan Keluar dengan ikon di atas label. Ringkas dan tampil sama di semua komputer.

- **Halaman pengecekan sistem bertema terang**, dengan logo CBT Teladan dan nomor versi di bawahnya.

- **Taskbar:** nomor versi kini diambil dari versi aplikasi (sebelumnya tertulis mati `v4.0.0`), dan ikon Keluar serta Refresh memakai ikon gambar sehingga tidak lagi tampil sebagai kotak di Windows. Dialog konfirmasi "Keluar Aplikasi?" juga memakai ikon gambar.

- **Installer macOS untuk Mac Intel dan Apple Silicon.** Rilis kini berisi `-x64.dmg` (Intel) dan `-arm64.dmg` (Apple Silicon); sebelumnya hanya `-arm64`.

- **Tanda tangan request untuk wajib aplikasi**
  - Setiap request ke domain ujian membawa header `X-CBT-Timestamp` dan `X-CBT-Signature` (HMAC-SHA256 atas timestamp, sama dengan aplikasi Android).
  - Kunci diambil saat build dari GitHub Secret `CBT_APP_SECRET` (`scripts/write-secret.js`), tidak disimpan di repo.
  - Build rilis (tag `v*`) gagal bila kunci belum diisi, agar tidak ada rilis yang ditolak server.
  - Server CBT Teladan memakai ini untuk membedakan aplikasi resmi dari browser yang memalsukan User-Agent.

### 🐛 Bug Fixes

- **Versi tidak konsisten**: User-Agent menulis `cbt-teladan/4.0.1` sementara header `X-CBT-Version` masih `4.0`. Versi kini diambil dari `package.json` (`app.getVersion()`), sehingga User-Agent dan header selalu sama.

### ⚠️ Penting

- Server CBT Teladan dapat mewajibkan versi minimum **5.0.0** untuk siswa. Aplikasi versi 4.x ke bawah akan ditolak saat mode Wajib aktif; siswa perlu memasang versi ini.

---

## v2.2.0 — 7 Maret 2026

### 🐛 Bug Fixes

- **Tombol Refresh & Keluar di taskbar tidak berfungsi**
  - Penyebab: Elemen SweetAlert dari website ujian tetap ada di DOM setelah ditutup (hanya di-hide), sehingga kelas `cbt-modal-active` menempel permanen dan menonaktifkan seluruh taskbar (`pointer-events: none`).
  - Perbaikan: Fungsi `isConfirmationModalOpen()` sekarang mengecek **visibility** elemen (`display`, `visibility`, `opacity`) — bukan hanya keberadaan di DOM.
  - Perbaikan: Menghapus `pointer-events: none` yang terlalu agresif pada taskbar saat modal aktif. Diganti dengan penurunan `z-index` saja, karena backdrop SweetAlert sudah cukup mencegah interaksi.

- **Shortcut rahasia Ctrl+C → Ctrl+B tidak berfungsi**
  - Penyebab: Saat user melepas tombol Ctrl antara menekan C dan B, event `keyDown` untuk key `Control` itu sendiri terdeteksi sebagai "tombol lain" dan me-reset exit sequence ke 0.
  - Perbaikan: Modifier keys (`Control`, `Shift`, `Alt`, `Meta`) tidak lagi me-reset exit sequence.

### ✨ Enhancements

- **Tombol F5 diaktifkan sebagai refresh cadangan**
  - Sebelumnya F5 diblokir sepenuhnya. Sekarang menekan F5 akan me-reload halaman ujian, sebagai cadangan jika tombol Refresh di taskbar mengalami masalah (misalnya saat soal direvisi dan perlu dimuat ulang).

---

## v2.1.0 — 6 Maret 2026

### 🐛 Bug Fixes

- **Gambar soal tidak tampil**
  - Custom HTTP header (`X-CBT-Client`, `X-CBT-Version`) dikirim ke semua request termasuk ke CDN/domain eksternal, menyebabkan CORS error pada resource gambar.
  - Header kustom sekarang hanya disisipkan untuk request ke domain ujian (`cbtteladan.online`).

---

## v2.0.0 — 5 Maret 2026

### ✨ Features

- Mode kiosk & always-on-top untuk penguncian layar ujian
- Blokir keyboard shortcut berbahaya (Alt+Tab, Alt+F4, Win key, dll)
- Proteksi dual monitor — layar sekunder diblokir dengan overlay hitam
- Shortcut rahasia Ctrl+C → Ctrl+B untuk keluar (khusus pengawas)
- Custom taskbar dengan info WiFi, baterai, jam, tombol refresh & keluar
- Manajemen WiFi langsung dari taskbar (scan, connect)
- Blokir DevTools, klik kanan, copy-paste, print screen
- Modal konfirmasi keluar dengan SweetAlert (fallback ke modal kustom)
- Penanda identifikasi Electron client via User-Agent dan HTTP header
- Periodic focus enforcer (setiap 300ms)
