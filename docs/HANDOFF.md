# Serah-terima: CendekiAwan Judge App

Dokumen ini untuk siapa pun yang melanjutkan, memakai ulang, atau mematikan aplikasi penjurian *Grand Finale of AWS CendekiAwan Bedrock AI Solution* (Universiti Malaya, Selasa 20 Okt 2026). Ditulis 4 Des 2026 dari catatan proyek; status production yang tertulis di sini adalah status terakhir yang tercatat (20 Okt 2026), bukan hasil cek ulang.

Tidak ada PIN, token, atau kredensial di repo ini. Lihat bagian [Rahasia](#rahasia).

## 1. Ringkasan

- 20 tim finalis dari 4 kampus (APU, MMU, Nilai, UM), 5 kategori × 4 tim.
- 5 juri, masing-masing di tablet. **Setiap juri menilai ke-20 tim**; nilai akhir tim = rata-rata final semua juri (ADR 0003).
- Setiap juri "memiliki" satu kategori: kalau rata-rata tertinggi di kategori itu persis seri, juri pemilik memilih pemenangnya (tie pick).
- Operator (panitia di laptop) menjalankan panggung: urutan tampil, tim di panggung, timer 5 menit. Tablet juri dan layar panggung mengikuti.
- Format pemenang mengikuti preseden APU: juara tiap kategori lalu diurutkan Rank 1–5 berdasarkan nilai; Rank 4 = Emerging Innovator, Rank 5 = Rising Innovator (ADR 0002). Urutan pengumuman MC: Rising → Emerging → Rank 3 → 2 → 1.

Glosarium domain lengkap ada di [`CONTEXT.md`](../CONTEXT.md). Semua keputusan desain ada di [`docs/adr/`](adr/).

## 2. Arsitektur

```
Tablet juri / laptop operator / layar panggung (React + Vite, PWA kecil)
        │  HTTPS, polling (tablet 3 s, panggung 1 s, operator 3 s)
        ▼
CloudFront ── S3 (web statis)         panel.cendekiawan.eliteacademy.id
        │
API Gateway HTTP API ── Lambda (Node, TypeScript) ── DynamoDB (satu tabel)
```

| Bagian | Lokasi | Catatan |
|---|---|---|
| Web | `web/` | React + TypeScript + Vite. `src/domain` (rumus nilai, ranking, seri), `src/storage` (IndexedDB), `src/sync` (antrian offline + sinkron), `src/ui` (JudgeApp, OperatorBoard, StageScreen, deliberasi, leaderboard, cetak). `public/sw.js` = service worker agar tablet tetap terbuka saat Wi-Fi mati. `public/juri/` = brief juri (PDF + video). `public/brand/` = KV kategori (kredit di `KV-CREDITS.md`). |
| API | `api/` | `src/handler.ts` (routing), `src/service.ts` (aturan bisnis: lock, reset/epoch, koreksi operator, absen), `src/auth.ts` (PIN → token HMAC), `src/dynamoStore.ts` / `store.ts` (penyimpanan; in-memory untuk lokal). `template.yaml` = SAM (Lambda, HTTP API, DynamoDB, S3, CloudFront, domain kustom opsional). `scripts/` = seed PIN dan juri. |
| Simulasi | `web/sim/` | `npm run sim` menjalankan API + kode sinkron asli lewat skenario terburuk (throttle, Wi-Fi mati 15 menit, tablet mati, reset bentrok, juri absen). |
| Dokumen | `docs/adr/`, `CONTEXT.md`, `docs/agents/` | ADR 0001–0011, glosarium, aturan agen (issue tracker, label triage). |
| Materi pendukung | `docs/materi/` | Sumber HTML brief juri satu halaman, daftar juri, kriteria penilaian peserta v2, tutorial juri (Markdown + screenshot). |
| Alat | `tools/` | Roda doorprize (terpisah dari aplikasi), perekam video/screenshot tutorial juri. Lihat [`tools/README.md`](../tools/README.md). |

Mode:
- **Lokal** (tanpa `VITE_API_URL`): satu perangkat, nilai di IndexedDB. Juga cadangan kalau jaringan venue gagal total.
- **Terhubung** (`VITE_API_URL` diisi): login PIN per tablet, setiap ketukan disimpan dulu di tablet lalu disinkron. Wi-Fi putus tidak menghilangkan nilai.

Hal penting di logika:
- Nilai dihitung dengan **integer** (37 × Final), dibulatkan sekali (ADR 0001, 0008). Jangan diganti float.
- Ranking dan seri memakai **rata-rata yang belum dibulatkan** (ADR 0005). Deliberasi hanya boleh menukar pemenang yang rata-ratanya persis sama, dengan alasan tercatat (ADR 0010).
- **Reset** menaikkan *epoch*; tablet membuang salinan lokal dan server menolak kiriman epoch lama.
- **Lock** membekukan hasil; server mengecek ulang setelah menulis agar lock tidak bentrok dengan edit deliberasi.
- Juri **absen** (ditandai operator) keluar dari semua rata-rata, cek lock, dan seri (ADR 0011).

## 3. Rubrik yang berlaku

8 kriteria, skala 1–4, disimpan dengan kunci ToT D1–D5, V1, V2, V4 (ADR 0006–0009). Juri dan peserta melihatnya bernomor 1–8:

| # | Kriteria | Kunci | Bobot |
|---|---|---|---|
| 1 | Real problem | D1 | 10,8% |
| 2 | Fresh idea | D3 | 10,8% |
| 3 | Built on AWS | D2 | 13,5% |
| 4 | Easy to use | V2 | 13,5% |
| 5 | Clear impact | V1 | 18,9% |
| 6 | Usable in real life | D4 | 10,8% |
| 7 | Can grow | V4 | 10,8% |
| 8 | Clear pitch | D5 | 10,8% |

Total Delivery (D) 57% / Value (V) 43%. Final 25–100. Sumber kebenaran: `web/src/domain/rubric.ts` dan `scoring.ts`; kalau tabel ini berbeda dengan kode, kode yang benar. Kriteria peserta (PDF) bersumber dari `docs/materi/kriteria-penilaian-grand-final-v2.html`.

## 4. Menjalankan secara lokal

```
cd api && npm install && npm run dev                      # API :8787, in-memory
cd web && npm install && VITE_API_URL=http://localhost:8787 npm run dev
npm test        # di web/ dan api/
npm run sim     # di web/
```

PIN demo lokal: juri 1–5 `111111` … `555555`, operator `99999999` (hanya build lokal, bukan production).

Layar: `/` (login PIN juri/operator), `/?screen=stage` (layar panggung/projektor).

## 5. Deploy ke AWS

Production yang dipakai saat acara:
- Akun AWS milik program (University-A CendekiAwan Malaysia), region `ap-southeast-1`, login lewat IAM Identity Center (SSO). Detail akun dan profil ada di catatan proyek, bukan di repo.
- Stack CloudFormation **`cendekiawan-judge`** (SAM, `api/template.yaml`).
- Web: https://panel.cendekiawan.eliteacademy.id (sertifikat ACM wildcard `cendekiawan` + `*.cendekiawan` di us-east-1). DNS `eliteacademy.id` dikelola Elite Academy.
- ID bucket, distribusi CloudFront, URL API, dan nama tabel: ambil dari output stack (`aws cloudformation describe-stacks --stack-name cendekiawan-judge`): `ApiUrl`, `WebUrl`, `WebBucketName`, `TableName`.
- Tidak ada CI dan tidak ada auto-deploy. **Deploy production hanya dengan OK eksplisit pemilik proyek yang menyebut PR-nya.** Deploy dari `main`.

Deploy pertama: lihat [`README.md`](../README.md#deploy-to-aws-sam).

Update API (stack):
```
cd api && npm ci && npm test && npm run build
sam deploy            # atau cloudformation package + deploy
```
Jangan kirim `--parameter-overrides` untuk parameter yang tidak berubah. **Jangan kirim `TokenSecret` baru** kecuali memang ingin semua perangkat ter-logout. Parameter `CustomDomain` / `CertificateArn` / `AllowedOrigin` tersimpan di stack.

Update web:
```
cd web && npm ci && VITE_API_URL=<ApiUrl> npm run build
aws s3 sync dist s3://<WebBucketName> --delete               # assets/ boleh immutable
aws s3 cp dist/index.html s3://<WebBucketName>/index.html --cache-control no-cache
aws s3 cp dist/sw.js     s3://<WebBucketName>/sw.js     --cache-control no-cache
aws cloudfront create-invalidation --distribution-id <id> --paths /index.html /sw.js "/brand/*" "/juri/*"
```
File di `brand/` dan `juri/` tidak ber-hash dan di-cache 5 menit, jadi ikut diinvalidasi. Tablet dan layar yang sudah terbuka harus di-reload setelah deploy.

Seed: `TABLE_NAME=<TableName> npm run seed` di `api/` menerbitkan PIN baru untuk 5 juri + operator dan mencetaknya sekali. Menjalankan ulang seed **mengganti semua PIN** (kecuali `JUDGE_PINS` / `ADMIN_PIN` diberikan) dan mempertahankan nama juri yang diubah operator.

Jebakan yang pernah terjadi:
- SAM diam-diam membuang `Fn::If` yang membungkus seluruh daftar `AllowOrigins` HttpApi. Buat hanya item daftar yang kondisional (PR #7).
- Proxy sandbox cloud memblok `*.cloudfront.net`, tetapi domain kustom bisa diakses.
- Kode perangkat SSO kedaluwarsa ±10 menit.

Biaya: sangat kecil (serverless, on-demand); estimasi ada di file proyek `biaya/estimasi-biaya-aws-aplikasi-penjurian.md`.

## 6. Operasi hari-H (prosedur yang dipakai 20 Okt)

Sebelum hari-H:
- Run-through 15 menit dengan tablet asli (login, Start timer, Pause/Resume, Submit, Next, matikan Wi-Fi satu tablet, ubah nilai, deliberasi, Print sheets, Export). Jangan Lock.
- Tablet: browser biasa (bukan private), auto-lock layar mati, baterai penuh.
- Cetak lembar cadangan dari tombol **Print sheets** di layar operator (bukan PDF rubrik lama).

Pagi hari-H (setelah deploy terakhir):
1. Operator ganti PIN tiap juri lewat **Edit judge**.
2. **Reset event data** (ketik `RESET`). Pastikan 0 sheet submitted. Juri, nama, dan PIN tidak terhapus.
3. Login kelima tablet dengan PIN baru, cek nama juri dan chip **Synced**. Reload semua tablet dan layar panggung.
4. Tes Wi-Fi venue: Next + Start timer, tablet berganti dalam ±3 detik (jeda 1–2 detik itu normal karena polling).

Selama acara:
- Pakai **Next team ›**. Tombol On stage per baris hanya untuk kategori yang sedang berjalan.
- Layar panggung dibuka dari satu layar operator saja; jangan sebarkan link stage.
- Juri tidak hadir/keluar: **Mark absent**.
- **Lock hanya setelah semua tablet Synced.**
- Koreksi dari lembar kertas: operator mengisi nilai dengan alasan (tercatat di Change log).

Deliberasi (12.05–12.35): juri mengonfirmasi peringkat usulan, mengurutkan hanya pemenang yang persis seri (alasan wajib), lalu Lock. Hasil: Export results (CSV), PDF hasil deliberasi, lembar MC.

## 7. Keputusan penting (kronologis)

| Tanggal | Keputusan | Rujukan |
|---|---|---|
| 14 Okt | Format pemenang ala APU; Rank 4 = Emerging, Rank 5 = Rising (mengikuti skrip MC UM) | ADR 0002 |
| 14 Okt | Semua juri menilai semua tim; final = rata-rata; operator menjalankan panggung | ADR 0003 |
| 14 Okt | Hitungan integer | ADR 0001 |
| 15 Okt | Pagi hari-H: rotasi PIN + reset data; tablet dibagikan tepat sebelum mulai | — |
| 16 Okt | Satu rubrik dalam urutan deck workshop; 7 lalu 8 kriteria (Built on AWS kembali) | ADR 0004, 0006, 0007 |
| 16 Okt | Bobot proporsional ToT; Built on AWS sedikit lebih tinggi | ADR 0008, 0009 |
| 16 Okt | Seri pada rata-rata belum dibulatkan; deliberasi hanya untuk seri persis | ADR 0005, 0010 |
| 16 Okt | Juri absen keluar dari semua perhitungan | ADR 0011 |
| 17 Okt | QR/link aplikasi di deck tidak dinilai, hanya ditampilkan di layar panggung | PR #16 |
| 19 Okt | Nama lengkap juri dipakai di aplikasi; Juri 3 diganti (Mr. Haikal Rashidi) | PR #19 |

## 8. Riwayat PR

Semua PR #1–#19 sudah di-merge ke `main`. Tidak ada PR terbuka. Branch lama di remote (`feat/*`, `fix/*`, `claude/project-thread-*`) semuanya sudah masuk lewat squash merge dan aman dihapus.

| PR | Isi |
|---|---|
| #1 | Kerangka app: skor integer, ranking, form juri, deliberasi, branding |
| #2 | Backend API + sinkron tablet + login PIN + papan operator |
| #3 | Timer pitch, C1/C2, cetak/PDF, lembar cadangan kertas |
| #4 | Leaderboard live; semua juri × semua tim; operator menjalankan panggung |
| #5 | Reset data operator, identitas juri, kelola juri, layar panggung |
| #6, #7 | Domain kustom + perbaikan CORS |
| #8, #9 | Drag & drop urutan tampil |
| #10 | Hasil terkunci membekukan nilai |
| #11 | Koreksi dari kertas, perapian rubrik, seri konsisten, guard lock di server |
| #12 | KV kategori foto Unsplash konteks Malaysia |
| #13 | Layar panggung publik, route login terpisah, service worker |
| #14 | Rubrik 8 kriteria, deliberasi hanya seri persis |
| #15 | Juri absen, reset terjaga, security headers |
| #16 | QR aplikasi tim di layar panggung |
| #17, #18 | Perbaikan UAT final (66 PASS / 0 FAIL dari 73 skenario) |
| #19 | Kartu brief juri di tablet, nama lengkap juri |
| (PR ini) | Dokumentasi serah-terima + sumber alat pendukung |

## 9. Status akhir (per catatan terakhir, 20 Okt 2026)

- `main` = pohon yang ter-deploy di production web (commit `53cf4c4`, PR #19). Deploy stack API (Lambda) terakhir yang tercatat adalah PR #15; deploy sesudahnya (PR #16, #19) tercatat web-only. Perubahan server di PR #18 (misalnya guard lock) belum tercatat jelas sudah di-deploy ke stack: cek dulu (bandingkan kode Lambda dengan `main`) sebelum acara berikutnya.
- Unit test: web 50/50, API 36/36; simulasi 56/56 lulus (19 Okt).
- Roda doorprize di-deploy terpisah (stack `cendekiawan-doorprize`), lihat `tools/doorprize/`.
- Hasil acara (skor, hasil terkunci) tersimpan di tabel DynamoDB production dan ekspor CSV/PDF panitia; tidak ada di repo.

## 10. Pekerjaan terbuka / saran

- **Putuskan nasib production.** Stack `cendekiawan-judge` dan `cendekiawan-doorprize` masih berjalan kecuali sudah dimatikan sejak 20 Okt. Sebelum menghapus: ekspor tabel DynamoDB (hasil resmi) dan simpan CSV/PDF hasil. Menghapus stack bersifat permanen.
- **Rotasi/nonaktifkan PIN** kalau aplikasi tidak dipakai lagi (Edit judge atau seed ulang), atau hapus stack.
- Hapus branch remote lama yang sudah di-merge (daftar di bagian 8).
- Untuk edisi berikutnya: data tim (`web/src/domain/teams.ts`), nama juri (`web/src/judges.ts` + Edit judge), rubrik (`web/src/domain` + ADR baru), dan KV kategori (`web/public/brand/`) adalah titik ubah utama. Tambahkan CI (test + lint) sebelum dipakai ulang.
- Risiko yang diterima: tablet yang terus terbuka tidak otomatis memuat versi baru setelah deploy (prosedur: login ulang semua tablet).

## Rahasia

Tidak pernah di-commit:
- PIN juri dan operator production: hanya di folder file proyek `rahasia/` (Claude project "cendekiawan judge app"). PIN hanya bisa dilihat ulang dengan seed ulang (yang menggantinya).
- `TokenSecret` stack: parameter CloudFormation (NoEcho).
- Kredensial AWS: SSO pribadi, tidak disimpan.
- Daftar nama peserta doorprize (data pribadi): tidak di repo; `.gitignore` mengecualikan TSV dan halaman hasil build.

## Lokasi dokumen di luar repo

Di folder file proyek Claude (bukan repo):
- `research/konteks-penjurian-cendekiawan.md`: riset konteks penjurian.
- `uat/2026-10-18-final/laporan-uat-final.md`: laporan UAT final; `uat/2026-10-15-worst-case/`: simulasi skenario terburuk.
- `kesiapan/kesiapan-penjurian-2026-10-19.md`: cek kesiapan + checklist hari-H.
- `juri/`: brief juri (PDF, video), daftar juri, tutorial PDF/video.
- `peserta/kriteria-penilaian-grand-final-v2.pdf`: kriteria untuk peserta.
- `final-showcase/`, `analisis/`, `katalog/`: urutan tampil, audit deck, katalog aplikasi.
- `biaya/`: estimasi biaya AWS.
