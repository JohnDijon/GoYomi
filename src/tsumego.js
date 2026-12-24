// Problem collections (tsumego): a file the player imports once (format
// goyomi-problems/1, made by the problem tools), kept in IndexedDB on this
// device. Each problem is a position, Black to play, with a tree of answers:
// node = [move (SGF point), children, flag ('R' leads to success, 'W' fails),
// text (an explanation: on the first moves; joseki drills have one on every
// move)]. A problem may carry `miss`, what to say about a move the tree doesn't
// know (default: it doesn't solve the problem). The player's move is checked
// against the tree, the opponent's answer is the first child, and progress
// comes back by spaced repetition (trainer.js).
import { BLACK, WHITE, N, pt, ptX, ptY } from './board.js';
import { readStored } from './joseki.js';

let coll = null;

// The collection for 19x19, if one was imported. Resolves to its meta or null.
export async function loadProblems() {
  try {
    const text = await readStored('problems19');
    coll = text ? JSON.parse(text) : null;
  } catch { coll = null; }
  return coll && coll.meta;
}
export const problemsMeta = () => coll && coll.meta;

export const sgfPt = s => pt(s.charCodeAt(0) - 97, s.charCodeAt(1) - 97);
export const ptSgf = p => String.fromCharCode(97 + ptX(p)) + String.fromCharCode(97 + ptY(p));
export const levelKey = l => `${l.coll}|${l.level}`;

// The setup stones of a problem, as Game({ setup }) takes them.
export const setupOf = p => [...p.B.map(s => [sgfPt(s), BLACK]), ...p.W.map(s => [sgfPt(s), WHITE])];

// The node for move (SGF point) among nodes, or null.
export const stepInto = (nodes, move) => nodes.find(n => n[0] === move) || null;

// The opponent's answer under the player's move: one that keeps the line going
// to its end (right answers first under a right move).
export const replyOf = node => node[1].find(k => k[2] === node[2]) || node[1][0] || null;

// The main line of right answers from the start, both colours.
export function answerLine(tree) {
  const out = [];
  let nodes = tree;
  for (;;) {
    const n = nodes.find(k => k[2] === 'R');
    if (!n) return out;
    out.push(n[0]);
    nodes = n[1];
  }
}

// The hint's area: a square of `size` points holding the answer (SGF point),
// not always centred on it, kept on the board. [x0, y0, x1, y1].
export function hintArea(move, size = 5, n = N) {
  const x = move.charCodeAt(0) - 97, y = move.charCodeAt(1) - 97, half = size >> 1;
  const dx = ((x * 7 + y * 3) % 3) - 1, dy = ((x * 5 + y * 11) % 3) - 1;
  const fit = c => Math.max(0, Math.min(n - size, c - half));
  const x0 = fit(x + dx), y0 = fit(y + dy);
  return [x0, y0, x0 + size - 1, y0 + size - 1];
}

// A right answer next to move (one point away, diagonals too), when move itself
// isn't in the tree: joseki drills count such a move as "almost".
export function nearRight(nodes, move) {
  const x = move.charCodeAt(0) - 97, y = move.charCodeAt(1) - 97;
  return nodes.find(n => n[2] === 'R' && n[0] !== move &&
    Math.max(Math.abs(n[0].charCodeAt(0) - 97 - x), Math.abs(n[0].charCodeAt(1) - 97 - y)) <= 1) || null;
}

// Topics a problem can carry (its `tags`, set by the problem tools from what the
// answers do), in the order the menus list them.
export const TAGS = [
  { key: 'live', name: 'Жизнь' },
  { key: 'kill', name: 'Убийство' },
  { key: 'vital', name: 'Ключевой пункт' },
  { key: 'throwin', name: 'Броски' },
  { key: 'placement', name: 'Вставки' },
  { key: 'atari', name: 'Атари' },
  { key: 'capture', name: 'Захват камней' },
  { key: 'connect', name: 'Соединение' },
  { key: 'escape', name: 'Выход из атари' },
  { key: 'edge', name: 'Первая линия' },
  { key: 'ko', name: 'Ко' },
  // Joseki drills (collection joseki19).
  { key: 'jk-hoshi', name: 'Джосеки 4-4' },
  { key: 'jk-komoku', name: 'Джосеки 3-4' },
  { key: 'jk-sansan', name: 'Джосеки 3-3' },
  { key: 'jk-takamoku', name: 'Джосеки 5-4' },
  { key: 'jk-mokuhazushi', name: 'Джосеки 5-3' },
  { key: 'jk-trap', name: 'Есть известная ошибка' },
  { key: 'jk-punish', name: 'Наказать ошибку' },
  { key: 'jk-modern', name: 'Ходы ИИ' },
];
export const tagName = k => (TAGS.find(t => t.key === k) || { name: k }).name;
const hasTag = (p, tag) => tag === 'all' || (p.tags || []).includes(tag);

// The problems of one level (and topic) to solve now: reviews that are due
// (most overdue first), then problems not tried yet, easiest first: the ones
// whose answer the network sees most readily (prior), else the collection's order.
export function tsQueue(problems, key, progress, { now = Date.now(), fresh = 30, tag = 'all' } = {}) {
  const mine = problems.filter(p => levelKey(p) === key && hasTag(p, tag));
  const by = new Map(progress.map(r => [r.id, r]));
  const due = mine.filter(p => by.has(p.id) && by.get(p.id).due <= now).sort((a, b) => by.get(a.id).due - by.get(b.id).due);
  const unseen = mine.filter(p => !by.has(p.id))
    .map((p, i) => [p, i]).sort((a, b) => (b[0].prior ?? -1) - (a[0].prior ?? -1) || a[1] - b[1])
    .map(([p]) => p).slice(0, fresh);
  return [...due, ...unseen];
}

// A progress record after a try: its log keeps the last tries, [time, 1 solved
// at the first try | 0], for the statistics below.
export const LOG = 10;
export const logTry = (rec, ok, now = Date.now()) => ({ ...rec, log: [...(rec.log || []), [now, ok ? 1 : 0]].slice(-LOG) });

// First-try results by topic over the last `days`: [{ key, name, tries, ok }],
// the weakest first; topics tried fewer than `min` times are left out.
export function tagStats(problems, progress, { now = Date.now(), days = 30, min = 3 } = {}) {
  const byId = new Map(problems.map(p => [p.id, p])), since = now - days * 24 * 3600 * 1000, acc = new Map();
  for (const r of progress) {
    const p = byId.get(r.id);
    if (!p) continue;
    for (const [t, ok] of r.log || []) {
      if (t < since) continue;
      for (const k of p.tags || []) {
        const a = acc.get(k) || { tries: 0, ok: 0 };
        a.tries++; a.ok += ok;
        acc.set(k, a);
      }
    }
  }
  return TAGS.filter(t => acc.has(t.key) && acc.get(t.key).tries >= min)
    .map(t => ({ ...t, ...acc.get(t.key) }))
    .sort((a, b) => a.ok / a.tries - b.ok / b.tries || b.tries - a.tries);
}

// Whether to move up or down a level: over the last `last` tries at the level,
// `up` or more solved at the first try suggests the next level of the same
// collection, under `down` the one before. Null until there are `min` tries.
export function levelAdvice(problems, levels, key, progress, { last = 30, min = 20, up = 0.8, down = 0.5 } = {}) {
  const ids = new Set(problems.filter(p => levelKey(p) === key).map(p => p.id));
  const tries = progress.filter(r => ids.has(r.id)).flatMap(r => r.log || []).sort((a, b) => b[0] - a[0]).slice(0, last);
  if (tries.length < min) return null;
  const rate = tries.reduce((s, t) => s + t[1], 0) / tries.length;
  const i = levels.findIndex(l => levelKey(l) === key), coll = i >= 0 ? levels[i].coll : null;
  const step = rate >= up ? 1 : rate < down ? -1 : 0;
  if (!step) return { rate, n: tries.length, to: null };
  let j = i + step;
  while (j >= 0 && j < levels.length && levels[j].coll !== coll) j += step;
  return { rate, n: tries.length, dir: step > 0 ? 'up' : 'down', to: j >= 0 && j < levels.length ? levels[j] : null };
}

export const allProblems = () => (coll ? coll.problems : []);
