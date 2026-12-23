import http from 'node:http';
import { networkInterfaces } from 'node:os';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig, type Plugin } from 'vite';

const MAC_PORT = 3000;
const PHONE_PORT = 3443;

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((address) => address.family === 'IPv4' && !address.internal)
    .map((address) => address.address);
}

/**
 * Two front doors to one server:
 *  - The phone needs HTTPS, because browsers only allow the camera on secure pages.
 *    Our certificate is home-made, so the phone shows a warning once.
 *  - "localhost" already counts as secure, so the Mac can use plain HTTP
 *    and never sees that warning.
 */
function macFrontDoor(): Plugin {
  return {
    name: 'holocall-mac-front-door',
    configureServer(vite) {
      // 127.0.0.1 means "only this computer can connect" to the non-encrypted door.
      const door = http.createServer(vite.middlewares);
      door.on('upgrade', (request, socket, head) => {
        // Pass WebSocket connections (Vite's live reload) to the main server.
        vite.httpServer?.emit('upgrade', request, socket, head);
      });
      door.on('error', (error) => {
        console.error(`\n  Could not open port ${MAC_PORT}. Is HoloCall already running?\n  ${error.message}\n`);
        process.exit(1);
      });
      door.listen(MAC_PORT, '127.0.0.1');
      vite.httpServer?.once('close', () => door.close());

      vite.printUrls = () => {
        const lan = lanAddresses();
        console.log('\n  HoloCall is running\n');
        console.log(`  On this Mac:         http://localhost:${MAC_PORT}`);
        for (const ip of lan) console.log(`  On your phone:       https://${ip}:${PHONE_PORT}/phone-test`);
        if (!lan.length) console.log('  On your phone:       (connect this Mac to Wi-Fi first)');
        console.log('\n  The phone must be on the same Wi-Fi. Press Ctrl+C to stop.\n');
      };
    },
  };
}

export default defineConfig({
  plugins: [basicSsl(), macFrontDoor()],
  server: {
    host: true, // listen on Wi-Fi too, not just on this computer
    port: PHONE_PORT,
    strictPort: true, // fail loudly instead of silently moving to another address
    headers: {
      // These two unlock multi-threading, which speeds up the WASM fallback.
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      // Privacy, enforced by the browser: our pages may only connect back to this server.
      // MediaPipe never sends video, but it does try to send usage statistics to Google.
      // This rule blocks that too.
      'Content-Security-Policy': "connect-src 'self' blob: data:",
    },
  },
  worker: { format: 'es' },
});
