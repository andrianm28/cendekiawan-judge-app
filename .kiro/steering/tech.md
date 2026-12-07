---
inclusion: always
---

# Tech stack and commands

- **web/**: React 19 + TypeScript 5.8 + Vite 6, IndexedDB for local storage, a small service worker (`public/sw.js`). Polling: tablets 3 s, stage screen 1 s, operator 3 s.
- **api/**: Node 20 Lambda (TypeScript, bundled with esbuild to `dist/handler.mjs`), API Gateway HTTP API, one DynamoDB table. PIN login → HMAC token (`TokenSecret` stack parameter). SAM template: `api/template.yaml` (also creates the web S3 bucket + CloudFront + optional custom domain).
- Tests: Vitest in both packages. ESLint in web. No CI and no auto-deploy.

## Commands
```
cd api && npm ci && npm test && npm run build      # npm run dev = local API on :8787 (in-memory)
cd web && npm ci && npm test && npm run lint && npm run build
cd web && npm run sim                               # worst-case simulation against the real sync code
cd web && VITE_API_URL=http://localhost:8787 npm run dev
```
Local demo PINs (local build only): judges `111111`…`555555`, operator `99999999`.

## Deploy (production = stack `cendekiawan-judge`, ap-southeast-1)
- **Never deploy to production without the project owner's explicit OK naming the PR.** Deploy from `main`.
- Get bucket, distribution, API URL and table name from the stack outputs (`ApiUrl`, `WebUrl`, `WebBucketName`, `TableName`); do not hard-code them in the repo.
- API: `npm run build` then `sam deploy` (or `cloudformation package` + `deploy`). Pass only changed parameters. **Never pass a new `TokenSecret`** unless you intend to log every device out.
- Web: `VITE_API_URL=<ApiUrl> npm run build`, `aws s3 sync dist s3://<bucket> --delete`, upload `index.html` and `sw.js` with `Cache-Control: no-cache`, invalidate `/index.html /sw.js /brand/* /juri/*`. Open tablets must reload after a deploy.
- `npm run seed` in api/ **regenerates all PINs** unless `JUDGE_PINS`/`ADMIN_PIN` are given.
- SAM gotcha: `Fn::If` around the whole HttpApi `AllowOrigins` list is silently dropped; make only list items conditional.
- AWS access is via IAM Identity Center SSO with the owner's own profile; credentials are never stored.

Full deploy and event-day runbook: `docs/HANDOFF.md` sections 5–6.
