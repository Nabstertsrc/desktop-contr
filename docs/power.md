# Power & Wake-on-LAN

Two power features keep your PC controllable from the phone:

1. **Keep awake while controlling** — the host agent holds a `prevent-display-sleep`
   power-save blocker while a client is connected, so the PC doesn't fall asleep
   mid-session. No configuration needed; it's automatic.
2. **Wake-on-LAN (WoL)** — wake a sleeping PC by broadcasting a magic packet from
   your LAN before you connect.

## Wake-on-LAN setup

WoL requires configuration on the PC, and a device *on the same LAN* to send the
packet (a browser/Vercel function cannot send LAN broadcasts).

### 1. Enable Wake-on-LAN on the PC

- **Device Manager → Network adapters → your adapter → Properties → Advanced:**
  enable **"Wake on Magic Packet"** (name varies by vendor).
- **… → Power Management:** check **"Allow this device to wake the computer"** and
  **"Only allow a magic packet to wake the computer"**.
- **BIOS/UEFI:** enable "Wake on LAN", "Resume by PCI-E/PME", or "Power On by
  PCIe", depending on your motherboard.
- **Windows:** disable **Fast Startup** (Control Panel → Power Options →
  "Choose what the power buttons do" → uncheck "Turn on fast startup"). Fast
  Startup can break WoL from full shutdown. (WoL from *sleep* usually still works.)

Find the adapter's **MAC address** with `getmac /v` or `ipconfig /all`.

### 2. Run the signaling server on the LAN

The signaling server (`server/src/ws.ts`) now exposes `POST /wake`. It must run on
a machine that stays awake and is on the PC's subnet (a Raspberry Pi, router,
NAS, or the PC itself when you're only waking from *sleep* — note a fully
shut-down PC can't wake itself).

```bash
# on the always-on LAN device
WAKE_MAC=AA:BB:CC:DD:EE:FF npm run start -w @desktop-contr/server
```

Optional auth so random LAN clients can't trigger wake-ups:

```bash
WAKE_SECRET=some-long-random-string npm run start -w @desktop-contr/server
```

### 3. Point the web client at it

The client derives the HTTP endpoint from `VITE_SIGNALING_URL`
(`ws://…` → `http://…`). Set the MAC and (optionally) the secret at build time in
`apps/web/.env`:

```bash
VITE_SIGNALING_URL=ws://192.168.1.20:8787
VITE_WAKE_MAC=AA:BB:CC:DD:EE:FF      # optional: server can hold this instead
VITE_WAKE_SECRET=some-long-random-string
```

If `VITE_WAKE_MAC` is empty, the server falls back to its own `WAKE_MAC`. Either
side can own the MAC.

Tap **"Wake PC"** on the connect screen, wait a few seconds for boot/sleep resume,
then connect with the pairing code.

## How it works

- The magic packet is `0xFF × 6` followed by the MAC repeated 16 times, sent as a
  UDP broadcast to `255.255.255.255:9`.
- Implementation: `server/src/wake.ts`, wired to `POST /wake` in `server/src/ws.ts`.
- Keep-awake: `powerSaveBlocker.start('prevent-display-sleep')` in
  `apps/agent/src/main/index.ts`, toggled from the renderer via IPC when a client
  connects/disconnects.

## Notes

- WoL only reaches the same broadcast domain — it won't traverse the internet or
  a different VLAN without a WoL relay/gateway on that subnet.
- If you only ever wake from **sleep** (not shutdown), you can run the signaling
  server on the PC itself; the PC is still on in a low-power state and can send
  the packet.
