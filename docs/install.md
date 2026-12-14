# Instalasi dan operasi

## Windows 11 dengan peluncur

Gunakan Windows x64, PowerShell 5.1 atau lebih baru, serta npm yang bisa mengakses registry. Jalankan perintah pada README dari direktori proyek. Opsi ExecutionPolicy hanya berlaku untuk proses itu. Periksa skrip sebelum menjalankannya. Jalankan sebagai pengguna biasa. Gunakan direktori pribadi yang tidak disinkronkan ke ruang publik.

Peluncur mengambil Node 24.24.0 dan distribusi biner PostgreSQL 17.12 dari npm, memasang dependensi terkunci, membuat rahasia acak, menjalankan migrasi, lalu menyalakan web dan worker tersembunyi. Port 55439 hanya mendengarkan loopback. Akun awal bernama `admin` kecuali ADMIN_NAME diganti sebelum inisialisasi. Lihat `.local/web.err.log`, `.local/worker.err.log` dan `.local/postgres.log` jika gagal. Jika port dipakai aplikasi lain, hentikan konflik terlebih dahulu. Jangan menjalankan dua worker untuk database yang sama.

Untuk mengembangkan dengan database portabel, hentikan aplikasi, lalu jalankan langkah berikut. Gunakan pengaturan Path dan DATABASE_URL yang sama di terminal worker.

```powershell
.\scripts\windows.ps1 -Action Stop
.\scripts\windows.ps1 -Action Prepare
$env:Path = "$PWD\.local\tools\node_modules\node\bin;$env:Path"
$pw = ((Get-Content .env | Select-String '^POSTGRES_PASSWORD=').Line -split '=')[1]
$env:DATABASE_URL = "postgresql://manager:$pw@127.0.0.1:55439/postgres"
npm run dev
# Terminal kedua, setelah mengatur Path dan DATABASE_URL
npm run worker
```

## Pengembangan manual

Gunakan Node 24 LTS, npm dan PostgreSQL 17. Alternatif untuk database lokal adalah Docker Desktop dengan WSL 2, Linux containers dan Compose v2 atau lebih baru. Jalankan `docker compose version` dan `docker info` untuk memeriksa ketersediaan. Pada Linux gunakan Docker Engine beserta plugin Compose. Skrip npm berlaku di Windows dan Linux. Jalankan dari akar proyek.

```sh
npm ci
npm run setup
docker compose up -d --wait db
npm run migrate
npm run admin
npm run dev
# terminal kedua
npm run worker
```

Lewati setup bila sudah ada .env. Perintah ini menolak menimpa file. Untuk PostgreSQL mandiri, lewati perintah Docker dan atur DATABASE_URL ke database kosong yang sudah dibuat. Migrasi memakai transaksi, kunci advisory, dan checksum. Jangan mengedit migrasi yang sudah diterapkan. Tambahkan file SQL bernomor berikutnya. Akun migrasi harus bisa membuat objek. Gunakan akun aplikasi dengan hak terbatas saat menjalankan web dan worker di produksi.

`npm run admin` membaca kata sandi minimal 12 karakter dari stdin sampai EOF atau variabel sementara ADMIN_PASSWORD. Hindari menulis kata sandi di riwayat shell. Di PowerShell gunakan cara berikut.

```powershell
$secret = Read-Host 'Password' -AsSecureString
$env:ADMIN_PASSWORD = [Net.NetworkCredential]::new('', $secret).Password
try { npm run admin } finally { Remove-Item Env:ADMIN_PASSWORD }
```

Seed opsional hanya menambahkan grup Development dan Staging. Jalankan `$env:ALLOW_DEV_SEED='yes'; npm run seed` di PowerShell atau `ALLOW_DEV_SEED=yes npm run seed` pada Linux. Seed ditolak saat NODE_ENV=production. Hentikan dev sebelum build. Jalankan `npm run build`, `npm run start -- --hostname 127.0.0.1` dan `npm run worker` untuk mode produksi manual. Periksa worker online setelah masuk.

## Docker Compose dan VPS Linux

1. Gunakan VPS dengan Docker Engine, Compose, DNS keluar serta ruang untuk image, database, riwayat, dan backup. Untuk build kecil, siapkan sekitar 4 GB RAM dan pantau penggunaan. Salin sumber termasuk lockfile, Dockerfile, compose.yaml, .dockerignore, .env.example dan migrasi. Jangan unggah node_modules, .next, .local atau .env pengembangan.
2. Di direktori privat jalankan `umask 077` dan `node scripts/setup.mjs`. Jika Node tidak terpasang gunakan `docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-bookworm-slim node scripts/setup.mjs`. Lindungi dengan `chmod 600 .env`. Simpan salinan kunci terpisah.
3. Ubah APP_ORIGIN menjadi URL HTTPS persis tanpa slash akhir. Atur daftar endpoint yang dipercaya. Untuk penggunaan lokal Docker, pertahankan http://127.0.0.1:3000. Jika .env pernah dipakai peluncur Windows, database Compose masih terpisah.
4. Jalankan perintah berikut. Build layanan migrate menghasilkan image yang juga digunakan web dan worker. Migrasi yang selesai dengan status 0 adalah normal.

```sh
docker compose config --quiet
docker compose build migrate
docker compose up -d --no-build
docker compose ps -a
read -rs -p 'Administrator password: ' pw
printf '%s' "$pw" | docker compose exec -T web npm run admin
unset pw
docker compose logs --tail 50 worker web
```

Pada PowerShell, gunakan variabel sementara seperti contoh di atas dan jalankan `docker compose exec -e ADMIN_PASSWORD web npm run admin` sebelum membersihkan variabel. Kata sandi tidak perlu disimpan di .env.

5. Arahkan DNS domain ke VPS. Gunakan reverse proxy HTTPS di host. Contoh Caddyfile berikut membutuhkan port 80 dan 443. Ganti domain contoh. Untuk panel pribadi, batasi akses lewat VPN atau daftar IP. Batasi SSH. Jangan publikasikan PostgreSQL atau port 3000 langsung ke internet.

```caddy
manager.example.com {
    encode gzip
    header Strict-Transport-Security "max-age=31536000"
    reverse_proxy 127.0.0.1:3000
}
```

6. Buka domain, masuk, periksa heartbeat, tambahkan satu proxy milik sendiri dan cek riwayat. Uji backup. Atur pemantauan eksternal untuk HTTPS, ruang disk dan umur heartbeat. Worker tidak dapat mengirim peringatan saat seluruh VPS mati.

Untuk pembaruan, cadangkan, hentikan web dan worker, ganti sumber, build ulang migrate lalu jalankan `docker compose up -d --no-build --force-recreate`. Periksa migrasi dan log. `docker compose down` mempertahankan volume. Jangan gunakan opsi penghapusan volume bila data masih diperlukan. Mengganti POSTGRES_PASSWORD pada file saja tidak mengubah password database yang sudah diinisialisasi. Sinkronkan perubahan melalui PostgreSQL. Uji pemulihan sebelum pembaruan besar.
