// Default text of the judge's in-app usage guide (a short version of guides/judge-guide-en.md and -id.md).
// It is seed data: the operator edits it in Settings -> Judge home, and "Reset to defaults" returns here.
// A body is plain text: one paragraph per line; a line starting with "- " is a bullet.

export interface GuideSection { title: string; body: string }
export type GuideLang = 'en' | 'id'
export const GUIDE_LANGS: readonly GuideLang[] = ['en', 'id']

export const DEFAULT_GUIDE: Record<GuideLang, GuideSection[]> = {
  en: [
    {
      title: 'What you do',
      body: [
        '- Open a team from My queue.',
        '- Read the deck and watch the demo video here in the app. Try the app link too.',
        '- Give each criterion a level from 1 to 4.',
        '- Press Submit score. Repeat for every team.',
        'Only submitted scores count. A draft does not count.',
      ].join('\n'),
    },
    {
      title: 'How to score',
      body: [
        'Give the highest level whose whole description is met. If only part of a level is met, give the level below.',
        'Give a 1 or a 4 only when you can point to what earns it. A 4 needs evidence: a number, a real story, or what users said.',
        'Score each criterion on its own. Judge the idea and the proof, not the accent or the video quality.',
      ].join('\n'),
    },
    {
      title: 'Saving and offline',
      body: [
        'Every tap is saved on your phone first, then sent to the server. There is no Save button.',
        '- Offline: keep scoring. The app sends your scores when the internet is back.',
        '- Before you close the app, wait until it says Synced.',
        '- Use one phone and one browser. Do not clear browser data while changes are waiting.',
      ].join('\n'),
    },
    {
      title: 'Change a score',
      body: [
        'Before the round is locked: open the team, tap a new level, then press Submit score again.',
        'If you forget to submit again, the sheet stays a draft and does not count.',
        'After the lock, ask the operator.',
      ].join('\n'),
    },
    {
      title: 'If something fails',
      body: [
        '- A deck or video does not show here: use the Open in new tab button. If that fails too, write it in the Note and tell the operator.',
        '- Cannot reach the server: check your internet, or try mobile data.',
        '- A team is missing from your list: reload, then tell the operator.',
        '- Absent, or you know a team (family, friend, coach, rival): tell the operator before you score it.',
      ].join('\n'),
    },
    {
      title: 'Fairness rules',
      body: [
        '- Do not talk to teams about their entry.',
        '- Score alone. Do not share or ask for scores.',
        '- Do not share your PIN.',
        '- Keep decks, videos, scores and results private until they are announced.',
        '- Use only the deck, the video and the app. Do not search for the team.',
      ].join('\n'),
    },
  ],
  id: [
    {
      title: 'Yang Anda lakukan',
      body: [
        '- Buka satu tim dari My queue.',
        '- Baca deck dan tonton video demo di dalam aplikasi ini. Coba juga tautan aplikasinya.',
        '- Beri setiap kriteria nilai 1 sampai 4.',
        '- Tekan Submit score. Ulangi untuk setiap tim.',
        'Hanya nilai yang sudah disubmit yang dihitung. Draft tidak dihitung.',
      ].join('\n'),
    },
    {
      title: 'Cara menilai',
      body: [
        'Beri level tertinggi yang seluruh deskripsinya terpenuhi. Jika hanya sebagian terpenuhi, beri level di bawahnya.',
        'Beri 1 atau 4 hanya jika Anda bisa menunjuk buktinya. Nilai 4 butuh bukti: angka, cerita nyata, atau ucapan pengguna.',
        'Nilai setiap kriteria sendiri-sendiri. Nilai ide dan buktinya, bukan aksen atau kualitas video.',
      ].join('\n'),
    },
    {
      title: 'Menyimpan dan offline',
      body: [
        'Setiap ketukan disimpan dulu di ponsel Anda, lalu dikirim ke server. Tidak ada tombol Save.',
        '- Offline: tetap menilai. Aplikasi mengirim nilai Anda saat internet kembali.',
        '- Sebelum menutup aplikasi, tunggu sampai tertulis Synced.',
        '- Pakai satu ponsel dan satu browser. Jangan hapus data browser saat masih ada perubahan yang menunggu.',
      ].join('\n'),
    },
    {
      title: 'Mengubah nilai',
      body: [
        'Sebelum babak dikunci: buka tim, ketuk level baru, lalu tekan Submit score lagi.',
        'Jika lupa menekan Submit lagi, lembar tetap draft dan tidak dihitung.',
        'Setelah dikunci, minta bantuan operator.',
      ].join('\n'),
    },
    {
      title: 'Jika ada masalah',
      body: [
        '- Deck atau video tidak tampil di sini: pakai tombol Open in new tab. Jika tetap gagal, tulis di Note dan beri tahu operator.',
        '- Tidak bisa menjangkau server: cek internet, atau coba data seluler.',
        '- Ada tim yang hilang dari daftar: muat ulang, lalu beri tahu operator.',
        '- Berhalangan, atau Anda kenal sebuah tim (keluarga, teman, pelatih, pesaing): beri tahu operator sebelum menilai.',
      ].join('\n'),
    },
    {
      title: 'Aturan keadilan',
      body: [
        '- Jangan bicara dengan tim tentang karya mereka.',
        '- Menilailah sendiri. Jangan membagikan atau menanyakan nilai.',
        '- Jangan bagikan PIN Anda.',
        '- Rahasiakan deck, video, nilai, dan hasil sampai diumumkan.',
        '- Pakai hanya deck, video, dan aplikasi. Jangan mencari tim itu di tempat lain.',
      ].join('\n'),
    },
  ],
}
