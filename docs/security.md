# Keamanan dan pemulihan

## Batas kepercayaan

Instalasi pribadi satu ruang kerja. Semua akun adalah administrator penuh. Tidak ada isolasi tenant. Gunakan jaringan privat atau VPN, firewall host, TLS di reverse proxy, akun sistem terbatas, pembaruan dependensi serta pembatasan koneksi di depan aplikasi. Jangan simpan rahasia di nama, metadata, tag, catatan, URL endpoint, screenshot atau log. Batasi hak baca .env, .local dan cadangan. Windows mengandalkan ACL direktori pengguna.

- Kata sandi admin di-hash dengan scrypt dan salt acak. Cookie acak 256 bit memakai HttpOnly, SameSite Strict, path akar, dan Secure serta awalan __Host- pada HTTPS. Database hanya menyimpan digest token dan kedaluwarsa absolut. Logout mencabut sesi saat ini. **Account → Change password** memerlukan kata sandi lama dan mencabut semua sesi akun tersebut. ResetPassword di Windows mencabut seluruh sesi instalasi. Durasi baru berlaku saat login berikutnya.
- Pada instalasi Windows, perubahan melalui browser tidak memperbarui berkas DPAPI `.local/initial-login.xml`. Setelah berhasil masuk dengan kata sandi baru, berkas awal yang sudah tidak berlaku boleh dihapus. Jangan menyimpan kata sandi baru di dalam proyek.
- Setiap POST memeriksa Origin persis, header khusus, JSON dan batas body 8 MiB. CSP memakai nonce per halaman. Embedding ditolak. Respons sensitif memakai no-store. TLS dan HSTS diatur pada reverse proxy. Jangan mencatat header autentikasi atau isi permintaan.
- Rate limit PostgreSQL berlaku bersama untuk login seluruh instalasi (LOGIN_LIMIT default 8 per menit), 300 permintaan per sesi per menit, serta batas lebih rendah untuk lookup, ekspor rahasia dan backup. Tambahkan batas per alamat di reverse proxy untuk mengurangi risiko penguncian global.
- MASTER_KEY harus 32 byte acak dalam 64 karakter heksadesimal. Username dan password proxy, kunci provider, isi impor yang menunggu dan backup konfigurasi menggunakan AES-256-GCM, nonce acak 96 bit, tag autentikasi dan konteks terikat. HMAC membedakan kombinasi protokol, host, port dan username. Kunci disimpan di luar database. Metadata dan hasil pemeriksaan tidak dienkripsi pada tingkat kolom. Enkripsi juga disk, dump, dan media cadangan.
- Jangan mengganti MASTER_KEY begitu saja. Kunci diperlukan untuk membuka data lama dan mengenali duplikat. Untuk rotasi, buat instalasi baru dengan kunci baru, migrasikan konfigurasi secara terkendali, masukkan ulang rahasia, verifikasi dan cabut kredensial lama. Belum ada rotasi kunci daring. Bila kunci hilang, rahasia lama tidak dapat dipulihkan.
- Hanya operasi backend yang memerlukan rahasia yang membukanya. Ekspor eksplisit merupakan jalur pelepasan kredensial ke administrator. Memerlukan konfirmasi dan verifikasi ulang. Bersihkan clipboard, riwayat clipboard dan unduhan sensitif. Jangan mengimpor data yang tidak dipercaya tanpa meninjau pratinjau.
- Compose memisahkan akun migrasi manager dan akun runtime manager_app. Database hanya dipublikasikan ke loopback host. Web dan worker berjalan sebagai pengguna node tanpa kapabilitas Linux tambahan. Satu worker per instalasi menjaga batas konkuren global. SQL memakai parameter terikat dan identifier dari daftar tetap. Jangan memberi pengguna luar akses database atau socket Docker.

## Jaringan

CHECK_URLS berisi daftar URL pemeriksa IP tepercaya dipisahkan koma. GEO_URLS berisi URL dasar penyedia. Hanya hostname HTTPS port 443 tanpa userinfo, fragment atau redirect. Jangan memasukkan token ke dua daftar tersebut karena daftar terlihat di Settings. Pilih adapter yang cocok dan masukkan kunci melalui Settings. Provider mengetahui IP yang dicari dan IP langsung server. Matikan provider jika tidak diperlukan.

Semua hasil DNS harus lolos pemeriksaan alamat. Koneksi memakai IP numerik yang diperiksa, mempertahankan identitas TLS hostname dan memverifikasi sertifikat. CONNECT dan SOCKS diarahkan ke IP tujuan yang dipilih. SOCKS4A mengirim bentuk numerik dalam bidang domain untuk menghindari resolusi ulang. Loopback, link-local, metadata umum, rentang khusus dan jaringan privat diblokir. PRIVATE_PROXY_CIDRS dapat mengizinkan alamat privat hop proxy yang benar-benar dipercaya, misalnya satu /32. Pengecualian ini tidak berlaku untuk tujuan pemeriksa IP, loopback atau link-local. Jangan memasukkan subnet luas.

Berikan pembatasan egress tambahan di VPS dan mesin proxy. Proxy jarak jauh mengendalikan rutenya sendiri. TLS melindungi identitas tujuan. HTTP CONNECT biasa dan SOCKS dapat mengirim autentikasi hop pertama tanpa enkripsi. Gunakan HTTPS proxy atau jaringan privat terenkripsi bila perlu. Pengujian tidak meneruskan body yang dipilih pengguna. Timeout koneksi dan total dibatasi, DNS memiliki batas sendiri, header maksimal 16 KiB, body maksimal 64 KiB. Worker membatalkan socket saat tugas dibatalkan dan memeriksa lease serta revisi sebelum menyimpan hasil.

## Backup konfigurasi

Di Settings masukkan password admin, unduh .mpm dan simpan MASTER_KEY terpisah. Restore memerlukan kunci sama dan endpoint yang masih diizinkan. Hentikan monitoring, selesaikan atau batalkan antrean, buat backup penuh, pilih file dan klik Verify backup. Tinjau jumlah grup, proxy dan profil pada cadangan serta instalasi saat ini. Jika hasil cocok dan antrean kosong, ketik RESTORE. Pemulihan transaksional mengganti grup, proxy, profil dan pengaturan, menghapus pengukuran proxy dan pekerjaan, serta mempertahankan akun, log dan riwayat langsung. Semua sesi dicabut. Masuk kembali, periksa konfigurasi dan aktifkan monitoring bila siap. Gunakan dump penuh untuk konfigurasi yang melampaui 8 MB.

## Backup PostgreSQL lengkap

Jalankan dari host dengan Node 24 dan Docker Compose. Jangan menggunakan redirection biner PowerShell lama untuk dump.

```sh
npm run backup -- ./manager.dump
npm run restore -- ./manager.dump
```

Backup menolak menimpa berkas. Bila perintah gagal, buang hasil parsial. Gunakan hanya dump tepercaya karena restore PostgreSQL dapat menjalankan SQL. Restore membuat database baru bernama restore_... dan mencetak namanya. Sesi dicabut, pekerjaan tertunda dibatalkan, monitoring dimatikan. Database aktif tetap utuh. Verifikasi jumlah proxy, akun, grup dan riwayat, serta kesesuaian MASTER_KEY. Untuk Compose, hentikan web dan worker, isi APP_DB_NAME dengan nama hasil restore, lalu jalankan `docker compose up -d --no-build --force-recreate` agar migrasi dan grant berlaku. Kembali ke nama lama jika diperlukan. Aktifkan monitoring setelah verifikasi.

Untuk PostgreSQL mandiri, sediakan pg_dump, createdb, pg_restore dan psql versi 17 atau kompatibel di PATH, set NATIVE_PG=yes dan DATABASE_URL akun operator yang berhak membuat database. Gunakan perintah npm yang sama. Setelah verifikasi, arahkan DATABASE_URL ke database baru, jalankan migrasi dan restart proses. Peluncur portabel selalu memakai database postgres di 55439. Untuk beralih ke hasil restore gunakan startup manual atau lakukan pengalihan nama database saat seluruh aplikasi berhenti dengan bantuan administrator PostgreSQL.

Simpan beberapa versi cadangan di luar host, batasi akses, dan uji pemulihan berkala. Worker mengikuti dua pengaturan retensi. Riwayat mentah, pekerjaan terminal dan event disimpan 30 hari secara default. Ringkasan per jam disimpan tanpa batas hingga operator menetapkan batasnya. Cleanup memerlukan pratinjau dan konfirmasi operator.
