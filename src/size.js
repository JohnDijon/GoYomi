// The board size, fixed for the page's lifetime: every module sizes its
// arrays from it when it loads. Chosen by ?size=9|13|19 in the URL (the
// workers get it in theirs), else the size last played, else 9. Changing
// size reloads the page (see switchSize in app.js).
export const SIZES = [9, 13, 19];
export const SIZE_KEY = 'goYomi.size';

function pickSize() {
  const ok = v => SIZES.includes(v) ? v : 0;
  try {
    const q = new URLSearchParams((globalThis.location && globalThis.location.search) || '').get('size');
    if (q && ok(+q)) return +q;
  } catch { /* no location (Node) */ }
  try { return ok(+globalThis.localStorage.getItem(SIZE_KEY)) || 9; } catch { return 9; }
}

export const N = pickSize();
