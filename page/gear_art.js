// What a gear card carries besides its 12-byte record: its stats, and its art with the way it attacks.
// Used by gen_payloads.js (the cards), firmware/tools/gen_content.js (the sheet's copy, for typed scans)
// and firmware/tools/gen_puck_art.js. The firmware reads the same layout in gearcard.h.
//
// The whole of a gear card (docs/ESP32_PORT_PLAN.md section 3.4 reserves a 32-byte record, art after it):
//   bytes 0-11   the record every card has (id, kind, level, experience, durability, flags, 'A' 'L', checksum, 0)
//   bytes 12-19  stats:  0xE1, slot (0 main hand, 1 off hand, 2 body), AP it gives, armor it gives,
//                        length of the art block, 0, 0, checksum of these seven bytes
//   bytes 20-31  spare, zero
//   bytes 32...  the art block, then zeros to the end of the 4-byte page
//
// The art block (the same bytes go from the sheet to its puck when the gear is equipped):
//   0     where it is worn and how it is drawn:  bits 0-1 anchor (0 main hand, 1 off hand, 2 body), bit 2 drawn behind the body,
//         bit 3 a cape, bits 4-5 fitted to the hero's shape (0 no, 1 belt, 2 strap, 3 wrist)
//   1     low half: how it attacks (0 nothing, 1 swing, 2 thrust, 3 cast, 4 shoot); high half: its damage type (TYPES below)
//   2, 3  where its top-left corner sits from the anchor: dx, dy (signed)
//   4, 5  width, height in pixels (0, 0 for a cape or a fitted item: the puck draws those to the hero's shape from the colours)
//   6-11  three colours, RGB565, low byte first: 'a' (outline), 'b', 'c'
//         (bit 6 of byte 0: the pixels are packed tight, pack_art.js, in place of runs)
//   12... the pixels, row by row, as runs: one byte each, top two bits the colour (0 see-through, 1 a, 2 b, 3 c), low six bits the length - 1
//   last  checksum of everything before it
const MOTION = ['', 'swing', 'thrust', 'cast', 'shoot'];
const TYPES = ['', 'phys', 'holy', 'arcane', 'lightning', 'cold', 'fire', 'acid', 'tech'];   // 0 = the weapon's own type
const FIT = ['', 'belt', 'strap', 'wrist'];
const STATS_MARK = 0xE1, ART_AT = 32;

function crc8(d) {                                      // polynomial 0x07, start 0: as crc8() in nfc.cpp
  let c = 0;
  for (const b of d) { c ^= b; for (let i = 0; i < 8; i++) c = (c & 0x80) ? ((c << 1) ^ 0x07) & 0xFF : (c << 1) & 0xFF; }
  return c;
}
const rgb565 = hex => { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255; return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3); };
const s8 = v => v & 0xFF;
const GearPack = typeof window !== 'undefined' && window.PackArt ? window.PackArt : require('./pack_art.js');
const PACKED = 0x40;                                    // byte 0 of the art block: the pixels are packed tight (pack_art.js), not runs

// sp: one entry of the simulator's GEARITEM. The pixels are packed tight unless sp.runs is set (the older layout,
// which every puck reads; packed needs the firmware with packart.h).
function artBlock(sp) {
  const drawn = !(sp.cape || sp.fit), w = drawn ? sp.rows[0].length : 0, h = drawn ? sp.rows.length : 0;
  if (drawn && sp.rows.some(r => r.length !== w)) throw new Error(sp.id + ': rows are not all the same width');
  if (w > 40 || h > 48) throw new Error(sp.id + ': art is larger than the puck allows (40 x 48)');
  const fit = FIT.indexOf(sp.fit || ''), mo = MOTION.indexOf(sp.mo || ''), ty = TYPES.indexOf(sp.ty || 'phys');
  if (fit < 0 || mo < 0 || ty < 1) throw new Error(sp.id + ': unknown fit, motion or type');
  const packed = drawn && !sp.runs;
  const b = [(sp.pos & 3) | (sp.back ? 4 : 0) | (sp.cape ? 8 : 0) | (fit << 4) | (packed ? PACKED : 0), mo | (ty << 4), s8(sp.dx), s8(sp.dy), w, h];
  sp.pal.slice(0, 3).forEach(c => { const v = rgb565(c); b.push(v & 0xFF, v >> 8); });
  if (packed) GearPack.pack(Uint8Array.from(sp.rows.join(''), c => '.abc'.indexOf(c)), w, h).forEach(v => b.push(v));
  else if (drawn) {
    const px = sp.rows.join('');
    for (let i = 0; i < px.length;) {
      let r = 1; while (i + r < px.length && px[i + r] === px[i] && r < 64) r++;
      b.push(('.abc'.indexOf(px[i]) << 6) | (r - 1)); i += r;
    }
  }
  b.push(crc8(b));
  if (b.length > 215) throw new Error(sp.id + ': art block is ' + b.length + ' bytes; one radio frame carries 215');
  return b;
}

// rule: the simulator's GRULE entry (slot, ap, arm). Returns bytes 12 onward of the card, padded to a whole page.
function gearExtra(sp, rule) {
  const art = artBlock(sp), st = [STATS_MARK, rule.slot, s8(rule.ap || 0), s8(rule.arm || 0), art.length, 0, 0];
  st.push(crc8(st));
  const out = st.concat(Array(ART_AT - 12 - st.length).fill(0), art);
  while ((12 + out.length) % 4) out.push(0);
  return out;
}

// the pixels of an art block, as the puck unpacks them: w * h colour numbers (0 see-through, 1-3), or null if it is not sound
function artPixels(b) {
  const len = b.length, w = b[4], h = b[5]; if (len < 13 || crc8(b.slice(0, -1)) !== b[len - 1] || w > 40 || h > 48) return null;
  if (b[0] & PACKED) { const u = GearPack.unpack(b.slice(12, len - 1), w, h); return u.some(v => v > 3) ? null : u; }
  const px = []; for (let i = 12; i < len - 1; i++) for (let r = (b[i] & 63) + 1; r--;) px.push(b[i] >> 6);
  return px.length === w * h ? Uint8Array.from(px) : null;
}

module.exports = { artPixels, artBlock, gearExtra, crc8, MOTION, TYPES, FIT, STATS_MARK, ART_AT };
