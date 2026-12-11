import { createSocket } from 'node:dgram';

/** Normalize a MAC string into 6 raw bytes, or null if invalid. */
export function parseMac(mac: string): Buffer | null {
  const hex = mac.replace(/[^0-9a-fA-F]/g, '');
  if (hex.length !== 12) return null;
  return Buffer.from(hex, 'hex');
}

/** Broadcast a Wake-on-LAN magic packet to 255.255.255.255:9. */
export function sendWakeOnLan(mac: string): Promise<void> {
  const addr = parseMac(mac);
  if (!addr) return Promise.reject(new Error('Invalid MAC address'));

  const packet = Buffer.alloc(6 + 16 * 6, 0xff);
  for (let i = 0; i < 16; i++) addr.copy(packet, 6 + i * 6);

  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4');
    socket.once('error', (err) => {
      socket.close();
      reject(err);
    });
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, 0, packet.length, 9, '255.255.255.255', (err) => {
        socket.close();
        if (err) reject(err);
        else resolve();
      });
    });
  });
}
