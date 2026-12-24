// Joseki and opening books (format goyomi-joseki/1, see the joseki tools):
// a file the player imports once (.json or .json.gz), kept in IndexedDB per
// board size, and looked up for each move of the game.
//
// 13x13 and 19x19 books describe one corner, the upper right, keyed by the
// stones in the corner region (the smaller of the position and its mirror
// image across the corner's diagonal; Black plays first in the corner).
// The 9x9 book covers the whole board, keyed by all stones (the smallest of the
// 8 symmetries) and the side to move.
import { N, BLACK, WHITE, PASS, POINTS, pt, ptX, ptY } from './board.js';

const COLS = 'ABCDEFGHJKLMNOPQRST';
const DB = 'goYomi.joseki', STORE = 'books';
let book = null;

// --- storage -----------------------------------------------------------------

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function dbDo(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
const keyFor = size => `size${size}`;

// The book for this board size, if one was imported. Resolves to its meta or null.
export async function loadBook() {
  try {
    const text = await dbDo('readonly', s => s.get(keyFor(N)));
    book = text ? JSON.parse(text) : null;
  } catch { book = null; }
  return book && book.meta;
}

// Import a book file; it is kept for its own board size (meta.size), and used
// at once when that is this page's size. Resolves to the book's meta.
export async function importBook(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const text = head[0] === 0x1f && head[1] === 0x8b
    ? await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : await file.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Файл не читается как JSON.'); }
  // A problem collection (tsumego.js) goes into the same store, under its own key.
  if (data && data.meta && data.meta.format === 'goyomi-problems/1' && Array.isArray(data.problems)) {
    await dbDo('readwrite', s => s.put(text, `problems${data.meta.size}`));
    return { ...data.meta, kind: 'problems' };
  }
  if (!data || !data.meta || data.meta.format !== 'goyomi-joseki/1' || !data.pos) throw new Error('Это не база джосеки и не сборник задач GoYomi.');
  if (![9, 13, 19].includes(data.meta.size)) throw new Error(`Неизвестный размер доски: ${data.meta.size}.`);
  await dbDo('readwrite', s => s.put(text, keyFor(data.meta.size)));
  if (data.meta.size === N) book = data;
  return data.meta;
}

export async function removeBook() {
  await dbDo('readwrite', s => s.delete(keyFor(N)));
  book = null;
}

export const bookMeta = () => book && book.meta;

// A stored file's text by key (problem collections: 'problems19'), or undefined.
export const readStored = key => dbDo('readonly', s => s.get(key));

// The board sizes that have a book saved on this device, smallest first.
export async function savedSizes() {
  try {
    const keys = await dbDo('readonly', s => s.getAllKeys());
    return keys.map(k => +String(k).replace('size', '')).filter(n => n > 0).sort((x, y) => x - y);
  } catch { return []; }
}

// --- geometry (x, y from the top left, as board.js) -------------------------------

const name = (x, y) => COLS[x] + (N - y);
const parse = s => [COLS.indexOf(s[0]), N - parseInt(s.slice(1), 10)];
const letter = c => c === BLACK ? 'B' : 'W';
const M = N - 1;
// Corner frames: each maps the board so that one corner is the upper right
// (each is its own inverse).
const CORNERS = [
  (x, y) => [x, y], (x, y) => [M - x, y], (x, y) => [x, M - y], (x, y) => [M - x, M - y],
];
const diag = (x, y) => [M - y, M - x]; // mirror across the upper right corner's diagonal
// The 8 symmetries of the board, and for each its inverse.
const SYMS = [
  (x, y) => [x, y], (x, y) => [M - x, y], (x, y) => [x, M - y], (x, y) => [M - x, M - y],
  (x, y) => [y, x], (x, y) => [M - y, x], (x, y) => [y, M - x], (x, y) => [M - y, M - x],
];
const INV = SYMS.map(f => SYMS.findIndex(g => {
  const [a, b] = g(...f(1, 2)), [c, d] = g(...f(3, 0));
  return a === 1 && b === 2 && c === 3 && d === 0;
}));
const stonesKey = list => list.map(([c, x, y]) => c + name(x, y)).sort().join(',');

// --- corner books (13x13, 19x19) ----------------------------------------------------

function cornerKey(stones) {
  const plain = stonesKey(stones), flip = stonesKey(stones.map(([c, x, y]) => [c, ...diag(x, y)]));
  return { key: flip < plain ? flip : plain, flip: flip < plain, sym: plain === flip };
}

// One corner's view of a move: the position before it in the book's frame.
function cornerLookup(line, node, frame, region) {
  const inside = p => { const [x, y] = frame(ptX(p), ptY(p)); return x >= region.x && y <= region.y; };
  if (!inside(node.move)) return null;
  // Colours as in the book (Black first in the corner): swapped when White
  // took the corner first.
  const first = line.find(n => n.parent && n.move !== PASS && inside(n.move));
  const swap = (first || node).color === WHITE;
  const col = c => letter(swap ? 3 - c : c);
  const before = node.parent.board, stones = [];
  for (const p of POINTS) {
    const c = before.color[p];
    if ((c === BLACK || c === WHITE) && inside(p)) stones.push([col(c), ...frame(ptX(p), ptY(p))]);
  }
  const o = cornerKey(stones);
  const rec = book.pos[o.key];
  if (!rec) return null;
  const [mx, my] = frame(ptX(node.move), ptY(node.move));
  let m = name(mx, my);
  if (o.sym) { const m2 = name(...diag(mx, my)); if (m2 < m) m = m2; }
  else if (o.flip) m = name(...diag(mx, my));
  const entry = rec.next.find(e => e.c === col(node.color) && e.m === m) || null;
  // Book points back on the board.
  const toBoard = s => {
    if (!s || s === 'pass' || s === 'tenuki') return null;
    let [x, y] = parse(s);
    if (o.flip) [x, y] = diag(x, y);
    [x, y] = frame(x, y);
    return pt(x, y);
  };
  // The position after the move (its name, comment, labels, end of joseki).
  const afterStones = [];
  const after = node.board;
  for (const p of POINTS) {
    const c = after.color[p];
    if ((c === BLACK || c === WHITE) && inside(p)) afterStones.push([col(c), ...frame(ptX(p), ptY(p))]);
  }
  const oa = cornerKey(afterStones), next = book.pos[oa.key] || null;
  const toBoardAfter = s => {
    if (!s || s === 'pass' || s === 'tenuki') return null;
    let [x, y] = parse(s);
    if (oa.flip) [x, y] = diag(x, y);
    [x, y] = frame(x, y);
    return pt(x, y);
  };
  const inBook = s => { if (!s || s === 'pass' || s === 'tenuki') return false; const [x, y] = parse(s); return x >= region.x && y <= region.y; };
  return { kind: 'corner', rec, entry, next, toBoard, toBoardAfter, inBook, swap, mover: col(node.color) };
}

// --- whole-board book (9x9) ------------------------------------------------------------

function boardKey(board, toPlay) {
  const stones = [];
  for (const p of POINTS) {
    const c = board.color[p];
    if (c === BLACK || c === WHITE) stones.push([letter(c), ptX(p), ptY(p)]);
  }
  let best = null, k = 0;
  SYMS.forEach((f, i) => {
    const s = stonesKey(stones.map(([c, x, y]) => [c, ...f(x, y)]));
    if (best === null || s < best) { best = s; k = i; }
  });
  return { key: `${best}>${letter(toPlay)}`, sym: k };
}

function boardLookup(node) {
  const b = boardKey(node.parent.board, node.color);
  const rec = book.pos[b.key];
  if (!rec) return null;
  const m = name(...SYMS[b.sym](ptX(node.move), ptY(node.move)));
  const entry = rec.next.find(e => e.m === m || (e.eq && e.eq.includes(m))) || null;
  const toBoard = s => (s && s !== 'pass') ? pt(...SYMS[INV[b.sym]](...parse(s))) : null;
  return { kind: 'board', rec, entry, toBoard };
}

// --- what the book says about a move --------------------------------------------------

// line: the game's nodes from the root to node. Null when there is no book or
// the book doesn't know the position before the move.
export function bookFor(line, node) {
  if (!book || !node.parent || node.move === PASS) return null;
  if (book.meta.region === 'board') return boardLookup(node);
  let found = null;
  for (const frame of CORNERS) {
    const r = cornerLookup(line, node, frame, book.meta.region);
    if (r && (r.entry || !found)) found = r;
    if (r && r.entry) break;
  }
  return found;
}

const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const pts = n => {
  const r = Math.max(0.1, Math.round(n * 10) / 10);
  const word = !Number.isInteger(r) ? 'очка' : r % 10 === 1 && r % 100 !== 11 ? 'очко'
    : r % 10 >= 2 && r % 10 <= 4 && (r % 100 < 12 || r % 100 > 14) ? 'очка' : 'очков';
  return `${String(r).replace('.', ',')} ${word}`;
};
const pct = w => `${Math.round(w * 100)}%`;
const names = (ps, ptName) => ps.filter(p => p != null).map(ptName).join(', ');

// The variation's name and the dictionary's comment for a position (Russian when translated).
function commentOf(rec) {
  if (!rec || !rec.cids || !book.comments) return null;
  const c = book.comments[rec.cids[0]];
  return c ? (c.ru || c.en) : null;
}
// The book has Black first in the corner; when White took it first here, the
// comment's colours are swapped to match this game.
const COLOR_WORDS = [['белые', 'чёрные'], ['белых', 'чёрных'], ['белым', 'чёрным'], ['белыми', 'чёрными'],
  ['белая', 'чёрная'], ['белой', 'чёрной'], ['белую', 'чёрную'], ['белого', 'чёрного'], ['белому', 'чёрному'],
  ['белый', 'чёрный'], ['белом', 'чёрном'], ['белое', 'чёрное']];
function swapColours(text) {
  const map = new Map();
  for (const [w, b] of COLOR_WORDS) { map.set(w, b); map.set(b, w); map.set(b.replace('ё', 'е'), w); }
  return text.replace(/[А-Яа-яЁё]+/g, word => {
    const low = word.toLowerCase(), to = map.get(low);
    if (!to) return word;
    return word[0] === word[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to;
  });
}
function splitTitle(text) {
  const lines = text.split('\n');
  if (lines.length > 1 && /^-{3,}\s*$/.test(lines[1])) return { title: lines[0].split(' = ')[0].trim(), body: lines.slice(2).join('\n').trim() };
  return { title: null, body: text.trim() };
}

// The book's lines for a move: { title, lines: [html], comment: html|null }.
// opts.hide: don't name better moves (the move is a puzzle).
export function bookLines(info, ptName, { hide = false } = {}) {
  if (!info) return null;
  const { rec, entry } = info, lines = [];
  let bad = false; // the book calls the move a mistake (the app may need to say whom to trust)
  const goodNext = (r, toB) => r ? names(r.next.filter(e => e.ai === 'main' || (e.kjd && e.kjd.includes('ok') && !(e.loss > 1.5))).slice(0, 3).map(e => toB(e.m)), ptName) : '';
  if (info.kind === 'board') {
    const title = 'Дебют (книга KataGo)';
    const side = entry && entry.c === 'W' ? 'белых' : 'чёрных';
    if (!entry) {
      lines.push('Этого хода нет в книге дебютов: партия вышла из изученных вариантов.');
      if (!hide) { const g = goodNext(rec, info.toBoard); if (g) lines.push(`Книга здесь предлагает: ${g}.`); }
    } else if (entry.ai === 'main') lines.push(`Главный ход по книге дебютов. Шансы ${side} на победу после него около ${pct(entry.win)}.`);
    else if (entry.ai === 'ok') lines.push(`Допустимый ход по книге: уступает лучшему примерно на ${pts(entry.loss)}, шансы ${side} около ${pct(entry.win)}.`);
    else {
      bad = true;
      lines.push(`По книге дебютов это ${entry.ai === 'mistake' ? 'ошибка' : 'неточность'}: теряет около ${pts(entry.loss)}, шансы ${side} падают до ${pct(entry.win)}.`);
      if (!hide) { const g = goodNext(rec, info.toBoard); if (g) lines.push(`Лучше по книге: ${g}.`); }
    }
    return { title, lines, comment: null, bad };
  }
  // Corner book.
  const tags = (entry && entry.kjd) || [], loss = entry ? entry.loss : null, known = loss != null;
  const after = info.next, raw = commentOf(after);
  // Drop data-like lines ("g7, f6, e5, d4…") that the dictionary keeps for its own use.
  const text = raw && (info.swap ? swapColours(raw) : raw).split('\n').filter(l => !/^\s*([a-z]\s?\d+,\s*)+[a-z]\s?\d+\s*$/i.test(l)).join('\n');
  const split = text ? splitTitle(text) : null;
  const title = split && split.title ? `Джосеки: ${split.title}` : 'Джосеки';
  if (!entry) {
    lines.push('Этого хода нет в базе джосеки: дальше — игра вне известных вариантов.');
    if (!hide) { const g = goodNext(rec, info.toBoard); if (g) lines.push(`Обычно здесь играют: ${g}.`); }
  } else if (tags.includes('trick')) {
    bad = known && loss > 1;
    lines.push(`По словарю это ловушка (хамэтэ)${known && loss > 1 ? `: при точном ответе она теряет около ${pts(loss)}` : ''}.`);
    if (after && after.next.length) {
      const reply = after.next.find(e => e.ai === 'main' || (e.kjd && e.kjd.includes('ok')));
      if (reply) lines.push(`Правильный ответ: ${ptName(info.toBoardAfter(reply.m))}.`);
    }
  } else if (tags.includes('bad') || tags.includes('dubious') || entry.ai === 'mistake' || (known && loss > 1.5 && !tags.includes('ok'))) {
    const what = tags.includes('dubious') && !(loss > 1.5) ? 'Сомнительный ход по словарю джосеки' : 'Известная ошибка в джосеки';
    bad = known ? loss > 1 : !tags.includes('dubious');
    lines.push(`${what}${known ? `: теряет около ${pts(loss)}` : ''}.`);
    if (entry.refute && entry.refute.length && !hide) lines.push(`Наказание: ${names(entry.refute.map(info.toBoard), ptName)}.`);
    if (!hide) { const g = goodNext(rec, info.toBoard); if (g) lines.push(`По джосеки здесь играют: ${g}.`); }
  } else if (tags.includes('ok') && known && loss > 1.5) {
    lines.push(`Классический ход из словаря, но ИИ считает его устаревшим: он теряет около ${pts(loss)}.`);
  } else if (entry.ai === 'main' && !entry.kjd && rec.cids) {
    lines.push('Современный ход ИИ: в классическом словаре его нет, но он не хуже главных вариантов.');
  } else if (entry.ai === 'main' || (tags.includes('ok') && known && loss <= 0.3)) {
    lines.push(`Ход по джосеки${entry.kjd ? ', есть в словаре' : ''}.`);
  } else if (entry.ai === 'ok' || (known && loss <= 1)) {
    lines.push(`Допустимый вариант джосеки: уступает главному примерно на ${pts(loss)}.`);
  } else if (known) {
    lines.push(`Ход из базы, но не лучший: теряет около ${pts(loss)}.`);
  } else {
    lines.push(`Ход есть в словаре джосеки${tags.includes('ok') ? ' и считается правильным' : ''}.`);
  }
  if (after && after.end) lines.push('По словарю джосеки здесь закончено: можно играть в другом месте.');
  else if (after && after.tenuki > 0.5) lines.push(`Ход в другом месте сейчас ценнее продолжения в углу (примерно на ${pts(after.tenuki)}).`);
  let comment = null;
  if (split && split.body) {
    let html = esc(split.body).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, ' ');
    // Labels outside the corner (a move elsewhere) have no place on this board.
    const labels = after.lb ? Object.entries(after.lb).sort()
      .map(([k, s]) => `'${esc(k)}' — ${info.inBook(s) ? ptName(info.toBoardAfter(s)) : 'в другом месте'}`) : [];
    if (labels.length) html += `<br><span class="muted">Метки: ${labels.join(', ')}.</span>`;
    if (info.swap) html += `<br><span class="muted">Угол первыми заняли белые, поэтому цвета в комментарии поменяны местами.</span>`;
    comment = html;
  }
  return { title, lines, comment, bad };
}
