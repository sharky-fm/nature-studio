// Local dev server for Nature Studio (serves this repo + local Tree Finder data). Zero dependencies.
// Usage: node tools/dev-server.mjs [port] [--lan] [--https] [--log]
//
//   port         default: the PORT environment variable, or 8799
//   --lan        listen on every network interface instead of 127.0.0.1 only, so a phone on the same
//                network can open the app. OFF by default. Windows asks about the firewall the first
//                time; that answer is yours. Stop the server when the phone test is done.
//   --https      serve https instead of http, with a certificate made on this PC (a headset's browser only
//                starts VR on a secure page, and a plain http:// address on the home network is not one).
//                The certificate is key.pem + cert.pem in NS_HTTPS_DIR (default: .nature-studio/https in
//                your home folder), never in the repo; when they are missing the server prints the one
//                openssl line that makes them. The browser warns once that it does not know the
//                certificate ("not private"): Advanced, then go on to the address.
//   --log        a page opened with ?log=1 (js/xr/device-log.js) sends its errors and, in VR, where the view is, to
//                POST /webapps/nature-studio/api/log; this server prints each line (at most 8 KB) and keeps nothing.
//                For what only a real headset does. Without --log that address answers 404.
//   NS_TF_DATA   environment variable: the Tree Finder data folder (the one that holds <site>/park.json).
//                When set it is used as given; when not set the server looks in the repo (tree-finder/data) and next to it
//                (../tree-finder/data, then ../tree-finder-work/app/web/data), which only works for a
//                folder beside it. Set it to serve a worktree that lives anywhere.
//   NS_PRIVATE   environment variable: a folder of private material that must never be committed
//                (for example ../nature-studio-private). When set it is served read-only at
//                /webapps/nature-studio-private/, to this PC only (never to the network, even with --lan).
//                When not set that address answers 404, and a check that needs it reports "skipped".
//
// What it serves:
//   /webapps/nature-studio/...              this repo (GET, HEAD). Not served: any file or folder whose name
//                                           starts with a dot (.git, .gitignore) and the tape folder below.
//   /webapps/tree-finder/data/...           the Tree Finder data folder; parks.json is built if it is missing
//   /webapps/nature-studio-private/...      NS_PRIVATE, see above
//   GET  /webapps/nature-studio/api/room    a web socket for playing together in two windows on this PC (tools/room-socket.mjs)
//   POST /webapps/nature-studio/api/felt-wrong
//                                           saves one "that felt wrong" tape (JSON, at most 256 KB) as a new file
//                                           in felt-wrong-tapes/ (gitignored). See saveTape() for the rules.
// Every response carries Cache-Control: no-cache (the browser asks again on every load) and a Content-Length.
// Text-like files of 1 KB or more are sent gzip-compressed when the browser accepts gzip.
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { homedir } from 'node:os';
import {
  readFileSync,
  existsSync,
  statSync,
  lstatSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  realpathSync,
} from 'node:fs';
import { join, extname, resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { serveRooms } from './room-socket.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

// ---------------------------------------------------------------- command line and environment
const ARGS = process.argv.slice(2);
const FLAGS = ARGS.filter((a) => a.startsWith('--'));
const UNKNOWN = FLAGS.find((a) => !['--lan', '--https', '--log'].includes(a));
if (UNKNOWN) {
  console.error(
    `dev-server: unknown option ${UNKNOWN}\nUsage: node tools/dev-server.mjs [port] [--lan] [--https] [--log]`,
  );
  process.exit(2);
}
// Private phone preview behind Tailscale Serve. Serve only the game assets and the ski hill.
const treehouseOnly = process.env.NS_TREEHOUSE_ONLY === '1';
const LAN = !treehouseOnly && FLAGS.includes('--lan');
const HOST = LAN ? '0.0.0.0' : '127.0.0.1';
const PORT = Number(ARGS.find((a) => !a.startsWith('--')) || process.env.PORT || 8799);
const HTTPS = FLAGS.includes('--https');
const SCHEME = HTTPS ? 'https' : 'http';
const LOG = FLAGS.includes('--log');
const LOG_PATH = '/webapps/nature-studio/api/log';
// the certificate for --https: made on this PC, kept out of the repo
function tlsFiles() {
  const dir = resolve(process.env.NS_HTTPS_DIR || join(homedir(), '.nature-studio', 'https'));
  const key = join(dir, 'key.pem'),
    cert = join(dir, 'cert.pem');
  if (existsSync(key) && existsSync(cert)) return { key: readFileSync(key), cert: readFileSync(cert) };
  console.error(
    `dev-server: --https needs key.pem and cert.pem in ${dir}. Make them once (put your PC's network address after IP:):\n` +
      `  mkdir -p "${dir}" && openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj "/CN=Nature Studio on this PC" ` +
      `-addext "subjectAltName=IP:127.0.0.1,IP:<your PC's address>" -keyout "${key}" -out "${cert}"`,
  );
  process.exit(2);
}

const TF_DATA_CANDS = [
  resolve(ROOT, 'tree-finder', 'data'), // the public copy has it in itself (tools/public-copy.mjs)
  resolve(ROOT, '..', 'tree-finder', 'data'),
  resolve(ROOT, '..', 'tree-finder-work', 'app', 'web', 'data'),
];
const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const TF_DATA_ENV = process.env.NS_TF_DATA ? resolve(process.env.NS_TF_DATA) : null;
const TF_DATA = TF_DATA_ENV ? (isDir(TF_DATA_ENV) ? TF_DATA_ENV : null) : TF_DATA_CANDS.find((p) => existsSync(p));
const PRIVATE_ENV = process.env.NS_PRIVATE ? resolve(process.env.NS_PRIVATE) : null;
const PRIVATE = PRIVATE_ENV && isDir(PRIVATE_ENV) ? PRIVATE_ENV : null;

const TAPE_DIR_NAME = 'felt-wrong-tapes'; // gitignored; the only place this server ever writes
const TAPE_DIR = join(ROOT, TAPE_DIR_NAME);
const TAPE_PATH = '/webapps/nature-studio/api/felt-wrong';
const ROOM_PATH = '/webapps/nature-studio/api/room'; // playing together (server/room.js): a web socket; a plain GET says that it is there
const TAPE_MAX_BYTES = 256 * 1024; // one tape, as sent
const TAPE_MAX_FILES = 200; // when the folder holds this many, new tapes are refused
const TAPE_NAME_RE = /^tape-\d{8}-\d{6}-\d{3}-\d{4}\.json$/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.hdr': 'image/vnd.radiance',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};
// Sent gzip-compressed when the client accepts it and the file is at least GZIP_MIN bytes. Pictures (.png .jpg
// .webp) are compressed already. .glb .bin .hdr .wasm are binary but shrink too (the plan's "large assets").
const GZIP_EXT = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.svg',
  '.gltf',
  '.txt',
  '.md',
  '.glb',
  '.bin',
  '.hdr',
  '.wasm',
]);
const GZIP_MIN = 1024;
const GZIP_CACHE_MAX = 96 * 1024 * 1024; // compressed bytes kept in memory, oldest dropped first
const gzipCache = new Map(); // file -> { key: mtime and size, body: Buffer }
let gzipCacheBytes = 0;
function gzipped(file, st) {
  const key = `${st.mtimeMs}:${st.size}`,
    hit = gzipCache.get(file);
  if (hit && hit.key === key) return hit.body;
  const body = gzipSync(readFileSync(file));
  if (hit) {
    gzipCacheBytes -= hit.body.length;
    gzipCache.delete(file);
  }
  gzipCache.set(file, { key, body });
  gzipCacheBytes += body.length;
  for (const [f, e] of gzipCache) {
    if (gzipCacheBytes <= GZIP_CACHE_MAX || f === file) break;
    gzipCache.delete(f);
    gzipCacheBytes -= e.body.length;
  }
  return body;
}
const acceptsGzip = (req) =>
  String(req.headers['accept-encoding'] || '')
    .split(',')
    .some((part) => {
      const [name, ...params] = part
        .trim()
        .toLowerCase()
        .split(';')
        .map((s) => s.trim());
      const q = params.find((x) => x.startsWith('q='));
      return name === 'gzip' && (!q || Number(q.slice(2)) > 0);
    });

function buildParksJson() {
  if (!TF_DATA) return '[]';
  const existing = join(TF_DATA, 'parks.json');
  if (existsSync(existing)) return readFileSync(existing, 'utf8');
  const order = ['hill-wood', 'creek-valley', 'left-out-a', 'left-out-b'];
  const dirs = readdirSync(TF_DATA).filter((d) => existsSync(join(TF_DATA, d, 'park.json')));
  dirs.sort((a, b) => {
    const ia = order.indexOf(a),
      ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  const list = dirs.map((name) => {
    try {
      const p = JSON.parse(readFileSync(join(TF_DATA, name, 'park.json'), 'utf8'));
      return { name, title: p.title || name, where: p.where || '' };
    } catch {
      return { name, title: name, where: '' };
    }
  });
  return JSON.stringify(list, null, 2);
}

// ---------------------------------------------------------------- answering
function send(res, status, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache',
    ...headers,
    'Content-Length': buf.length,
  });
  res.end(buf); // for a HEAD request node sends the headers and drops the body
}
const notFound = (res, p) => send(res, 404, 'Not found: ' + p);

// ---------------------------------------------------------------- static files, kept inside their root
// A request path (after the route prefix) -> a file inside `base`. Two walls:
//   1. the text of the path: after one percent-decoding it may not hold a NUL, a backslash or a colon (so no drive
//      letter, no UNC path, no NTFS stream), and no part of it may start with a dot (so no "..", no .git);
//   2. the place it really points at: the file's real path (links, junctions and Windows short names followed)
//      must be inside the real path of `base`, again with no part that starts with a dot, and not inside a folder
//      named in `closed`.
// The check before 2026-12-10 was `full.startsWith(base)`: "..%2fnature-studio-private%2fx" got out into a sibling
// folder whose name merely begins like the root's, and a malformed percent-escape threw and took the server down.
// Returns { file } or { status: 400 | 404, why }.
function locate(base, rel, closed = []) {
  let clean;
  try {
    clean = decodeURIComponent(rel);
  } catch {
    return { status: 400, why: 'malformed percent-escape' };
  }
  if (/[\0\\:]/.test(clean)) return { status: 400, why: 'NUL, backslash or colon in the path' };
  const parts = clean.split('/').filter((s) => s !== '');
  if (parts.some((s) => s.startsWith('.'))) return { status: 404 };
  let file = join(base, ...parts);
  if (file !== base && !file.startsWith(base + sep)) return { status: 404 };
  if (!existsSync(file)) return { status: 404 };
  if (statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return { status: 404 };
  let real, realBase;
  try {
    real = realpathSync.native(file);
    realBase = realpathSync.native(base);
  } catch {
    return { status: 404 };
  }
  const inside = relative(realBase, real);
  if (!inside || isAbsolute(inside)) return { status: 404 };
  const realParts = inside.split(sep);
  if (realParts.some((s) => s.startsWith('.'))) return { status: 404 };
  if (closed.includes(realParts[0].toLowerCase())) return { status: 404 };
  return { file: real };
}

function serveFile(req, res, file) {
  const st = statSync(file);
  if (!st.isFile()) return notFound(res, req.url);
  const ext = extname(file).toLowerCase();
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
  if (GZIP_EXT.has(ext) && st.size >= GZIP_MIN) {
    headers.Vary = 'Accept-Encoding';
    if (acceptsGzip(req)) {
      const body = gzipped(file, st);
      if (body.length < st.size) return send(res, 200, body, { ...headers, 'Content-Encoding': 'gzip' });
    }
  }
  send(res, 200, readFileSync(file), headers);
}

// ---------------------------------------------------------------- who is asking
const isLoopback = (addr) =>
  typeof addr === 'string' && (addr === '::1' || /^(::ffff:)?127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/i.test(addr));
// The Host header a browser on this PC sends for this server. Anything else (a network address, or a name that
// another site's DNS points at 127.0.0.1) is not accepted where it matters.
const ownHost = (req) => {
  const h = String(req.headers.host || '').toLowerCase();
  return h === `localhost:${PORT}` || h === `127.0.0.1:${PORT}` ? h : null;
};

// ---------------------------------------------------------------- the "that felt wrong" tape
// The one thing here that writes on your PC, so it is narrow. A request is saved only when ALL of this holds:
//   - the method is POST;
//   - the connection comes from this PC (a loopback address), also when the server runs with --lan;
//   - the Host header is localhost:<port> or 127.0.0.1:<port> (a page that reached the server through a DNS trick
//     has another name there);
//   - there is no Origin header, or it is this server's own origin; and no Sec-Fetch-Site header, or it says
//     same-origin (so a page of another site cannot post here; no CORS header is ever sent either);
//   - the Content-Type is application/json and there is no Content-Encoding;
//   - the body is at most 256 KB (counted while it arrives; nothing beyond that is kept), arrives within 10 s,
//     is valid UTF-8 and parses as one JSON object.
// What is written is the server's own JSON.stringify of the parsed object, never the bytes that came in. The file
// name is made here from the clock and a counter; nothing of it comes from the request. One fixed folder. When it
// holds 200 tapes the request is refused: this server never deletes and never overwrites a file. It never reads a
// tape back, never lists the folder to anyone and never runs anything; the static routes do not serve the folder.
let tapeCounter = 0;
function tapeFolderCount() {
  let st;
  try {
    st = lstatSync(TAPE_DIR);
  } catch {
    return 0;
  } // not there yet: made on the first save
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${TAPE_DIR_NAME} is not a plain folder`); // a link or junction could point anywhere
  return readdirSync(TAPE_DIR).filter((n) => TAPE_NAME_RE.test(n)).length;
}
function saveTape(req, res) {
  const refuse = (status, why, headers) => send(res, status, why + '\n', { 'Cache-Control': 'no-store', ...headers });
  // Refuse while the body may still be arriving. The rest of it is read and thrown away (so the client can read
  // the answer instead of seeing a reset connection), for at most 5 s more; then the connection is cut.
  const refuseAndDrop = (status, why) => {
    refuse(status, why);
    req.resume();
    setTimeout(() => {
      if (!req.complete) req.destroy();
    }, 5000).unref();
  };
  if (req.method !== 'POST') return refuse(405, 'only POST is accepted here', { Allow: 'POST' });
  if (!isLoopback(req.socket.remoteAddress)) return refuse(403, 'tapes are accepted from this computer only');
  const host = ownHost(req);
  if (!host) return refuse(403, `the Host header must be localhost:${PORT} or 127.0.0.1:${PORT}`);
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `${SCHEME}://${host}`)
    return refuse(403, 'the request comes from another origin');
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return refuse(403, 'the request comes from another site');
  if (
    String(req.headers['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase() !== 'application/json'
  )
    return refuse(415, 'Content-Type must be application/json');
  if (req.headers['content-encoding'] !== undefined) return refuse(415, 'a compressed body is not accepted');
  const declared = req.headers['content-length'];
  if (declared !== undefined && !(Number(declared) <= TAPE_MAX_BYTES))
    return refuseAndDrop(413, `a tape may be at most ${TAPE_MAX_BYTES} bytes`);

  let chunks = [],
    size = 0,
    done = false;
  const finish = (fn) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    chunks = null;
    fn();
  };
  const timer = setTimeout(() => finish(() => refuseAndDrop(408, 'the tape did not arrive within 10 s')), 10000);
  req.on('data', (c) => {
    if (done) return; // after a refusal: thrown away
    size += c.length;
    if (size > TAPE_MAX_BYTES) return finish(() => refuseAndDrop(413, `a tape may be at most ${TAPE_MAX_BYTES} bytes`));
    chunks.push(c);
  });
  req.on('error', () => finish(() => res.destroy()));
  req.on('end', () => {
    if (done) return;
    const body = Buffer.concat(chunks);
    finish(() => {
      let tape;
      try {
        tape = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
      } catch {
        return refuse(400, 'the body is not valid JSON');
      }
      if (tape === null || typeof tape !== 'object' || Array.isArray(tape))
        return refuse(400, 'a tape must be one JSON object');
      try {
        if (tapeFolderCount() >= TAPE_MAX_FILES)
          return refuse(
            429,
            `the tape folder is full (${TAPE_MAX_FILES} tapes): sort and clear ${TAPE_DIR_NAME}/ first`,
          );
        mkdirSync(TAPE_DIR, { recursive: true });
        const text = JSON.stringify(tape) + '\n';
        const d = new Date().toISOString(); // 2026-12-10T21:04:05.123Z
        const stamp = `${d.slice(0, 4)}${d.slice(5, 7)}${d.slice(8, 10)}-${d.slice(11, 13)}${d.slice(14, 16)}${d.slice(17, 19)}-${d.slice(20, 23)}`;
        for (let attempt = 0; ; attempt++) {
          tapeCounter = (tapeCounter + 1) % 10000;
          const name = `tape-${stamp}-${String(tapeCounter).padStart(4, '0')}.json`;
          try {
            writeFileSync(join(TAPE_DIR, name), text, { flag: 'wx' });
            return send(res, 201, JSON.stringify({ saved: name }) + '\n', {
              'Content-Type': MIME['.json'],
              'Cache-Control': 'no-store',
            });
          } catch (e) {
            // wx: never over an existing file
            if (e.code !== 'EEXIST' || attempt >= 20) throw e;
          }
        }
      } catch (e) {
        console.error('dev-server: could not save a tape: ' + e.message);
        return send(res, 500, 'the tape could not be saved\n', { 'Cache-Control': 'no-store' });
      }
    });
  });
}

// ---------------------------------------------------------------- routes
function handle(req, res) {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const p = url.pathname;
  if (treehouseOnly) {
    if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'Read only');
    const json = (value) => send(res, 200, JSON.stringify(value), { 'Content-Type': 'application/json' });
    if (p === '/webapps/tree-finder/data/parks.json' || p === '/webapps/nature-studio/sites/private-places.json')
      return json([]);
    if (p === '/webapps/nature-studio/sites/places.json')
      return json(
        JSON.parse(readFileSync(join(ROOT, 'sites/places.json'), 'utf8')).filter((s) => s.name === 'ski-hill'),
      );
    if (p === ROOM_PATH) return json({ rooms: false });
    if (p === '/') {
      res.writeHead(302, { Location: '/webapps/nature-studio/?site=ski-hill&treehouse=play' });
      return res.end();
    }
    if (!/^\/webapps\/nature-studio\/(?:index\.html$|$|(?:js|css|assets|vendor|parts|sites\/ski-hill)\/)/.test(p))
      return notFound(res, p);
    if (/%(?:2e|2f|5c|25)/i.test(p)) return notFound(res, p);
  }
  if (p === TAPE_PATH) return saveTape(req, res);
  if (LOG && p === LOG_PATH && req.method === 'POST') return printLog(req, res);
  if (p === ROOM_PATH && req.method === 'GET')
    return send(res, mayPlay(req) ? 200 : 403, JSON.stringify({ rooms: mayPlay(req) }), {
      'Content-Type': MIME['.json'],
      'Cache-Control': 'no-store',
    });
  if (p.startsWith('/webapps/nature-studio/api/')) return notFound(res, p); // reserved, never a file
  if (req.method !== 'GET' && req.method !== 'HEAD')
    return send(res, 405, 'only GET and HEAD are accepted here\n', { Allow: 'GET, HEAD' });
  if (p === '/' || p === '/webapps/nature-studio') {
    res.writeHead(302, { Location: '/webapps/nature-studio/' + url.search, 'Content-Length': 0 });
    return res.end();
  }
  if (p === '/webapps/tree-finder/data/parks.json')
    return send(res, 200, buildParksJson(), { 'Content-Type': MIME['.json'] });
  let found = null;
  if (p.startsWith('/webapps/nature-studio/')) {
    found = locate(ROOT, p.slice('/webapps/nature-studio/'.length) || 'index.html', [TAPE_DIR_NAME]);
  } else if (p.startsWith('/webapps/tree-finder/data/') && TF_DATA) {
    found = locate(TF_DATA, p.slice('/webapps/tree-finder/data/'.length));
  } else if (p.startsWith('/webapps/nature-studio-private/') && PRIVATE) {
    if (!isLoopback(req.socket.remoteAddress) || !ownHost(req))
      return send(res, 403, 'private material is served to this computer only\n');
    found = locate(PRIVATE, p.slice('/webapps/nature-studio-private/'.length));
  }
  if (!found) return notFound(res, p);
  if (!found.file) return found.status === 400 ? send(res, 400, 'Bad request: ' + found.why + '\n') : notFound(res, p);
  serveFile(req, res, found.file);
}

// --log: one line from a page's js/xr/device-log.js, printed and not kept
function printLog(req, res) {
  let body = '',
    big = false;
  req.setEncoding('utf8');
  req.on('data', (d) => {
    if (body.length + d.length > 8192) big = true;
    else body += d;
  });
  req.on('end', () => {
    const who = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    console.log(
      `[device ${who} ${new Date().toISOString().slice(11, 19)}] ${body.replace(/[\x00-\x08\x0b-\x1f]/g, ' ')}${big ? ' …(cut)' : ''}`,
    );
    send(res, 204, '');
  });
}

const server = (HTTPS ? (fn) => createHttpsServer(tlsFiles(), fn) : createServer)((req, res) => {
  try {
    handle(req, res);
  } catch (e) {
    // one bad request must not take the server down
    console.error(`dev-server: ${req.method} ${req.url}: ${(e && e.stack) || e}`);
    if (!res.headersSent) send(res, 500, 'Server error\n');
    else res.destroy();
  }
});
// Rooms are for pages of this server in a browser on this PC, and nobody else, also with --lan.
function mayPlay(req) {
  const h = ownHost(req),
    o = req.headers.origin;
  return isLoopback(req.socket.remoteAddress) && !!h && (o === undefined || o === `${SCHEME}://${h}`);
}
if (!treehouseOnly) serveRooms(server, ROOM_PATH, mayPlay);
server.on('error', (e) => {
  console.error(`dev-server: cannot listen on ${HOST}:${PORT}: ${e.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Nature Studio dev server: ${SCHEME}://127.0.0.1:${PORT}/webapps/nature-studio/`);
  console.log(
    `Tree Finder data: ${TF_DATA || (TF_DATA_ENV ? `(not found: NS_TF_DATA names ${TF_DATA_ENV}, which is not a folder)` : '(not found)')}`,
  );
  if (PRIVATE_ENV)
    console.log(`Private material (NS_PRIVATE): ${PRIVATE || `(not found: ${PRIVATE_ENV} is not a folder)`}`);
  if (LAN)
    console.log(
      `WARNING: --lan is on. Every device on this network can read what this server serves, on port ${PORT} of this PC's network address. Stop the server when the phone test is done.`,
    );
});
