// A flat monster figure for printing, made from pixel art: the same solid as standee() in make_standees.py, in
// JavaScript, so that it runs in Node (make_custom.js) and in the phone app (Create custom card > Monster standee).
//
// The figure lies on the bed: colour on both faces (two layers each) round a core of the outline colour, a dark outline
// round the whole figure, a plinth under its feet and the 14 x 4 mm tab that slots into any numbered standee.
// Sizes are for the Bambu A1 with a 0.6 mm nozzle and the 0.36 mm draft process, as in make_standees.py: change them there
// and here together.
//
//   StandeeMaker.figure(rows, pal, opt)  rows: strings of '.', 'a'..'h'; pal: '#rrggbb' for each letter
//       opt.tall     how tall the art stands in mm (default 32: an ordinary monster; a Miniboss 37, a Boss 42)
//       opt.outline  the outline added round the figure, in mm (default 0.9; give about 0.45 when the art has its own outline)
//     -> { parts: [{ name, hex, tris: Float32Array (9 numbers a triangle) }], width, height, thick, cell, filaments }
//   StandeeMaker.stl(part) -> Uint8Array (binary STL)
//   StandeeMaker.model3mf(fig, title) -> Uint8Array (a plain .3mf: one object, a part for each colour)
//   StandeeMaker.zip([{ name, data }]) -> Uint8Array (stored, not squeezed)
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.StandeeMaker = make(); })(this, function () {
  const L0 = 0.30, LH = 0.36, zl = n => Math.round((L0 + LH * (n - 1)) * 1e4) / 1e4;
  const FACE = zl(2), CORE = zl(5), THICK = zl(7);                    // 0.66, 1.74, 2.46 mm
  const TAB_W = 14, TAB_H = 4, TAB_CH = 1, PLINTH_H = 2.4, OUTLINE = 0.9;
  // Bambu PLA Basic colours, as in filaments.json: each colour of the art is snapped to the nearest one not yet taken
  const FILS = [['Black', '#000000'], ['White', '#FFFFFF'], ['Light Gray', '#A6A9AA'], ['Dark Gray', '#545454'], ['Red', '#C12E1F'], ['Maroon Red', '#9D2235'], ['Orange', '#FF6A13'], ['Yellow', '#F4EE2A'],
    ['Bambu Green', '#00AE42'], ['Mistletoe Green', '#3F8E43'], ['Blue', '#0A2989'], ['Cyan', '#0086D6'], ['Purple', '#5E43B7'], ['Pink', '#F55A74'], ['Brown', '#9D432C'], ['Beige', '#F7E6DE']];
  const rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
  const lum = h => { const c = rgb(h); return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; };
  // how unlike two colours are. Two proper colours are compared by hue first and lightness a long way second, so that a pale
  // marker blue goes to the blue filament and not to a grey that happens to be as light; greys are compared by lightness.
  const far = (a, b) => { const p = rgb(a), q = rgb(b), hp = [p[0] - p[1], (p[0] + p[1]) / 2 - p[2]], hq = [q[0] - q[1], (q[0] + q[1]) / 2 - q[2]], sp = Math.hypot(hp[0], hp[1]), sq = Math.hypot(hq[0], hq[1]);
    const dl = (0.299 * (p[0] - q[0]) + 0.587 * (p[1] - q[1]) + 0.114 * (p[2] - q[2]));
    if (sp > 40 && sq > 40) { const ang = Math.atan2(hp[1], hp[0]) - Math.atan2(hq[1], hq[0]), d = Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))); return d * d * 40000 + dl * dl * 0.15 + (sp - sq) * (sp - sq) * 0.05; }
    const rm = (p[0] + q[0]) / 2, dr = p[0] - q[0], dg = p[1] - q[1], db = p[2] - q[2]; return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db + (sp > 40 || sq > 40 ? 20000 : 0); };

  // one closed solid from stacked layers of cells: masks[k] (rows top to bottom) fills zs[k]..zs[k+1]; faces between two
  // filled cells are left out, so each colour is one piece
  function slabs(masks, zs, cell, ox, oy) {
    const H = masks[0].length, W = masks[0][0].length, K = masks.length, out = [];
    const on = (k, r, c) => k >= 0 && k < K && r >= 0 && r < H && c >= 0 && c < W && masks[k][r][c];
    const quad = (a, b, c, d) => { out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]); };
    const X = c => Math.round((ox + c * cell) * 1e4) / 1e4, Y = r => Math.round((oy + (H - r) * cell) * 1e4) / 1e4;       // every corner from its own row and column, so that neighbours meet exactly
    for (let k = 0; k < K; k++) { const z0 = zs[k], z1 = zs[k + 1];
      for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { if (!masks[k][r][c]) continue;
        const x0 = X(c), x1 = X(c + 1), y1 = Y(r), y0 = Y(r + 1);
        if (!on(k + 1, r, c)) quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
        if (!on(k - 1, r, c)) quad([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]);
        if (!on(k, r + 1, c)) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
        if (!on(k, r - 1, c)) quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]);
        if (!on(k, r, c - 1)) quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]);
        if (!on(k, r, c + 1)) quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
      } }
    return new Float32Array(out);
  }

  function figure(rows, pal, opt) {
    opt = opt || {};
    // the art, trimmed; each letter snapped to a filament, most-used colour first; the darkest is outline, core, plinth and tab
    let R = rows.map(r => r.split(''));
    const used = r => r.some(c => c !== '.'); while (R.length && !used(R[0])) R.shift(); while (R.length && !used(R[R.length - 1])) R.pop();
    if (!R.length) throw new Error('the picture is empty');
    let c0 = Infinity, c1 = -1; R.forEach(r => r.forEach((c, i) => { if (c !== '.') { if (i < c0) c0 = i; if (i > c1) c1 = i; } })); R = R.map(r => r.slice(c0, c1 + 1));
    const count = {}; R.forEach(r => r.forEach(c => { if (c !== '.') count[c] = (count[c] || 0) + 1; }));
    const letters = Object.keys(count).sort((a, b) => count[b] - count[a]), hexOf = l => pal['abcdefgh'.indexOf(l)] || '#000000', taken = new Set(), fil = {};
    const darkest = letters.slice().sort((a, b) => lum(hexOf(a)) - lum(hexOf(b)))[0];
    if (lum(hexOf(darkest)) < 110) { fil[darkest] = 0; taken.add(0); }                    // a dark outline is printed in black, whatever grey the camera made of the pen
    letters.forEach(l => { if (fil[l] !== undefined) return; let best = -1; FILS.forEach((f, i) => { if (!taken.has(i) && (best < 0 || far(hexOf(l), f[1]) < far(hexOf(l), FILS[best][1]))) best = i; }); fil[l] = best; taken.add(best); });
    const coreL = letters.slice().sort((a, b) => lum(hexOf(a)) - lum(hexOf(b)))[0], core = fil[coreL];
    const spr = R.map(r => r.map(c => c === '.' ? null : fil[c]));
    // the grid: every art square is "sub" cells, so that the outline can be thinner than a square
    const px = (opt.tall || 32) / spr.length, sub = Math.max(1, Math.round(px / 0.45)), cell = px / sub, ow = Math.max(1, Math.round((opt.outline == null ? OUTLINE : opt.outline) / cell));
    const pr = Math.round(PLINTH_H / cell), tr = Math.round(TAB_H / cell), ch = Math.round(TAB_CH / cell);
    let tw = Math.round(TAB_W / cell); if ((tw % 2) !== ((spr[0].length * sub + 2 * ow) % 2)) tw -= 1;
    const W = Math.max(spr[0].length * sub + 2 * ow, tw + 2 * Math.round(2 / cell)), pad = (W - (spr[0].length * sub + 2 * ow)) >> 1, FH = spr.length * sub + 2 * ow;
    let lab = []; for (let r = 0; r < FH; r++) lab.push(new Array(W).fill(null));
    spr.forEach((row, r) => row.forEach((f, c) => { if (f === null) return; for (let a = 0; a < sub; a++) for (let b = 0; b < sub; b++) lab[ow + r * sub + a][pad + ow + c * sub + b] = f; }));
    let fig = lab.map(r => r.map(v => v !== null)), H = FH;
    // grow and shrink by k cells (a square brush), done as two passes of a running count so that it stays quick on a phone
    const pass = (mk, k, all) => { const need = all ? 2 * k + 1 : 1, hor = mk.map(row => { const out = new Array(W).fill(false); for (let c = 0; c < W; c++) { let n = 0; for (let b = -k; b <= k; b++) if (c + b >= 0 && c + b < W && row[c + b]) n++; out[c] = n >= need; } return out; });
      return hor.map((row, r) => row.map((v, c) => { let n = 0; for (let a = -k; a <= k; a++) if (r + a >= 0 && r + a < H && hor[r + a][c]) n++; return n >= need; })); };
    const grow = (mk, k) => pass(mk, k, false), shrink = (mk, k) => pass(mk, k, true);
    let sil = grow(fig, ow); const closed = shrink(grow(sil, ow), ow); sil = sil.map((row, r) => row.map((v, c) => v || closed[r][c]));     // close gaps too thin to print
    let low = 0; sil.forEach((row, r) => { if (row.some(Boolean)) low = r; });
    sil = sil.slice(0, low + 1); fig = fig.slice(0, low + 1); lab = lab.slice(0, low + 1);
    const xs = []; sil[low].forEach((v, c) => { if (v) xs.push(c); });
    const m2 = Math.round(2 / cell), t0 = (W - tw) >> 1, p0 = Math.max(0, Math.min(xs[0], t0 - m2)), p1 = Math.min(W, Math.max(xs[xs.length - 1] + 1, t0 + tw + m2));
    const solid = sil.map(r => r.slice());
    for (let i = 0; i < pr; i++) solid.push(Array.from({ length: W }, (_, c) => c >= p0 && c < p1));                                      // the plinth under the feet
    for (let k = 0; k < tr; k++) { const inset = ch ? Math.max(0, ch - (tr - 1 - k)) : 0; solid.push(Array.from({ length: W }, (_, c) => c >= t0 + inset && c < t0 + tw - inset)); }   // the tab, its lower corners stepped in
    const face = solid.map((row, r) => row.map((s, c) => !s ? null : r < lab.length && fig[r][c] ? lab[r][c] : core));
    const ox = -W * cell / 2, oy = -tr * cell, ids = [...new Set(face.flat().filter(v => v !== null))].sort((a, b) => (a !== core) - (b !== core));
    const parts = ids.map(f => { const fm = face.map(row => row.map(v => v === f)), cm = face.map(row => row.map(v => v !== null && f === core));
      return { name: FILS[f][0], hex: FILS[f][1], tris: slabs([fm, cm, fm], [0, FACE, CORE, THICK], cell, ox, oy) }; });
    return { parts, face, core, FILS, width: W * cell, height: solid.length * cell, thick: THICK, cell, squares: spr[0].length + ' x ' + spr.length, filaments: parts.map(p => p.name) };
  }

  function stl(part) {
    const t = part.tris, n = t.length / 9, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf), u8 = new Uint8Array(buf);
    'Arcane Ledgers'.split('').forEach((c, i) => { u8[i] = c.charCodeAt(0); }); for (let i = 14; i < 80; i++) u8[i] = 32;
    dv.setUint32(80, n, true);
    for (let i = 0; i < n; i++) { const o = 84 + i * 50, a = t.subarray(i * 9, i * 9 + 9), ux = a[3] - a[0], uy = a[4] - a[1], uz = a[5] - a[2], wx = a[6] - a[0], wy = a[7] - a[1], wz = a[8] - a[2];
      dv.setFloat32(o, uy * wz - uz * wy, true); dv.setFloat32(o + 4, uz * wx - ux * wz, true); dv.setFloat32(o + 8, ux * wy - uy * wx, true);
      for (let k = 0; k < 9; k++) dv.setFloat32(o + 12 + k * 4, a[k], true); }
    return u8;
  }

  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const bytes = s => { if (typeof s !== 'string') return s; const out = []; for (const ch of unescape(encodeURIComponent(s))) out.push(ch.charCodeAt(0)); return Uint8Array.from(out); };
  function zip(files) {                                 // stored (no squeezing): small, and nothing to go wrong
    const parts = [], dir = []; let at = 0;
    files.forEach(f => { const name = bytes(f.name), data = bytes(f.data), h = new DataView(new ArrayBuffer(30)), crc = crc32(data);
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      const d = new DataView(new ArrayBuffer(46)); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(14, 0x21, true); d.setUint32(16, crc, true); d.setUint32(20, data.length, true); d.setUint32(24, data.length, true); d.setUint16(28, name.length, true); d.setUint32(42, at, true);
      parts.push(new Uint8Array(h.buffer), name, data); dir.push(new Uint8Array(d.buffer), name); at += 30 + name.length + data.length; });
    const dl = dir.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dl, true); e.setUint32(16, at, true);
    const all = parts.concat(dir, [new Uint8Array(e.buffer)]), out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0; all.forEach(b => { out.set(b, p); p += b.length; });
    return out;
  }

  // a plain 3MF (the core specification only): a part for each colour, joined as one object, each with its colour
  function model3mf(fig, title) {
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n<metadata name="Title">' + esc(title || 'Arcane Ledgers monster') + '</metadata>\n<resources>\n<basematerials id="1">' +
      fig.parts.map(p => `<base name="${esc(p.name)}" displaycolor="${p.hex}"/>`).join('') + '</basematerials>\n';
    fig.parts.forEach((p, k) => { const ix = new Map(), vs = [], ts = []; const t = p.tris;
      for (let i = 0; i < t.length; i += 9) { const tri = []; for (let j = 0; j < 3; j++) { const key = t[i + j * 3].toFixed(4) + ' ' + t[i + j * 3 + 1].toFixed(4) + ' ' + t[i + j * 3 + 2].toFixed(4); let id = ix.get(key); if (id === undefined) { id = vs.length; ix.set(key, id); vs.push(key.split(' ')); } tri.push(id); } ts.push(tri); }
      xml += `<object id="${k + 2}" type="model" name="${esc(p.name)}" pid="1" pindex="${k}"><mesh><vertices>` + vs.map(v => `<vertex x="${+v[0]}" y="${+v[1]}" z="${+v[2]}"/>`).join('') + '</vertices><triangles>' + ts.map(a => `<triangle v1="${a[0]}" v2="${a[1]}" v3="${a[2]}"/>`).join('') + '</triangles></mesh></object>\n'; });
    const top = fig.parts.length + 2;
    xml += `<object id="${top}" type="model" name="${esc(title || 'monster')}"><components>` + fig.parts.map((p, k) => `<component objectid="${k + 2}"/>`).join('') + `</components></object>\n</resources>\n<build><item objectid="${top}"/></build>\n</model>\n`;
    return zip([
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>' },
      { name: '3D/3dmodel.model', data: xml }]);
  }
  return { figure, stl, model3mf, zip, FILS, THICK };
});
