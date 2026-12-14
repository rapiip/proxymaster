# Menggunakan My Proxy Manager

## Inventaris

Tambahkan endpoint lewat Add proxy. HTTP berarti koneksi biasa ke proxy yang menerima CONNECT. HTTPS berarti TLS juga digunakan ke proxy. Untuk SOCKS4 dan SOCKS4A hanya user ID yang didukung. SOCKS5 mendukung username dan password. Pemeriksaan tujuan selalu memakai HTTPS. Gunakan hanya proxy yang Anda miliki atau berhak kelola.

Nama kosong diisi alamat dan port. Duplikat ditentukan oleh protokol, host ternormalisasi, port dan username. Untuk mengganti password, edit dan masukkan ulang kedua kolom. Kolom kosong mempertahankan kredensial hanya jika host, port dan protokol tetap sama. Saat mengubah salah satunya, termasuk lewat Duplicate, masukkan ulang kredensial atau pilih Remove credentials.

Dashboard menghentikan pembaruan berkala saat tab tersembunyi dan memeriksa data lagi saat tab dibuka. Jika jaringan terganggu, peringatan muncul dan isian tetap tersedia. Periksa kembali data setelah tersambung. Sesi yang kedaluwarsa tetap mengharuskan login ulang.

Gunakan pencarian global dengan Enter atau Ctrl K. Tabel mendukung sortir, kolom, filter, halaman dan pilihan lintas halaman. Pilihan tetap ada ketika berpindah modul. Periksa jumlah sebelum aksi massal. Test matching mencakup semua halaman yang cocok. Menonaktifkan proxy mengeluarkannya dari pengujian dan rotasi. Menghapus proxy juga menghapus pengukurannya. Kegagalan koneksi tidak pernah menghapus proxy.

Buat grup, lalu pindahkan satu anggota atau gunakan Bulk edit untuk banyak proxy. Satu grup utama per proxy dan banyak tag. Menghapus grup melepaskan anggotanya serta menghapus profil rotasi grup itu.

## Impor dan ekspor

Tempel atau buka TXT, CSV, JSON atau JSONL. Contoh format berikut memakai alamat dokumentasi yang akan diblokir saat diuji.

```text
example.org:8080
example.org:8080:username:password
username:password@example.org:8080
socks5://username:password@example.org:1080
https://[2001:db8::1]:443
```

Gunakan percent encoding untuk karakter khusus dalam URL. Tanpa protokol, default HTTP. CSV mendukung header host,port,protocol,username,password,name,provider,country,code,kind serta kolom teks lain sesuai API. Tanpa header urutannya host,port,username,password,protocol. JSON menerima objek, array objek atau array string. JSONL satu objek per baris. Baris kosong diabaikan. Edit sumber dan ulangi preview untuk memperbaiki nomor rekaman yang dilaporkan. Kredensial terlihat di editor sumber milik Anda. Hapus setelah selesai.

Pilih grup tujuan dan jalankan impor. Worker memeriksa keunikan lagi. Jumlah akhir bisa berubah bila inventaris diedit bersamaan. Lihat hasil di Bulk Import. Skipped adalah invalid ditambah duplikat. Pembatalan mempertahankan batch yang sudah tersimpan. Batas tiap permintaan 8 MiB termasuk JSON dan maksimal 50.000 rekaman per batch. Bagi file besar. Tidak ada kuota jumlah proxy tersimpan.

Di Export Center, filter grup, negara, protokol, kesehatan atau pilihan inventaris. TXT memakai template saja. CSV, JSON dan JSONL menyertakan bidang konfigurasi umum dan string proxy. Pilih template kredensial untuk penyamaran atau penyertaan. Ekspor lengkap memerlukan konfirmasi dan autentikasi ulang. CSV menambahkan apostrof pada nilai berisiko formula. Gunakan JSON atau URL untuk karakter khusus dan nilai yang harus persis sama. Clipboard membutuhkan HTTPS atau localhost. Gunakan backup untuk memindahkan konfigurasi lengkap.

## Pengukuran dan kesehatan

- Proxy Tester mendukung satu, beberapa, atau semua proxy aktif. Pilih beberapa di Proxy Manager untuk tabel perbandingan. Klik waktu untuk detail lengkap. Durasi dalam milidetik. TCP hanya mengukur pembentukan socket ke hop pertama. Target TLS mengukur handshake tujuan. Ready dihitung sejak awal termasuk DNS, negosiasi proxy dan TLS. TTFB sampai byte respons pertama. Total sampai respons selesai atau gagal, sebelum lookup lokasi. Tidak ada pengukuran bandwidth.
- Sukses memerlukan TLS valid, HTTP 2xx, dan alamat IP publik yang dapat diparsing. Kredensial dikirim saat diperlukan. Proxy yang membolehkan akses anonim dapat menerima permintaan tanpa memeriksa kredensial. IP yang sama dengan koneksi langsung tidak membuktikan kegagalan.
- Unknown menandakan belum diuji. Kegagalan sebelum ambang dan latensi tinggi menghasilkan Unstable. Kegagalan berulang sampai ambang menghasilkan Offline. Keberhasilan memulihkan status jika auto recovery aktif. Bila dimatikan, aktifkan kembali dan uji ulang untuk melepaskan status Offline. Riwayat kegagalan berselang juga dapat mempertahankan Unstable sementara.
- Uptime adalah persentase pengujian akhir yang sukses, berbobot jumlah sampel. Percobaan ulang dalam satu tugas dihitung satu kali. Tidak ada interpolasi untuk waktu tanpa sampel. Rata-rata latensi memakai hasil sukses. Statistik ringkas memakai seluruh riwayat yang tersimpan. Grafik memakai jendela waktu terpilih. Aktif berarti enabled dan gagal pada ringkasan berarti Offline.
- Interval mengikuti pengaturan umum atau penggantian per proxy. Worker memeriksa jadwal sekitar setiap lima detik. Interval dihitung setelah pemeriksaan selesai. Antrean padat bisa menunda eksekusi. Monitoring menampilkan riwayat, pekerjaan dan pembatalan. Perubahan konfigurasi saat tes berjalan dapat membuat hasil lama dilewati.
- IP Intelligence membandingkan IP server aplikasi dengan IP keluar terakhir. Klik waktu untuk melihat metadata yang benar-benar tersedia. Informasi lokasi bergantung pada penyedia dan bisa tidak akurat. Layanan lokasi yang gagal menghasilkan peringatan terpisah. Negara, kota dan ISP inventaris dapat diperbarui oleh hasil lookup. Gunakan Provider untuk nama pemasok milik Anda.
- Activity Logs menyimpan operasi dan perubahan kesehatan. Lonceng menampilkan kejadian terbaru yang memerlukan perhatian. Tidak ada pengiriman email atau SMS.

## Rotasi dan pengaturan

Profil memilih kandidat yang aktif, sehat, sesuai grup, batas kegagalan dan cooldown. Unstable bisa diizinkan. Round robin mengunci posisi tiap profil dalam transaksi. Random mengundi merata. Lowest latency menggunakan pengukuran terbaru. Failover mendahulukan primary lalu anggota yang memenuhi syarat menurut urutan pembuatan. Weighted random menggunakan bobot editor. Sticky mempertahankan satu pilihan per profil selama masih memenuhi syarat. Release and select melepaskannya. Preview tidak memajukan posisi. Hasil acak dapat berbeda saat dipakai.

Pemanggil menerima satu endpoint dan daftar alternatif berurutan sesuai jumlah retry. Pemanggil sendiri yang mencoba alternatif dan mengatur trafik. Aplikasi tidak mengubah jaringan perangkat atau menyediakan gateway.

Settings mengatur nama, zona waktu IANA, tema, bahasa, waktu tunggu, interval, sesi, dan penyedia. Pilihan tema di browser mengesampingkan default hingga pengaturan disimpan. Bahasa Indonesia tersedia untuk navigasi, sejumlah judul dan label, serta format waktu. Sebagian teks teknis dan pesan masih berbahasa Inggris. Untuk endpoint baru, ubah daftar izin server, restart web dan worker, lalu pilih URL dan adapter yang sesuai. Mengubah URL penyedia menghapus kunci lama kecuali Anda memasukkan pengganti.
