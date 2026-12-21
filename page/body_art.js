// A hand-drawn character on a hero card: the picture the puck shows in place of its built-in hero.
// Used by gen_payloads.js (the cards) and tools/card_art (the maker and its checks). The firmware reads the same
// layout in bodycard.h.
//
// The whole of such a hero card:
//   bytes 0-11   the record every card has
//   bytes 12-19  0xB1, length of the body block (low, high), 0, 0, 0, 0, checksum of these seven bytes
//   bytes 20-31  spare, zero
//   (byte 18 of the body block: the number of colours, 1 to 7. With bit 7 set the picture is packed tight (pack_art.js)
//    in place of runs, and bits 4-5 say how fine it is: 0 = 46 x 56 squares, 1 = 69 x 84, 2 = 92 x 112, 3 = 138 x 168;
//    width, height and the picture's place, bytes 1-4, are then in those finer squares. Bit 3: seven bytes of hints for the
//    puck's animation come after the colours, before the picture: see HINTS below.)
//   bytes 32...  the body block, then zeros to the end of the 4-byte page
//
// The body block (the same bytes go from the sheet to its puck, in pieces: it is too long for one radio frame):
//   0      bit 7 the puck polishes the picture (bodyPolish below); bit 0 the hero wears a robe (capes hang longer); bits 1-3 gear in the main hand / off hand / on the body is
//          drawn mirrored; bits 4-6 it is drawn behind the body
//   1, 2   width, height of the picture in pixels (at most 46 x 56)
//   3, 4   where its top-left corner sits in the puck's 46 x 56 hero picture
//   5-10   where gear goes: main hand x, y; off hand x, y; body x, y
//   11-17  the hero's shape for capes, belts, straps and bracers: left shoulder, right shoulder, belt left, belt right,
//          belt height, off-hand wrist x, y
//   18     how many colours (1 to 7)
//   19...  the colours, RGB565, low byte first
//   then   the pixels, row by row, as runs: top three bits the colour (0 see-through, 1-7), low five bits the length - 1
//   last   checksum of everything before it
// (Wrapped in a function so that tools/card_art can load this file in a browser beside gear_art.js.)
(function () {
const { crc8 } = require('./gear_art.js');
const PackArt = typeof window !== 'undefined' && window.PackArt ? window.PackArt : require('./pack_art.js');
const BODY_MARK = 0xB1, BODY_AT = 32, BODY_MAX = 468, BODY_W = 46, BODY_H = 56, BODY_COLOURS = 7;
const CH = '.abcdefg';
const rgb565 = hex => { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255; return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3); };

// The shape the puck needs for fitted gear, worked out from the picture and the three places gear goes.
// sp: { rows, ox, oy, an: [{x, y}, {x, y}, {x, y}] }
// Fineness. A packed picture may be finer than the puck's 46 x 56: "cell" is how many screen pixels one square of it takes
// where a 46 x 56 square takes 6. 6 = as coarse as ever, 4 = one and a half times finer, 3 = twice, 2 = three times.
const CELLS = [6, 4, 3, 2];
// Hints for the puck's own animation of a drawn character (packed pictures only; byte 18 bit 3 says they are there).
// Seven bytes after the colours: the neck (the first row of the picture that is not head; 0 = not known), then for each
// of two eyes x, y and a byte of width (high half) and height (low half), in the picture's own squares; all 0 = no eye.
// With them the puck blinks the eyes and lets the head dip a moment before the chest when the figure stirs.
const HINTS = 7;
function hintBytes(sp) {
  const e = (sp.eyes || []).slice(0, 2), out = [Math.max(0, Math.min(255, sp.neck | 0))];
  for (let i = 0; i < 2; i++) { const v = e[i]; if (v && v[2] > 0 && v[3] > 0 && v[0] >= 0 && v[1] >= 0 && v[0] < 256 && v[1] < 256) out.push(v[0], v[1], Math.min(15, v[2]) << 4 | Math.min(15, v[3])); else out.push(0, 0, 0); }
  return out;
}
const hasHints = sp => (sp.neck | 0) > 0 || !!(sp.eyes && sp.eyes.length);
// covers(sp): is this square of the 46 x 56 picture covered by the art? (sp.ox, sp.oy are in the art's own squares)
function covers(sp) {
  const cell = sp.cell || 6, w = sp.rows[0].length, h = sp.rows.length, cov = new Uint8Array(BODY_W * BODY_H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (sp.rows[y][x] !== '.') { const X = ((sp.ox + x) * cell / 6) | 0, Y = ((sp.oy + y) * cell / 6) | 0; if (X < BODY_W && Y < BODY_H) cov[Y * BODY_W + X] = 1; }
  return (x, y) => x >= 0 && y >= 0 && x < BODY_W && y < BODY_H && !!cov[y * BODY_W + x];
}
function shapeOf(sp) {
  const full = covers(sp), cell = sp.cell || 6, top = (sp.oy * cell / 6) | 0, left = (sp.ox * cell / 6) | 0, cw = Math.ceil(sp.rows[0].length * cell / 6), ch = Math.ceil(sp.rows.length * cell / 6);
  const b = sp.an[2]; let L = BODY_W, R = -1;
  for (let y = b.y - 8; y <= b.y; y++) for (let x = 0; x < BODY_W; x++) if (full(x, y)) { if (x < L) L = x; if (x > R) R = x; }
  if (R < 0) { L = left; R = left + cw - 1; }
  const beltY = Math.min(b.y + 6, top + ch - 2), slim = R - L >= 14;
  return { shL: L, shR: R, beltL: slim ? L + 5 : L, beltR: slim ? R - 5 : R, beltY, hrX: sp.an[1].x - 5, hrY: sp.an[1].y + 1 };
}

// sp: { hero, rows: strings of . a-g, pal: ['#rrggbb', ...] (one for each letter used), ox, oy,
//       an: [{x, y, flip, behind} x 3], robe }
function bodyBlock(sp) {
  const w = sp.rows[0].length, h = sp.rows.length, n = sp.pal.length, name = 'character ' + (sp.hero || '');
  if (sp.rows.some(r => r.length !== w)) throw new Error(name + ': rows are not all the same width');
  if (n < 1 || n > BODY_COLOURS) throw new Error(name + ': 1 to ' + BODY_COLOURS + ' colours');
  const cell = sp.cell || 6, code = CELLS.indexOf(cell), packed = !!sp.packed || cell !== 6, FW = Math.floor(BODY_W * 6 / cell), FH = Math.floor(BODY_H * 6 / cell);
  if (code < 0) throw new Error(name + ': the fineness must be one of ' + CELLS.join(', '));
  if (w > FW || h > FH || sp.ox < 0 || sp.oy < 0 || sp.ox + w > FW || sp.oy + h > FH) throw new Error(name + ': the picture does not fit the puck (' + FW + ' x ' + FH + ' at this fineness)');
  if (!Array.isArray(sp.an) || sp.an.length !== 3) throw new Error(name + ': three places for gear are needed');
  const s = shapeOf(sp);
  let flags = (sp.robe ? 1 : 0) | (sp.polish === false || sp.polish === 0 ? 0 : 0x80);          // the puck's polish is on unless the file says "polish": 0
  sp.an.forEach((a, i) => { if (a.flip) flags |= 2 << i; if (a.behind) flags |= 16 << i; });
  const b = [flags, w, h, sp.ox, sp.oy];
  sp.an.forEach(a => b.push(a.x & 0xFF, a.y & 0xFF));
  b.push(s.shL, s.shR, s.beltL, s.beltR, s.beltY, s.hrX & 0xFF, s.hrY & 0xFF, packed ? 0x80 | code << 4 | (hasHints(sp) ? 8 : 0) | n : n);
  sp.pal.forEach(c => { const v = rgb565(c); b.push(v & 0xFF, v >> 8); });
  if (packed && hasHints(sp)) hintBytes(sp).forEach(v => b.push(v));
  const px = sp.rows.join('');
  if (packed) {                                            // the tight packing of pack_art.js in place of runs
    const idx = Uint8Array.from(px, c => CH.indexOf(c)); if (idx.some(k => k > n)) throw new Error(name + ': a pixel uses a colour that is not in the list');
    PackArt.pack(idx, w, h).forEach(v => b.push(v));
  } else for (let i = 0; i < px.length;) {
    const k = CH.indexOf(px[i]); if (k < 0 || k > n) throw new Error(name + ': a pixel uses a colour that is not in the list');
    let r = 1; while (i + r < px.length && px[i + r] === px[i] && r < 32) r++;
    b.push((k << 5) | (r - 1)); i += r;
  }
  b.push(crc8(b));
  if (b.length > BODY_MAX) throw new Error(name + ': the picture is ' + b.length + ' bytes; a card holds ' + BODY_MAX);
  return b;
}

// how long the block would be, without making it (and without the limit)
// bytes of the block: packed (the tight packing) or in runs
function bodySize(rows, colours, packed, hints) {
  if (packed) return (hints ? HINTS : 0) + 19 + 2 * colours + PackArt.pack(Uint8Array.from(rows.join(''), c => CH.indexOf(c)), rows[0].length, rows.length).length + 1;
  const px = rows.join(''); let n = 0;
  for (let i = 0; i < px.length;) { let r = 1; while (i + r < px.length && px[i + r] === px[i] && r < 32) r++; n++; i += r; }
  return 19 + 2 * colours + n + 1;
}

// bytes 12 onward of the card, padded to a whole page
function bodyExtra(sp) {
  const blk = bodyBlock(sp), st = [BODY_MARK, blk.length & 0xFF, blk.length >> 8, 0, 0, 0, 0];
  st.push(crc8(st));
  const out = st.concat(Array(BODY_AT - 12 - st.length).fill(0), blk);
  while ((12 + out.length) % 4) out.push(0);
  return out;
}

// The puck's reading of a block (bodyDecode in firmware/puck/gear.h), for checks: null if the puck would refuse it.
// The polish the puck adds to a drawn character (flags bit 7), so that flat colours come out looking finished at no cost
// in card bytes. The same sums as bodyPolish() in firmware/puck/gear.h:
//   - a colour is lit from the upper left: lighter where its left or upper neighbour is another colour or nothing, darker on the right and below
//   - a thin line inside the figure takes a dark shade of the colour beside it instead of the pen's black
//     (a dot or a pair of squares, an eye, stays as it is, and so does a mass of line colour such as black hair, and anything at the outside)
// idx: w*h colour numbers, 0 = nothing; pal: RGB565. Returns RGB565, 0 = nothing.
function shade565(c, k) { const cl = v => Math.max(0, Math.min(255, v)); const r = cl(((c >> 11) << 3 | (c >> 13)) + k), g = cl(((c >> 5 & 63) << 2 | (c >> 9 & 3)) + k), b = cl(((c & 31) << 3 | (c >> 2 & 7)) + k); return ((r & 0xF8) << 8 | (g & 0xFC) << 3 | b >> 3) || 0x0841; }
function bodyPolish(idx, w, h, pal, fine) {            // fine: a picture finer than 46 x 56 keeps its own thin lines; only the shading is added
  const at = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : idx[y * w + x], out = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = at(x, y); if (!c) continue;
    const L = at(x - 1, y), R = at(x + 1, y), U = at(x, y - 1), D = at(x, y + 1);
    const E = q => q !== c && q !== 1;                    // an edge of this colour: another colour or nothing beside it (a line through it is no edge)
    if (c === 1) {
      let lines = 0, best = 0, top = 0; const n = [0, 0, 0, 0, 0, 0, 0, 0];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { if (!i && !j) continue; const q = at(x + i, y + j); if (q === 1) lines++; else if (q && ++n[q] > top) { top = n[q]; best = q; } }
      const soft = !fine && L && R && U && D && lines >= 2 && lines <= 4 && best;             // one line neighbour or none: an eye, or a line's end
      out[y * w + x] = soft ? shade565(pal[best - 1], -75) : pal[0];
    } else out[y * w + x] = shade565(pal[c - 1], (E(L) ? 36 : E(U) ? 18 : 0) - (E(R) ? 40 : E(D) ? 22 : 0));
  }
  return out;
}

// Returns the picture as the puck draws it. px: the 46 x 56 picture (RGB565, 0 nothing) when the art is that coarse;
// for finer art px is empty and fine: { w, h, ox, oy, cell, px } holds it, to be drawn "cell" screen pixels to the square.
function bodyDecode(b) {
  const len = b.length;
  if (len < 21 || len > BODY_MAX || crc8(b.slice(0, -1)) !== b[len - 1]) return null;
  const w = b[1], h = b[2], ox = b[3], oy = b[4], n = b[18] & 7, packed = !!(b[18] & 0x80), cell = CELLS[packed ? b[18] >> 4 & 3 : 0], FW = Math.floor(BODY_W * 6 / cell), FH = Math.floor(BODY_H * 6 / cell);
  const hints = packed && (b[18] & 8) ? HINTS : 0, art = 19 + 2 * n + hints;
  if ((!packed && b[18] > 7) || (b[18] & 0x40) || !w || !h || ox + w > FW || oy + h > FH || n < 1 || n > BODY_COLOURS || art > len - 1) return null;
  if (!packed) { let count = 0; for (let i = 19 + 2 * n; i < len - 1; i++) { if ((b[i] >> 5) > n) return null; count += (b[i] & 31) + 1; } if (count !== w * h) return null; }
  const s8 = v => v > 127 ? v - 256 : v, pal = [], px = new Uint16Array(BODY_W * BODY_H), idx = new Uint8Array(w * h);
  for (let i = 0; i < n; i++) pal.push((b[19 + 2 * i] | (b[20 + 2 * i] << 8)) || 0x0841);
  let at = 0;
  if (packed) { const u = PackArt.unpack(b.slice(art, len - 1), w, h); for (let i = 0; i < w * h; i++) { if (u[i] > n) return null; idx[i] = u[i]; } }
  else for (let i = 19 + 2 * n; i < len - 1; i++) { const c = b[i] >> 5; for (let r = (b[i] & 31) + 1; r--; at++) idx[at] = c; }
  const done = b[0] & 0x80 ? bodyPolish(idx, w, h, pal, cell !== 6) : idx.map ? Uint16Array.from(idx, c => c ? pal[c - 1] : 0) : null;
  const fine = cell !== 6 ? { w, h, ox, oy, cell, px: done } : null;
  if (!fine) for (let i = 0; i < w * h; i++) if (done[i]) px[(oy + ((i / w) | 0)) * BODY_W + ox + i % w] = done[i];
  const an = [0, 1, 2].map(i => ({ x: s8(b[5 + 2 * i]), y: s8(b[6 + 2 * i]), flip: b[0] >> (1 + i) & 1, behind: b[0] >> (4 + i) & 1 }));
  let motion = null;
  if (hints) { const q = 19 + 2 * n, eyes = []; for (let i = 0; i < 2; i++) { const wh = b[q + 3 + 3 * i]; if (wh >> 4 && wh & 15) { const ex = b[q + 1 + 3 * i], ey = b[q + 2 + 3 * i]; eyes.push({ x: ex, y: ey, w: wh >> 4, h: wh & 15, col: done[ey * w + ex - 1] || done[(ey - 1) * w + ex] || pal[0] }); } }
    motion = { neck: b[q], eyes }; }                          // col: what the puck paints over a shut eye, the colour just left of it
  return { px, fine, packed, motion, an, robe: b[0] & 1, shL: b[11], shR: b[12], beltL: b[13], beltR: b[14], beltY: b[15], hrX: s8(b[16]), hrY: s8(b[17]) };
}

module.exports = { bodyBlock, bodyExtra, bodySize, bodyDecode, bodyPolish, covers, CELLS, shapeOf, BODY_MARK, BODY_AT, BODY_MAX, BODY_W, BODY_H, BODY_COLOURS };
})();
