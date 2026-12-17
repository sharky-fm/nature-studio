// The rooms of server/room.js behind a web socket, for the dev server: zero dependencies, this PC only.
//   serveRooms(server, path, allowed)     server: node's http server;  allowed(req) → may this request open a socket?
// Only what is needed of RFC 6455: text messages of at most 64 KB, ping, pong, close.
import { createHash } from 'node:crypto';
import { Rooms } from '../server/room.js';

export function serveRooms(server, path, allowed) {
  const rooms = new Rooms(),
    open = new Set();
  server.on('upgrade', (req, sock) => {
    const no = (status) => {
      sock.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      sock.destroy();
    };
    let url;
    try {
      url = new URL(req.url, 'http://x');
    } catch {
      return no('400 Bad Request');
    }
    if (url.pathname !== path) return no('404 Not Found');
    const key = req.headers['sec-websocket-key'];
    if (!allowed(req)) return no('403 Forbidden');
    if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') return no('400 Bad Request');
    const frame = (op, body) => {
      const n = body.length,
        h = n < 126 ? Buffer.from([0x80 | op, n]) : Buffer.from([0x80 | op, 126, n >> 8, n & 255]);
      if (!sock.destroyed) sock.write(Buffer.concat([h, body]));
    };
    const send = (text) => {
        const b = Buffer.from(text);
        if (b.length < 65536 && sock.writableLength < 1e6) frame(1, b);
      },
      close = (why = '') => {
        const b = Buffer.from(why);
        frame(8, Buffer.concat([Buffer.from([3, 0xe8]), b]));
        sock.end();
      };
    rooms.makeRoom(url.searchParams.get('room') || '', Date.now());
    const me = rooms.enter(url.searchParams.get('room') || '', send, close);
    if (!me) return no('409 Conflict');
    sock.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash(
        'sha1',
      )
        .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
        .digest('base64')}\r\n\r\n`,
    );
    sock.setNoDelay(true);
    open.add(sock);
    let buf = Buffer.alloc(0),
      alive = Date.now();
    const end = () => {
        clearInterval(beat);
        open.delete(sock);
        me.leave();
      },
      beat = setInterval(() => {
        if (Date.now() - alive > 45000) return sock.destroy();
        frame(9, Buffer.alloc(0));
      }, 15000);
    beat.unref();
    sock.on('close', end);
    sock.on('error', () => sock.destroy());
    sock.on('data', (d) => {
      alive = Date.now();
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= 2) {
        const fin = buf[0] & 0x80,
          op = buf[0] & 15,
          masked = buf[1] & 0x80;
        let n = buf[1] & 127,
          at = 2;
        if (n === 127 || !masked || !fin) return sock.destroy();
        if (n === 126) {
          if (buf.length < 4) return;
          n = buf.readUInt16BE(2);
          at = 4;
        }
        if (buf.length < at + 4 + n) return;
        const mask = buf.subarray(at, at + 4),
          body = Buffer.from(buf.subarray(at + 4, at + 4 + n));
        for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
        buf = buf.subarray(at + 4 + n);
        if (op === 1) me.hear(body.toString('utf8'), Date.now());
        else if (op === 8) {
          frame(8, body.subarray(0, 2));
          sock.end();
          return;
        } else if (op === 9) frame(10, body);
        else if (op !== 10) return sock.destroy();
      }
    });
  });
  return {
    rooms,
    stop() {
      for (const s of open) s.destroy();
    },
  };
}
