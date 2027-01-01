// HEXED — synthesised sound (WebAudio, no files) and haptics.
// Audio starts only after a user gesture (iOS): unlock() runs from a pointerdown handler.
// iOS Safari has no navigator.vibrate: haptic() fails silently there.

const KEY = 'hexed:mute';
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch {}

export function isMuted() { return muted; }
export function setMuted(v) {
  muted = !!v;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch {}
  if (master) master.gain.value = muted ? 0 : 0.9;
}

export function unlock() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch {}
}

function ok() { return ctx && ctx.state === 'running' && !muted; }

function tone({ f = 440, f2 = null, type = 'sine', t = 0, dur = 0.12, vol = 0.2, attack = 0.004 }) {
  const t0 = ctx.currentTime + t;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

let noiseBuf = null;
function noise({ t = 0, dur = 0.2, vol = 0.2, type = 'bandpass', f = 1200, f2 = null, q = 1 }) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = ctx.currentTime + t;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.Q.value = q;
  fl.frequency.setValueAtTime(f, t0);
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(fl).connect(g).connect(master);
  s.start(t0); s.stop(t0 + dur + 0.02);
}

// Porcelain-and-stone palette: clicks are hard and short, matches ring, the hex is a low dissonant drop.
export const sfx = {
  tap() { if (!ok()) return; tone({ f: 1800, type: 'triangle', dur: 0.04, vol: 0.08 }); },
  flip(which = 1) { if (!ok()) return; noise({ dur: 0.05, vol: 0.16, f: which === 2 ? 3400 : 2800, q: 2 }); tone({ f: which === 2 ? 620 : 520, type: 'triangle', dur: 0.05, vol: 0.07 }); },
  match(chain = 1) {
    if (!ok()) return;
    const base = 660 * Math.pow(2, Math.min(chain - 1, 6) / 6);   // each pair in a row rings a step higher
    tone({ f: base, type: 'sine', dur: 0.32, vol: 0.16 });
    tone({ f: base * 1.5, type: 'sine', t: 0.05, dur: 0.36, vol: 0.1 });
    tone({ f: base * 3, type: 'sine', t: 0.05, dur: 0.18, vol: 0.04 });
  },
  miss() { if (!ok()) return; tone({ f: 180, f2: 120, type: 'triangle', dur: 0.14, vol: 0.18 }); },
  hex() {
    if (!ok()) return;
    tone({ f: 140, f2: 46, type: 'sawtooth', dur: 0.7, vol: 0.2 });
    tone({ f: 149, f2: 49, type: 'sawtooth', dur: 0.7, vol: 0.16 });
    noise({ dur: 0.5, vol: 0.12, type: 'lowpass', f: 900, f2: 120 });
  },
  shield() { if (!ok()) return; [880, 1320, 1760].forEach((f, i) => tone({ f, type: 'sine', t: i * 0.06, dur: 0.4, vol: 0.09 })); },
  torch() { if (!ok()) return; noise({ dur: 0.45, vol: 0.1, f: 600, f2: 2400, q: 0.7 }); tone({ f: 330, f2: 660, type: 'sine', dur: 0.4, vol: 0.06 }); },
  swap() { if (!ok()) return; noise({ dur: 0.36, vol: 0.14, f: 500, f2: 1800, q: 1.2 }); noise({ t: 0.3, dur: 0.08, vol: 0.12, f: 2600 }); },
  steal() { if (!ok()) return; noise({ dur: 0.22, vol: 0.14, f: 2600, f2: 700 }); tone({ f: 880, f2: 1320, type: 'triangle', dur: 0.2, vol: 0.1, t: 0.12 }); },
  bank(n = 1) { if (!ok()) return; for (let i = 0; i < Math.min(n, 6); i++) { tone({ f: 2200 + i * 160, type: 'sine', t: i * 0.06, dur: 0.22, vol: 0.11 }); tone({ f: 3300 + i * 200, type: 'sine', t: i * 0.06 + 0.01, dur: 0.14, vol: 0.05 }); } },
  turn() { if (!ok()) return; tone({ f: 520, type: 'sine', dur: 0.16, vol: 0.07 }); tone({ f: 780, type: 'sine', t: 0.08, dur: 0.2, vol: 0.06 }); },
  nudge() { if (!ok()) return; tone({ f: 200, type: 'square', dur: 0.05, vol: 0.04 }); },
  select() { if (!ok()) return; tone({ f: 1400, type: 'triangle', dur: 0.06, vol: 0.09 }); },
  emote() { if (!ok()) return; tone({ f: 520, f2: 760, type: 'triangle', dur: 0.12, vol: 0.08 }); },
  deal(i = 0) { if (!ok()) return; noise({ t: i * 0.012, dur: 0.03, vol: 0.04, f: 3000 + (i % 4) * 250, q: 2 }); },
  win() {
    if (!ok()) return;
    [523, 659, 784, 1047].forEach((f, i) => tone({ f, type: 'triangle', t: i * 0.12, dur: 0.42, vol: 0.15 }));
    [1047, 1568].forEach((f, i) => tone({ f, type: 'sine', t: 0.55 + i * 0.02, dur: 0.9, vol: 0.08 }));
  },
  lose() { if (!ok()) return; [392, 466, 523].forEach((f, i) => tone({ f, type: 'sine', t: i * 0.14, dur: 0.5, vol: 0.1 })); },
};

// One haptic per meaning (pattern P58), only on this phone's own actions, only after a real gesture.
const PATTERNS = { tick: 7, snap: [12, 36, 22], alarm: [70, 50, 90], bank: 18, select: 5 };
export function haptic(kind) {
  try {
    if (!navigator.vibrate) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate(PATTERNS[kind] || 0);
  } catch {}
}
