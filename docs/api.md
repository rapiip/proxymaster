# API untuk administrator

Operasi administrator menggunakan POST ke `/api/<action>`. Kirim JSON, header `Content-Type: application/json`, `X-Manager: 1`, dan `Origin` yang sama persis dengan APP_ORIGIN. Simpan cookie sesi dari login dan kirim pada permintaan berikutnya. Gunakan HTTPS di luar loopback. Jangan mengaktifkan pencatatan body atau cookie di reverse proxy.

`GET /api/health` tersedia untuk pemeriksaan kesiapan web dan database. Status 200 menandakan konfigurasi database tersedia. `workerOnline` menunjukkan apakah siklus worker berhasil dalam 30 detik terakhir dan `lastSuccessfulTick` mengembalikan waktunya. Saat database atau konfigurasi tidak tersedia, respons memakai status 503.

Contoh PowerShell untuk membaca ringkasan dari instalasi lokal.

```powershell
$origin = 'http://127.0.0.1:3000'
$headers = @{ Origin=$origin; 'X-Manager'='1' }
$cred = Get-Credential -UserName admin -Message 'My Proxy Manager'
$body = @{name=$cred.UserName;password=$cred.GetNetworkCredential().Password} | ConvertTo-Json
Invoke-RestMethod "$origin/api/login" -Method Post -Headers $headers -ContentType application/json -Body $body -SessionVariable session
Remove-Variable body
Invoke-RestMethod "$origin/api/overview" -Method Post -Headers $headers -ContentType application/json -Body '{}' -WebSession $session
Invoke-RestMethod "$origin/api/logout" -Method Post -Headers $headers -ContentType application/json -Body '{}' -WebSession $session
```

Respons biasa berupa JSON. Mutasi sederhana mengembalikan `{"ok":true}`. UUID digunakan untuk identitas proxy, grup, pekerjaan dan profil. Waktu dikirim sebagai ISO 8601. Angka agregat PostgreSQL tertentu berupa string desimal. Nilai kosong berarti tidak tersedia. Unduhan memakai attachment dan no-store.

| Action | Body dan hasil |
|---|---|
| login / logout | Login menerima name dan password. Logout menerima objek kosong dan mencabut sesi. |
| password | Kirim password saat ini dan next sepanjang 12–256 karakter yang berbeda. Maksimal lima permintaan per akun per menit. Jika berhasil, semua sesi akun dicabut dan pengguna harus login lagi. |
| system | Objek kosong. Pengguna, konfigurasi publik, statistik grup, status worker, pekerjaan terbaru, impor, peringatan, indikator pemeliharaan dan daftar URL yang diizinkan. `lightweight: true` menghilangkan grup, peringatan lama dan indikator pemeliharaan dari respons untuk polling yang lebih ringan. |
| overview | Objek kosong. stats, health, countries, recent, events dan trend dari database. |
| inventory | filter opsional, offset, size, sort, asc. Hasil items, count, countries dan providers. |
| detail | id. Hasil item, stats dan latest. |
| save | proxy, id opsional untuk pembaruan, atau copy berupa ID sumber. Hasil id. Jika host, port atau protocol berubah pada proxy dengan autentikasi, kirim kredensial pengganti atau clear true. |
| bulk | ids dan patch yang berisi bidang bersama, atau remove bernilai true untuk menghapus. Hasil affected. |
| cleanup | Pratinjau dan konfirmasi arsip, penonaktifan proxy, serta penghapusan permanen dari arsip. Operasi archived dan restore tersedia untuk meninjau serta memulihkan arsip. |
| promote | Kirim `scope: "filtered"` dengan `filter` atau `scope: "all"` tanpa filter. Tujuan memakai `gid` atau `name`. Lakukan `preview: true` untuk melihat jumlah, grup sumber, profil terdampak dan token. Jalankan dengan cakupan, tujuan dan `token` yang sama. Perubahan cakupan setelah pratinjau mengembalikan 409. |
| group | name untuk membuat. Sertakan id untuk mengganti nama. id dan remove true menghapus grup dan profil terkait. |
| preview | raw berupa teks. Hasil array nomor rekaman, alamat tanpa autentikasi, duplicate atau error. |
| import | Kirim `raw` dan `gid` opsional. Sumber harus memuat setidaknya satu rekaman valid. Grup yang hilang menghasilkan 404. Respons berisi ID pekerjaan. Pantau `system.imports` sampai `done`, `failed`, atau `cancelled`. |
| import-report | Kirim `id` pekerjaan terminal dengan `report_available`. Respons berupa CSV berisi posisi sumber, status, dan alasan untuk rekaman bermasalah. |
| check-import | Kirim `id` pekerjaan impor selesai. Membuat sesi pemeriksaan untuk anggota yang benar-benar ditambahkan oleh impor itu dan masih ada di inventaris aktif. Respons sama dengan `test`. |
| test | Kirim `filter`, `all: true`, atau `retryOf` dengan ID sesi sebelumnya. Hasil berisi `id`, `matched`, `queued`, `disabled`, dan `pending`. |
| check-runs | Objek kosong untuk sesi terbaru. Dengan `id`, respons berisi ringkasan serta hingga 50 hasil dari sesi tersebut. |
| incidents | `operation: "list"` dengan `closed` opsional, atau `operation: "acknowledge"` dan `operation: "snooze"` dengan `id`. Penundaan berlaku satu jam. |
| cancel | id pekerjaan atau all true. Hasil cancelled. Pekerjaan terjadwal bisa berjalan lagi pada interval berikutnya. |
| history | `ids` dan `filter` opsional diterapkan sebagai irisan. `direct: true` untuk riwayat server, `changedOnly: true` untuk perubahan IP, `hours` 1–720, pagination dan sortir. Ringkasan dan grafik menggunakan agregat per jam. Perbandingan beberapa ID terpilih memakai pengukuran mentah yang tersimpan pada rentang yang sama. `is_current` menandai pengukuran versi koneksi saat ini. |
| direct | Objek kosong. Melakukan satu pemeriksaan IP langsung dari server dan menyimpan riwayatnya. Periksa ok serta error. |
| lookup | ip publik. Mengembalikan metadata tersedia tanpa mengubah inventaris. |
| profiles | Objek kosong. Daftar profil dan posisi. |
| profile | Konfigurasi lengkap di bawah. id opsional saat edit. id dan remove true untuk menghapus. |
| select | id profil, preview opsional, release opsional. Mengembalikan eligible, choices dan backups tanpa kredensial. Preview memberi lima simulasi. |
| export-preview | Kirim `filter` yang sama dengan ekspor. Respons berisi jumlah hasil saat ini dan pilihan negara inventaris. |
| export | Kirim `filter`, `format` (`txt`, `csv`, `json`, `jsonl`), `template` (`host`, `legacy`, `url`, `auth`) dan `mode` (`omit`, `masked`, `include`). Mode `masked` dan `include` memakai `legacy` atau `auth`. Mode `include` juga memerlukan `confirm: true` dan kata sandi admin. Ekspor mendukung 1–50.000 proxy per berkas. |
| events | q, result (OK, Notice, Failed atau Denied), pagination dan sortir. |
| settings | settings lengkap seperti system.settings. key opsional untuk mengganti kunci provider, clear true untuk menghapusnya. Simpan seluruh konfigurasi karena nilai yang tidak dikirim kembali ke default. |
| backup | password admin. Mengembalikan konfigurasi terenkripsi sebagai attachment. |
| restore-preview | Kirim `password` admin dan `content` `.mpm`. Memverifikasi kunci dan konfigurasi, lalu mengembalikan versi, jumlah data di cadangan dan instalasi, serta antrean aktif. |
| restore | password admin, confirm berisi RESTORE dan content berupa teks berkas .mpm. Mengganti konfigurasi dan mencabut sesi. |

## Cleanup dan arsip

Kirim `operation: "preview"` dengan salah satu mode berikut.

- `archive_offline` mengeluarkan proxy Offline dari inventaris, monitoring, ekspor, dan rotasi. Data tetap tersimpan dan dapat dipulihkan. Proxy dengan keberhasilan yang lebih baru dari kegagalan terakhir dikecualikan.
- `disable_unreliable` menonaktifkan proxy Unreliable yang masih aktif dan mempertahankannya di inventaris.
- `delete_offline` meninjau penghapusan permanen proxy yang sudah diarsipkan, termasuk pengukurannya.

Gunakan `scope: "filtered"` dengan objek `filter` inventaris. Semua kondisi filter berlaku bersama kriteria mode. Gunakan `scope: "all"` tanpa filter untuk meninjau semua kandidat. Pratinjau menampilkan `count` dan hingga delapan item pada `sample`. Jika ada kandidat, hasil juga menyertakan `id` pratinjau yang berlaku lima menit pada sesi yang sama.

```json
{"operation":"preview","mode":"archive_offline","scope":"filtered","filter":{"enabled":true,"status":"Offline"}}
```

Untuk menjalankan perubahan, kirim `operation: "execute"`, `id` pratinjau, dan `confirm` dengan jumlah persis dari pratinjau. Hasil `affected` menghitung perubahan aktual. `skipped` menghitung kandidat yang sudah berubah, pulih, atau tidak lagi memenuhi kondisi. Permintaan ulang perlu pratinjau baru.

Kirim `operation: "archived"` dengan `search` dan `page` mulai dari 0 untuk membaca arsip. Hasil berisi `items`, `count`, `page`, dan `size`. Kirim `operation: "restore"` dengan array `ids` untuk mengembalikan proxy ke inventaris dengan nilai aktifnya sebelum diarsipkan. Untuk menghapus hanya proxy arsip tertentu, batasi pratinjau `delete_offline` dengan `filter.ids`.

## Contoh body

```json
{"proxy":{"name":"Jakarta","host":"example.org","port":1080,"protocol":"socks5","kind":"ISP","tags":["utama"],"enabled":true,"monitor":true,"minutes":15,"weight":2}}
```

Bidang tambahan meliputi username, password, clear, country, code, city, isp, asn, provider, gid dan notes. clear true menghapus autentikasi. Respons inventaris hanya memiliki penanda authenticated. Patch massal dapat mengubah metadata, pengelompokan, bobot serta status aktif dan jadwal. Skema lengkap dan rentang tersedia di [schema.ts](../lib/schema.ts).

```json
{"filter":{"protocols":["http","https"],"status":"Healthy","min":0,"max":1000,"from":"2026-01-01","to":"2026-12-31"},"sort":"latency","asc":true,"offset":0,"size":25}
```

Filter mendukung q, ids, country, countries, protocol, protocols, provider, kind, gid, groups, status, enabled, min, max, from, to, reliability, minChecks dan minUptime. Nama filter yang tidak dikenal ditolak agar salah ketik tidak memperluas cakupan ekspor atau pengujian. Pencarian q memperlakukan `%` dan `_` sebagai karakter biasa. Filter berbeda digabung dengan AND. Batas tanggal mengikuti zona database. Halaman default 25 dan maksimal 100. Gunakan offset mulai 0. Pengurutan bergantung pada modul.

```json
{"name":"Main","gid":null,"strategy":"Round robin","unstable":false,"max":0,"cooldown":60,"retries":2,"sticky":false,"primary":null}
```

Pilihan strategy persis Round robin, Random, Lowest latency, Failover dan Weighted random. cooldown dalam detik. max adalah jumlah kegagalan beruntun yang masih diterima. primary berupa UUID untuk failover. `reliable` membatasi kandidat ke proxy Verified. Batas usia default mengikuti tiga kali interval pemeriksaan proxy. Atur `maxAgeMinutes` untuk memperketatnya. Nilai 0 mengikuti batas bawaan tersebut. Preview melaporkan alasan pengecualian kandidat.

Kesalahan berbentuk `{"error":"..."}`. Status 400 untuk validasi atau kandidat kosong, 401 untuk autentikasi, 403 untuk Origin atau konfirmasi, 404 untuk action tidak dikenal, 409 untuk konflik, 413 untuk ukuran, 415 untuk tipe konten, 429 untuk batas permintaan, dan 503 untuk gangguan layanan. Kegagalan pemeriksaan jaringan muncul pada pengukuran, terpisah dari status HTTP permintaan yang mengantrekannya.
