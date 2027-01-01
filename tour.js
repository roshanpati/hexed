// HEXED — guided practice round (founder asked for a tour in the sister game and loved it).
// A short game on the real table against a scripted bot, on a small fixed 4x4 board (engine opts.board),
// so every lesson follows the real rules: flip and match, keep going vs bank, watch and remember,
// a hex hit, and one power (the Torch). Nothing here touches the network.

// index:  0 crown  1 goblet  2 coin   3 torch
//         4 hex    5 crown   6 coin   7 goblet
//         8 torch  9 goblet 10 coin  11 hex
//        12 seal  13 goblet 14 seal  15 coin
export const TOUR_BOARD = ['crown', 'goblet', 'coin', 'torch', 'hex', 'crown', 'coin', 'goblet',
  'torch', 'goblet', 'coin', 'hex', 'seal', 'goblet', 'seal', 'coin'];
export const TOUR_STEPS = 6;
export const TOUR_BOT = [['f1', 'f3'], ['f10', 'f12']];   // bot turn 1: goblet + torch (a miss to remember); turn 2: a miss

/** Spotlight (dim with holes) + caption bubble + step dots. */
export function createOverlay(root, { reduced, onTap, ease }) {
  const svg = root.querySelector('.tour-dim'), path = svg.querySelector('path');
  const cap = root.querySelector('.tour-cap'), text = root.querySelector('.tour-text'), dots = root.querySelector('.tour-dots');
  let cur = [], targets = [], raf = 0, mode = 'none';
  const PAD = 6;
  const box = el => { const r = el.getBoundingClientRect(); return { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 }; };
  const rr = ({ x, y, w, h }) => {
    const k = Math.max(0, Math.min(14, w / 2, h / 2));
    return `M${x + k} ${y}h${w - 2 * k}a${k} ${k} 0 0 1 ${k} ${k}v${h - 2 * k}a${k} ${k} 0 0 1 ${-k} ${k}h${-(w - 2 * k)}a${k} ${k} 0 0 1 ${-k} ${-k}v${-(h - 2 * k)}a${k} ${k} 0 0 1 ${k} ${-k}z`;
  };
  const draw = rs => {
    const W = innerWidth, H = innerHeight;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    path.setAttribute('d', `M0 0H${W}V${H}H0Z` + rs.map(rr).join(''));
    cur = rs;
  };
  const tween = (to, dur) => {
    cancelAnimationFrame(raf);
    if (reduced() || !cur.length || !to.length || svg.style.opacity === '0') {
      svg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur });
      svg.style.opacity = '1';
      return draw(to);
    }
    const from = cur.slice(), n = Math.max(from.length, to.length);
    const at = (a, i) => a[Math.min(i, a.length - 1)];
    const t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      draw(Array.from({ length: n }, (_, i) => { const a = at(from, i), b = at(to, i); return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, w: a.w + (b.w - a.w) * e, h: a.h + (b.h - a.h) * e }; }));
      if (k < 1) raf = requestAnimationFrame(step); else draw(to);
    };
    raf = requestAnimationFrame(step);
  };
  const place = () => {
    if (cap.hidden) return;
    const holes = targets.map(box);
    const W = innerWidth, H = innerHeight, cw = cap.offsetWidth, ch = cap.offsetHeight, m = 12;
    const a = holes.length ? holes.reduce((u, b) => ({ x: Math.min(u.x, b.x), y: Math.min(u.y, b.y), w: Math.max(u.x + u.w, b.x + b.w) - Math.min(u.x, b.x), h: Math.max(u.y + u.h, b.y + b.h) - Math.min(u.y, b.y) }))
      : { x: W / 2, y: H / 2, w: 0, h: 0 };
    const below = a.y + a.h + 10, above = a.y - 10 - ch;
    let y = below + ch <= H - m ? below : above >= 48 ? above : Math.max(48, Math.min(H - ch - m, a.y + a.h / 2 - ch / 2));
    const x = Math.max(m, Math.min(W - cw - m, a.x + a.w / 2 - cw / 2));
    cap.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    cap.dataset.side = y < a.y ? 'above' : 'below';
  };
  const relayout = () => { if (targets.length) { draw(targets.map(box)); place(); } };
  addEventListener('resize', relayout);
  cap.addEventListener('click', () => { if (mode === 'tap') onTap(); });
  cap.addEventListener('keydown', e => { if (mode === 'tap' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onTap(); } });
  root.addEventListener('click', e => { if (mode === 'tap' && !e.target.closest('.tour-top, .tour-end, .tour-cap')) onTap(); });
  return {
    dots(step) { dots.innerHTML = Array.from({ length: TOUR_STEPS }, (_, i) => `<i class="${i + 1 < step ? 'done' : i + 1 === step ? 'on' : ''}"></i>`).join(''); root.dataset.step = step; },
    show(els, msg, m, dur) {
      targets = els.filter(Boolean); mode = m;
      root.dataset.mode = m;
      tween(targets.map(box), dur);
      const fresh = text.textContent !== msg || cap.hidden;
      text.textContent = msg;
      cap.hidden = !msg;
      cap.classList.toggle('tap', m === 'tap');
      cap.tabIndex = m === 'tap' ? 0 : -1;
      place();
      if (fresh) cap.animate(reduced() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: dur, easing: ease });
      if (m === 'tap') cap.focus({ preventScroll: true });
    },
    relayout,
    clear(dur) {
      targets = []; mode = 'none'; root.dataset.mode = 'none';
      cap.hidden = true;
      if (svg.style.opacity !== '0') { svg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur }); svg.style.opacity = '0'; }
      cur = [];
    },
    destroy() { cancelAnimationFrame(raf); removeEventListener('resize', relayout); },
  };
}
