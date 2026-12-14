# ProxyMaster

ProxyMaster adalah aplikasi self-hosted untuk mengelola inventaris proxy dan memantau koneksi dari satu ruang kerja. Tambahkan endpoint HTTP, HTTPS, SOCKS4, SOCKS4A, atau SOCKS5, lalu gunakan riwayat pengujian untuk melihat kapan koneksi melambat, terputus, atau berganti IP keluar.

![Dasbor ProxyMaster dengan pintasan tambah dan impor proxy, ringkasan kesehatan, serta aktivitas terbaru](docs/images/overview.png)

## Yang bisa dilakukan

| Kebutuhan | Fitur |
| --- | --- |
| Mengelola inventaris | Cari endpoint, atur grup dan tag, edit beberapa proxy sekaligus, atau impor TXT, CSV, JSON, dan JSONL dengan pratinjau duplikat. |
| Menyelidiki koneksi | Periksa IP keluar, waktu koneksi, TLS, dan waktu hingga byte pertama. Bandingkan hasil antarproxy di Proxy Tester. |
| Memantau kesehatan | Jadwalkan pemeriksaan lewat worker. Tinjau uptime, latensi, perubahan status, dan aktivitas dari dasbor. |
| Memilih dan mengekspor | Pratinjau pilihan profil rotasi dan ekspor endpoint yang cocok. Aplikasi pemanggil menggunakan endpoint hasil pilihan untuk mengirim trafik. |

Antarmuka mendukung tema terang dan gelap. Di ponsel, setiap proxy memiliki daftar atribut dan menu tindakan sendiri. [Lihat inventaris di ponsel](docs/images/mobile-inventory.png).

## Mulai dengan Docker Compose

Siapkan Git, Docker Engine dengan Compose, dan Node.js 24 untuk membuat konfigurasi awal. Jalankan perintah berikut di Bash dari mesin tempat aplikasi akan digunakan.

```bash
git clone https://github.com/rapiip/proxymaster.git
cd proxymaster
node scripts/setup.mjs
docker compose build migrate
docker compose up -d --no-build
docker compose ps -a
```

Saat layanan `migrate` selesai dengan kode 0 dan `web` siap, buat akun administrator. Masukkan kata sandi baru sepanjang minimal 12 karakter.

```bash
read -rs -p 'Kata sandi administrator: ' password
printf '\n'
printf '%s' "$password" | docker compose exec -T web npm run admin
unset password
```

Buka [http://127.0.0.1:3000](http://127.0.0.1:3000) dan masuk dengan nama `admin` serta kata sandi tadi. Pilih **Add proxy** untuk menambahkan endpoint pertama. Untuk menjeda instalasi, jalankan `docker compose stop`.

## Mulai di Windows 11

Pada Windows x64, peluncur PowerShell memakai npm untuk memasang Node.js 24 dan PostgreSQL 17 di direktori `.local`. Sediakan port 3000 dan 55439, lalu jalankan dari folder hasil clone.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows.ps1 -Action ShowPassword
```

Jalankan `ShowPassword` di terminal pribadi untuk membaca kredensial awal. Buka alamat lokal yang sama dan ganti kata sandi melalui **Account → Change password**. Gunakan `-Action Stop` untuk berhenti, `-Action Build` setelah mengubah kode, atau `-Action Rebuild` jika dependensi berubah. Untuk pemulihan akun dari server, gunakan `-Action ResetPassword`. Tindakan ini mencabut seluruh sesi.

## Konfigurasi dan data

Setup menghasilkan `.env` dengan kunci acak dan kata sandi khusus instalasi. Simpan `MASTER_KEY` terpisah dari cadangan database agar kredensial dapat dipulihkan. Compose dan peluncur Windows memakai penyimpanan yang terpisah.

Setiap akun memiliki akses administrator ke satu ruang kerja. Untuk akses jarak jauh, gunakan HTTPS dan batasi akses ke operator yang dipercaya. Atur `APP_ORIGIN` agar persis sama dengan alamat yang dibuka di browser. [Panduan instalasi dan reverse proxy](docs/install.md) · [Panduan keamanan dan pemulihan](docs/security.md).

## Pengembangan dan dokumentasi

- [Mulai berkontribusi dan jalankan pemeriksaan lokal](CONTRIBUTING.md)
- [Penggunaan aplikasi dan arti metrik](docs/usage.md)
- [Arsitektur web, worker, dan PostgreSQL](docs/architecture.md)
- [Referensi API](docs/api.md)
- [Metode dan cakupan pengujian](docs/testing.md)
- [Pelaporan masalah keamanan](SECURITY.md)
