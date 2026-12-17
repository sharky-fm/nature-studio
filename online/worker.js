// Nature Studio on the internet: the files of the app (made by tools/public-copy.mjs) and the rooms for playing together, on Cloudflare.
// The rules of a room are server/room.js, the same file the dev server uses. Every room is one Durable Object: a small program that
// lives as long as somebody is in the room. It sleeps while nobody says anything (a paused game, a forgotten tab) and then costs
// nothing; who is in the room is written on the sockets themselves, so it knows everybody again when it wakes. Nothing is stored.
// Only api/room comes here at all; every other address is a plain file (wrangler.jsonc).
import { DurableObject } from 'cloudflare:workers';
import { LIMIT, Rooms, ROOM_CODE } from '../server/room.js';

const json = (o, status = 200, also = null) =>
  new Response(JSON.stringify(o), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(also ? { 'Access-Control-Allow-Origin': also, Vary: 'Origin' } : {}),
    },
  });

export default {
  async fetch(req, env) {
    const url = new URL(req.url),
      from = req.headers.get('Origin'),
      also = from && from === env.ALSO ? from : null; // a copy of the same app on a host that only has files (wrangler.jsonc)
    if (url.pathname !== '/api/room') return new Response('Not found\n', { status: 404 });
    if (req.method !== 'GET') return new Response('Not allowed\n', { status: 405 });
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ rooms: true }, 200, also);
    if (from !== url.origin && !also) return json({ error: 'from another page' }, 403); // only this app's own pages
    const code = url.searchParams.get('room') || '';
    if (!ROOM_CODE.test(code)) return json({ error: 'not a room' }, 400);
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rooms = new Rooms();
    this.players = new Map(); // socket -> player
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking up
    const back = ctx.getWebSockets().map((ws) => ({ ws, was: ws.deserializeAttachment() }));
    back.sort((a, b) => !a.was?.name - !b.was?.name); // who has a name has a number and a place too: they first
    for (const { ws, was } of back) if (was && ws.readyState === WebSocket.OPEN) this.seat(ws, was.code, was);
  }
  seat(ws, code, back = null) {
    const send = (text) => {
        try {
          ws.send(text);
        } catch {
          /* it is closing: webSocketClose comes */
        }
      },
      close = (why) => {
        this.players.delete(ws);
        try {
          ws.close(1000, why);
        } catch {
          /* closed already */
        }
      };
    const me = this.rooms.enter(code, send, close, back?.name ? back : null);
    if (!me) return null;
    me.last = Date.now();
    this.players.set(ws, me);
    this.note(ws, me, code);
    return me;
  }
  // who he is, for after a sleep
  note(ws, me, code) {
    ws.serializeAttachment({ code, id: me.id, slot: me.slot, name: me.name });
    me.noted = me.name;
    me.code = code;
  }
  async fetch(req) {
    const code = new URL(req.url).searchParams.get('room'),
      now = Date.now(),
      of = new Map([...this.players].map(([ws, p]) => [p, ws]));
    this.rooms.makeRoom(code, now, (p) =>
      Math.min(p.quiet(now), now - (this.ctx.getWebSocketAutoResponseTimestamp(of.get(p))?.getTime() ?? 0)),
    );
    const [theirs, ours] = Object.values(new WebSocketPair());
    if (this.players.size >= LIMIT.players) {
      ours.accept(); // an ordinary socket: one that may sleep does not pass on a goodbye said this early
      ours.close(4001, 'full');
    } else {
      this.ctx.acceptWebSocket(ours);
      this.seat(ours, code);
    }
    return new Response(null, { status: 101, webSocket: theirs });
  }
  webSocketMessage(ws, text) {
    const me = this.players.get(ws);
    if (!me) return;
    me.hear(text, Date.now());
    if (me.name !== me.noted && !me.gone) this.note(ws, me, me.code);
  }
  webSocketClose(ws) {
    this.players.get(ws)?.leave();
    this.players.delete(ws);
    try {
      ws.close(1000);
    } catch {
      /* closed already */
    }
  }
  webSocketError(ws) {
    this.webSocketClose(ws);
  }
}
