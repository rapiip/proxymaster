# Berkontribusi ke ProxyMaster

Gunakan Node.js 24, npm, dan PostgreSQL 17. Kloning repositori, jalankan `npm ci`, lalu ikuti [instalasi untuk pengembangan](docs/install.md#pengembangan-manual) untuk membuat konfigurasi, menerapkan migrasi, dan membuat akun lokal. Jalankan `npm run dev` serta `npm run worker` di terminal terpisah.

## Sebelum membuka pull request

1. Buat branch dari `main`. Jelaskan masalah yang ingin diselesaikan dan batasi perubahan pada masalah tersebut.
2. Untuk perubahan antarmuka, periksa lebar ponsel dan desktop dalam kedua tema. Gunakan data sintetis untuk tangkapan layar.
3. Jalankan pemeriksaan berikut dengan server pengembangan dihentikan.

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

Untuk pengujian integrasi dan browser, sediakan PostgreSQL lokal khusus pengujian. Atur `TEST_DATABASE_URL` ke akun yang dapat membuat database. Tes membuat database sementara dengan nama acak. Di Linux, jalankan `npx playwright install --with-deps chromium` sebelum tes browser. Di Windows, tes memakai Edge. Perintah dan pengaturan OpenSSL tersedia di [panduan pengujian](docs/testing.md).

```sh
npm run integration
npm run e2e
```

Dalam pull request, sertakan langkah verifikasi dan sebutkan dampak terhadap konfigurasi atau data. Untuk laporan bug biasa, sertakan versi Node.js, metode instalasi, dan langkah reproduksi minimal. Untuk temuan keamanan, ikuti [kebijakan pelaporan](SECURITY.md).
