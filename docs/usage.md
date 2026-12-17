# Menggunakan ProxyMaster

## Inventaris

Di **Manage inventory**, buka **Saved views** untuk menyimpan, menerapkan, atau memperbarui filter, pencarian, sortir, ukuran halaman, dan kolom desktop. Tampilan tersimpan berlaku untuk akun tersebut di peramban ini. **Copy view link** membagikan filter terstruktur, sortir, ukuran halaman, dan kolom tanpa memasukkan pencarian bebas, negara, penyedia, atau pilihan baris ke URL. Penerima tautan tetap masuk ke akun yang memiliki akses ke inventaris.

Gunakan **Open matches in Tester** atau **Open matches in Export** untuk meneruskan filter aktual, termasuk pencarian bebas, di tab yang sama. Cakupan terpisah dari tautan berbagi dan berlaku selama 30 menit. Jika cakupan hilang atau kedaluwarsa, buka kembali dari Proxy Manager. **Export selected** membawa ID pilihan sehingga hasil tetap terbatas ke baris yang ditinjau.

Tambahkan endpoint lewat Add proxy. HTTP berarti koneksi biasa ke proxy yang menerima CONNECT. HTTPS berarti TLS juga digunakan ke proxy. Untuk SOCKS4 dan SOCKS4A hanya user ID yang didukung. SOCKS5 mendukung username dan password. Pemeriksaan tujuan selalu memakai HTTPS. Gunakan hanya proxy yang Anda miliki atau berhak kelola.

Nama kosong diisi alamat dan port. Duplikat ditentukan oleh protokol, host ternormalisasi, port dan username. Untuk mengganti password, edit dan masukkan ulang kedua kolom. Kolom kosong mempertahankan kredensial hanya jika host, port dan protokol tetap sama. Saat mengubah salah satunya, termasuk lewat Duplicate, masukkan ulang kredensial atau pilih Remove credentials.

Dashboard menghentikan pembaruan berkala saat tab tersembunyi dan memeriksa data lagi saat tab dibuka. Jika jaringan terganggu, peringatan muncul dan isian tetap tersedia. Periksa kembali data setelah tersambung. Sesi yang kedaluwarsa tetap mengharuskan login ulang.

Gunakan pencarian global dengan Enter atau Ctrl K. Tabel mendukung sortir, kolom, filter, halaman dan pilihan lintas halaman. Pilihan tetap ada ketika berpindah modul. Periksa jumlah sebelum aksi massal. Test matching mencakup semua halaman yang cocok. Menonaktifkan proxy mengeluarkannya dari pengujian dan rotasi. Menghapus proxy juga menghapus pengukurannya. Kegagalan koneksi tidak pernah menghapus proxy.

Buat grup, lalu pindahkan satu anggota atau gunakan Bulk edit untuk banyak proxy. Satu grup utama per proxy dan banyak tag. Menghapus grup melepaskan anggotanya serta menghapus profil rotasi grup itu.

Gunakan **Cleanup** untuk meninjau proxy Offline yang akan diarsipkan atau proxy Unreliable yang akan dinonaktifkan. Pilih hasil filter saat ini atau seluruh inventaris, periksa jumlah dan contoh kandidat, lalu konfirmasi. Proxy yang pulih atau sudah berubah setelah pratinjau dapat dilewati. Arsip menghentikan monitoring dan mengeluarkan endpoint dari inventaris aktif, ekspor, serta rotasi. Riwayat tetap mengikuti kebijakan retensi. Buka **Archived proxies** untuk memulihkan endpoint dengan status aktif sebelumnya atau meninjau penghapusan permanen beserta pengukurannya.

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

Pilih grup tujuan dan jalankan impor. Worker memeriksa keunikan lagi sehingga jumlah akhir bisa berubah bila inventaris diedit bersamaan. Buka **Bulk Import** untuk melihat hasil atau mengunduh CSV yang berisi posisi sumber dan alasan setiap rekaman dilewati. Setelah impor selesai, **Check imported proxies** membuka sesi pemeriksaan khusus anggota yang baru ditambahkan. Pembatalan mempertahankan batch yang sudah tersimpan. Batas tiap permintaan 8 MiB termasuk JSON dan maksimal 50.000 rekaman per batch. Bagi file besar.

Di Export Center, filter grup, negara, protokol, kesehatan atau pilihan inventaris. Gunakan pratinjau untuk memeriksa format dan jumlah, lalu batasi hasil ke 50.000 proxy per berkas. TXT memakai template saja. CSV, JSON dan JSONL menyertakan bidang konfigurasi umum dan string proxy. Filter negara dapat mencakup lokasi hasil pemeriksaan. Kolom negara pada berkas mengambil konfigurasi yang dimasukkan operator agar hasil pemeriksaan tidak menjadi pengaturan manual saat diimpor. Pilih template kredensial untuk penyamaran atau penyertaan. Ekspor lengkap memerlukan konfirmasi dan autentikasi ulang. CSV menambahkan apostrof pada nilai berisiko formula. Gunakan JSON atau URL untuk karakter khusus dan nilai yang harus persis sama. Clipboard membutuhkan HTTPS atau localhost. Gunakan backup untuk memindahkan konfigurasi lengkap.

## Pengukuran dan kesehatan

- Proxy Tester mendukung satu, beberapa, atau semua proxy aktif. Pilih beberapa di Proxy Manager untuk tabel perbandingan. Klik waktu untuk detail lengkap. Durasi dalam milidetik. TCP hanya mengukur pembentukan socket ke hop pertama. Target TLS mengukur handshake tujuan. Ready dihitung sejak awal termasuk DNS, negosiasi proxy dan TLS. TTFB sampai byte respons pertama. Total sampai respons selesai atau gagal, sebelum lookup lokasi. Tidak ada pengukuran bandwidth.
- Sukses memerlukan TLS valid, HTTP 2xx, dan alamat IP publik yang dapat diparsing. Kredensial dikirim saat diperlukan. Proxy yang membolehkan akses anonim dapat menerima permintaan tanpa memeriksa kredensial. IP yang sama dengan koneksi langsung tidak membuktikan kegagalan.
- Unknown menandakan belum diuji. Kegagalan sebelum ambang dan latensi tinggi menghasilkan Unstable. Kegagalan berulang sampai ambang menghasilkan Offline. Keberhasilan memulihkan status jika auto recovery aktif. Bila dimatikan, aktifkan kembali dan uji ulang untuk melepaskan status Offline. Riwayat kegagalan berselang juga dapat mempertahankan Unstable sementara.
- Uptime adalah persentase pemeriksaan akhir yang sukses, berbobot jumlah sampel. Percobaan ulang dalam satu tugas dihitung satu kali. Rata-rata latensi memakai hasil sukses. Overview memakai ringkasan per jam yang masih tersimpan dari versi koneksi aktif. Pada Tester dan Monitoring, pemilih rentang berlaku pada statistik, grafik, dan perbandingan. Grafik menampilkan interval tanpa data. Perbandingan memakai pengukuran mentah yang tersimpan dalam rentang yang sama.
- Interval mengikuti pengaturan umum atau penggantian per proxy. Worker memeriksa jadwal sekitar setiap lima detik. Interval dihitung setelah pemeriksaan selesai. Antrean padat bisa menunda eksekusi. Monitoring menampilkan riwayat, pekerjaan dan pembatalan. Perubahan konfigurasi saat tes berjalan dapat membuat hasil lama dilewati.
- IP Intelligence membandingkan hasil berhasil dari server aplikasi dan proxy dalam 15 menit terakhir. Gunakan **Perbarui kedua IP** untuk menjalankan pengukuran ulang. Periksa waktu keberhasilan dan hasil pemeriksaan terakhir sebelum menggunakan kembali IP lama. Lokasi dari penyedia tampil sebagai pengamatan tersendiri. Nilai lokasi tersimpan tetap dapat diedit dan diprioritaskan di inventaris. Gunakan Provider untuk nama pemasok milik Anda.
- Setiap permintaan pemeriksaan menghasilkan sesi dengan progres, hasil lulus dan gagal, pekerjaan tertunda, serta alasan proxy dilewati. Buka **Recent check runs** di Tester atau Monitoring. Pada sesi yang sudah selesai, **Retry failed checks** menguji ulang anggota yang gagal.
- Monitoring menampilkan detak worker yang terakhir berhasil, jumlah pemeriksaan terlambat, dan rekaman tertua sesuai dua kebijakan retensi. Status backlog menandakan ada data yang menunggu batch pembersihan. Retensi mentah mencakup pemeriksaan, aktivitas, pekerjaan terminal dan insiden yang telah pulih. Ringkasan per jam dapat disimpan lebih lama.
- Activity Logs menyimpan operasi dan perubahan kesehatan. Lonceng membuka kotak masuk insiden yang mengelompokkan kegagalan berulang dan menyimpan waktu pemulihan. Tandai dibaca atau tunda selama satu jam untuk mengatur kembali peringatan.

## Rotasi dan pengaturan

Profil memilih kandidat yang aktif, sehat, sesuai grup, batas kegagalan, cooldown, dan usia pengukuran. Unstable bisa diizinkan. Verified memerlukan jumlah pemeriksaan serta tingkat keberhasilan minimum dari versi koneksi saat ini, dan pemeriksaan sukses yang masih baru. Mengganti alamat atau autentikasi memulai generasi baru, sementara pengukuran sebelumnya tetap tersedia di riwayat. Round robin mengunci posisi tiap profil dalam transaksi. Random mengundi merata. Lowest latency menggunakan pengukuran terbaru. Failover mendahulukan primary lalu anggota yang memenuhi syarat menurut urutan pembuatan. Weighted random menggunakan bobot editor. Sticky mempertahankan satu pilihan per profil selama masih memenuhi syarat. Release and select melepaskannya. Preview menampilkan alasan kandidat tidak memenuhi syarat tanpa memajukan posisi. Hasil acak dapat berbeda saat dipakai.

**Move verified proxies** menampilkan kandidat sesuai cakupan, grup asal, dan profil rotasi yang terdampak sebelum memindahkan grup utama. Gunakan saved view bila hanya ingin mengelompokkan hasil filter secara dinamis.

Pemanggil menerima satu endpoint dan daftar alternatif berurutan sesuai jumlah retry. Pemanggil sendiri yang mencoba alternatif dan mengatur trafik. Aplikasi tidak mengubah jaringan perangkat atau menyediakan gateway.

Settings mengatur nama, zona waktu IANA, tema, bahasa, waktu tunggu, interval, sesi, dan penyedia. Pilihan tema di browser mengesampingkan default. Draft konfigurasi tetap tersedia untuk sesi kerja ketika berpindah modul dan dapat disimpan atau direset. Bahasa Indonesia tersedia untuk navigasi, judul, label, dan format waktu, dengan detail teknis sumber tetap tersedia. Untuk endpoint baru, ubah daftar izin server, restart web dan worker, lalu pilih URL dan adapter yang sesuai. Mengubah URL penyedia menghapus kunci lama kecuali Anda memasukkan pengganti.
