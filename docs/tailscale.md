# Cross-network connectivity with Tailscale (recommended free option)

The app is peer-to-peer by default: screen/input flow directly between the phone
and PC over WebRTC, and only tiny signaling messages go through the Render
server. On the same network this always works. Across networks (e.g. cellular
to home Wi-Fi) it *usually* works via STUN, but cellular CGNAT often blocks it.

**Tailscale fixes this with no code changes** by putting both devices on a
private encrypted LAN (WireGuard), so WebRTC always connects directly.

## Setup

1. Install Tailscale on the **Windows PC**:
   https://tailscale.com/download/windows
2. Install Tailscale on the **iPhone**: App Store.
3. Sign into the **same account** on both.
4. Confirm both appear as **connected** at
   https://login.tailscale.com/admin/machines
5. Run the desktop client and connect from the phone as usual.

No changes to the app are needed — the signaling URL
(`wss://desktop-contr-signaling.onrender.com`) stays the same, and WebRTC
automatically discovers the Tailscale IP and connects over it.

## Why it works

- Tailscale gives each device a `100.x.x.x` address on a shared private network.
- WebRTC includes that address as a host candidate, so the two peers reach each
  other directly — no relay, no TURN, no open ports.
- The video/input stays peer-to-peer ("zero data bridge"); only signaling uses
  the public server.

## Alternative: TURN relay

If you prefer not to install Tailscale, use a TURN relay. It is already wired
via environment variables:

```bash
# agent (apps/agent/.env or shell env)
TURN_URLS=turn:turn.example.com:3478?transport=udp
TURN_USERNAME=your-user
TURN_CREDENTIAL=your-password
```

```bash
# web client (apps/web/.env, build-time)
VITE_TURN_URLS=turn:turn.example.com:3478?transport=udp
VITE_TURN_USERNAME=your-user
VITE_TURN_CREDENTIAL=your-password
```

Free/cheap TURN providers: Cloudflare Calls, Metered.ca, or self-hosted coturn.
See `docs/networking.md` for details.
