# Tools

Supporting scripts used around the Grand Final. None of them is part of the judge app build.

## doorprize/

Door prize spinning wheel (one static HTML page), separate from the judge app. Deployed on 19 Oct 2026 as its own stack `cendekiawan-doorprize` (S3 + CloudFront).

- `template.html`: the wheel UI (English). Space = spin, Enter = confirm; state in `localStorage`.
- `build.py`: fills the template with names and the logos from `docs/materi/` and writes `doorprize-wheel-offline.html` next to it. Input (not committed, personal data): `daftar-peserta-finalis.tsv` and optional `peserta-umum.tsv` in this folder, one person per line `Name<TAB>Campus<TAB>Team` (see `peserta.example.tsv`).
- `doorprize-stack.yaml`: CloudFormation for the site (private S3 + CloudFront OAC, optional custom domain). Pass `CertificateArn` (us-east-1) when creating the stack.
- `deploy.sh`: build + upload + invalidate. Needs `DOORPRIZE_BUCKET`, `DOORPRIZE_DISTRIBUTION_ID`, `DOORPRIZE_URL` (stack outputs) and an AWS CLI profile (`AWS_PROFILE_NAME`).

## judge-tutorial/

How the judge tutorial video and screenshots (`docs/materi/judge-tutorial.md`) were made: Playwright drives a **local** build with demo PINs (never production), records the tablet, and Python adds narration (Kokoro/Piper TTS), music and a title card with ffmpeg. `video-cepat/` is the short version. Paths are hard-coded to the cloud sandbox they ran in (`/tmp/claude-0/...`, `/opt/pw-browsers/...`); adjust before reuse.

## briefing-screenshots/

`ambil-screenshot.mjs`: takes the judge briefing screenshots from a local build with demo PINs. Same path caveat.
