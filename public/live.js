// Shared sound: the host's browser captures the sound of this tab (the browser asks first, like screen sharing), and
// the server passes it to everyone in the room. Nothing is stored anywhere.
//
// A body is a run of records: u16 length (big endian) + payload. Two formats, each its own stream:
//   opus  one Opus packet per record (WebCodecs; normal case)
//   pcm   16-bit stereo 48 kHz samples (for browsers that can't decode Opus packets; only sent while someone needs it)

const RATE = 48000;
const FRAMES = 1024;
const BITRATE = 160000;
const MAX_QUEUE = 400; // records waiting to be uploaded (about 8 s); older ones are dropped
const QUIET_FRAMES = 48; // about 1 s of silence, then nothing is sent until there is sound again
const BUFFER = 0.6; // seconds a listener holds back, so network hiccups don't stutter
const MAX_LAG = 1.8; // a listener further behind than this jumps ahead

const WORKLET = `registerProcessor('tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.l = new Float32Array(${FRAMES}); this.r = new Float32Array(${FRAMES}); this.n = 0; }
  process([input]) {
    const a = input[0], b = input[1] || input[0];
    for (let i = 0; i < 128; i++) {
      this.l[this.n] = a ? a[i] : 0; this.r[this.n] = b ? b[i] : 0;
      if (++this.n === ${FRAMES}) { this.port.postMessage([this.l.slice(), this.r.slice()]); this.n = 0; }
    }
    return true;
  }
});`;

export const canShare = () => !!(navigator.mediaDevices?.getDisplayMedia && globalThis.AudioEncoder && globalThis.AudioWorkletNode);
const soundUrl = (code, codec) => `/api/rooms/${code}/sound?codec=${codec}`;

export function packRecords(list) {
  const out = new Uint8Array(list.reduce((n, p) => n + 2 + p.length, 0));
  let o = 0;
  for (const p of list) { out[o] = p.length >> 8; out[o + 1] = p.length & 255; out.set(p, o + 2); o += 2 + p.length; }
  return out;
}

// Feed bytes in any split; `each` gets every whole record.
export function recordReader(each) {
  let rest = new Uint8Array(0);
  return (bytes) => {
    let buf = bytes;
    if (rest.length) { buf = new Uint8Array(rest.length + bytes.length); buf.set(rest); buf.set(bytes, rest.length); }
    let o = 0;
    while (buf.length - o >= 2) {
      const len = (buf[o] << 8) | buf[o + 1];
      if (buf.length - o - 2 < len) break;
      if (len) each(buf.slice(o + 2, o + 2 + len)); // empty = keep-alive
      o += 2 + len;
    }
    rest = buf.slice(o);
  };
}

// ---------- host ----------

export class LiveSender {
  constructor(code, key, onEnd) { Object.assign(this, { code, key, onEnd, stopped: false, wantPcm: false, quiet: 0, clock: 0 }); this.lanes = { opus: { q: [], busy: false }, pcm: { q: [], busy: false } }; }

  // Throws an Error with message 'nosound' when the person shared something without sound.
  async start() {
    this.media = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 1, width: 320 },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
      preferCurrentTab: true, selfBrowserSurface: 'include',
    });
    const track = this.media.getAudioTracks()[0];
    if (!track) { this.stop(true); throw new Error('nosound'); }
    for (const tr of this.media.getTracks()) tr.addEventListener('ended', () => this.stop());
    try {
      this.ctx = new AudioContext({ sampleRate: RATE });
      const mod = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await this.ctx.audioWorklet.addModule(mod);
      URL.revokeObjectURL(mod);
      const node = new AudioWorkletNode(this.ctx, 'tap', { channelCount: 2, channelCountMode: 'explicit' });
      const mute = this.ctx.createGain();
      mute.gain.value = 0; // the graph has to end somewhere to run; nobody hears this copy
      this.ctx.createMediaStreamSource(new MediaStream([track])).connect(node).connect(mute).connect(this.ctx.destination);
      this.enc = new AudioEncoder({
        output: (c) => { const p = new Uint8Array(c.byteLength); c.copyTo(p); this.push('opus', p); },
        error: () => this.stop(),
      });
      this.enc.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 2, bitrate: BITRATE });
      node.port.onmessage = (e) => this.frame(e.data[0], e.data[1]);
      await this.ctx.resume();
    } catch (e) { this.stop(true); throw e; }
  }

  frame(l, r) {
    if (this.stopped) return;
    let loud = false;
    for (let i = 0; i < FRAMES && !loud; i += 4) loud = Math.abs(l[i]) > 1e-5 || Math.abs(r[i]) > 1e-5;
    this.quiet = loud ? 0 : this.quiet + 1;
    if (this.quiet > QUIET_FRAMES) return;
    const planar = new Float32Array(FRAMES * 2);
    planar.set(l); planar.set(r, FRAMES);
    const data = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: FRAMES, numberOfChannels: 2, timestamp: this.clock, data: planar });
    this.clock += Math.round((FRAMES / RATE) * 1e6);
    this.enc.encode(data);
    data.close();
    if (!this.wantPcm) return;
    const pcm = new DataView(new ArrayBuffer(FRAMES * 4));
    for (let i = 0; i < FRAMES; i++) {
      pcm.setInt16(i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true);
      pcm.setInt16(i * 4 + 2, Math.max(-1, Math.min(1, r[i])) * 32767, true);
    }
    this.push('pcm', new Uint8Array(pcm.buffer));
  }

  push(codec, packet) {
    const lane = this.lanes[codec];
    lane.q.push(packet);
    if (lane.q.length > MAX_QUEUE) lane.q.splice(0, lane.q.length - MAX_QUEUE);
    // About 0.1 s per request, one request at a time: what arrives meanwhile goes in the next one.
    if (!lane.busy && lane.q.length >= 5) this.flush(codec);
  }

  async flush(codec) {
    const lane = this.lanes[codec];
    lane.busy = true;
    while (lane.q.length >= 5 && !this.stopped) {
      const body = packRecords(lane.q.splice(0, 50));
      try {
        const res = await fetch(soundUrl(this.code, codec), { method: 'POST', headers: { 'X-Room-Key': this.key, 'Content-Type': 'application/octet-stream' }, body });
        if (res.ok) this.wantPcm = !!(await res.json()).pcm;
        else await new Promise((r) => setTimeout(r, 1000));
      } catch { await new Promise((r) => setTimeout(r, 1000)); }
    }
    lane.busy = false;
  }

  stop(silent = false) {
    if (this.stopped) return;
    this.stopped = true;
    for (const tr of this.media?.getTracks() || []) tr.stop();
    try { this.enc?.close(); } catch { /* closed already */ }
    this.ctx?.close().catch(() => {});
    if (!silent) this.onEnd();
  }
}

// ---------- everyone else ----------

export class LiveListener {
  constructor(code, key, onBlocked) { Object.assign(this, { code, key, onBlocked, stopped: false, at: 0, sources: new Set() }); this.run(); }

  async run() {
    this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'playback' });
    this.ctx.onstatechange = () => { if (!this.stopped) this.onBlocked(this.ctx.state !== 'running'); };
    setTimeout(() => { if (!this.stopped) this.onBlocked(this.ctx.state !== 'running'); }, 400);
    this.resume();
    const cfg = { codec: 'opus', sampleRate: RATE, numberOfChannels: 2 };
    let codec = 'pcm';
    try { if (globalThis.AudioDecoder && (await AudioDecoder.isConfigSupported(cfg)).supported) codec = 'opus'; } catch { /* pcm */ }
    while (!this.stopped) {
      let dec = null;
      try {
        let each;
        if (codec === 'opus') {
          dec = new AudioDecoder({ output: (d) => this.play(d), error: () => { codec = 'pcm'; this.abort?.abort(); } });
          dec.configure(cfg);
          let ts = 0;
          each = (p) => { if (dec.state === 'configured') dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: (ts += 20000), data: p })); };
        } else {
          each = (p) => this.playPcm(p);
        }
        this.abort = new AbortController();
        const res = await fetch(soundUrl(this.code, codec), { headers: { 'X-Room-Key': this.key }, signal: this.abort.signal, cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const feed = recordReader(each);
        const rd = res.body.getReader();
        for (;;) { const { done, value } = await rd.read(); if (done) break; feed(value); }
      } catch { /* try again below */ }
      try { dec?.close(); } catch { /* closed already */ }
      if (!this.stopped) await new Promise((r) => setTimeout(r, 1500));
    }
  }

  play(d) {
    const buf = this.ctx.createBuffer(d.numberOfChannels, d.numberOfFrames, d.sampleRate);
    for (let c = 0; c < d.numberOfChannels; c++) d.copyTo(buf.getChannelData(c), { planeIndex: c, format: 'f32-planar' });
    d.close();
    this.schedule(buf);
  }

  playPcm(p) {
    const n = p.length >> 2;
    if (!n) return;
    const v = new DataView(p.buffer, p.byteOffset, p.length);
    const buf = this.ctx.createBuffer(2, n, RATE);
    const l = buf.getChannelData(0), r = buf.getChannelData(1);
    for (let i = 0; i < n; i++) { l[i] = v.getInt16(i * 4, true) / 32768; r[i] = v.getInt16(i * 4 + 2, true) / 32768; }
    this.schedule(buf);
  }

  schedule(buf) {
    if (this.stopped || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.at < now) this.at = now + BUFFER; // first sound, or it ran dry: build the buffer up again
    if (this.at > now + MAX_LAG) return; // too far behind: drop until back in step
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.ctx.destination);
    src.onended = () => this.sources.delete(src);
    this.sources.add(src);
    src.start(this.at);
    this.at += buf.duration;
  }

  resume() { if (this.ctx?.state !== 'running') this.ctx?.resume().catch(() => {}); }

  stop() {
    this.stopped = true;
    this.abort?.abort();
    this.ctx?.close().catch(() => {});
  }
}
