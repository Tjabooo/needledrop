// Song previews for "music on every screen": 30-second clips from Deezer (iTunes as a fallback), looked up and
// downloaded by the server, then served under an opaque id. Phones only ever see the id, never the song.
//
//   POST /api/preview  {a, t}   → {id, src, img}   (img = album cover URL, shown at the reveal)   (404 when neither service has the song)
//   GET  /api/preview/ID        → the audio (Range requests supported, iOS needs them)
//
// Everything lives in memory (about 0.5 MB per clip, capped). After a server restart an id is unknown again (404);
// the host page looks the song up once more.
// PREVIEW_OFFLINE=1 (tests): no network, every song gets a short generated tone.
import { createHash } from 'node:crypto';
import { bestMatch } from './public/game.js';

const MAX_BYTES = 96 * 1024 * 1024;
const MAX_CLIP = 4 * 1024 * 1024;
const LOOKUPS_PER_HOUR = 900;
const offline = () => process.env.PREVIEW_OFFLINE === '1';

const clips = new Map(); // id → { buf, type, src, img, at }
const misses = new Map(); // id → time of a failed lookup
const lookups = new Map(); // ip → [timestamps]
const pending = new Map(); // id → promise (two hosts asking for the same song at once)
let bytes = 0;

// Forget old failed lookups and addresses that stopped asking, so neither map grows for as long as the server runs.
setInterval(() => {
  const now = Date.now();
  for (const [id, at] of misses) if (now - at > 6 * 3600e3) misses.delete(id);
  for (const [ip, list] of lookups) if (!list.some((x) => now - x < 3600e3)) lookups.delete(ip);
}, 10 * 60e3).unref();

const idOf = (a, t) => createHash('sha256').update(`${a}\u0000${t}`.toLowerCase()).digest('base64url').slice(0, 16);
const clean = (s) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
const q = (s) => String(s).replace(/\s*[[(][^\])]*[\])]/g, ' ').replace(/"/g, ' ').trim();

function remember(id, clip) {
  if (clips.has(id)) bytes -= clips.get(id).buf.length;
  clips.set(id, clip);
  bytes += clip.buf.length;
  for (const [k, v] of clips) { // oldest first (Map keeps insertion order)
    if (bytes <= MAX_BYTES) break;
    clips.delete(k);
    bytes -= v.buf.length;
  }
}

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Needledrop (music party game)' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function download(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const len = +r.headers.get('content-length') || 0;
  if (len > MAX_CLIP) throw new Error('too big');
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length || buf.length > MAX_CLIP) throw new Error('bad clip');
  return { buf, type: r.headers.get('content-type') || 'audio/mpeg' };
}

// Search results → the shape bestMatch() knows (it was written for Spotify tracks).
const asTrack = (name, artist, url, album = '', img = '') => ({ uri: url, name, artists: [{ name: artist }], album: { name: album, release_date: '', images: img ? [{ url: img }] : [] } });
const hit = (m) => m && { url: m.uri, img: m.album.images[0]?.url || '' };
// Only plain https cover links go to the browser.
const safeImg = (u) => (/^https:\/\/[\w.-]+\/[\w./%-]+$/.test(u || '') ? u : '');

async function fromDeezer(a, t) {
  const first = a.split(/,| feat\.? | & /i)[0];
  const urls = [
    `https://api.deezer.com/search?limit=15&q=${encodeURIComponent(`artist:"${q(first)}" track:"${q(t)}"`)}`,
    `https://api.deezer.com/search?limit=15&q=${encodeURIComponent(`${q(first)} ${q(t)}`)}`,
  ];
  for (const url of urls) {
    const d = await getJson(url);
    const tracks = (d.data || []).filter((x) => x.preview).map((x) => asTrack(x.title, x.artist?.name || '', x.preview, x.album?.title, x.album?.cover_xl || x.album?.cover_big || ''));
    const m = bestMatch({ a, t, y: 0 }, tracks);
    if (m) return hit(m);
  }
  return null;
}

async function fromItunes(a, t) {
  const first = a.split(/,| feat\.? | & /i)[0];
  const d = await getJson(`https://itunes.apple.com/search?entity=song&limit=15&country=SE&term=${encodeURIComponent(`${q(first)} ${q(t)}`)}`);
  const tracks = (d.results || []).filter((x) => x.previewUrl).map((x) => asTrack(x.trackName, x.artistName, x.previewUrl, x.collectionName, String(x.artworkUrl100 || '').replace(/\/\d+x\d+bb\./, '/600x600bb.')));
  return hit(bestMatch({ a, t, y: 0 }, tracks)) || null;
}

// A 3-second tone as a WAV file (offline/test mode).
function tone(seed) {
  const rate = 8000, n = rate * 3, f = 220 + (seed % 12) * 40;
  const buf = Buffer.alloc(44 + n);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate, 28);
  buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34); buf.write('data', 36); buf.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) buf[44 + i] = 128 + Math.round(20 * Math.sin((2 * Math.PI * f * i) / rate));
  return { buf, type: 'audio/wav' };
}

async function lookup(a, t) {
  const id = idOf(a, t);
  if (clips.has(id)) return { id, clip: clips.get(id) };
  if (misses.has(id) && Date.now() - misses.get(id) < 6 * 3600e3) return { id, clip: null };
  if (pending.has(id)) return pending.get(id);
  const job = (async () => {
    let clip = null;
    if (offline()) clip = { ...tone(id.charCodeAt(0)), src: 'test' };
    else {
      for (const [src, find] of [['deezer', fromDeezer], ['itunes', fromItunes]]) {
        try {
          const found = await find(a, t);
          if (found) { clip = { ...(await download(found.url)), src, img: safeImg(found.img) }; break; }
        } catch { /* try the next service */ }
      }
    }
    if (clip) { clip.at = Date.now(); remember(id, clip); misses.delete(id); } else misses.set(id, Date.now());
    return { id, clip };
  })().finally(() => pending.delete(id));
  pending.set(id, job);
  return job;
}

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 8192) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}

function serveClip(req, res, clip) {
  const total = clip.buf.length;
  const base = { 'Content-Type': clip.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    let start = m[1] ? +m[1] : total - +m[2];
    let end = m[1] && m[2] ? +m[2] : total - 1;
    start = Math.max(0, start);
    end = Math.min(total - 1, end);
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${total}` }); res.end(); return; }
    res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': end - start + 1 });
    res.end(req.method === 'HEAD' ? undefined : clip.buf.subarray(start, end + 1));
    return;
  }
  res.writeHead(200, { ...base, 'Content-Length': total });
  res.end(req.method === 'HEAD' ? undefined : clip.buf);
}

export async function handlePreview(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // api preview [ID]
  try {
    if (parts.length === 2) {
      if (req.method !== 'POST') return json(res, 405, { error: 'method' });
      const body = await readBody(req);
      const a = clean(body.a), t = clean(body.t);
      if (!a || !t) return json(res, 400, { error: 'artist and title needed' });
      const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
      const now = Date.now();
      const list = (lookups.get(ip) || []).filter((x) => now - x < 3600e3);
      if (!clips.has(idOf(a, t))) {
        if (list.length >= LOOKUPS_PER_HOUR) return json(res, 429, { error: 'Too many songs looked up from here; wait a while.' });
        list.push(now);
        lookups.set(ip, list);
      }
      const { id, clip } = await lookup(a, t);
      if (!clip) return json(res, 404, { error: 'no preview', now: Date.now() });
      return json(res, 200, { id, src: clip.src, img: clip.img || '', now: Date.now() });
    }
    if (parts.length === 3 && (req.method === 'GET' || req.method === 'HEAD')) {
      const clip = clips.get(parts[2]);
      if (!clip) return json(res, 404, { error: 'unknown clip' });
      return serveClip(req, res, clip);
    }
    if (parts.length === 2 && req.method === 'GET') return json(res, 405, { error: 'method' });
    return json(res, 404, { error: 'not found' });
  } catch (e) {
    if (!res.headersSent) json(res, 400, { error: e.message });
  }
}

export const _clips = clips; // for tests
