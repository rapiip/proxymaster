# Laporan pengujian

Pengujian dilakukan pada Windows 11 x64, Node 24.24.0, PostgreSQL 17 dan peramban headless. Docker Engine dan Compose pernah dijalankan pada Linux di WSL 2 sementara. Pengujian database dan browser membuat database terpisah bernama acak, lalu menghapus database uji itu sendiri. Proxy contoh hanya ditempatkan dalam inventaris sintetis.

## Verifikasi tindak lanjut audit 17 Desember

Pengujian final mencakup migrasi 001–011, arsip dan pemulihan Cleanup, penolakan cakupan kosong, perubahan status selama konfirmasi, migrasi generasi pengukuran, reliabilitas data baru, pemilihan rotasi dengan batas usia, pemindahan grup, filter massal, laporan impor, normalisasi IPv6, perbandingan IP, sesi pemeriksaan, kotak masuk insiden, retensi, verifikasi backup, dan cakupan shared view. Lint, typecheck, build produksi, 29/29 unit dan transport, 37/37 integrasi PostgreSQL, serta E2E Chromium dan Firefox lulus. Firefox memakai akun database runtime terbatas. `npm audit --omit=dev` melaporkan 0 kerentanan yang diketahui. Skenario browser menguji halaman 320, 390, 720 dan 1440 CSS px, dua tema, bahasa Indonesia, navigasi keyboard, ukuran target checkbox dan perbandingan warna. Lebar 720 px juga merepresentasikan viewport CSS yang tersisa saat halaman 1440 px diperbesar 200 persen.

Docker Engine tidak tersedia secara lokal pada sesi revisi ini. Workflow CI telah ditambah dengan smoke test Compose pada klaster dan volume sekali pakai. Pemeriksaan runtime role, migrasi, readiness, web dan worker dijalankan secara lokal melalui PostgreSQL dan proses Node.

Benchmark pada 10.000 proxy sintetis dan 1.120.000 ringkasan per jam dalam rentang 14 hari memakai satu pemanasan dan 12 pengulangan untuk setiap metrik aplikasi. Migrasi 011 menambahkan ringkasan per proxy dan generasi yang dipelihara secara transaksional oleh trigger. Dataset dan prosedur benchmark sama untuk kedua putaran.

| Pemeriksaan | Sebelum migrasi 011 | Sesudah migrasi 011 |
|---|---:|---:|
| Sistem penuh, median | 5.257 ms | 48 ms |
| Sistem penuh, p95 | 5.932 ms | 68 ms |
| Polling ringan, median | 3 ms | 3 ms |
| Polling ringan, p95 | 12 ms | 3 ms |
| Overview, median | 3.418 ms | 773 ms |
| Overview, p95 | 6.453 ms | 3.998 ms |
| Kueri grup representatif, EXPLAIN ANALYZE | 9.090,6 ms | 27,9 ms |

Angka berasal dari fixture lokal tanpa trafik proxy produksi. Retensi, beban browser, pekerjaan dan event yang bertambah, serta kapasitas host akan memengaruhi performa instalasi sebenarnya. Pengujian migrasi memverifikasi bahwa ringkasan sama dengan agregasi hourly sebelum dan setelah migrasi, perubahan volume sampel, rollback, retensi, penghapusan dan pemeriksaan paralel.

## Verifikasi perubahan 11 Desember

Pengujian ulang lokal mencakup lint, pemeriksaan tipe, unit, transport, integrasi PostgreSQL, build produksi, Edge pada lebar 1440 dan 390 piksel, serta audit npm. Skenario baru mencakup penolakan pemindahan rahasia ke tujuan lain, perubahan URL penyedia secara bersamaan, pencabutan dua sesi setelah penggantian kata sandi, filter literal, prioritas antrean, dan formulir yang tetap terisi ketika pembaruan dashboard gagal. Tes browser sengaja memutus permintaan status sementara. Pesan ECONNRESET pada langkah itu dapat muncul di terminal.

Pada database uji berisi 100.000 log sintetis, median waktu eksekusi PostgreSQL untuk menghitung log tanpa filter turun dari 49,2 ms menjadi 9,8 ms setelah menghilangkan pencarian teks kosong. Pengukuran memakai EXPLAIN ANALYZE, satu putaran pemanasan dan sepuluh pengulangan. Angka ini hanya mengukur kueri tersebut di mesin lokal. Pada 100.000 pekerjaan sintetis, kueri antrean asli dengan indeks jobs_display lebih cepat daripada penggabungan dua daftar sehingga tetap digunakan.

Catatan Docker, pemulihan dump dan koneksi internet pada tabel di bawah berasal dari pengujian sebelumnya. Ketiganya tidak dijalankan ulang pada revisi ini.

## Menjalankan ulang

Gunakan Node 24 dan npm ci. Untuk tes TLS sediakan OpenSSL di PATH. Pengguna Git for Windows dapat mengatur dua variabel berikut jika OpenSSL belum ada di PATH.

```powershell
$env:OPENSSL = 'C:/Program Files/Git/usr/bin/openssl.exe'
$env:OPENSSL_CONF = 'C:/Program Files/Git/mingw64/etc/ssl/openssl.cnf'
```

Untuk integration dan e2e, gunakan TEST_DATABASE_URL atau DATABASE_URL akun PostgreSQL yang boleh membuat database uji. Jangan arahkan ke database publik. Pada instalasi portabel ikuti pengaturan Path dan DATABASE_URL di panduan instalasi. Pastikan port 34891 kosong. E2E memakai Edge pada Windows. Di Linux pasang browser dengan `npx playwright install --with-deps chromium firefox`. BROWSER_CHANNEL dapat memilih kanal Chromium lain. BROWSER_ENGINE dapat diisi `firefox` atau `webkit` setelah browser terpasang. Untuk klaster PostgreSQL yang dibuat khusus pengujian dan dapat dibuang, set TEST_DISPOSABLE_CLUSTER=yes serta TEST_DATABASE_URL untuk menguji pemberian izin akun runtime. Tambahkan TEST_RUNTIME_ACCOUNT=yes pada E2E untuk menjalankan web dan worker sebagai manager_app. Pengujian ini mengganti kata sandi role runtime pada klaster uji, sehingga kedua opsi tersebut hanya untuk klaster sekali pakai.

```sh
npm run typecheck
npm run lint
npm test
npm run integration
npm run build
npm run e2e
npm run benchmark
npm audit --omit=dev
```

Tes opsional `npm run test:live` membutuhkan koneksi internet, antarmuka IPv4 privat dan izin membuat listener sementara. Tes hanya menerima koneksi dari alamat yang sama dengan autentikasi acak serta tujuan ipify yang sudah divalidasi. Jangan menjalankan tes ini bila IP publik tidak boleh dikirim ke ipify.

## Bukti dan cakupan

| Area | Hasil |
|---|---|
| Unit dan transport | 25 pemeriksaan lulus, termasuk subtes. Parser, duplikat, hash, autentikasi GCM, penyamaran, round-trip ekspor, parameter SQL, alamat terlarang, DNS gagal, ambang, pemulihan dan kelima strategi. |
| Protokol | Socket TCP dan TLS sungguhan ke fixture lokal HTTP CONNECT, HTTPS CONNECT, SOCKS4, SOCKS4A dan SOCKS5. Kasus 407, timeout, respons tidak valid, redirect, ukuran berlebih, IP privat, sertifikat tak dipercaya dan penyedia lokasi gagal. CA pengujian hanya diberikan ke pemanggilan tes. |
| Koneksi internet | Proxy CONNECT uji menolak autentikasi salah dan meneruskan permintaan HTTPS terautentikasi yang menghasilkan HTTP 200 dan IP publik valid. Pemeriksaan langsung juga menerima data lokasi dan jaringan. Tidak ada alamat pribadi pengguna yang dipublikasikan dalam laporan. |
| Integrasi | 15 pemeriksaan lulus, termasuk subtes. Migrasi berulang, Origin, sesi, rate limit, validasi, CRUD, enkripsi antrean, ekspor, penjadwalan, pembatalan, lease kedaluwarsa, perubahan IP, rollup, seleksi bersamaan, backup dan restore termasuk penolakan manipulasi, serta kegagalan pekerjaan dan database. Pesan Request failed internal saat pool sengaja ditutup adalah bagian dari tes 503. |
| Skala | Impor 1.000 endpoint ke PostgreSQL dan pembacaan halaman terakhir berhasil. Pemrosesan memakai batch dan transaksi. Ini pengujian fungsi, tanpa jaminan throughput atau kapasitas VPS tertentu. |
| Browser produksi | Login, grup, tambah proxy, seleksi, pemeriksaan via worker, penolakan loopback, impor, unduhan, perpindahan modul, tema, tampilan detail dan logout. Lebar desktop 1440 dan ponsel 390 piksel. Screenshot lokal dibuat oleh tes. |
| Build dan pengembangan | Typecheck, lint dan build produksi lulus. Server pengembangan Turbopack berhasil menjalankan login, seed terisolasi, penggantian nama dan penghapusan grup, duplikasi dengan kredensial, filter gabungan, edit dan hapus massal. |
| Windows portabel | Inisialisasi, migrasi ulang, pembacaan kredensial dengan DPAPI, startup, login, ringkasan kosong, heartbeat aktif dan logout terverifikasi pada port 3000. |
| Docker Compose | Image dibangun dari lockfile di Linux. PostgreSQL dan web sehat, migrasi 001–003 selesai, worker aktif. Tes awal menangkap ambang lama sesaat setelah perubahan Settings. Worker kini membaca konfigurasi dan kunci penyedia saat memulai setiap tes. Uji ulang langsung menghasilkan Offline pada ambang satu. Hash berkas worker dan migrasi di container cocok dengan sumber. |
| Pemulihan | Backup konfigurasi, restore, pencabutan sesi dan persistensi setelah restart berhasil. Dump PostgreSQL dipulihkan ke database terpisah. Jumlah dan checksum ID beserta kredensial terenkripsi cocok. Distro WSL uji telah dibersihkan setelah verifikasi. |

Untuk menguji Compose, buat instalasi **kosong dan sekali pakai** sesuai panduan. Tunggu web sehat dan worker aktif. Skrip berikut sengaja membuat admin acak, mengubah pengaturan dan memulihkan snapshot. Jalankan hanya pada volume uji baru dari shell Linux.

```sh
docker compose config --quiet
docker compose ps -a
docker compose exec -T -e DISPOSABLE_INSTALL=yes web node --input-type=module < tests/compose-smoke.mjs
docker compose restart web worker
docker compose exec -T db psql -U manager -d manager -c 'select count(*) from proxies'
```

## Batasan operasional

- Satu ruang administrasi dan satu worker per instalasi. Tidak ada RBAC, MFA bawaan, atau isolasi antarpengguna. Gunakan akses privat. Tidak ada audit penetrasi independen.
- Hanya pemeriksaan tujuan HTTPS tepercaya yang mengembalikan IP publik. Tidak mengikuti redirect. HTTP dan HTTPS proxy mendukung CONNECT dengan Basic. SOCKS4 dan 4A membutuhkan tujuan IPv4. DNS tujuan dipastikan oleh server sebelum tunnel. Hasil tidak mengukur resolver jarak jauh secara terpisah.
- Adapter bawaan untuk bentuk respons ipwho.is dan ipinfo.io. Kelengkapan, kuota, akurasi dan dukungan API key bergantung pada layanan. Tidak ada pengujian paket berbayar. Tes koneksi lokal mencakup kelima protokol, tetapi uji internet melalui proxy memakai HTTP CONNECT.
- Rotasi menghasilkan pilihan dan alternatif. Sticky berlaku untuk satu profil. Tidak ada gateway, pengubahan proxy OS, pengukuran bandwidth atau integrasi format pihak ketiga yang tidak terdokumentasi.
- Antarmuka terutama berbahasa Inggris. Pilihan Indonesia menerjemahkan navigasi, sebagian label serta format waktu. Notifikasi ada di dashboard. Filter dan pilihan tabel bersifat sementara.
- Batas ukuran, kebijakan pemulihan dan retensi dijelaskan di panduan penggunaan dan keamanan. Restore konfigurasi memerlukan kunci sama. Gunakan backup PostgreSQL untuk seluruh riwayat. Riwayat yang berkembang membutuhkan pemantauan kapasitas disk.
- Pengujian deployment dilakukan secara lokal. Publikasi ke VPS, DNS, firewall, sertifikat domain, ketahanan jangka panjang dan hasil pada proxy pribadi pengguna bergantung pada lingkungan tujuan.
- Saat instalasi, npm memperingatkan bahwa beberapa plugin lint bawaan konfigurasi Next masih mencantumkan ESLint sampai versi 9 dalam peer dependencies. Proyek mengunci ESLint 10. Jalankan ulang lint setelah pembaruan dependensi. Audit dependensi runtime pada tanggal pengujian melaporkan nol kerentanan yang diketahui. Hasil audit dapat berubah.

## Peta pemeriksaan terhadap spesifikasi

| Bagian | Implementasi dan cara memeriksa |
|---|---|
| 1–3 · Platform, teknologi dan antarmuka | Lihat keputusan arsitektur, lockfile, shell App Router, CSS responsif dan tes browser. Navigasi memuat sebelas modul. |
| 4 · Ringkasan | `lib/read.ts` membaca inventaris, distribusi, histori, log dan status. `ui/dashboard.tsx` dan `ui/chart.tsx` menampilkan nilai kosong jika belum ada pengukuran. Tes integrasi memeriksa statistik setelah sukses, gagal dan restore. |
| 5 · Inventaris | `ui/inventory.tsx`, `lib/inventory.ts` dan `lib/service.ts` mengelola kolom, pilihan, filter, salin, edit dan operasi massal. Uji identitas akun yang berbeda, konflik duplikat serta halaman akhir ada dalam suite. |
| 6 dan 13 · Pertukaran data | `ui/transfer.tsx` dan parser bersama. Tes memeriksa format, escaping, invalid, duplikat, masking, konfirmasi, penolakan password salah dan unduhan. |
| 7–9 · Jaringan, IP dan latensi | `lib/network.ts`, `transport.ts` dan `providers.ts`. Periksa tes transport lokal, tes internet opt-in, perubahan IP dan tabel perbandingan. |
| 10 dan 18 · Pemantauan dan skala | `lib/queue.ts`, `monitor.ts`, `scripts/worker.ts` dan migrasi 003. Tes mencakup klaim bersamaan, pembatalan, revisi, lease kedaluwarsa, kegagalan, pemulihan dan agregasi. |
| 11–12 · Grup dan rotasi | Foreign key grup, editor bobot dan pemilih transaksional di `lib/rotation.ts`. Uji algoritme, sticky, kandidat kosong, simulasi dan posisi bersamaan. |
| 14–17 · Log, keamanan, database dan pengaturan | Lihat handler API, `proxy.ts`, migrasi, layanan backup, panduan keamanan dan tes integrasi. Periksa log melalui Activity Logs. |
| 19–23 · Instalasi dan penyerahan | README, seluruh panduan di docs, peluncur Windows, Dockerfile, compose.yaml, contoh lingkungan, migrasi, seed opsional, skrip npm dan kode tes ada dalam sumber. |

Tes otomatis memilih jalur penting dan kegagalan yang dapat diulang. Pemeriksaan kode melengkapi cakupan untuk variasi filter, pilihan tampilan dan konfigurasi. Uji ulang endpoint, kredensial, kebijakan egress dan prosedur recovery di lingkungan tujuan sebelum menyimpan data penting.
