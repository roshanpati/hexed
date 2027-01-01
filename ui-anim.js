// HEXED — every motion and timing value in one place (copied into CSS custom properties at start) + helpers.
// Nothing else in the app writes a raw duration: read M.

export const M = {
  fade: 180,
  tap: 120,
  nudge: 240,
  flip: 260,          // a tile turns over (P22: one clear reveal)
  missHold: 1200,     // a missed pair stays face up on BOTH phones so the watcher can memorise it
  matchHold: 360,     // matched pair snaps before flying to the haul
  hexHold: 1150,      // the hex stays up while the haul is lost
  shieldHold: 900,    // amulet saves: the hex stays up briefly
  peekHold: 2500,     // torch: the actor sees the two tiles this long
  fly: 480, flyStagger: 70,
  chipIn: 260,
  fall: 560,          // lost haul chips drop
  bankFly: 520, bankStagger: 60,
  swap: 640,          // mirror: two face-down tiles slide past each other
  shake: 420,
  countUp: 520,
  turnSlide: 360,
  floatUp: 900,
  sheet: 340,
  bubble: 2400,
  overDelay: 700,
  deal: 420, dealStagger: 14,
  intro: 520,         // landing hero beat
  botThink: 750, botStep: 520,
  tourSettle: 400,
  ease: 'cubic-bezier(.2,.8,.2,1)',
  easeOut: 'cubic-bezier(.16,1,.3,1)',
  easeIn: 'cubic-bezier(.55,0,.8,.3)',
  easePunch: 'cubic-bezier(.3,1.35,.5,1)',   // small overshoot, bounce about 0.3
  spring: { stiffness: 420, dampingRatio: 0.78 },
  rubber: 0.3,
  tilt: 7,            // degrees, P88 tile tilt under the finger
};

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
export const reduced = () => mq.matches;

export function applyMotionVars(root = document.documentElement) {
  for (const [k, v] of Object.entries(M)) {
    if (typeof v === 'number') root.style.setProperty(`--t-${k}`, `${v}ms`);
    else if (typeof v === 'string') root.style.setProperty(`--${k}`, v);
  }
}

export const wait = ms => new Promise(r => setTimeout(r, ms));

/** Web Animations helper that never throws. */
export function anim(el, frames, opts) {
  if (!el || !el.animate) return Promise.resolve();
  const a = el.animate(frames, { fill: 'both', easing: M.ease, ...opts });
  return a.finished.catch(() => {});
}

export function rect(el) { return el.getBoundingClientRect(); }

/** Clone markup into the fx layer at a rect and fly it to another rect. Resolves when done. */
export function fly(html, from, to, { dur = M.fly, delay = 0, easing = M.easeOut, arc = 0, fade = false, rotate = 0, cls = '' } = {}) {
  const layer = document.getElementById('fx');
  const el = document.createElement('div');
  el.className = 'fx-item ' + cls;
  el.innerHTML = html;
  Object.assign(el.style, { left: from.left + 'px', top: from.top + 'px', width: from.width + 'px', height: from.height + 'px' });
  layer.appendChild(el);
  const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
  const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
  const s = Math.min(to.width / from.width, to.height / from.height);
  if (reduced()) {
    return anim(el, [{ opacity: 1 }, { opacity: 0 }], { duration: M.fade, delay }).then(() => el.remove());
  }
  const frames = [
    { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - arc}px) scale(${(1 + s) / 2 + 0.08}) rotate(${rotate / 2}deg)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(${rotate}deg)`, opacity: fade ? 0 : 1 },
  ];
  return anim(el, frames, { duration: dur, delay, easing }).then(() => el.remove());
}

/** Damped spring (pattern P07) for drag release. Animates {y} to target from velocity v (px/ms). */
export function spring(from, to, v, apply) {
  const { stiffness: k, dampingRatio: z } = M.spring;
  const w0 = Math.sqrt(k), c = 2 * z * w0;
  let y = from, vel = v * 1000;
  return new Promise(resolve => {
    if (reduced()) { apply(to); return resolve(); }
    let last = performance.now();
    const step = now => {
      let dt = Math.min(0.032, (now - last) / 1000); last = now;
      const sub = 4; dt /= sub;
      for (let i = 0; i < sub; i++) { const a = -k * (y - to) - c * vel; vel += a * dt; y += vel * dt; }
      apply(y);
      if (Math.abs(y - to) < 0.5 && Math.abs(vel) < 20) { apply(to); resolve(); } else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/** Count a number element from a to b. */
export function countUp(el, a, b, dur = M.countUp) {
  if (!el) return;
  if (reduced() || a === b) { el.textContent = b; return; }
  const t0 = performance.now();
  const tick = now => {
    const p = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(a + (b - a) * e);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  anim(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.22)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: dur, easing: M.ease, fill: 'none' });
}
