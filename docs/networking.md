# Networking: making connections reliable

WebRTC connections work peer-to-peer, but mobile networks and strict
home/office firewalls often block direct inbound UDP. This guide covers two
ways to keep the phone → PC link reliable, in order of recommendation.

## Option A — Tailscale (recommended: simplest + most secure)

Tailscale is a WireGuard-based private mesh VPN. Once both devices are on your
tailnet, they can reach each other over an encrypted private network and WebRTC
connects directly with just STUN — no TURN server, no open firewall ports, no
public exposure of your PC.

1. Install Tailscale on the **Windows PC** (host) and the **phone** (client),
   and sign both into the same account:
   - Windows: https://tailscale.com/download/windows
   - Android/iOS: app store.

2. Note the PC's tailnet IP (e.g. `100.64.x.y`), shown in the Tailscale app or
   `tailscale ip`.

3. Point everything at that IP:
   - Run the signaling server on the PC (or anywhere on the tailnet).
   - Set `SIGNALING_URL=ws://<pc-tailnet-ip>:8787` for the agent and
     `VITE_SIGNALING_URL=ws://<pc-tailnet-ip>:8787` for the web client.

4. Done. STUN (already configured by default) is enough because both peers are
   on the same private L3 network. No TURN, no port forwarding.

> Tip: keep the signaling server and agent on the PC and never expose them to
> the public internet; Tailscale gives you a private control channel.

## Option B — Self-hosted TURN (coturn)

Use this when you cannot put the phone on a private overlay (e.g. you want to
connect from a browser without Tailscale). A TURN relay forwards media/input
when a direct path is impossible.

### 1. Install coturn on a public VPS

```bash
sudo apt-get update && sudo apt-get install -y coturn
```

### 2. Configure `/etc/turnserver.conf`

```ini
listening-port=3478
tls-listening-port=5349
realm=turn.example.com
server-name=turn.example.com
fingerprint
use-auth-secret
static-auth-secret=REPLACE_WITH_A_LONG_RANDOM_STRING
lt-cred-mech
min-port=49160
max-port=49200
no-cli
no-tlsv1
no-tlsv1_1
```

- `static-auth-secret` + `lt-cred-mech` (long-term credential mechanism) is the
  mode this app expects: a shared username with a password derived from the
  secret. Use a plain `user=`/`password=` line instead if you prefer static
  credentials.
- Keep `min-port`/`max-port` tight so you only open a small UDP range.

### 3. TLS certificate (required for TURN over TLS)

```bash
sudo apt-get install -y certbot
sudo certbot certonly --standalone -d turn.example.com
```

Then add to `turnserver.conf`:

```ini
cert=/etc/letsencrypt/live/turn.example.com/fullchain.pem
pkey=/etc/letsencrypt/live/turn.example.com/privkey.pem
```

### 4. Open firewall ports

```
3478/tcp, 3478/udp     # STUN/TURN
5349/tcp, 5349/udp     # TURN over TLS
49160-49200/udp        # relay ports
```

```bash
sudo systemctl enable --now coturn
sudo systemctl status coturn
```

### 5. Point the app at your relay

Set the TURN URL and credentials on **both** sides:

```bash
# agent (host) — apps/agent/.env
TURN_URLS=turn:turn.example.com:3478?transport=udp
TURN_USERNAME=your-username
TURN_CREDENTIAL=your-password
```

```bash
# web client (build-time) — apps/web/.env
VITE_TURN_URLS=turn:turn.example.com:3478?transport=udp
VITE_TURN_USERNAME=your-username
VITE_TURN_CREDENTIAL=your-password
```

> `VITE_*` values are inlined at build time, so redeploy the Vercel client
> after changing them. The agent reads `TURN_*` at runtime.

Verify with the free ICE tester: https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/

## Option C — Managed TURN

If you don't want to run coturn, use a hosted relay and set the same
`TURN_URLS` / `TURN_USERNAME` / `TURN_CREDENTIAL` values:

- **Twilio Network Traversal Service** — free tier, REST API to mint credentials.
- **Cloudflare Calls** — TURN included, programmatic API.
- **Metered.ca** — cheap hosted TURN with static credentials.

These all speak standard TURN, so they drop in with no code changes.

## How credentials flow

Both peers pass `iceServers` into `RemoteSession`:

- Web client: `apps/web/src/hooks/useRemoteSession.ts` → `buildIceServers()`.
- Agent: `apps/agent/src/main/index.ts` (`config:get`) → `apps/agent/src/renderer/src/index.ts`.

The fallback (`DEFAULT_ICE_SERVERS` in `packages/shared/src/rtc.ts`) keeps the
public Google STUN server so direct connections still work when no TURN is set.
