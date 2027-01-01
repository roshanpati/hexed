// HEXED — original tile art (SVG, drawn here; no emoji, no logos).
// Every kind is distinct by SHAPE first and colour second, so it reads for colour-blind players too.

const P = {
  crown:  { c: '#E0A21B', d: '#8C5A00', l: '#FFD66B' },
  goblet: { c: '#2C5FD4', d: '#173A8F', l: '#9DB9FF' },
  coin:   { c: '#11877F', d: '#0A504B', l: '#7FE0D6' },
  torch:  { c: '#EE5A1C', d: '#6B3A1E', l: '#FFC43D' },
  mirror: { c: '#5A5FD0', d: '#33378C', l: '#D9DEFF' },
  hand:   { c: '#C83C7C', d: '#7E1F4B', l: '#F3A3C6' },
  amulet: { c: '#17936A', d: '#0B5A40', l: '#F4F7F6' },
  seal:   { c: '#B51E36', d: '#6E0F1F', l: '#EE7A8C' },
  hex:    { c: '#FF4B2B', d: '#8A1A08', l: '#FFB09F' },
};
export const KIND_COLOR = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, v.c]));

// scalloped wax-seal rim, computed once
const scallop = (() => {
  const n = 12, r = 20, d = 4.5, cx = 32, cy = 33;
  let s = '';
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2, a1 = ((k + 0.5) / n) * Math.PI * 2, a2 = ((k + 1) / n) * Math.PI * 2;
    const p = (a, rr) => `${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)}`;
    s += (k === 0 ? `M${p(a0, r)}` : '') + `Q${p(a1, r + d * 2)} ${p(a2, r)}`;
  }
  return s + 'Z';
})();
const hexagon = (cx, cy, r) => 'M' + Array.from({ length: 6 }, (_, k) => {
  const a = Math.PI / 6 + k * Math.PI / 3;
  return `${(cx + Math.cos(a) * r).toFixed(1)} ${(cy + Math.sin(a) * r).toFixed(1)}`;
}).join('L') + 'Z';

const G = {
  crown: ({ c, d, l }) => `
    <path d="M12 45 L8 19 L22 30 L32 12 L42 30 L56 19 L52 45 Z" fill="${c}"/>
    <path d="M12 45 L8 19 L22 30 L32 12 L32 45 Z" fill="${l}" opacity=".35"/>
    <rect x="11" y="44" width="42" height="8" rx="2.5" fill="${d}"/>
    <circle cx="8" cy="18" r="3.6" fill="${d}"/><circle cx="32" cy="11" r="3.6" fill="${d}"/><circle cx="56" cy="18" r="3.6" fill="${d}"/>
    <circle cx="22" cy="48" r="2" fill="${l}"/><circle cx="32" cy="48" r="2" fill="${l}"/><circle cx="42" cy="48" r="2" fill="${l}"/>`,
  goblet: ({ c, d, l }) => `
    <path d="M15 12 H49 C49 29 43 38 32 38 C21 38 15 29 15 12 Z" fill="${c}"/>
    <path d="M19 16 H27 C27 27 29 33 32 35 C23 34 19 27 19 16 Z" fill="${l}" opacity=".45"/>
    <rect x="28.5" y="37" width="7" height="10" fill="${d}"/>
    <path d="M18 54 C18 48 25 46 32 46 C39 46 46 48 46 54 Z" fill="${c}"/>
    <rect x="14" y="10" width="36" height="4" rx="2" fill="${d}"/>`,
  coin: ({ c, d, l }) => `
    <path fill-rule="evenodd" fill="${d}" d="M25 20 a15 15 0 1 0 0.01 0 Z M21 31 h8 v8 h-8 Z"/>
    <path fill-rule="evenodd" fill="${c}" d="M39 9 a15 15 0 1 0 0.01 0 Z M35 20 h8 v8 h-8 Z"/>
    <path fill="none" stroke="${l}" stroke-width="2.2" stroke-linecap="round" opacity=".75" d="M30 13 a11 11 0 0 1 9 -3"/>
    <path fill="none" stroke="${d}" stroke-width="1.6" opacity=".5" d="M39 12 a12 12 0 1 0 0.01 0"/>`,
  torch: ({ c, d, l }) => `
    <path d="M27 38 H37 L34.5 57 H29.5 Z" fill="${d}"/>
    <rect x="22" y="33" width="20" height="6" rx="2" fill="${d}"/>
    <path d="M32 5 C39 13 45 18 43 26 C42 31 37.5 34 32 34 C26.5 34 22 31 21 26 C20 18 27 15 32 5 Z" fill="${c}"/>
    <path d="M32 15 C35.5 20 38 23 37 27.5 C36.3 30.5 34.4 32 32 32 C29.6 32 27.6 30.5 27 27.5 C26.4 23.5 29.5 20.5 32 15 Z" fill="${l}"/>`,
  mirror: ({ c, d, l }) => `
    <rect x="28.5" y="40" width="7" height="17" rx="3" fill="${d}"/>
    <ellipse cx="32" cy="24" rx="16" ry="19" fill="${c}"/>
    <ellipse cx="32" cy="24" rx="11.5" ry="14.5" fill="${l}"/>
    <path d="M24 30 L36 14 M27 34 L39 18" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".9"/>`,
  hand: ({ c, d }) => `
    <rect x="17.5" y="17" width="6.5" height="22" rx="3.25" fill="${c}"/>
    <rect x="25" y="10" width="6.5" height="26" rx="3.25" fill="${c}"/>
    <rect x="32.5" y="9" width="6.5" height="27" rx="3.25" fill="${c}"/>
    <rect x="40" y="14" width="6.5" height="24" rx="3.25" fill="${c}"/>
    <rect x="9" y="30" width="6.5" height="18" rx="3.25" transform="rotate(-38 12 39)" fill="${c}"/>
    <path d="M17.5 32 H46.5 V42 C46.5 51 40 56 32 56 C24 56 17.5 51 17.5 42 Z" fill="${c}"/>
    <circle cx="32" cy="43" r="4.5" fill="${d}"/>`,
  amulet: ({ c, d, l }) => `
    <circle cx="32" cy="9.5" r="4.2" fill="none" stroke="${d}" stroke-width="3"/>
    <path d="M32 15 C44 25 47 33 47 40 C47 48.5 40.5 55 32 55 C23.5 55 17 48.5 17 40 C17 33 20 25 32 15 Z" fill="${c}"/>
    <path d="M21 40 C25 33.5 39 33.5 43 40 C39 46.5 25 46.5 21 40 Z" fill="${l}"/>
    <circle cx="32" cy="40" r="4.6" fill="${d}"/><circle cx="33.5" cy="38.6" r="1.4" fill="${l}"/>`,
  seal: ({ c, d, l }) => `
    <path d="${scallop}" fill="${c}"/>
    <circle cx="32" cy="33" r="14" fill="${d}"/>
    <path d="${hexagon(32, 33, 8.5)}" fill="none" stroke="${l}" stroke-width="2.6" stroke-linejoin="round"/>
    <circle cx="32" cy="33" r="2.6" fill="${l}"/>`,
  hex: ({ c, d, l }) => `
    <path d="${hexagon(32, 33, 23)}" fill="none" stroke="${c}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M17 33 C22 24 42 24 47 33 C42 42 22 42 17 33 Z" fill="${c}"/>
    <path d="M32 25.5 C29.5 29 29.5 37 32 40.5 C34.5 37 34.5 29 32 25.5 Z" fill="#120406"/>
    <path d="M32 10 L29 17 L33 20 L30 24" fill="none" stroke="${l}" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>
    <path d="M47 50 L42 47 L43 43" fill="none" stroke="${l}" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>`,
};

const PTS = { crown: 5, goblet: 3, coin: 2, torch: 1, mirror: 1, hand: 1, amulet: 1, seal: 1 };

/** Full tile face art. The small number is the kind's base points (hidden on chips by CSS). */
export function tileArt(kind) {
  const p = P[kind];
  if (!p) return '';
  const pts = PTS[kind] ? `<text class="art-pts" x="6" y="14" fill="${p.d}">${PTS[kind]}</text>` : '';
  return `<svg class="art" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g transform="translate(7 7.5) scale(.84)">${G[kind](p)}</g>${pts}</svg>`;
}

/** A banked / hauled pair as a small porcelain chip with its points. */
export function chipHTML(pair, { pts = true, cls = '' } = {}) {
  const k = pair.kind;
  return `<span class="chip ${k === 'hex' ? 'dark' : ''} ${pair.stolen ? 'stolen' : ''} ${cls}" data-kind="${k}">${tileArt(k)}${pts ? `<b>${pair.pts}</b>` : ''}</span>`;
}

/** Icon-sized glyph (help list, power bar, amulet marker). */
export function glyph(kind, cls = '') {
  return `<span class="glyph ${cls}" data-kind="${kind}">${tileArt(kind)}</span>`;
}
