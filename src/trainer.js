// The trainer: the player's own mistakes, kept as problems to solve again.
//
// When the coach grades one of the player's moves a Mistake or a Blunder (in a
// game against the AI), the position before it is saved here (IndexedDB, this
// device only). The trainer sets the position up again and the player looks
// for a better move; the coach grades and explains whatever they try, as in a
// game. Problems come back by spaced repetition (a Leitner box): solved at the
// first try, a problem waits longer each time; missed, it comes back tomorrow.
//
// The pure parts (difficulty, schedule, queue) are exported for the tests.

const DB = 'goYomi.trainer', STORE = 'problems', TS = 'tsumego';
export const DAY = 24 * 3600 * 1000;
// Days until a problem comes back, by box: a new problem is due at once.
export const INTERVALS = [0, 1, 3, 7, 16, 35, 90];
export const LEVELS = [
  { key: 'easy', label: 'лёгкая', many: 'лёгких' },
  { key: 'medium', label: 'средняя', many: 'средних' },
  { key: 'hard', label: 'трудная', many: 'трудных' },
];

// How hard a problem is, from how readily the network itself sees the answer
// (prior: its instinct for the coach's move, 0..1) and how big the mistake was
// (loss, in points): a big mistake with an obvious answer is easy to fix.
export function difficultyOf(prior, loss) {
  if (prior == null) return 'medium';
  if (prior >= 0.35 || (prior >= 0.2 && loss >= 10)) return 'easy';
  if (prior < 0.1) return 'hard';
  return 'medium';
}

// The problem after an attempt. correct: solved at the first try, with no help.
export function schedule(p, correct, now = Date.now()) {
  const box = correct ? Math.min((p.box || 0) + 1, INTERVALS.length - 1) : 0;
  return {
    ...p, box,
    due: now + (correct ? INTERVALS[box] : 1) * DAY,
    attempts: (p.attempts || 0) + 1,
    solved: (p.solved || 0) + (correct ? 1 : 0),
    last: now,
  };
}

// The problems to solve now, most overdue first: the ones due (of a level, or
// all levels), or with `all`, every problem (practice ahead of time).
export function pickQueue(list, { level = 'all', now = Date.now(), all = false } = {}) {
  return list.filter(p => (level === 'all' || p.level === level) && (all || p.due <= now))
    .sort((a, b) => a.due - b.due || a.created - b.created);
}

// One id per position: the board size and the moves that led to it.
export const problemId = (size, moves) => `${size}:${moves.join('.')}`;

// --- storage -----------------------------------------------------------------

function openDb() {
  return new Promise((resolve, reject) => {
    // Version 2 adds the progress on problem collections (tsumego), by problem id.
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('size', 'size');
      if (!db.objectStoreNames.contains(TS)) db.createObjectStore(TS, { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function dbDo(mode, fn, store = STORE) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// Saves a new problem; one already saved for the same position keeps its progress.
export async function addProblem(p) {
  const old = await dbDo('readonly', s => s.get(p.id));
  if (old) return false;
  await dbDo('readwrite', s => s.put(p));
  return true;
}

export const problemsFor = size => dbDo('readonly', s => s.index('size').getAll(size)).then(x => x || [], () => []);
export const saveProblem = p => dbDo('readwrite', s => s.put(p));
export const removeProblem = id => dbDo('readwrite', s => s.delete(id));

// Progress on collection problems: { id, box, due, attempts, solved, last }.
export const tsProgress = () => dbDo('readonly', s => s.getAll(), TS).then(x => x || [], () => []);
export const tsSave = p => dbDo('readwrite', s => s.put(p), TS);
