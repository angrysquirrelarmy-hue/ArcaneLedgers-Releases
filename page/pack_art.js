// A tight packing for card pictures, made for this game: flat colours, at most 7 of them and see-through, where nearly
// every square is the colour of the square to its left or above it.
//
// Each square is written as answers to yes/no questions, and each answer goes through an adaptive binary range coder
// (the kind LZMA uses): an answer that is nearly always the same costs a small fraction of a bit.
//   1. Is it the colour of the square to the left (W)?
//   2. If not: is it the colour of the square above (N)?          (asked only if N differs from W)
//   3. If not: is it the colour up and to the right (NE)?         (asked only if NE differs from both)
//   4. If not: the colour itself, three bits.
// What the coder expects for each answer is learned as it goes, separately for each neighbourhood: which of W, N, NW, NE
// and the squares two away (WW, NN) are alike. The unpacker makes the same guesses, so nothing but the answers is stored.
// The same sums, in C, are in firmware/puck/packart.h. Squares outside the picture count as see-through (0).
//
//   pack(idx, w, h)  -> bytes        idx: w*h colour numbers 0..7 (0 see-through)
//   unpack(bytes, w, h) -> Uint8Array
(function () {
const TOP = 1 << 24, BITS = 11, HALF = 1 << (BITS - 1), MOVE = 3;
function Enc() { let low = 0n, range = 0xFFFFFFFF; const out = []; let cache = 0, cacheSize = 1n;       // carry handled with a BigInt low: this is a tool, not the puck
  const shift = () => { if (low < 0xFF000000n || low > 0xFFFFFFFFn) { const carry = Number(low >> 32n); let c = cache; do { out.push((c + carry) & 255); c = 255; } while (--cacheSize); cache = Number((low >> 24n) & 255n); } cacheSize++; low = (low & 0x00FFFFFFn) << 8n; };
  return { bit(p, i, b) { const bound = (range >>> BITS) * p[i]; if (!b) { range = bound; p[i] += ((1 << BITS) - p[i]) >> MOVE; } else { low += BigInt(bound); range -= bound; p[i] -= p[i] >> MOVE; } while (range < TOP) { range = (range << 8) >>> 0; shift(); } },
    end() { for (let i = 0; i < 5; i++) shift(); out.shift(); while (out.length && out[out.length - 1] === 0) out.pop(); return out; } }; }
function Dec(buf) { let pos = 0, range = 0xFFFFFFFF, code = 0; const next = () => pos < buf.length ? buf[pos++] : 0; for (let i = 0; i < 4; i++) code = ((code << 8) | next()) >>> 0;
  return { bit(p, i) { const bound = (range >>> BITS) * p[i]; let b; if (code < bound) { range = bound; p[i] += ((1 << BITS) - p[i]) >> MOVE; b = 0; } else { code = (code - bound) >>> 0; range -= bound; p[i] -= p[i] >> MOVE; b = 1; } while (range < TOP) { range = (range << 8) >>> 0; code = ((code << 8) | next()) >>> 0; } return b; } }; }
const NCTX = 64;
function walk(w, h, px, step) {            // step(probabilities, index, the bit if packing) -> the bit
  const pW = new Uint16Array(NCTX * 8).fill(HALF), pN = new Uint16Array(NCTX * 8).fill(HALF), pE = new Uint16Array(NCTX).fill(HALF), pC = new Uint16Array(8 * 8).fill(HALF);
  const at = (x, y) => x < 0 || y < 0 || x >= w ? 0 : px[y * w + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const W = at(x - 1, y), N = at(x, y - 1), NW = at(x - 1, y - 1), NE = at(x + 1, y - 1), WW = at(x - 2, y), NN = at(x, y - 2), i = y * w + x;
    const ctx = (W === N ? 1 : 0) | (N === NW ? 2 : 0) | (N === NE ? 4 : 0) | (W === NW ? 8 : 0) | (W === WW ? 16 : 0) | (N === NN ? 32 : 0), v = px[i];
    if (!step(pW, ctx * 8 + W, v !== W ? 1 : 0)) { px[i] = W; continue; }
    if (N !== W) { if (!step(pN, ctx * 8 + N, v !== N ? 1 : 0)) { px[i] = N; continue; } }
    if (NE !== W && NE !== N) { if (!step(pE, ctx, v !== NE ? 1 : 0)) { px[i] = NE; continue; } }
    let m = 1; for (let b = 2; b >= 0; b--) { const bit = step(pC, W * 8 + m, (v >> b) & 1); m = (m << 1) | bit; } px[i] = m & 7;
  }
}
function pack(idx, w, h) { const e = Enc(), px = Uint8Array.from(idx); walk(w, h, px, (p, i, b) => { e.bit(p, i, b); return b; }); return e.end(); }
function unpack(bytes, w, h) { const d = Dec(bytes), px = new Uint8Array(w * h); walk(w, h, px, (p, i) => d.bit(p, i)); return px; }
const api = { pack, unpack };
if (typeof module === 'object' && module.exports) module.exports = api; else this.PackArt = api;
}).call(this);
