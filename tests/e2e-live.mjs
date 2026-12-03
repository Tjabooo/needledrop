// Browser test for shared sound: the host tab plays a tone, two guests (Opus and PCM) have to hear it.
//   node tests/e2e-live.mjs [--shots DIR]   (plays a quiet tone: point PULSE_SINK at a null sink to keep it silent)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME || ['/usr/bin/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome'].find((f) => fs.existsSync(f));
const PORT = 8196;
const DBG = 9336;
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, bad = 0;
const check = (name, cond, extra = '') => { cond ? ok++ : bad++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const server = spawn(process.execPath, [path.join(root, 'server.js')], { env: { ...process.env, PORT: String(PORT), SPOTIFY_CLIENT_ID: '', PREVIEW_OFFLINE: '1' }, stdio: 'ignore' });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-e2e-live-'));
const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required', '--disable-gpu', `--user-data-dir=${profile}`,
  `--remote-debugging-port=${DBG}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });

class Page {
  static async open(width, height, mobile) {
    const p = new Page();
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      await sleep(200);
      target = await fetch(`http://127.0.0.1:${DBG}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json()).catch(() => null);
    }
    p.ws = new WebSocket(target.webSocketDebuggerUrl);
    p.seq = 0; p.pending = new Map(); p.errors = [];
    await new Promise((r) => p.ws.addEventListener('open', r));
    p.ws.addEventListener('message', (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && p.pending.has(msg.id)) { p.pending.get(msg.id)(msg.result || {}); p.pending.delete(msg.id); }
      if (msg.method === 'Runtime.exceptionThrown') p.errors.push(msg.params.exceptionDetails.exception?.description);
    });
    await p.cdp('Runtime.enable');
    await p.cdp('Page.enable');
    await p.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await p.ev(`window.confirm = () => true`).catch(() => {});
    return p;
  }
  cdp(method, params = {}) { return new Promise((resolve) => { const id = ++this.seq; this.pending.set(id, resolve); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async ev(expr) {
    const r = await this.cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async go(url) { await this.cdp('Page.navigate', { url }); await sleep(300); await this.ev(`window.confirm = () => true`); }
  click(sel) { return this.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`); }
  type(sel, value) { return this.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`); }
  async until(expr, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await this.ev(expr).catch(() => false)) return true; await sleep(150); } return false; }
  async shot(name) {
    if (!shots) return;
    fs.mkdirSync(shots, { recursive: true });
    await sleep(900);
    await this.ev(`document.querySelector('.toast')?.remove()`);
    const { data } = await this.cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shots, name), Buffer.from(data, 'base64'));
  }
}

const join = async (page, code, name) => {
  await page.go(`http://${name.toLowerCase()}.localhost:${PORT}/${code}`); // own origin = own storage
  await page.until(`!!document.querySelector('#joinName')`);
  await page.ev(`document.querySelector('#joinName').value = '${name}'`);
  // Listen in on whatever this page plays.
  await page.ev(`{ const c = AudioNode.prototype.connect; AudioNode.prototype.connect = function (d, ...a) {
    if (d instanceof AudioDestinationNode) { window.tap ||= new AnalyserNode(d.context, { fftSize: 8192 }); window.tap.context === d.context || (window.tap = new AnalyserNode(d.context, { fftSize: 8192 })); c.call(this, window.tap); }
    return c.call(this, d, ...a); }; }`);
};
const level = `(() => { if (!window.tap) return 0; const d = new Float32Array(8192); tap.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((n, x) => n + x * x, 0) / d.length); })()`;

try {
  const host = await Page.open(1440, 900, false);
  await host.go(`http://127.0.0.1:${PORT}/?demo`);
  await host.until(`!!document.querySelector('[data-action="shareSound"]')`);
  check('share is off without a room', await host.ev(`document.querySelector('[data-action="shareSound"]').disabled`));
  await host.click('[data-action="openRoom"]');
  await host.until(`!!JSON.parse(localStorage.getItem('nd.room'))?.code`);
  const code = await host.ev(`JSON.parse(localStorage.getItem('nd.room')).code`);
  await host.click('.modal .close');
  const a = await Page.open(390, 844, true);
  await join(a, code, 'Opus');
  await a.click('[data-action="joinGo"]');
  const b = await Page.open(390, 844, true);
  await join(b, code, 'Pcm');
  await b.ev(`delete window.AudioDecoder; window.AudioDecoder = undefined`);
  await b.click('[data-action="joinGo"]');
  await b.until(`!!document.querySelector('.lobby')`);
  await host.cdp('Page.bringToFront');
  await host.cdp('Runtime.evaluate', { expression: `document.querySelector('[data-action="shareSound"]').click()`, userGesture: true });
  check('host is sharing', await host.until(`document.body.innerText.includes('Stop sharing sound')`));
  await host.shot('share-setup.png');
  await host.ev(`{ const c = window.hc = new AudioContext(); const o = window.osc = new OscillatorNode(c, { frequency: 440 }); const g = new GainNode(c, { gain: 0.2 }); o.connect(g).connect(c.destination); o.start(); }`);
  check('Opus listener hears the tab', await a.until(`${level} > 0.05`));
  check('PCM listener hears the tab', await b.until(`${level} > 0.05`));
  await sleep(3000);
  const read = async (p) => { let gaps = 0; for (let i = 0; i < 25; i++) { if (await p.ev(level) < 0.05) gaps++; await sleep(80); } return gaps; };
  const [ga, gb] = await Promise.all([read(a), read(b)]);
  check('no dropouts', ga + gb === 0, `${ga}/${gb}`);
  await a.click('[data-action="sound"]');
  await sleep(500);
  check('muting one screen stops it there', await a.ev(`document.querySelector('[data-action="sound"]').getAttribute('aria-pressed')`) === 'false');
  await a.click('[data-action="sound"]');
  check('sound comes back', await a.until(`${level} > 0.05`));
  await host.ev(`osc.stop()`);
  check('silence when the host stops the song', await a.until(`${level} < 0.001`));
  await host.click('[data-action="shareSound"]');
  check('listeners see sharing stopped', await b.until(`!document.querySelector('[data-action="sound"]')`));
  check('no page errors', [host, a, b].every((p) => !p.errors.length), JSON.stringify([host.errors, a.errors, b.errors]));
} catch (e) {
  check('run', false, e.stack);
} finally {
  chrome.kill();
  server.kill();
}
console.log(`${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
