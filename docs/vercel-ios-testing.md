# Deploying to Vercel & testing on iOS

The Vercel page is served over **HTTPS**, so the iPhone browser will only allow
**`wss://`** (secure WebSocket) signaling connections — a plain `ws://` URL is
blocked as mixed content. This walkthrough gets all three pieces talking.

```
┌───────────────┐   HTTPS    ┌──────────────────────────────┐
│  iPhone (Safari│──────────▶ │  Vercel (PWA client, static) │
│  or installed  │            └──────────────────────────────┘
│  PWA)          │
└───────┬───────┘   WebRTC (P2P or TURN)   ▲ wss:// signaling
        │                                  │
        ▼                                  │
┌──────────────────────────────────────────┴──────────┐
│  Windows PC — Electron host agent  ◀──── signaling  │
│  (screen capture + input injection)      server     │
└─────────────────────────────────────────────────────┘
```

## 1. Deploy the client to Vercel

1. Push this repo to GitHub.
2. In Vercel → **Add New Project** → import the repo.
3. Set **Framework Preset** = `Vite` (auto-detected), and set **Root Directory**
   to `apps/web`.
4. Enable **"Include source files outside of the Root Directory"** if Vercel
   shows that toggle — it's needed so the build can resolve the `@shared`
   alias (`../../packages/shared`).
5. **Environment Variables** — set this *before* the first build (Vite inlines
   it at build time):
   ```
   VITE_SIGNALING_URL=wss://YOUR-SIGNALING-URL
   ```
   (Fill in the value from step 2 first, then set it and redeploy.)
6. Deploy and note the URL, e.g. `https://your-app.vercel.app`.

## 2. Get a public `wss://` signaling URL

The signaling server (`server/src/ws.ts`) needs a long-lived socket, which
Vercel can't host. Pick one:

### Option A — cloudflared quick tunnel (fastest to test)

No account, but the URL changes every time cloudflared restarts.

```bash
# Terminal 1 — signaling server
npm run dev:server

# Terminal 2 — expose it (install cloudflared first:
# https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
cloudflared tunnel --url http://localhost:8787
# → outputs: https://<random>.trycloudflare.com
```

Use `wss://<random>.trycloudflare.com` as the signaling URL.

### Option B — Tailscale (stable, private)

Install Tailscale on the PC and the phone (same account). On the PC:

```bash
tailscale serve --bg 8787
# → https://<pc-hostname>.<tailnet-name>.ts.net
```

Use `wss://<pc-hostname>.<tailnet-name>.ts.net`. The phone must have Tailscale
installed to reach it.

### Option C — Deploy signaling to Fly.io / Railway / Render (stable, public)

Deploy `server/` and use the service's HTTPS URL. Persistent and public — good
once you're past testing. (See `docs/networking.md` for TURN, which you'll
likely want for cellular connections.)

## 3. Set `VITE_SIGNALING_URL` and redeploy

In Vercel project settings → Environment Variables, set:

```
VITE_SIGNALING_URL=wss://<your-url-from-step-2>
```

Then **Redeploy** (Vite rebuilds with the new value). If you used the quick
tunnel and it restarts with a new URL, repeat this step.

## 4. Run the host agent on the PC

Set `SIGNALING_URL` to your `wss://` URL, then start the agent (it reads the
value from the environment at runtime).

**Windows PowerShell:**

```powershell
$env:SIGNALING_URL = "wss://<your-url-from-step-2>"
npm run dev:agent
```

**macOS/Linux (bash):**

```bash
SIGNALING_URL=wss://<your-url-from-step-2> npm run dev:agent
```

The agent window shows a 6-digit pairing code.

## 5. Connect from the iPhone

1. Open `https://your-app.vercel.app` in Safari.
2. Enter the pairing code, tap **Connect**.
3. Tap the Safari **Share** button → **Add to Home Screen** to install the PWA.

## Troubleshooting

- **Page loads but "Could not reach the signaling server":** the signaling URL
  is wrong, or it's `ws://` instead of `wss://`. iOS blocks `ws://` from HTTPS.
- **Signaling connects but no video:** STUN may not be enough on cellular — add
  TURN (see `docs/networking.md`) or use Tailscale.
- **Quick tunnel URL changed:** re-set `VITE_SIGNALING_URL` and redeploy, or
  switch to Tailscale (Option B) for a stable URL.
- **Audio autoplay:** audio starts muted on iOS; use the Unmute button.

## About a Chrome-extension host

A Chrome extension can capture the screen and audio via `desktopCapture`, but it
**cannot inject OS-level mouse/keyboard** (browsers deliberately block that). So
a pure extension can only be a *view-only* host. For full control, use the
Electron agent above (it uses `SendInput` locally, which extensions can't).
