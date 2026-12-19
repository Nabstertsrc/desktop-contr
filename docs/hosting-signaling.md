# Hosting the signaling server (free WebSocket)

The signaling server needs a long-lived WebSocket socket, so it can't run on
Netlify/Vercel. Two free options are included:

## Option A — Cloudflare Workers + Durable Objects (recommended, 100% uptime, never sleeps)

`server/worker/` runs on Cloudflare's free tier using SQLite-backed Durable
Objects with WebSocket Hibernation, **and** serves the built web client
(`apps/web/dist`) with **unlimited free static bandwidth** (no Netlify/Vercel
needed). Unlike Render's free tier, **it never sleeps** (0 ms cold start,
100,000 Worker/DO requests/day free, $0/month).

```powershell
cd server/worker
npm install
npx wrangler login
npm run deploy
```

Wrangler prints your `https://<name>.<subdomain>.workers.dev` URL:
- Open `https://<name>.<subdomain>.workers.dev` on your phone for the web/PWA
  client (it automatically connects to `wss://<name>.<subdomain>.workers.dev/ws`).
- Use `wss://<name>.<subdomain>.workers.dev/ws` in the Windows host app and in
  the Android APK (**Server settings**).
- Check `https://<name>.<subdomain>.workers.dev/health` to verify it's live.

## Option B — Render (free, sleeps after 15 min idle)

**Currently deployed on Render (free):** `wss://desktop-contr-signaling.onrender.com`

1. Push the repo to GitHub.
2. Go to **render.com → New + → Blueprint** → connect GitHub → select the repo.
   Render reads `render.yaml` and creates a free web service.
3. Wait for the deploy. Copy the service URL, e.g.
   `https://desktop-contr-signaling.onrender.com`.
4. Use it as the signaling URL: `wss://desktop-contr-signaling.onrender.com`.

> Render free services sleep after ~15 min idle and wake on the next request
> (a few seconds). The WebSocket handshake is an HTTP request, so it wakes
> automatically when a client connects.

If the service name is taken, edit `name` in `render.yaml` and redeploy the
blueprint (or create a "Web Service" manually and point it at the `Dockerfile`).

## Option C — Railway / Koyeb / Fly.io

Any of these can build the included `Dockerfile`:

- **Railway**: New Project → Deploy from GitHub → select repo → it builds the
  root `Dockerfile` and runs it.
- **Koyeb**: Create Service → GitHub → Buildpack/Docker → root `Dockerfile`.
- **Fly.io**: `fly launch` (it detects the `Dockerfile`), then `fly deploy`.

The container listens on `$PORT` (default 8080) and serves `/health`.

## Connect it to the Netlify client

Once you have the `wss://` URL, set it as `VITE_SIGNALING_URL` and redeploy the
client (it's baked in at build time) — see `docs/netlify-deploy.md`:

```powershell
$env:VITE_SIGNALING_URL = "wss://your-signaling.onrender.com"
npm run build -w @desktop-contr/web
npx netlify-cli deploy --filter "@desktop-contr/web" --dir "C:\Users\Administrator\Documents\Desktop contr\apps\web\dist" --no-build --prod --site desktop-contr-app
```

And point the host agent at it:

```powershell
$env:SIGNALING_URL = "wss://your-signaling.onrender.com"
npm run dev:agent
```

## Optional: TURN

Render/free hosts give you a public `wss://` signaling path, but the WebRTC
media/input is still peer-to-peer. On cellular you'll likely want a TURN relay —
see `docs/networking.md`.
