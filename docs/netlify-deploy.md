# Deploying the client to Netlify

The web client is currently live at **https://desktop-contr-app.netlify.app**
(site id `c8e8a355-e47b-48ab-bddc-3ce699cf2918`).

The signaling server is hosted free on Render at
**`wss://desktop-contr-signaling.onrender.com`** (see
[`docs/hosting-signaling.md`](hosting-signaling.md)).

## One-time setup

The repo has a root `netlify.toml` (build command + publish dir) for
git-integration deploys. For CLI deploys of a prebuilt folder, nothing is
linked locally — the command below creates/updates the site non-interactively.

## Build + deploy (CLI)

The signaling URL is baked in at build time, so build with `VITE_SIGNALING_URL`
first, then upload `dist/`:

```powershell
# 1. (Re)build with the current signaling URL
$env:VITE_SIGNALING_URL = "wss://YOUR-SIGNALING-URL"
npm run build -w @desktop-contr/web

# 2. Deploy the built folder (uses --filter to skip the monorepo prompt)
npx netlify-cli deploy --filter "@desktop-contr/web" `
  --dir "C:\Users\Administrator\Documents\Desktop contr\apps\web\dist" `
  --no-build --prod --site desktop-contr-app --json
```

Replace the absolute `--dir` path if your checkout lives elsewhere.

## Git-integration (alternative)

Push the repo to GitHub, then in Netlify → **Add new site → Import from Git**.
The root `netlify.toml` handles the build (`npm run build -w @desktop-contr/web`)
and publish (`apps/web/dist`). Set `VITE_SIGNALING_URL` in **Site settings →
Environment variables** (it's read at build time). Netlify auto-detects the
monorepo and builds at the repo root.

## Note: SSO login enforcement

New sites on this account were created with **SSO login** enforcement enabled
(`sso_login: true`, context `all`), which returned `401` to anonymous visitors.
It was disabled via the API for this site:

```powershell
Invoke-RestMethod -Method Patch -Uri "https://api.netlify.com/api/v1/sites/<site_id>" `
  -Headers @{ Authorization = "Bearer <token>" } `
  -ContentType "application/json" -Body '{"sso_login":false}'
```

If you want login-gating back, re-enable it in Netlify → **Team settings →
Authentication** (or Site settings → Access).

## Signaling server (required before it connects)

The deployed client still needs a public `wss://` signaling URL (Netlify can't
host WebSockets). **Recommended:** host it free on Render — see
[`docs/hosting-signaling.md`](hosting-signaling.md). (Or use a local
cloudflared/Tailscale tunnel as in `docs/vercel-ios-testing.md` §2.) Then set
`VITE_SIGNALING_URL` and redeploy with the command above.
