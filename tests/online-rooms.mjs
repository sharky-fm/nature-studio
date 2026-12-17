// The rooms of a server that is really running: the copy for the internet on this PC (`wrangler dev`), or the live one.
//   node tests/online-rooms.mjs --base http://127.0.0.1:8850/        (--sleep: also waits until the room has slept; about 40 s)
const args = process.argv.slice(2),
  base = args[args.indexOf('--base') + 1];
if (!args.includes('--base')) {
  console.log('SKIP  no --base given');
  process.exit(0);
}
const http = new URL('api/room', base),
  origin = http.origin,
  code = 't' + Math.random().toString(36).slice(2, 9);
let fails = 0;
const ok = (name, cond, info = '') => {
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${info}`);
    if (!cond) fails++;
  },
  sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const open = (room = code, from = origin) =>
  new Promise((r) => {
    const u = new URL(http);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.searchParams.set('room', room);
    const w = new WebSocket(u, { headers: { origin: from } }),
      L = [],
      o = { w, L, say: (m) => w.send(typeof m === 'string' ? m : JSON.stringify(m)), shut: null };
    w.onmessage = (e) => L.push(e.data === 'pong' ? 'pong' : JSON.parse(e.data));
    w.onopen = () => setTimeout(() => r(o), 60);
    w.onclose = (e) => (o.shut = e.code);
    w.onerror = () => r(null);
  });
const g = await fetch(http);
ok('the app is told that there are rooms', g.ok && (await g.json()).rooms === true);
ok('another page may not use them', (await open(code, 'https://evil.example')) === null);
if (args.includes('--also')) {
  const also = args[args.indexOf('--also') + 1],
    r = await fetch(http, { headers: { origin: also } }),
    W = await open(code + 'a', also);
  ok('the copy on the other host may use them', r.headers.get('access-control-allow-origin') === also && !!W, also);
  W?.w.close();
}
ok('a code that is none is refused', (await open('../x')) === null);
ok('only GET', (await fetch(http, { method: 'POST' })).status === 405);
const A = await open(),
  B = await open();
A.say({ t: 'hi', name: 'Ann' });
await sleep(200);
B.say({ t: 'hi', name: '<b>Bö</b>' });
await sleep(200);
const row = [1.5, 'creek-valley', -3];
A.say({ t: 's', s: row });
B.say('ping');
await sleep(300);
ok(
  'two meet',
  A.L.some((m) => m.t === 'in' && m.name === 'bBöb') && B.L[0]?.all[0]?.name === 'Ann',
  JSON.stringify(A.L[1]),
);
ok(
  'a pose goes from one to the other',
  B.L.some((m) => m.t === 's' && m.s[0] === 1.5),
);
ok('ping gets pong', B.L.includes('pong'));
// a breakdance battle goes through the same room (js/net/battle-rules.js): the host's state and a move hit
const st = ['st', 3, 2, 1, 1, 'creek-valley', 12.5, -4, 3.2, 2, 30, 1, 1, 1, 4, 32000, 0, 2, 1, 2, 0];
A.say({ t: 'b', b: st });
B.say({ t: 'b', b: ['hit', 1, 1, 0, 'windmill', 0, 42, 5] });
A.say({ t: 'b', b: null });
await sleep(300);
ok(
  'a battle goes from one to the other, both ways',
  B.L.some((m) => m.t === 'b' && m.b.join() === st.join()) &&
    A.L.some((m) => m.t === 'b' && m.b[4] === 'windmill') &&
    !B.L.some((m) => m.t === 'b' && m.b === null),
);
const times = [];
for (let k = 0; k < 40; k++) {
  const t = performance.now(),
    n = B.L.length;
  A.say({ t: 's', s: [k, 'creek-valley'] });
  while (B.L.length === n && performance.now() - t < 2000) await sleep(1);
  times.push(performance.now() - t);
}
times.sort((a, b) => a - b);
ok(
  'a pose is there soon',
  times[38] < 400,
  `half of them within ${times[20].toFixed(0)} ms, the slowest ${times[39].toFixed(0)} ms`,
);
const C = await open(code + 'x');
C.say({ t: 'hi', name: 'Cy' });
await sleep(200);
ok('another room is another room', C.L[0]?.all.length === 0 && !A.L.some((m) => m.name === 'Cy'));
if (args.includes('--sleep')) {
  console.log('      … the room is left to sleep for 30 s');
  await sleep(30000);
  const D = await open();
  D.say({ t: 'hi', name: 'Di' });
  await sleep(400);
  ok(
    'after a sleep everybody is still known',
    D.L[0]?.all
      .map((p) => p.name)
      .sort()
      .join() === 'Ann,bBöb' && D.L[0].id === 3,
    JSON.stringify(D.L[0]),
  );
  A.say({ t: 's', s: [99, 'creek-valley'] });
  await sleep(300);
  ok('... and goes on', D.L.some((m) => m.t === 's' && m.s[0] === 99) && B.L.some((m) => m.t === 's' && m.s[0] === 99));
  D.w.close();
  await sleep(200);
}
const more = [];
for (let k = 0; k < 7; k++) more.push(await open());
await sleep(300);
ok(
  'eight fit in, the ninth is told that it is full',
  more.slice(0, 6).every((o) => o.shut === null) && more[6].shut === 4001,
  `codes ${more.map((o) => o.shut)}`,
);
for (let k = 0; k < 120; k++) more[0].say('{ nonsense');
await sleep(400);
ok('who sends nonsense is shown out', more[0].shut !== null);
A.w.close();
await sleep(300);
ok(
  'leaving is told',
  B.L.some((m) => m.t === 'out'),
);
for (const o of [B, C, ...more]) o.w.close();
setTimeout(() => process.exit(fails ? 1 : 0), 200);
