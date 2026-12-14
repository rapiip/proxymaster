# API untuk administrator

Seluruh operasi menggunakan POST ke `/api/<action>`. Kirim JSON, header `Content-Type: application/json`, `X-Manager: 1`, dan `Origin` yang sama persis dengan APP_ORIGIN. Simpan cookie sesi dari login dan kirim pada permintaan berikutnya. Gunakan HTTPS di luar loopback. Tidak ada bearer token publik, endpoint relay, atau akses lintas origin. Jangan mengaktifkan pencatatan body atau cookie di reverse proxy.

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
| system | Objek kosong. Pengguna, konfigurasi publik, grup beserta statistik, status worker, pekerjaan terbaru, impor, peringatan dan daftar URL yang diizinkan. |
| overview | Objek kosong. stats, health, countries, recent, events dan trend dari database. |
| inventory | filter opsional, offset, size, sort, asc. Hasil items, count, countries dan providers. |
| detail | id. Hasil item, stats dan latest. |
| save | proxy, id opsional untuk pembaruan, atau copy berupa ID sumber. Hasil id. Jika host, port atau protocol berubah pada proxy dengan autentikasi, kirim kredensial pengganti atau clear true. |
| bulk | ids dan patch yang berisi bidang bersama, atau remove bernilai true untuk menghapus. Hasil affected. |
| group | name untuk membuat. Sertakan id untuk mengganti nama. id dan remove true menghapus grup dan profil terkait. |
| preview | raw berupa teks. Hasil array nomor rekaman, alamat tanpa autentikasi, duplicate atau error. |
| import | raw dan gid opsional. Hasil id pekerjaan. Pantau system.imports sampai done, failed atau cancelled. |
| test | filter atau all true. Hasil queued menghitung pekerjaan baru. Gunakan history untuk hasil akhir. |
| cancel | id pekerjaan atau all true. Hasil cancelled. Pekerjaan terjadwal bisa berjalan lagi pada interval berikutnya. |
| history | ids opsional, direct true untuk riwayat server, hours 1–720 untuk grafik, pagination dan sortir. Hasil items, count, stats, trend dan comparison bila memilih beberapa ID. |
| direct | Objek kosong. Melakukan satu pemeriksaan IP langsung dari server dan menyimpan riwayatnya. Periksa ok serta error. |
| lookup | ip publik. Mengembalikan metadata tersedia tanpa mengubah inventaris. |
| profiles | Objek kosong. Daftar profil dan posisi. |
| profile | Konfigurasi lengkap di bawah. id opsional saat edit. id dan remove true untuk menghapus. |
| select | id profil, preview opsional, release opsional. Mengembalikan eligible, choices dan backups tanpa kredensial. Preview memberi lima simulasi. |
| export | filter, format txt/csv/json/jsonl, template host/legacy/url/auth, mode omit/masked/include. Include juga memerlukan confirm true dan password admin. Mengembalikan berkas. |
| events | q, result (OK, Notice, Failed atau Denied), pagination dan sortir. |
| settings | settings lengkap seperti system.settings. key opsional untuk mengganti kunci provider, clear true untuk menghapusnya. Simpan seluruh konfigurasi karena nilai yang tidak dikirim kembali ke default. |
| backup | password admin. Mengembalikan konfigurasi terenkripsi sebagai attachment. |
| restore | password admin, confirm berisi RESTORE dan content berupa teks berkas .mpm. Mengganti konfigurasi dan mencabut sesi. |

## Contoh body

```json
{"proxy":{"name":"Jakarta","host":"example.org","port":1080,"protocol":"socks5","kind":"ISP","tags":["utama"],"enabled":true,"monitor":true,"minutes":15,"weight":2}}
```

Bidang tambahan meliputi username, password, clear, country, code, city, isp, asn, provider, gid dan notes. clear true menghapus autentikasi. Respons inventaris hanya memiliki penanda authenticated. Patch massal dapat mengubah metadata, pengelompokan, bobot serta status aktif dan jadwal. Skema lengkap dan rentang tersedia di [schema.ts](../lib/schema.ts).

```json
{"filter":{"protocols":["http","https"],"status":"Healthy","min":0,"max":1000,"from":"2026-01-01","to":"2026-12-31"},"sort":"latency","asc":true,"offset":0,"size":25}
```

Filter mendukung q, ids, country, countries, protocol, protocols, provider, kind, gid, groups, status, enabled, min, max, from dan to. Nama filter yang tidak dikenal ditolak agar salah ketik tidak memperluas cakupan ekspor atau pengujian. Pencarian q memperlakukan `%` dan `_` sebagai karakter biasa. Filter berbeda digabung dengan AND. Batas tanggal mengikuti zona database. Halaman default 25 dan maksimal 100. Gunakan offset mulai 0. Pengurutan bergantung pada modul.

```json
{"name":"Main","gid":null,"strategy":"Round robin","unstable":false,"max":0,"cooldown":60,"retries":2,"sticky":false,"primary":null}
```

Pilihan strategy persis Round robin, Random, Lowest latency, Failover dan Weighted random. cooldown dalam detik. max adalah jumlah kegagalan beruntun yang masih diterima. primary berupa UUID untuk failover.

Kesalahan berbentuk `{"error":"..."}`. Status 400 untuk validasi atau kandidat kosong, 401 untuk autentikasi, 403 untuk Origin atau konfirmasi, 404 untuk action tidak dikenal, 409 untuk konflik, 413 untuk ukuran, 415 untuk tipe konten, 429 untuk batas permintaan, dan 503 untuk gangguan layanan. Kegagalan pemeriksaan jaringan muncul pada pengukuran, terpisah dari status HTTP permintaan yang mengantrekannya.
