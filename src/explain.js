// What is true about a move, as plain data; wording.js turns it into words.
// Board facts need only the stones. Look-ahead facts need the coach's read of
// the position after the move; threat and purpose facts need the threat and
// baseline reads (docs/superpowers/specs/2026-09-26-coach-explanations-design.md).
// Facts whose reads aren't ready yet are simply left out.
import { BLACK, EMPTY, PASS, POINTS, D4, DIAG, N, pt, ptX, ptY } from './board.js';
import { ladderCapture, ladderThreat } from './ladder.js';

const sign = c => c === BLACK ? 1 : -1;
// Ownership of point p in a read, from colour c's side (+1: c owns it).
export const ownOf = (an, p, c) => an.ownership[ptY(p) * N + ptX(p)] * sign(c);
export const dist = (a, b) => Math.abs(ptX(a) - ptX(b)) + Math.abs(ptY(a) - ptY(b));
// The board in nine regions (thirds each way; 3×3 points on 9x9), row by row
// from the top left (4 is the centre). REGION_POINTS: how many points each has.
export const regionOf = p => ((ptY(p) * 3 / N) | 0) * 3 + ((ptX(p) * 3 / N) | 0);
const REGION_POINTS = new Array(9).fill(0);
for (const p of POINTS) REGION_POINTS[regionOf(p)]++;

// How two chains of colour c that both touch the empty point p were already
// linked around it, so whichever gap the opponent takes the other connects:
// 'diagonal' (the chains touch diagonally, the other point between them
// empty), 'bamboo' (two parallel pairs with two gaps, p one of them) or null.
export function linkThrough(board, p, c) {
  for (const d of D4) for (const e of D4) {
    if (e === d || e === -d) continue;
    const a = p + d, b = p + e;
    if (board.color[a] === c && board.color[b] === c && board.head[a] !== board.head[b] && board.color[p + d + e] === EMPTY) return 'diagonal';
    const pairs = [p - d, p + d, p - d + e, p + d + e];
    if (pairs.every(q => board.color[q] === c) && board.color[b] === EMPTY && board.head[p - d] !== board.head[p + d]) return 'bamboo';
  }
  return null;
}

// Facts readable from the stones alone.
export function boardFacts(before, after, move) {
  if (move === PASS) return [{ type: 'pass' }];
  const out = [];
  const c = before.toPlay, o = 3 - c;
  const x = ptX(move), y = ptY(move);
  const height = Math.min(x, y, N - 1 - x, N - 1 - y);

  const captured = POINTS.filter(p => before.color[p] === o && after.color[p] === EMPTY);
  if (captured.length) out.push({ type: 'capture', stones: captured, ko: captured.length === 1 && !!after.ko });

  // Friendly chains that were in atari next to the move.
  const rescued = new Set();
  for (const d of D4) {
    const q = move + d;
    if (before.color[q] === c && before.inAtari(before.head[q])) rescued.add(before.head[q]);
  }
  const libs = after.libCount(move), size = after.size[after.head[move]];
  if (rescued.size) {
    const stones = [...rescued].flatMap(h => before.chainStones(h));
    out.push({ type: 'rescue', stones, libs, ladder: libs === 2 && !!ladderThreat(after, move) });
  }

  // Enemy chains now in atari (that weren't before).
  const seen = new Set(), ataris = [];
  for (const d of D4) {
    const q = move + d;
    if (after.color[q] !== o || seen.has(after.head[q])) continue;
    seen.add(after.head[q]);
    if (after.inAtari(after.head[q]) && !before.inAtari(before.head[q])) ataris.push(q);
  }
  if (ataris.length > 1) out.push({ type: 'atari', double: true, stones: ataris.flatMap(q => after.chainStones(q)), trapped: null });
  else if (ataris.length) {
    const seq = ladderCapture(after, ataris[0]);
    out.push({ type: 'atari', double: false, stones: after.chainStones(ataris[0]), trapped: !seq ? null : seq.length >= 3 ? 'ladder' : 'net' });
  }

  const friends = new Set(), enemies = new Map();
  for (const d of D4) {
    const q = move + d;
    if (before.color[q] === c) friends.add(before.head[q]);
    if (before.color[q] === o && !enemies.has(before.head[q])) enemies.set(before.head[q], q);
  }
  const via = friends.size === 2 ? linkThrough(before, move, c) : null;
  if (via) out.push({ type: 'alreadyConnected', via });
  else if (friends.size >= 2) out.push({ type: 'connect', groups: friends.size });
  // Only a candidate: whether it really cuts depends on how play goes on (lookAheadFacts).
  // Pushing into the opponent's own link is no cut: they connect at the other gap.
  if (enemies.size >= 2 && !captured.length && libs >= 2 && !(enemies.size === 2 && linkThrough(before, move, o))) {
    out.push({ type: 'separates', at: [...enemies.values()] });
  }

  if (libs === 1 && !captured.length) out.push({ type: 'selfAtari', stones: size });
  else if (libs === 2 && size >= 3 && !rescued.size) out.push({ type: 'fewLibs', stones: size });
  if (before.isEyeish(move, c)) out.push({ type: 'ownEye' });
  // Empty triangle: three stones in an L with the fourth point of their square
  // empty (and empty before the move: a capture that clears it doesn't count).
  const triangle = D4.some(d1 => D4.some(d2 => {
    if (d1 >= d2 || d1 === -d2) return false;
    const s = [move + d1, move + d2, move + d1 + d2];
    const gap = s.filter(q => after.color[q] !== c);
    return gap.length === 1 && after.color[gap[0]] === EMPTY && before.color[gap[0]] === EMPTY;
  }));
  if (triangle) out.push({ type: 'emptyTriangle' });

  if (!out.some(f => f.type !== 'separates' && f.type !== 'emptyTriangle')) {
    let shape;
    if (enemies.size && !friends.size) shape = 'contact';
    else if (friends.size && enemies.size) shape = 'block';
    else if (friends.size) shape = 'extend';
    else if (DIAG.some(d => before.color[move + d] === c)) shape = 'diagonal';
    else if (before.moveCount < 6) shape = height >= 2 ? 'opening' : 'lowOpening';
    else shape = 'open';
    out.push({ type: 'shape', shape });
  }
  if (height === 0 && before.moveCount < 20 && !captured.length && !rescued.size && !ataris.length) out.push({ type: 'firstLine' });
  return out;
}

// The expected continuation after a read's position: its best move and that move's line.
export function expectedLine(an) {
  const m = an && an.moves && an.moves[0];
  return m ? [m.move, ...(m.pv || [])] : [];
}

// Plays a line on a copy of the board, stopping at the first illegal move.
function playOut(board, line, max = 8) {
  const b = board.clone();
  for (const m of line.slice(0, max)) {
    if (m !== PASS && !b.isLegal(m)) break;
    b.play(m);
  }
  return b;
}

const avg = xs => xs.reduce((s, v) => s + v, 0) / xs.length;

// Whether any two of the chains at points ps share a liberty (one move joins them).
function shareLiberty(b, ps) {
  const seen = new Set();
  for (const p of ps) {
    const libs = b.chainLibs(p);
    if (libs.some(q => seen.has(q))) return true;
    for (const q of libs) seen.add(q);
  }
  return false;
}

// Facts that depend on how play is expected to go on. reads.after confirms or
// rejects cuts and spots stones that will die; reads.before and reads.baseline
// spot attacks on stones that were already dead, and reads.before (with
// reads.after) stones the move loses.
export function lookAheadFacts(before, after, move, facts, reads) {
  const out = [], an = reads.after, pre = reads.before, base = reads.baseline;
  if (move === PASS) return out;
  const c = before.toPlay, o = 3 - c;
  if (an) {
    const alive = ownOf(an, move, c);
    const sep = facts.find(f => f.type === 'separates');
    if (sep && alive > 0.3) {
      const b = playOut(after, expectedLine(an));
      const apart = sep.at.every(p => b.color[p] === o) && new Set(sep.at.map(p => b.head[p])).size === sep.at.length &&
        !shareLiberty(b, sep.at);
      if (apart) out.push({ type: 'cut', groups: sep.at.length });
    }
    if (alive < -0.5) out.push({ type: 'stoneLost', stones: after.size[after.head[move]] });
    const res = facts.find(f => f.type === 'rescue');
    if (res && avg(res.stones.map(p => ownOf(an, p, c))) < -0.5) out.push({ type: 'hopelessRescue', stones: res.stones });
  }
  // Dead with either side to move: in the read before the move (the mover to
  // play) stones can look dead only because it's the mover's turn, like a
  // chain in atari or a capturing race the mover wins by moving first.
  if (pre && base) {
    const targets = [], seen = new Set();
    for (const d of D4) {
      const q = move + d;
      if (before.color[q] !== o || seen.has(before.head[q])) continue;
      seen.add(before.head[q]);
      const stones = before.chainStones(q);
      const attacked = after.color[q] !== o || after.libCount(q) <= 2;
      if (attacked && avg(stones.map(p => Math.min(ownOf(pre, p, c), ownOf(base, p, c)))) > 0.6) targets.push(...stones);
    }
    if (targets.length) out.push({ type: 'deadTarget', stones: targets });
  }
  if (an && pre) {
    const lost = POINTS.filter(p => before.color[p] === c && after.color[p] === c && ownOf(pre, p, c) > 0.3 && ownOf(an, p, c) < -0.5);
    if (lost.length) out.push({ type: 'losesStones', stones: lost });
  }
  return out;
}

// What the move threatens: the most-read follow-up near it that captures,
// ataris or cuts, if the opponent ignored the move (reads.threat), and
// whether the opponent is expected to answer it (sente). No point value: on
// an open board any second move is worth ~10 points, so a number misleads.
export function threatFacts(before, after, move, mover, reads) {
  const an = reads.after, th = reads.threat;
  if (!an || !th || move === PASS) return [];
  const list = th.allMoves || th.moves || [];
  const top = list.length ? list[0].visits : 0;
  const tb = after.clone();
  tb.play(PASS);
  // What a move at p does on board b, with the mover to play: a capture, an atari, a cut candidate or nothing.
  const does = (b, p) => {
    if (!b.isLegal(p)) return null;
    const b2 = b.clone();
    b2.play(p);
    return boardFacts(b, b2, p).find(f => f.type === 'capture' || f.type === 'atari' || f.type === 'separates') || null;
  };
  const same = (a, b) => !!a && !!b && a.type === b.type && (a.stones || a.at).some(p => (b.stones || b.at).includes(p));
  for (const m of list) {
    if (m.move === PASS || dist(m.move, move) > 3 || m.visits < top * 0.05) continue;
    const what = does(tb, m.move);
    // Not a threat the move made if the mover could already do the same before it.
    if (!what || same(what, does(before, m.move))) continue;
    const reply = an.moves && an.moves[0] ? an.moves[0].move : PASS;
    // Sente when the expected reply takes the threat away.
    let answered = false;
    if (reply !== PASS && after.isLegal(reply)) {
      const rb = after.clone();
      rb.play(reply);
      answered = !same(what, does(rb, m.move));
    }
    // An answer where the opponent wanted to play anyway says nothing about sente or gote.
    const wanted = reads.baseline && reads.baseline.moves && reads.baseline.moves.find(x => x.move !== PASS);
    const anyway = answered && !!wanted && wanted.move !== move && dist(reply, wanted.move) <= 1;
    // A forcing move: the read clearly expects the threat to be answered, right
    // there. Its follow-up (the mover's next move on the expected line) is what
    // the sequence was for, not the forcing move itself.
    const expected = an.moves[0];
    const forced = answered && expected.visits >= Math.max(1, an.playouts) * CLEAR_ANSWER && (dist(reply, move) <= 2 || dist(reply, m.move) <= 1);
    const out = [{ type: 'threat', move: m.move, what, ...(forced && { forcing: { reply, then: (expected.pv && expected.pv[0]) ?? null } }) }];
    if (!anyway) out.push({ type: 'initiative', sente: answered, reply });
    return out;
  }
  return [];
}

// The opponent's expected answer to the move (reads.after's top move) and what
// it does on the board: captures, ataris (a double atari, or one the mover can't
// escape), cuts in a way that holds, or simply saves stones the move attacked.
// Under a mistake this is what goes wrong. Only when the read is clear about it:
// most of the search went into that answer, so it isn't a coin toss between
// several replies. `what` is null when the answer does none of these.
export const CLEAR_ANSWER = 0.4;
export function answerFacts(after, move, reads) {
  const an = reads.after;
  const top = an && an.moves && an.moves[0];
  if (!top || move === PASS || top.move === PASS || !after.isLegal(top.move)) return [];
  if (top.visits < Math.max(1, an.playouts) * CLEAR_ANSWER) return [];
  const b = after.clone();
  b.play(top.move);
  const facts = boardFacts(after, b, top.move);
  const find = t => facts.find(f => f.type === t);
  // An atari from a stone left in atari itself can be captured straight back:
  // not a refutation worth naming.
  let what = find('capture') || (!find('selfAtari') && find('atari')) || null;
  if (!what) {
    const sep = find('separates');
    if (sep) {
      // A cut that holds once play goes on, as in lookAheadFacts.
      const c = playOut(b, top.pv || []), o = 3 - after.toPlay; // the mover's stones are the ones cut
      if (sep.at.every(p => c.color[p] === o) && new Set(sep.at.map(p => c.head[p])).size === sep.at.length && !shareLiberty(c, sep.at)) what = { type: 'cut' };
    }
  }
  const res = find('rescue');
  if (!what && res && (res.libs >= 3 || (res.libs === 2 && !res.ladder))) what = res;
  return [{ type: 'answer', move: top.move, what }];
}

// What the move is for: the area where it gains most against not playing it
// (reads.baseline, the mover passing instead), whether that protects, reduces
// or claims area, how much the move is worth, and whether the opponent would
// otherwise have played the same point. Ownership gains are spread thin and
// noisy, so only the biggest gain counts, and only when it's around the move
// (a gain far away is read noise, not what the move is for). By who owned the
// area in reads.before: protects (the mover's), reduces (the opponent's), else
// claims when the mover is expected to own it after the move, builds when not
// yet: early on a move only works towards an area.
export function purposeFacts(move, mover, reads) {
  const an = reads.after, base = reads.baseline, pre = reads.before, out = [];
  if (!an || !base || !pre || move === PASS) return out;
  const s = sign(mover);
  const gain = new Array(9).fill(0), owned = new Array(9).fill(0), after = new Array(9).fill(0);
  POINTS.forEach((p, i) => {
    const r = regionOf(p);
    gain[r] += (an.ownership[i] - base.ownership[i]) * s / 2;
    owned[r] += pre.ownership[i] * s / REGION_POINTS[r];
    after[r] += an.ownership[i] * s / REGION_POINTS[r];
  });
  const home = regionOf(move);
  const near = r => Math.abs(((r / 3) | 0) - ((home / 3) | 0)) <= 1 && Math.abs(r % 3 - home % 3) <= 1;
  const value = (an.score - base.score) * s;
  // What the move is worth against passing (points, the mover's side), whatever it gains where.
  out.push({ type: 'value', value });
  // The biggest gain, and a second area when it gains about as much (a move
  // between two areas often works on both): at most two, both around the move.
  // When the biggest gain on the board is far from the move, the move isn't
  // what made it (the reading just shifted there): say nothing.
  const order = [...gain.keys()].sort((a, b) => gain[b] - gain[a]).filter((r, i) => i === 0 || near(r));
  const top = order[0];
  if (gain[top] >= 1 && near(top)) {
    const kind = r => owned[r] > 0.3 ? 'protects' : owned[r] < -0.3 ? 'reduces' : after[r] > 0.5 ? 'claims' : 'builds';
    const regions = order.slice(0, 2).filter(r => r === top || gain[r] >= Math.max(1, gain[top] * 0.5))
      .map(r => ({ region: r, points: gain[r], kind: kind(r) }));
    out.push({ type: 'purpose', regions, value });
  }
  // The opponent's own best move, when it's this point: a key point for both sides.
  const other = base.moves && base.moves.find(m => m.move !== PASS);
  if (other && value >= 2 && (other.move === move || (other.twins && other.twins.includes(move)))) out.push({ type: 'otherwise', move });
  return out;
}

// ------------------------------------------------------------------ shape

const inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
// How far a point is from the nearest edge: 0 on the first line.
const heightOf = p => Math.min(ptX(p), ptY(p), N - 1 - ptX(p), N - 1 - ptY(p));
const cheb = (a, b) => Math.max(Math.abs(ptX(a) - ptX(b)), Math.abs(ptY(a) - ptY(b)));
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]], DIAG2 = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
// The 8 ways to turn an offset (dx, dy) round: for shapes like the knight's move.
const turns = (a, b) => [[a, b], [-a, b], [a, -b], [-a, -b], [b, a], [-b, a], [b, -a], [-b, -a]];
// The largest corner opening area: up to the 5th line on 19x19, 4th below.
const CORNER = N >= 19 ? 5 : N >= 13 ? 4 : 3;

// The named shape a move makes with the stones around it, as one 'form' fact:
// { name, at (the stone or point it's played against), gap? }. Named shapes are
// what players learn shape by: a one-point jump, a knight's move, a hane... The
// first that fits wins, from close contact out to wide extensions. None for a
// move with nothing around it (a move in open space says no more than that).
export function shapeFacts(before, after, move) {
  if (move === PASS) return [];
  const c = before.toPlay, o = 3 - c, x = ptX(move), y = ptY(move), h = heightOf(move);
  const col = (dx, dy) => inside(x + dx, y + dy) ? before.color[pt(x + dx, y + dy)] : -1;
  const ptAt = (dx, dy) => pt(x + dx, y + dy);
  const form = (name, extra = {}) => [{ type: 'form', name, ...extra }];
  const around = r => {
    let n = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if ((dx || dy) && col(dx, dy) > 0 && col(dx, dy) !== 3) n++;
    return n;
  };
  const adjOwn = ORTH.filter(([dx, dy]) => col(dx, dy) === c), adjOpp = ORTH.filter(([dx, dy]) => col(dx, dy) === o);

  // An opening move in an empty corner, by its lines from the two edges.
  const ex = Math.min(x, N - 1 - x) + 1, ey = Math.min(y, N - 1 - y) + 1;
  if (!around(3) && ex <= CORNER && ey <= CORNER && Math.min(ex, ey) >= 3) {
    const key = `${Math.min(ex, ey)}-${Math.max(ex, ey)}`;
    if (['3-3', '4-4', '3-4', '3-5', '4-5'].includes(key) && !(N < 13 && key !== '3-3' && key !== '3-4')) return form('corner', { point: key });
  }

  if (adjOpp.length) {
    // Hane: diagonal to an own stone, around the head of the enemy stone next to it.
    for (const [dx, dy] of DIAG2) {
      if (col(dx, dy) !== c) continue;
      const a = col(dx, 0), b = col(0, dy);
      // cut: the empty point between the hane and its own stone, where it can be cut.
      if (a === o && b === EMPTY) return form('hane', { at: ptAt(dx, 0), cut: ptAt(0, dy) });
      if (b === o && a === EMPTY) return form('hane', { at: ptAt(0, dy), cut: ptAt(dx, 0) });
    }
    if (adjOwn.length) return form('block', { at: ptAt(...adjOpp[0]) });
    if (!DIAG2.some(([dx, dy]) => col(dx, dy) === c)) return form('attach', { at: ptAt(...adjOpp[0]) });
    return [];
  }

  // Tiger's mouth: an empty point next to the move with two more own stones
  // around it, so an enemy stone played there would be in atari at once.
  for (const [dx, dy] of ORTH) {
    if (col(dx, dy) !== EMPTY) continue;
    const q = ptAt(dx, dy), qx = x + dx, qy = y + dy;
    let own = 0, opp = 0;
    for (const [ax, ay] of ORTH) {
      if (qx + ax === x && qy + ay === y) continue;
      const v = inside(qx + ax, qy + ay) ? before.color[pt(qx + ax, qy + ay)] : -1;
      if (v === c) own++; else if (v === o) opp++;
    }
    if (own >= 2 && !opp) return form('tiger', { at: q });
  }
  // Bamboo joint: the move and an own stone beside it, facing another own pair
  // across two empty points.
  for (const [dx, dy] of ORTH) for (const [ex2, ey2] of ORTH) {
    if (dx * ex2 + dy * ey2 !== 0) continue; // e perpendicular to d
    if (col(ex2, ey2) === c && col(2 * dx, 2 * dy) === c && col(2 * dx + ex2, 2 * dy + ey2) === c &&
      col(dx, dy) === EMPTY && col(dx + ex2, dy + ey2) === EMPTY) return form('bamboo', { at: ptAt(2 * dx, 2 * dy) });
  }
  if (adjOwn.length) return form('extend', { at: ptAt(...adjOwn[0]) });
  for (const [dx, dy] of DIAG2) {
    if (col(dx, dy) === c && col(dx, 0) === EMPTY && col(0, dy) === EMPTY) return form('kosumi', { at: ptAt(dx, dy) });
  }
  for (const [dx, dy] of ORTH) {
    if (col(2 * dx, 2 * dy) === c && col(dx, dy) === EMPTY) return form('jump', { at: ptAt(2 * dx, 2 * dy) });
  }
  for (const [dx, dy] of turns(2, 1)) {
    if (col(dx, dy) === c) return form('keima', { at: ptAt(dx, dy) });
  }
  // Against an enemy stone lower down: a shoulder hit (diagonally above it) or
  // a cap (two lines above it, towards the centre).
  for (const [dx, dy] of DIAG2) {
    if (col(dx, dy) === o && heightOf(ptAt(dx, dy)) < h) return form('shoulder', { at: ptAt(dx, dy) });
  }
  for (const [dx, dy] of ORTH) {
    if (col(2 * dx, 2 * dy) === o && col(dx, dy) === EMPTY && heightOf(ptAt(2 * dx, 2 * dy)) < h && !around(1)) return form('cap', { at: ptAt(2 * dx, 2 * dy) });
  }
  for (const [dx, dy] of ORTH) {
    if (col(3 * dx, 3 * dy) === c && col(dx, dy) === EMPTY && col(2 * dx, 2 * dy) === EMPTY) return form('bigJump', { at: ptAt(3 * dx, 3 * dy) });
  }
  for (const [dx, dy] of turns(3, 1)) {
    if (col(dx, dy) === c && !around(1)) return form('bigKeima', { at: ptAt(dx, dy) });
  }
  // An approach to a lone enemy corner stone, with none of the mover's own there.
  if (h >= 2 && !around(1)) {
    for (const p of POINTS) {
      if (before.color[p] !== o || cheb(p, move) > 3) continue;
      const px = Math.min(ptX(p), N - 1 - ptX(p)) + 1, py = Math.min(ptY(p), N - 1 - ptY(p)) + 1;
      if (px > CORNER || py > CORNER) continue;
      const crowd = POINTS.filter(q => before.color[q] !== EMPTY && cheb(q, p) <= 3);
      if (crowd.length <= 2 && !crowd.some(q => before.color[q] === c)) return form('approach', { at: p });
    }
  }
  // An extension along the side: on the 2nd to 4th line, 3 to 6 points from an
  // own stone at about the same height, with nothing in between.
  if (h >= 1 && h <= 3) {
    const along = (x === h || x === N - 1 - h) && h < Math.min(y, N - 1 - y) ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]];
    for (const [dx, dy] of along) {
      for (let k = 3; k <= 6; k++) {
        let clear = true;
        for (let j = 1; j < k && clear; j++) for (let s = -1; s <= 1; s++) {
          const v = col(dx * j + dy * s, dy * j + dx * s);
          if (v === BLACK || v === 2) clear = false;
        }
        if (!clear) break;
        const v = col(dx * k, dy * k);
        if (v === c && Math.abs(heightOf(ptAt(dx * k, dy * k)) - h) <= 1) return form('extension', { at: ptAt(dx * k, dy * k), gap: k - 1 });
        if (v === o) break;
      }
    }
  }
  return [];
}

// ------------------------------------------------------------------ groups

// Loose groups of colour c on board b: stones within two points of each other
// (Chebyshev) count as one group, as players see them, not only solidly linked chains.
export function looseGroups(b, c) {
  const stones = POINTS.filter(p => b.color[p] === c), seen = new Set(), out = [];
  for (const s of stones) {
    if (seen.has(s)) continue;
    const g = [s];
    seen.add(s);
    for (let i = 0; i < g.length; i++) {
      for (const q of stones) if (!seen.has(q) && cheb(q, g[i]) <= 2) { seen.add(q); g.push(q); }
    }
    out.push(g);
  }
  return out;
}

// How the move changes the safety of the groups around it: compared with not
// playing it (reads.baseline, the mover passing), its own nearby group's
// stones are expected to be the mover's more surely ('strengthens'), or the
// opponent's group's less surely ('weakens'). before/after: the group's mean
// ownership for its side (+1 safe, -1 dead) without and with the move. At most
// one of each, the biggest change.
export function groupFacts(before, after, move, reads) {
  const an = reads.after, base = reads.baseline;
  if (!an || !base || move === PASS) return [];
  const c = before.toPlay, o = 3 - c, out = [];
  const near = g => g.some(p => cheb(p, move) <= 3);
  const best = (col, pick, keep) => {
    let top = null;
    for (const g of looseGroups(after, col)) {
      const stones = g.filter(p => p !== move && before.color[p] === col);
      if (!stones.length || !near(stones)) continue;
      const b = avg(stones.map(p => ownOf(base, p, col))), a = avg(stones.map(p => ownOf(an, p, col)));
      const delta = pick(a, b);
      if (keep(a, b, delta) && (!top || delta > top.delta)) {
        // The group's stone nearest the move names it on the board.
        const nearest = stones.reduce((m, p) => cheb(p, move) < cheb(m, move) ? p : m, stones[0]);
        top = { stones, before: b, after: a, delta, at: nearest, from: move };
      }
    }
    return top;
  };
  const mine = best(c, (a, b) => a - b, (a, b, d) => d >= 0.2 && b < 0.75);
  if (mine) out.push({ type: 'strengthens', ...mine });
  const theirs = best(o, (a, b) => b - a, (a, b, d) => d >= 0.2 && b > -0.6);
  if (theirs) out.push({ type: 'weakens', ...theirs });
  return out;
}

// ------------------------------------------------------------------ weak points, checked

// Where a shape is thin: the points the opponent would wedge into, cut at or
// invade (by form), as on-board points.
function formWeakPoints(f, move) {
  const x = ptX(move), y = ptY(move), out = [];
  const add = (px, py) => { if (inside(px, py)) out.push(pt(px, py)); };
  if (f.at == null) return out;
  const dx = ptX(f.at) - x, dy = ptY(f.at) - y, sx = Math.sign(dx), sy = Math.sign(dy);
  if (f.name === 'jump') add(x + sx, y + sy);
  else if (f.name === 'bigJump') { add(x + sx, y + sy); add(x + 2 * sx, y + 2 * sy); }
  else if (f.name === 'keima') {
    if (Math.abs(dx) === 2) { add(x + sx, y); add(x + sx, y + sy); } else { add(x, y + sy); add(x + sx, y + sy); }
  } else if (f.name === 'bigKeima') {
    if (Math.abs(dx) === 3) { add(x + sx, y); add(x + 2 * sx, y + sy); add(x + sx, y + sy); add(x + 2 * sx, y); }
    else { add(x, y + sy); add(x + sx, y + 2 * sy); add(x + sx, y + sy); add(x, y + 2 * sy); }
  } else if (f.name === 'hane' && f.cut != null) out.push(f.cut);
  else if (f.name === 'extension' && f.gap >= 3) add(Math.round((x + ptX(f.at)) / 2), Math.round((y + ptY(f.at)) / 2));
  return out;
}

// Empty points next to the move where an opponent stone would touch two or
// more of the mover's chains, one of them the move's: possible cuts.
function cutCandidates(after, move, c) {
  const out = [];
  for (const d of [...D4, ...DIAG]) {
    const q = move + d;
    if (after.color[q] !== EMPTY) continue;
    const heads = new Set(D4.map(e => q + e).filter(r => after.color[r] === c).map(r => after.head[r]));
    if (heads.size >= 2 && heads.has(after.head[move])) out.push(q);
  }
  return out;
}

// Whether the shape's weak points really are weak here, from the read of the
// position after the move (the opponent to move): how the opponent's move at
// each weak point scores against the opponent's best move. 'real' when it's
// among the opponent's best (within 1.5 points), 'costly' when it loses them
// `loss` points, 'ignored' when the search didn't even look at it. One fact
// for the form's weak points ('form') and one for a real cut ('cut').
export function weaknessFacts(before, after, move, form, reads) {
  const an = reads.after;
  if (!an || move === PASS || !(an.playouts >= 50)) return [];
  const c = before.toPlay, o = 3 - c, s = sign(o);
  const list = an.allMoves || an.moves || [];
  if (!list.length) return [];
  const best = list[0].score * s, minVisits = Math.max(2, list[0].visits * 0.03);
  const judge = q => {
    if (after.color[q] !== EMPTY) return null;
    const e = list.find(m => m.move === q || (m.twins && m.twins.includes(q)));
    if (!e || e.visits < minVisits) return { point: q, status: 'ignored' };
    const loss = Math.max(0, best - e.score * s);
    return { point: q, status: loss <= 1.5 ? 'real' : 'costly', loss, pv: e.pv || [] };
  };
  const rank = { real: 0, costly: 1, ignored: 2 };
  const worst = js => js.filter(Boolean).sort((a, b) => rank[a.status] - rank[b.status] || (a.loss ?? 99) - (b.loss ?? 99))[0];
  const out = [];
  const fw = form ? worst(formWeakPoints(form, move).map(judge)) : null;
  if (fw) out.push({ type: 'weakness', kind: 'form', form: form.name, ...fw });
  const cut = worst(cutCandidates(after, move, c).filter(q => !fw || q !== fw.point).map(judge));
  if (cut && cut.status === 'real') out.push({ type: 'weakness', kind: 'cut', ...cut });
  return out;
}

// ------------------------------------------------------------------ concepts

// Ideas players use to judge a move beyond its shape, from the reads:
// - heavy: the move adds to a big group (5+ stones) that still isn't safe,
//   so the group has more to lose and is harder to give up;
// - overconcentrated: the move is played where the mover's area is already
//   settled and its stones crowd together, adding little;
// - nearStrength: the move approaches (without touching) a strong enemy
//   group (a wall) and won't survive there: "don't play near strength".
export function conceptFacts(before, after, move, facts, reads) {
  const an = reads.after, pre = reads.before;
  if (move === PASS || !an) return [];
  const c = before.toPlay, o = 3 - c, out = [];
  const tactical = facts.some(f => f.type === 'capture' || f.type === 'atari' || f.type === 'rescue');
  // Heavy: the move's own loose group.
  const mine = looseGroups(after, c).find(g => g.includes(move));
  if (mine && mine.length >= 5) {
    const chance = avg(mine.map(p => ownOf(an, p, c)));
    if (chance < -0.1) out.push({ type: 'heavy', stones: mine.length, chance });
  }
  if (pre && !tactical) {
    // Overconcentrated: the empty points around are already the mover's, and own stones are close.
    const near = [];
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = ptX(move) + dx, y = ptY(move) + dy;
      if ((dx || dy) && inside(x, y)) near.push(pt(x, y));
    }
    const empty = near.filter(p => before.color[p] === EMPTY), own = near.filter(p => before.color[p] === c);
    const value = facts.find(f => f.type === 'value');
    if (empty.length >= 5 && own.length >= 2 && avg(empty.map(p => ownOf(pre, p, c))) >= 0.7 && (!value || value.value < 3)) {
      out.push({ type: 'overconcentrated' });
    }
    // Near strength: a strong enemy group (4+ stones, safe) within two points, and the move dies.
    // Contact plays (blocks, hanes, attachments) are local fighting, not an approach to a wall.
    const contact = D4.some(d => before.color[move + d] === o);
    if (!contact && ownOf(an, move, c) < 0.2) {
      const wall = looseGroups(before, o).find(g => g.length >= 4 && g.some(p => cheb(p, move) <= 2) && avg(g.map(p => ownOf(pre, p, o))) >= 0.8);
      if (wall) out.push({ type: 'nearStrength', at: wall.reduce((m, p) => cheb(p, move) < cheb(m, move) ? p : m, wall[0]) });
    }
  }
  return out;
}

// Everything the coach can say about a move with the reads it has so far.
export function moveFacts({ before, after, move, reads = {} }) {
  const facts = boardFacts(before, after, move);
  if (move === PASS) return facts;
  const mover = before.toPlay;
  const all = [
    ...facts.filter(f => f.type !== 'separates'),
    ...lookAheadFacts(before, after, move, facts, reads),
    ...threatFacts(before, after, move, mover, reads),
  ];
  // Shape (and whether its weak points hold), then the groups around, then the areas: from close to wide.
  const shape = shapeFacts(before, after, move);
  all.push(
    ...shape,
    ...weaknessFacts(before, after, move, shape[0], reads),
    ...groupFacts(before, after, move, reads),
    ...purposeFacts(move, mover, reads),
    ...answerFacts(after, move, reads),
  );
  all.push(...conceptFacts(before, after, move, all, reads));
  // Stones the opponent is expected to rescue weren't dead after all: the
  // deeper read of the position after the move outranks the one before it.
  const dead = all.find(f => f.type === 'deadTarget'), threat = all.find(f => f.type === 'threat');
  const sente = all.some(f => f.type === 'initiative' && f.sente);
  if (dead && threat && sente && threat.what.stones && threat.what.stones.some(p => dead.stones.includes(p))) return all.filter(f => f !== dead);
  return all;
}

// moveFacts for a game-tree node, cached until one of the reads it used is
// replaced (a deeper re-read after a Coach depth change is a new object).
export function cachedFacts(node, reads) {
  const used = [reads.before, reads.after, reads.threat, reads.baseline];
  if (node.facts && node.factsReads && used.every((r, i) => r === node.factsReads[i])) return node.facts;
  node.factsReads = used;
  return node.facts = moveFacts({ before: node.parent.board, after: node.board, move: node.move, reads });
}
