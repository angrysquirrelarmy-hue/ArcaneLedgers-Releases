// Turns a picture into card art: a small grid of at most three colours plus see-through, the form a gear card carries
// (tools/nfc_cards/gear_art.js). Used by index.html in this folder and by test_core.js; no browser needed.
//
//   convert(img, opt) -> { rows, pal, w, h, crop }
//     img   { data: RGBA bytes, w, h }
//     opt   maxW, maxH   the largest grid wanted (the card allows 40 x 48)
//           bgTol        how far a colour may be from the paper and still count as paper (0-255, default 60)
//           edgeOnly     only paper that touches the edge of the picture is see-through (default true),
//                        so white inside the drawing stays white
//           cover        the share of a grid square that must be drawing for the square to be kept (default 0.35)
//           crop         { x, y, w, h } in picture pixels; left out, the drawing's own bounds are used
//           despeckle    take out single stray squares (default false)
//           colours      how many colours to find, 1 to 7 (default 3: what a gear card carries)
//           capW, capH   the largest grid the card allows (default 40 x 48; a character's is 44 x 54)
//           parts        true: read the drawing as parts marked off by pen lines, one flat colour each (see convertRegions below);
//                        this is what the page uses. Left out: every square takes the commonest colour of its own pixels.
//           lineWeight   how much more the outline colour's votes count in a square (default 1.5)
//     rows  strings of '.' and 'a', 'b', 'c' (up to 'g' with more colours);  pal  ['#rrggbb', ...], one for each letter:
//           a is the darkest (the outline colour). With colours left out pal always has three.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.CardArt = make(); })(this, function () {
  const lum = c => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const median = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; };

  // which pixels are paper: 1 = paper
  function paperMask(img, tol, edgeOnly) {
    const { data, w, h } = img, n = w * h, like = new Uint8Array(n), R = [], G = [], B = [];
    const edge = (x, y) => { const p = (y * w + x) * 4; if (data[p + 3] >= 128) { R.push(data[p]); G.push(data[p + 1]); B.push(data[p + 2]); } };
    for (let x = 0; x < w; x++) { edge(x, 0); edge(x, h - 1); }
    for (let y = 0; y < h; y++) { edge(0, y); edge(w - 1, y); }
    const bg = R.length ? [median(R), median(G), median(B)] : [255, 255, 255], t2 = tol * tol;
    for (let i = 0; i < n; i++) { const p = i * 4; like[i] = data[p + 3] < 128 || d2([data[p], data[p + 1], data[p + 2]], bg) <= t2 ? 1 : 0; }
    if (!edgeOnly) return like;
    const out = new Uint8Array(n), st = [];
    const push = i => { if (like[i] && !out[i]) { out[i] = 1; st.push(i); } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (st.length) { const i = st.pop(), x = i % w; if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < n - w) push(i + w); }
    return out;
  }

  function bounds(mask, w, h) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!mask[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  // k colours for a list of colours; returns { pal, idx } with pal[0] the darkest and the rest commonest first.
  // Fewer than k come back when the picture has fewer.
  const SAME = 30 * 30;             // colours closer than this are taken to be the same colour
  function someColours(cols, k) {
    if (!cols.length) return { pal: [[0, 0, 0]], idx: [] };
    let first = cols[0]; cols.forEach(c => { if (lum(c) < lum(first)) first = c; });
    let cen = [first.slice()];
    while (cen.length < k) {                                // each next starting colour is the one farthest from those chosen
      let best = null, far = 0;
      cols.forEach(c => { let f = Infinity; cen.forEach(q => { f = Math.min(f, d2(c, q)); }); if (f > far) { far = f; best = c; } });
      if (!best || far < SAME) break;                       // nothing left that is really a different colour
      cen.push(best.slice());
    }
    const idx = new Array(cols.length).fill(0), near = c => { let b = 0; for (let j = 1; j < cen.length; j++) if (d2(c, cen[j]) < d2(c, cen[b])) b = j; return b; };
    for (let it = 0; it < 16; it++) {
      const sum = cen.map(() => [0, 0, 0, 0]);
      cols.forEach((c, i) => { const j = idx[i] = near(c), s = sum[j]; s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; s[3]++; });
      cen = cen.map((c, j) => sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c);
    }
    // two colours that are nearly the same are one colour split by the scanner's noise: put them back together
    for (;;) {
      const n = cen.map(() => 0); cols.forEach(c => { n[near(c)]++; });
      let a = -1, b = -1, best = SAME;
      for (let i = 0; i < cen.length; i++) for (let j = i + 1; j < cen.length; j++) if (d2(cen[i], cen[j]) < best) { best = d2(cen[i], cen[j]); a = i; b = j; }
      if (a < 0) break;
      const t = Math.max(1, n[a] + n[b]); cen[a] = cen[a].map((v, q) => (v * n[a] + cen[b][q] * n[b]) / t); cen.splice(b, 1);
    }
    const count = cen.map(() => 0); cols.forEach((c, i) => { count[idx[i] = near(c)]++; });
    const used = cen.map((c, j) => j).filter(j => count[j]), dark = used.slice().sort((x, y) => lum(cen[x]) - lum(cen[y]))[0];
    const order = [dark].concat(used.filter(j => j !== dark).sort((x, y) => count[y] - count[x])), where = [];
    order.forEach((j, i) => { where[j] = i; });
    return { pal: order.map(j => cen[j]), idx: idx.map(j => where[j]) };
  }

  function convert(img, opt) {
    opt = opt || {};
    if (opt.parts) return convertRegions(img, opt);
    const capW = opt.capW || 40, capH = opt.capH || 48, K = Math.max(1, Math.min(7, opt.colours || 3));
    const maxW = Math.max(1, Math.min(capW, opt.maxW || capW)), maxH = Math.max(1, Math.min(capH, opt.maxH || capH));
    const cover = opt.cover == null ? 0.35 : opt.cover;
    const mask = paperMask(img, opt.bgTol == null ? 60 : opt.bgTol, opt.edgeOnly !== false);
    let crop = opt.crop || bounds(mask, img.w, img.h);
    if (!crop) return { rows: ['.'], pal: ['#000000', '#808080', '#ffffff'].slice(0, opt.colours ? 1 : 3), w: 1, h: 1, crop: null, empty: true };
    crop = { x: Math.max(0, Math.round(crop.x)), y: Math.max(0, Math.round(crop.y)), w: Math.round(crop.w), h: Math.round(crop.h) };
    crop.w = Math.max(1, Math.min(img.w - crop.x, crop.w)); crop.h = Math.max(1, Math.min(img.h - crop.y, crop.h));
    const s = Math.min(maxW / crop.w, maxH / crop.h), w = Math.max(1, Math.min(maxW, Math.round(crop.w * s))), h = Math.max(1, Math.min(maxH, Math.round(crop.h * s)));
    // the three colours come from the drawing's own pixels (a sample of them), not from the squares: a square that
    // straddles an outline and its filling would otherwise give a muddy colour that is neither
    const step = Math.max(1, Math.floor(Math.sqrt(crop.w * crop.h / 6000))), cols = [];
    for (let j = crop.y; j < crop.y + crop.h; j += step) for (let i = crop.x; i < crop.x + crop.w; i += step) if (!mask[j * img.w + i]) { const p = (j * img.w + i) * 4; cols.push([img.data[p], img.data[p + 1], img.data[p + 2]]); }
    const q = someColours(cols, K), P = q.pal, lineW = opt.lineWeight == null ? 1.5 : opt.lineWeight;
    // each square takes the colour most of its drawn pixels are nearest to; the outline colour's votes count for more,
    // so that a thin pen line is not lost
    const cells = new Array(w * h).fill('.');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = crop.x + Math.floor(x * crop.w / w), x1 = Math.max(x0 + 1, crop.x + Math.floor((x + 1) * crop.w / w));
      const y0 = crop.y + Math.floor(y * crop.h / h), y1 = Math.max(y0 + 1, crop.y + Math.floor((y + 1) * crop.h / h));
      let n = 0, f = 0; const v = P.map(() => 0);
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
        n++; if (mask[j * img.w + i]) continue;
        const p = (j * img.w + i) * 4, c = [img.data[p], img.data[p + 1], img.data[p + 2]]; let k = 0;
        for (let j = 1; j < P.length; j++) if (d2(c, P[j]) < d2(c, P[k])) k = j; v[k]++; f++;
      }
      if (!f || f / n < cover) continue;
      v[0] *= lineW; let k = 0; for (let j = 1; j < P.length; j++) if (v[j] > v[k]) k = j;
      cells[y * w + x] = 'abcdefg'[k];
    }
    let grid = []; for (let y = 0; y < h; y++) grid.push(cells.slice(y * w, y * w + w));
    if (opt.despeckle) grid = despeckle(grid);
    // a colour the squares ended up not using is dropped, and the letters closed up
    const seen = P.map((c, j) => grid.some(r => r.includes('abcdefg'[j]))), keep = P.map((c, j) => j).filter(j => seen[j] || j === 0), to = {};
    keep.forEach((j, i) => { to['abcdefg'[j]] = 'abcdefg'[i]; });
    const pal = keep.map(j => hex(P[j])); while (pal.length < (opt.colours ? 1 : 3)) pal.push(['#000000', '#808080', '#ffffff'][pal.length]);
    return { rows: grid.map(r => r.map(c => to[c] || '.').join('')), pal, w, h, crop };
  }


  // ---------- drawings made of pen lines: find the parts the lines enclose, give each part one colour ----------
  // A square of the grid is far bigger than a pen line, so a drawing cannot be shrunk line by line. Instead the picture
  // is read the way a colouring book is: the lines mark off parts (hair, face, cloak, boots), each part gets one flat
  // colour (its own, if the drawing is coloured in; otherwise the one clicked into it: opt.fills), and the squares are
  // made from the parts. A line survives only where it fills most of a square.
  //   opt.ink     how dark a pixel must be to count as pen line (0-255, default 75: black pen, not brown paint)
  //   opt.lineT   the share of a square that must be pen line for the square to stay a line (default 0.5; over 1 = no lines)
  //   opt.stretch how much wider than life to make it (1 to 2): a tall, thin figure keeps more when it is made stockier
  //   opt.fills   [{ x, y, col }]: the part at that point of the picture takes that colour ('#rrggbb'), or becomes see-through (col null)
  function paperColour(img) {
    const { data, w, h } = img, R = [], G = [], B = [];
    const edge = (x, y) => { const p = (y * w + x) * 4; if (data[p + 3] >= 128) { R.push(data[p]); G.push(data[p + 1]); B.push(data[p + 2]); } };
    for (let x = 0; x < w; x++) { edge(x, 0); edge(x, h - 1); }
    for (let y = 0; y < h; y++) { edge(0, y); edge(w - 1, y); }
    return R.length ? [median(R), median(G), median(B)] : [255, 255, 255];
  }
  const unhex = c => { const n = parseInt(c.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };

  function analyse(img, opt) {
    const K = Math.max(1, Math.min(6, (opt.colours || 3) - 1)), tol = opt.bgTol == null ? 60 : opt.bgTol, inkT = opt.ink == null ? 75 : opt.ink;
    const key = [K, tol, inkT, opt.edgeOnly !== false].join('|');
    if (img._an && img._an.key === key) return img._an;
    const { w, h } = img, n = w * h, paper0 = paperColour(img), t2 = tol * tol;
    // A photograph of a drawing is not a clean picture: the paper is grey or cream, not white; marker ink is grainy, with
    // specks of paper showing through; and a colour laid on with a marker comes out in two or three shades. When the paper
    // is plainly not white the picture is first made fit to read: the paper's colour is divided out so that it becomes
    // white, and the grain is smoothed away. (A clean drawing made on a computer is left exactly as it is.)
    const photo = opt.photo != null ? !!opt.photo : (lum(paper0) < 236 || Math.max(Math.abs(paper0[0] - paper0[1]), Math.abs(paper0[1] - paper0[2]), Math.abs(paper0[0] - paper0[2])) > 14);
    let data = img.data, bg = paper0;
    if (photo) {
      // The paper is not one colour across a photograph: a lamp to one side, the phone's own shadow, the corners darker than
      // the middle. So the paper's colour is found place by place: the picture is cut into blocks, the brightest part of each
      // block is taken for paper unless it is plainly coloured (the block lies inside the drawing) or far too dark, the gaps
      // are filled from the blocks beside them, and every pixel is divided by the paper found at its own place.
      const src = img.data, a = new Uint8ClampedArray(n * 4), GB = 14, gw = Math.max(2, Math.round(GB * w / Math.max(w, h))), gh = Math.max(2, Math.round(GB * h / Math.max(w, h)));
      const est = [], lumOf = [], okB = [];
      for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
        const x0 = Math.floor(bx * w / gw), x1 = Math.floor((bx + 1) * w / gw), y0 = Math.floor(by * h / gh), y1 = Math.floor((by + 1) * h / gh), st = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 400))), px = [];
        for (let y = y0; y < y1; y += st) for (let x = x0; x < x1; x += st) { const p = (y * w + x) * 4; px.push([src[p], src[p + 1], src[p + 2]]); }
        px.sort((p, q) => lum(q) - lum(p)); const top = px.slice(0, Math.max(1, Math.round(px.length * 0.3))), m = [0, 1, 2].map(c => top.reduce((t, v) => t + v[c], 0) / top.length);
        est.push(m); lumOf.push(lum(m)); okB.push(Math.hypot(m[0] - m[1], (m[0] + m[1]) / 2 - m[2]) <= 46);
      }
      const sorted = lumOf.filter((v, i) => okB[i]).sort((p, q) => p - q), medL = sorted.length ? sorted[sorted.length >> 1] : lum(paper0);
      for (let i = 0; i < est.length; i++) if (lumOf[i] < medL * 0.5) okB[i] = false;                    // inside something dark, not paper
      if (!okB.some(Boolean)) { for (let i = 0; i < est.length; i++) { est[i] = paper0.slice(); okB[i] = true; } }
      for (let guard = 0; guard < gw + gh && okB.includes(false); guard++) { const nx = okB.slice(), ne = est.map(c => c);
        for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) { const i = by * gw + bx; if (okB[i]) continue; let t = [0, 0, 0], c = 0;
          [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const X = bx + dx, Y = by + dy; if (X >= 0 && Y >= 0 && X < gw && Y < gh && okB[Y * gw + X]) { const e = est[Y * gw + X]; t[0] += e[0]; t[1] += e[1]; t[2] += e[2]; c++; } });
          if (c) { ne[i] = t.map(v => v / c); nx[i] = true; } }
        for (let i = 0; i < est.length; i++) { est[i] = ne[i]; okB[i] = nx[i]; } }
      for (let y = 0; y < h; y++) { const fy = Math.max(0, Math.min(gh - 1, (y + 0.5) * gh / h - 0.5)), y0 = Math.floor(fy), y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
        for (let x = 0; x < w; x++) { const fx = Math.max(0, Math.min(gw - 1, (x + 0.5) * gw / w - 0.5)), x0 = Math.floor(fx), x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0, p = (y * w + x) * 4;
          const e00 = est[y0 * gw + x0], e10 = est[y0 * gw + x1], e01 = est[y1 * gw + x0], e11 = est[y1 * gw + x1];
          for (let c = 0; c < 3; c++) { const pv = (e00[c] * (1 - tx) + e10[c] * tx) * (1 - ty) + (e01[c] * (1 - tx) + e11[c] * tx) * ty; a[p + c] = src[p + c] * 255 / Math.max(40, pv); }
          a[p + 3] = src[p + 3]; } }
      const r = Math.max(1, Math.round(Math.max(w, h) / 450));                  // the grain is a few pixels across at any size of photo
      const blur = (from, to, step, len, lines) => { for (let L = 0; L < lines; L++) for (let c = 0; c < 3; c++) { let sum = 0, cnt = 0; const at = p => (step === 4 ? L * w + p : p * w + L) * 4 + c;
        for (let p = 0; p <= r && p < len; p++) { sum += from[at(p)]; cnt++; }
        for (let p = 0; p < len; p++) { to[at(p)] = sum / cnt; if (p + r + 1 < len) { sum += from[at(p + r + 1)]; cnt++; } if (p - r >= 0) { sum -= from[at(p - r)]; cnt--; } } } };
      const b = new Uint8ClampedArray(a);
      for (let pass = 0; pass < 2; pass++) { blur(a, b, 4, w, h); blur(b, a, w * 4, h, w); }
      data = a; bg = [255, 255, 255];
    }
    const ink = new Uint8Array(n), paper = new Uint8Array(n);
    // the pen itself sets how dark a line is: a filling only a little lighter than the pen (dark brown trousers beside black
    // lines) is a colour, not line. The darkest fiftieth of the drawing is taken for pen; line is that and up to 38 lighter.
    const hist = new Uint32Array(256); let drawnPx = 0;
    for (let i = 0; i < n; i++) { const p = i * 4, c = [data[p], data[p + 1], data[p + 2]]; if (data[p + 3] >= 128 && d2(c, bg) > t2) { hist[Math.min(255, Math.round(lum(c)))]++; drawnPx++; } }
    let pen = 0; for (let a = 0, t = 0; a < 256; a++) { t += hist[a]; if (t >= drawnPx * 0.02) { pen = a; break; } }
    const inkLum = photo ? Math.min(Math.max(inkT, 120), pen + 60) : Math.min(inkT, pen + 38);      // marker and pencil are greyer and more uneven than a drawn line
    for (let i = 0; i < n; i++) {
      const p = i * 4, c = [data[p], data[p + 1], data[p + 2]];
      const sat = photo ? Math.hypot(c[0] - c[1], (c[0] + c[1]) / 2 - c[2]) : 0, l = lum(c);
      if (data[p + 3] < 128) paper[i] = 1; else if (d2(c, bg) <= t2) paper[i] = 1;
      else if (photo && sat < 22 && l >= 200) paper[i] = 1;                    // a faint shadow on the paper is still paper
      // in a photograph a dark red heart is as dark as the pen: what tells them apart is that the pen has no colour. And a
      // camera makes a thin pen line grey, not black: anything grey and fairly dark is pen.
      else if (photo ? (l < inkLum && sat < Math.max(35, l * 0.9)) || (sat < 30 && l < 160) : l < inkLum) ink[i] = 1;
    }
    const nb = (i, f) => { const x = i % w; if (x > 0) f(i - 1); if (x < w - 1) f(i + 1); if (i >= w) f(i - w); if (i < n - w) f(i + w); };
    // how near each pixel is to a pen line (0 on it, up to 3): the outside may not seep in through a small gap in an outline
    const GAP = 2, dist = new Uint8Array(n).fill(9); let q = [];
    for (let i = 0; i < n; i++) if (ink[i]) { dist[i] = 0; q.push(i); }
    for (let d = 1; d <= GAP + 1 && q.length; d++) { const nq = []; q.forEach(i => nb(i, j => { if (dist[j] > d) { dist[j] = d; nq.push(j); } })); q = nq; }
    // the paper outside the drawing
    const out = new Uint8Array(n);
    if (opt.edgeOnly === false) { for (let i = 0; i < n; i++) out[i] = paper[i]; }
    else {
      const st = [], push = i => { if (paper[i] && dist[i] > GAP && !out[i]) { out[i] = 1; st.push(i); } };
      for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
      for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
      while (st.length) nb(st.pop(), push);
      q = []; for (let i = 0; i < n; i++) if (out[i]) q.push(i);          // then up to the lines themselves
      for (let d = 0; d < GAP + 1; d++) { const nq = []; q.forEach(i => nb(i, j => { if (paper[j] && !out[j]) { out[j] = 1; nq.push(j); } })); q = nq; }
    }
    // the colours the parts are drawn in (white counts, for paper the lines enclose); the pixels right beside a line are left
    // out: they are a blend of line and filling
    const solid = i => !out[i] && !ink[i] && dist[i] > 1, step = Math.max(1, Math.floor(Math.sqrt(n / 8000))), sample = [];
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const i = y * w + x; if (solid(i)) sample.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]); }
    // (more colours are looked for than the card can hold: with exactly as many, two that are alike, a tan tunic and skin, are
    // blended into one to make room for a scrap of white. Which ones the card keeps is settled later, by area, unblended.)
    let cen = someColours(sample, K + 5).pal; const cls = new Int8Array(n).fill(-1), near = c => { let b = 0; for (let j = 1; j < cen.length; j++) if (d2(c, cen[j]) < d2(c, cen[b])) b = j; return b; };
    let same = cen.map((c, j) => j);
    if (photo && sample.length) {
      // one marker makes several shades of its colour: two colours of the same hue, both properly coloured, are one colour
      // whatever their lightness (light blue and dark blue are "the blue"); so are two greys.
      const hue = c => [c[0] - c[1], (c[0] + c[1]) / 2 - c[2]], sat = c => { const q = hue(c); return Math.hypot(q[0], q[1]); };
      const cnt = cen.map(() => 0), sum = cen.map(() => [0, 0, 0]); sample.forEach(c => { const j = near(c); cnt[j]++; sum[j][0] += c[0]; sum[j][1] += c[1]; sum[j][2] += c[2]; });
      const find = j => { while (same[j] !== j) j = same[j]; return j; };
      for (let i = 0; i < cen.length; i++) for (let j = i + 1; j < cen.length; j++) { const a = hue(cen[i]), b = hue(cen[j]), si = sat(cen[i]), sj = sat(cen[j]);
        const alike = si > 28 && sj > 28 ? Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.45 * Math.max(si, sj) + 12 : si <= 28 && sj <= 28 && Math.abs(lum(cen[i]) - lum(cen[j])) < 60;
        if (alike) same[find(j)] = find(i); }
      const tot = cen.map(() => [0, 0, 0, 0]); cen.forEach((c, j) => { const g = find(j); tot[g][0] += sum[j][0]; tot[g][1] += sum[j][1]; tot[g][2] += sum[j][2]; tot[g][3] += cnt[j]; });
      // the colour the group is shown in: its strongest shade that has any real share of it (the marker's own colour), not
      // the average, which the paper showing through and the pen beside it have dulled
      const members = cen.map(() => []); sample.forEach(c => { members[find(near(c))].push(c); });
      const strong = members.map(m => { if (!m.length) return null; m.sort((p, q) => sat(q) - sat(p)); const top = m.slice(0, Math.max(1, Math.round(m.length * 0.35))); return [0, 1, 2].map(k => top.reduce((t, v) => t + v[k], 0) / top.length); });
      const mixed = cen.map((c, j) => { const g = find(j), t = tot[g]; if (!t[3]) return c;
        return strong[g] && sat(strong[g]) > 28 ? strong[g] : [t[0] / t[3], t[1] / t[3], t[2] / t[3]]; }); same = same.map((v, j) => find(j));
      const orig = cen; cen = orig.map((c, j) => mixed[j]);
      if (sample.length) for (let i = 0; i < n; i++) if (solid(i)) { const c = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]; let b = 0; for (let j = 1; j < orig.length; j++) if (d2(c, orig[j]) < d2(c, orig[b])) b = j; cls[i] = same[b]; }
    } else if (sample.length) for (let i = 0; i < n; i++) if (solid(i)) { const c = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]; cls[i] = near(c); }
    // the parts: touching pixels of one colour. A scrap of a few pixels is no part.
    const label = new Int32Array(n).fill(-1), col = [], area = [], mid = [], small = Math.max(8, Math.round(n / 30000));
    for (let s = 0; s < n; s++) {
      if (cls[s] < 0 || label[s] !== -1) continue;
      const id = col.length, st = [s], got = [s]; label[s] = id;
      while (st.length) nb(st.pop(), j => { if (cls[j] === cls[s] && label[j] === -1) { label[j] = id; st.push(j); got.push(j); } });
      if (got.length < small) got.forEach(j => { label[j] = -2; }); else { col.push(cen[cls[s]].slice()); area.push(got.length); let sx = 0, sy = 0; got.forEach(j => { sx += j % w; sy += (j - j % w) / w; }); mid.push([sx / got.length, sy / got.length]); }
    }
    // every other pixel of the drawing (lines, their edges, scraps) belongs to the part nearest it
    const owner = Int32Array.from(label); q = [];
    for (let i = 0; i < n; i++) if (owner[i] >= 0) q.push(i);
    while (q.length) { const nq = []; q.forEach(i => nb(i, j => { if (owner[j] < 0 && !out[j]) { owner[j] = owner[i]; nq.push(j); } })); q = nq; }
    // marks that stand alone: a small piece of pen line touching no other (an eye, a mouth, a lace, a button). iso[pixel] = which mark, or -1
    const iso = new Int32Array(n).fill(-1), seenInk = new Uint8Array(n); let marks = 0, drawn = 0, fx0 = w, fx1 = -1;
    for (let i = 0; i < n; i++) if (!out[i]) { drawn++; const x = i % w; if (x < fx0) fx0 = x; if (x > fx1) fx1 = x; }
    const nb8 = (i, f) => { const x = i % w; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const X = x + k, q = i + j * w + k; if ((j || k) && X >= 0 && X < w && q >= 0 && q < n) f(q); } };
    for (let s0 = 0; s0 < n; s0++) {
      if (!ink[s0] || seenInk[s0]) continue;
      const st = [s0], got = [s0]; seenInk[s0] = 1; let a = w, b = -1, c = h, d = -1, open = false;
      while (st.length) nb8(st.pop(), j => { if (ink[j] && !seenInk[j]) { seenInk[j] = 1; st.push(j); got.push(j); } });
      got.forEach(j => { const x = j % w, y = (j - x) / w; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; });
      const far = Math.max(2, Math.round((fx1 - fx0 + 1) * 0.015));
      for (let y = Math.max(0, c - far); y <= Math.min(h - 1, d + far) && !open; y++) for (let x = Math.max(0, a - far); x <= Math.min(w - 1, b + far); x++) if (out[y * w + x]) { open = true; break; }
      if (!open && got.length < drawn * 0.006 && Math.max(b - a, d - c) < (fx1 - fx0 + 1) * 0.14) { got.forEach(j => { iso[j] = marks; }); marks++; }
    }
    let ir = 0, ig = 0, ib = 0, ic = 0;
    for (let i = 0; i < n; i += step) if (ink[i]) { ir += data[i * 4]; ig += data[i * 4 + 1]; ib += data[i * 4 + 2]; ic++; }
    return (img._an = { key, w, h, ink, out, owner, col, area, mid, bg, iso, marks, photo, paper0, inkCol: photo ? [22, 22, 26] : ic ? [ir / ic, ig / ic, ib / ic] : [26, 24, 32] });      // a photographed pen is grey; it was meant black
  }

  // ---------- a standing figure: where its head ends, and a first guess at what each part is ----------
  // The figure's box, and the neck: the deepest waist in the top half of the figure.
  function figure(A) {
    if (A.fig !== undefined) return A.fig;
    const { w, h, out } = A, wid = new Int32Array(h), lo = new Int32Array(h).fill(w), hi = new Int32Array(h).fill(-1); let x0 = w, x1 = -1, y0 = -1, y1 = -1;
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) if (!out[y * w + x]) { wid[y]++; if (x < lo[y]) lo[y] = x; if (x > hi[y]) hi[y] = x; } if (wid[y]) { if (y0 < 0) y0 = y; y1 = y; if (lo[y] < x0) x0 = lo[y]; if (hi[y] > x1) x1 = hi[y]; } }
    if (y0 < 0) return (A.fig = null);
    const H = y1 - y0 + 1, r = Math.max(1, Math.round(H / 100)), sm = y => { let t = 0, c = 0; for (let j = y - r; j <= y + r; j++) if (j >= y0 && j <= y1) { t += wid[j]; c++; } return t / c; };
    // The neck is the deepest waist in the top half: the row that is narrowest against both what is widest above it and what
    // is widest in the stretch below it. (Just "the narrowest row near the top" finds the point of a wizard's hat.)
    let neck = -1, best = Infinity, widest = 0, deep = 0; const span = Math.round(H * 0.15), up = []; let m = 0;
    for (let y = y0; y <= y1; y++) { m = Math.max(m, sm(y)); up[y] = m; }
    for (let y = y0 + Math.round(H * 0.08); y <= y0 + Math.round(H * 0.5); y++) {
      const v = sm(y); let dn = 0; for (let j = y; j <= Math.min(y1, y + span); j++) dn = Math.max(dn, sm(j));
      const d = Math.min(up[y], dn) - v; if (d > deep) { deep = d; best = v; neck = y; }
    }
    if (neck < 0) { neck = y0; best = Infinity; }
    for (let y = y0; y < neck; y++) widest = Math.max(widest, sm(y));
    let a = w, b = -1; for (let y = y0; y <= neck; y++) if (wid[y]) { if (lo[y] < a) a = lo[y]; if (hi[y] > b) b = hi[y]; }
    // a head is there only if the figure really narrows to a neck and widens again below it
    let below = 0; for (let y = neck; y <= Math.min(y1, neck + Math.round(H * 0.15)); y++) below = Math.max(below, sm(y));
    const head = neck > y0 + 2 && best < widest * 0.9 && best < below * 0.9;
    return (A.fig = { x: x0, y: y0, w: x1 - x0 + 1, h: H, neck: head ? neck : -1, headX: (a + b) / 2, headW: b - a + 1 });
  }
  // What each uncoloured part of a standing figure probably is, from where it sits: one of
  // skin, hair, top, cloak, legs, leather. A first guess, made to be corrected by clicking.
  function guessParts(A) {
    const F = figure(A), what = A.col.map(() => null); if (!F) return what;
    const total = A.area.reduce((p, q) => p + q, 0) || 1, cx = F.x + F.w / 2, P = A.mid.map((m, id) => ({ id, xn: (m[0] - cx) / (F.w / 2), yn: (m[1] - F.y) / F.h, y: m[1], x: m[0], small: A.area[id] / total < 0.008 }));
    const inHead = F.neck >= 0 ? P.filter(p => p.y < F.neck) : [];
    let face = null, near = Infinity;                       // the face: the head part nearest the middle of the head, a little below half way
    inHead.forEach(p => { if (A.area[p.id] / total < 0.004) return; const d = (p.x - F.headX) ** 2 + (p.y - (F.y + (F.neck - F.y) * 0.6)) ** 2; if (d < near) { near = d; face = p; } });
    P.forEach(p => {
      const ax = Math.abs(p.xn); let r;
      if (inHead.includes(p)) r = !face || p === face || p.y > face.y ? 'skin' : 'hair';
      else if (F.neck >= 0 && p.y < F.neck + F.h * 0.04 && ax < 0.15) r = 'skin';                // the neck
      else if (p.yn > 0.76) r = 'leather';                                                      // boots
      else if (p.yn < 0.2) r = 'cloak';                                                         // hood and shoulders
      else if (p.small) r = 'leather';                                                          // belt, buckle, pouches, clasp
      else if (ax > 0.6 && p.yn > 0.4 && p.yn < 0.6) r = 'skin';                                // hands
      else if (p.yn < 0.34 && ax > 0.3) r = 'cloak';
      else if (p.yn < 0.52) r = 'top';                                                          // tunic and sleeves
      else r = 'legs';
      what[p.id] = r;
    });
    return what;
  }
  const ROLES = {                                           // what the guessed parts are coloured, hero by hero
    '': { skin: '#e0a878', hair: '#5a3a22', top: '#b8a070', cloak: '#3f7a48', legs: '#5a5470', leather: '#6a4428' },
    V: { skin: '#e0a878', hair: '#6a4426', top: '#98a4b8', cloak: '#2f5fb0', legs: '#4a5068', leather: '#6a4428' },
    N: { skin: '#d9a070', hair: '#3a2c40', top: '#4a5a54', cloak: '#2f8a50', legs: '#3c3848', leather: '#5a3c2a' },
    K: { skin: '#e6b890', hair: '#d8d0c0', top: '#6a4aa0', cloak: '#d8a820', legs: '#4a3a6a', leather: '#6a4428' },
    T: { skin: '#c88a5a', hair: '#8a4a20', top: '#7c8c64', cloak: '#b03a30', legs: '#5a5048', leather: '#4a3222' },
  };

  function convertRegions(img, opt) {
    const A = analyse(img, opt), K = Math.max(1, Math.min(6, (opt.colours || 3) - 1)), capW = opt.capW || 40, capH = opt.capH || 48;
    const maxW = Math.max(1, Math.min(capW, opt.maxW || capW)), maxH = Math.max(1, Math.min(capH, opt.maxH || capH));
    const cover = opt.cover == null ? 0.35 : opt.cover, lineT = opt.lineT == null ? 0.5 : opt.lineT, iw = img.w;
    // the colour of each part: its own, or the one clicked into it; null = see-through
    const rc = A.col.map(c => c), filled = new Set(), roles = opt.roles ? (typeof opt.roles === 'string' ? ROLES[opt.roles] || ROLES[''] : opt.roles) : null;
    const what = roles ? guessParts(A) : null;
    // a drawing that is plainly coloured in keeps its white parts white (a white beard is not a part left uncoloured)
    let whiteA = 0, allA = 0; rc.forEach((c, id) => { allA += A.area[id]; if (d2(c, A.bg) < 45 * 45) whiteA += A.area[id]; });
    if (roles && whiteA >= allA * 0.6) rc.forEach((c, id) => { if (d2(c, A.bg) < 45 * 45 && what[id] && roles[what[id]]) rc[id] = unhex(roles[what[id]]); });
    (opt.fills || []).forEach(f => { const x = Math.round(f.x), y = Math.round(f.y); if (x < 0 || y < 0 || x >= img.w || y >= img.h) return; const id = A.owner[y * iw + x]; if (id >= 0) { rc[id] = f.col ? unhex(f.col) : null; filled.add(id); } });
    // at most K colours among the parts
    // (the K that cover the most of the drawing are kept as they are; a part in any other colour takes the nearest of those.
    // Colours are never blended: a blend of the cloak's green and the tunic's red is nobody's colour.)
    const ids = [], kinds = [];
    rc.forEach((c, id) => { if (!c) return; ids.push(id); let k = kinds.find(q => d2(q.c, c) < SAME); if (!k) kinds.push(k = { c, area: 0 }); k.area += A.area[id]; });
    kinds.sort((p, q) => q.area - p.area);
    const P = kinds.length ? kinds.slice(0, K).map(k => k.c) : [[255, 255, 255]], pi = new Int8Array(rc.length).fill(-1);
    ids.forEach(id => { let b = 0; for (let j = 1; j < P.length; j++) if (d2(rc[id], P[j]) < d2(rc[id], P[b])) b = j; pi[id] = b; });
    const gone = i => A.out[i] || (A.owner[i] >= 0 && pi[A.owner[i]] < 0);      // paper outside, or a part made see-through
    let crop = opt.crop;
    if (!crop) { let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1; for (let y = 0; y < img.h; y++) for (let x = 0; x < iw; x++) if (!gone(y * iw + x)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } crop = x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }; }
    const pal0 = [hex(A.inkCol)].concat(P.map(hex));
    if (!crop) return { rows: ['.'], pal: pal0.slice(0, opt.colours ? 2 : 3), w: 1, h: 1, crop: null, empty: true, an: A, filled, partColour: rc };
    crop = { x: Math.max(0, Math.round(crop.x)), y: Math.max(0, Math.round(crop.y)), w: Math.round(crop.w), h: Math.round(crop.h) };
    crop.w = Math.max(1, Math.min(img.w - crop.x, crop.w)); crop.h = Math.max(1, Math.min(img.h - crop.y, crop.h));
    const wide = Math.max(1, Math.min(2, opt.stretch || 1)), F = opt.crop ? null : figure(A), big = F && F.neck > crop.y + 2 && F.neck < crop.y + crop.h * 0.4 ? Math.max(1, Math.min(2.5, opt.head || 1)) : 1;
    // The squares. With a bigger head (opt.head) the picture is not shrunk evenly: the rows above the neck get "big" times
    // their share of the height (but no more than 36 % of it: a drawing that already has a big head is left nearly as it is) and the head is widened to match, so a face has squares enough for eyes and a mouth;
    // the body below gives up the rows. This is how small game characters are drawn.
    const hh = big > 1 ? F.neck - crop.y : 0, s = Math.min(maxW / (crop.w * wide), maxH / crop.h), h = Math.max(1, Math.min(maxH, Math.round(crop.h * s)));
    const hr = big > 1 ? Math.max(2, Math.min(h - 2, Math.max(Math.round(hh * s), Math.min(Math.round(hh * s * big), Math.round(h * 0.36))))) : 0, kh = hr ? hr / hh : 0;           // rows of head, and squares to a pixel in the head
    const bodyW = crop.w * wide * s, headW = hr ? Math.min(maxW, F.headW * kh) : 0, w = Math.max(1, Math.min(maxW, Math.round(Math.max(bodyW, headW))));
    const kb = Math.min(w, bodyW) / crop.w, bx = (w - crop.w * kb) / 2, hx = hr ? Math.max(0, Math.min(w - F.headW * kh, bx + (F.headX - crop.x) * kb - F.headW * kh / 2)) : 0;
    const rowY = y => y < hr ? crop.y + y / kh : crop.y + hh + (y - hr) * (crop.h - hh) / (h - hr);
    const colX = (x, y) => y < hr ? F.headX - F.headW / 2 + (x - hx) / kh : crop.x + (x - bx) / kb;
    const N = w * h, share = new Float32Array(N), edge = new Uint8Array(N), fill = new Int8Array(N).fill(-1), dots = [];        // dots: for each lone mark, how much of it lies in which square
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx0 = colX(x, y), fx1 = colX(x + 1, y), x0 = Math.max(crop.x, Math.floor(fx0)), x1 = Math.min(crop.x + crop.w, Math.max(x0 + 1, Math.floor(fx1)));
      const y0 = Math.max(crop.y, Math.floor(rowY(y))), y1 = Math.min(crop.y + crop.h, Math.max(y0 + 1, Math.floor(rowY(y + 1))));
      let n = Math.max(1, Math.floor(fx1) - Math.floor(fx0)) * (y1 - y0), f = 0, k = 0; const v = P.map(() => 0);
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const p = j * iw + i; if (gone(p)) continue; f++; if (A.ink[p]) { k++; const m = A.iso[p]; if (m >= 0) { const o = dots[m] || (dots[m] = {}), q = y * w + x; o[q] = (o[q] || 0) + 1; } } if (A.owner[p] >= 0) v[pi[A.owner[p]]]++; }
      if (n < 1) n = 1;
      if (!f || f / n < cover) continue;
      let b = 0, b2 = -1; for (let j = 1; j < v.length; j++) if (v[j] > v[b]) b = j;
      for (let j = 0; j < v.length; j++) if (j !== b && (b2 < 0 || v[j] > v[b2])) b2 = j;
      const i = y * w + x; fill[i] = v[b] ? b : -2; share[i] = k / n;
      edge[i] = (n - f) / n > 0.1 || (b2 >= 0 && v[b2] / f > 0.2) ? 1 : 0;          // two colours meet here, or the drawing ends
    }
    // Which squares stay pen line. Where two colours meet, the change of colour already shows the edge, and round the outside
    // the puck draws its own outline: a line is kept there only if it fills the square (lineT). A line inside one colour
    // (an eye, a mouth, a fold, the gap between two legs) is all there is to show the thing, so it is kept when it is merely
    // the darkest square of its neighbourhood, one square thick: the way PixelOE keeps a thin outline through a shrink.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {                    // ...and so is a square beside another colour or beside nothing
      const i = y * w + x; if (fill[i] < 0 || edge[i] === 1) continue;
      for (let j = -1; j <= 1 && !edge[i]; j++) for (let k = -1; k <= 1; k++) { const X = x + k, Y = y + j, o = X < 0 || Y < 0 || X >= w || Y >= h ? -1 : fill[Y * w + X]; if (o !== fill[i] && o !== -2) { edge[i] = 2; break; } }
    }
    // A lone mark is kept whatever its size: the square holding most of it, and any square holding nearly as much (a mouth is
    // two or three squares wide). Shrinking by area would lose every eye; PixelOE makes the same exception for small dark detail.
    const mark = new Int32Array(N).fill(-1);
    if (opt.marks !== false && lineT <= 1) dots.forEach((o, m) => { let top = 0; for (const q in o) top = Math.max(top, o[q]); for (const q in o) if (o[q] >= top * 0.6 && fill[q] >= 0) mark[q] = m; });
    for (let y = 0; y < hr - 1; y++) for (let x = 0; x < w; x++) { const i = y * w + x, j = i + w; if (mark[i] >= 0 && mark[j] >= 0 && mark[i] !== mark[j]) mark[i] = -1; }      // a brow sitting on an eye: the eye is kept
    // The eyes, for the puck to blink: two lone marks in the head, each no wider than tall (a brow or a mouth is wide), at
    // about the same height. { x, y, w, h } in squares of this picture, left eye first; null if no such pair is found.
    let eyes = null;
    if (hr) {
      const cand = [];
      dots.forEach(o => { let top = 0, x0 = w, x1 = -1, y0 = h, y1 = -1, n = 0, cells = 0; for (const q in o) top = Math.max(top, o[q]);
        for (const q in o) if (o[q] >= top * 0.3 && fill[q] >= 0) { const x = q % w, y = (q - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; n += o[q]; cells++; }
        if (x1 >= 0 && cells < (x1 - x0 + 1) * (y1 - y0 + 1) * 0.75) return;                    // a ring round something (a brow drawn in outline, a monocle) is not an eye: an eye is solid
        if (x1 >= 0 && y1 < hr && x1 - x0 + 1 <= (y1 - y0 + 1) * 1.6 + 0.5 && x1 - x0 + 1 <= 15 && y1 - y0 + 1 <= 15) cand.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n }); });
      let best = 0;
      for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) {
        const a = cand[i], b = cand[j], tall = Math.max(a.h, b.h);
        if (Math.abs(a.y + a.h / 2 - b.y - b.h / 2) > Math.max(1, tall * 0.6) || Math.abs(a.x - b.x) < Math.max(a.w, b.w) + 1 || Math.min(a.n, b.n) < Math.max(a.n, b.n) * 0.4) continue;
        if (a.n + b.n > best) { best = a.n + b.n; eyes = (a.x < b.x ? [a, b] : [b, a]).map(e => ({ x: e.x, y: e.y, w: e.w, h: e.h })); }
      }
    }
    const featT = opt.featT == null ? 0.4 : opt.featT, sh = (x, y) => x < 0 || y < 0 || x >= w || y >= h || edge[y * w + x] ? 0 : share[y * w + x];
    let grid = [];
    for (let y = 0; y < h; y++) { const row = []; for (let x = 0; x < w; x++) {
      const i = y * w + x, v = share[i];
      if (fill[i] === -1) { row.push('.'); continue; }
      let line = fill[i] === -2 || v >= lineT || mark[i] >= 0;
      if (!line && !edge[i] && lineT <= 1 && v >= featT) line = (v >= sh(x - 1, y) && v > sh(x + 1, y)) || (v >= sh(x, y - 1) && v > sh(x, y + 1));
      row.push(line ? (v >= lineT || fill[i] === -2 || mark[i] >= 0 ? 'A' : 'a') : 'bcdefg'[fill[i]]);
    } grid.push(row); }
    // a kept thin line shorter than opt.minLine squares (default 4; in the head 1) is a scrap of a fold, not a feature: back to its colour
    const minLine = opt.minLine == null ? 4 : opt.minLine, seen = new Uint8Array(N);
    for (let s0 = 0; s0 < N; s0++) {
      if (seen[s0] || grid[(s0 - s0 % w) / w][s0 % w] !== 'a') continue;
      const st = [s0], got = [s0]; seen[s0] = 1;
      while (st.length) { const i = st.pop(), x = i % w, y = (i - x) / w; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const X = x + k, Y = y + j, q = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[q] && grid[Y][X] === 'a') { seen[q] = 1; st.push(q); got.push(q); } } }
      if (got.length < minLine && !got.some(i => (i - i % w) / w < hr)) got.forEach(i => { grid[(i - i % w) / w][i % w] = 'bcdefg'[fill[i]]; });
    }
    grid = grid.map(r => r.map(c => c === 'A' ? 'a' : c));
    if (opt.despeckle) grid = despeckle(grid);
    const used = pal0.map((c, j) => j === 0 || grid.some(r => r.includes('abcdefg'[j]))), keep = pal0.map((c, j) => j).filter(j => used[j]), to = {};
    keep.forEach((j, i) => { to['abcdefg'[j]] = 'abcdefg'[i]; });
    const pal = keep.map(j => pal0[j]); while (pal.length < (opt.colours ? 1 : 3)) pal.push(['#000000', '#808080', '#ffffff'][pal.length]);
    return { rows: grid.map(r => r.map(c => to[c] || '.').join('')), pal, w, h, crop, an: A, filled, partColour: rc, what, headRows: hr, eyes };
  }

  // a square with no like neighbour beside, above or below it takes the commonest of its neighbours
  function despeckle(grid) {
    const h = grid.length, w = grid[0].length, at = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? '.' : grid[y][x];
    return grid.map((row, y) => row.map((c, x) => {
      const nb = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)];
      if (nb.includes(c)) return c;
      const n = {}; let best = c, top = 0; nb.forEach(k => { n[k] = (n[k] || 0) + 1; if (n[k] > top) { top = n[k]; best = k; } });
      return top >= 2 ? best : c;
    }));
  }

  // cut away empty rows and columns round the art; returns { rows, left, top }: how much came off the left and the top
  function trim(rows) {
    const h = rows.length, w = rows[0].length; let x0 = w, x1 = -1, y0 = h, y1 = -1;
    rows.forEach((r, y) => { for (let x = 0; x < w; x++) if (r[x] !== '.') { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } });
    if (x1 < 0) return { rows: ['.'], left: 0, top: 0 };
    // (any letter but '.' counts as drawn)
    return { rows: rows.slice(y0, y1 + 1).map(r => r.slice(x0, x1 + 1)), left: x0, top: y0 };
  }

  // the largest grid, no taller than opt.maxH, whose art block is no longer than maxBytes. size(rows, pal) gives the bytes.
  function convertToFit(img, opt, maxBytes, size) {
    let o = Object.assign({}, opt), r = convert(img, o), shrunk = false;
    while (!r.empty && size(r.rows, r.pal) > maxBytes && r.h > 4) { o.maxH = r.h - 1; o.maxW = Math.min(o.maxW || opt.capW || 40, r.w); r = convert(img, o); shrunk = true; }
    r.shrunk = shrunk;
    return r;
  }

  // ---------- detailed first, then worked back to what the card holds ----------
  // Stage 1, the master: the drawing made into squares three times finer than the puck shows (up to 132 x 162), where a pen
  // line is about a square wide and every outline, fold, buckle and eye can be kept as drawn.
  // Stage 2, the reduction: each 3 x 3 block of the master becomes one square, by what matters and not by what is commonest:
  //   - a part too small to win any block (a buckle, a clasp, a cuff) still gets the square it mostly lies in;
  //   - a lone mark (an eye, a mouth) always keeps a square;
  //   - a line is kept one square thick where it runs, and ranked: inside one colour (a fold, the gap between two legs) above
  //     between two colours (the change of colour shows that edge anyway); at the outside it is dropped, the puck draws its own.
  // Stage 3, the fit: if that is more bytes than the card has, detail is taken back out least important first (short lines
  // between colours, then longer ones, then short lines inside a colour...) and only as a last resort is the picture made smaller.
  // opt as for convert(); size(rows, pal) gives the bytes. Returns the reduced art plus .master { rows, pal, w, h } and .kept / .lines.
  const F3 = 3;
  function convertDetailed(img, opt, maxBytes, size) {
    opt = opt || {};
    const capW = opt.capW || 44, capH = opt.capH || 54, tryH = Math.max(4, Math.min(capH, opt.maxH || capH));
    let out = null;
    for (let H = tryH; H >= 4; H--) {
      const M = convertRegions(img, Object.assign({}, opt, { capW: capW * F3, capH: capH * F3, maxH: H * F3, maxW: (opt.maxW || capW) * F3, lineT: opt.masterLine == null ? 0.34 : opt.masterLine, featT: 0.2, minLine: 1, despeckle: false }));
      if (M.empty) return Object.assign(M, { master: null });
      out = reduce(M, opt, maxBytes, size); out.shrunk = H < tryH; out.master = { rows: M.rows, pal: M.pal, w: M.w, h: M.h };
      ['crop', 'an', 'filled', 'partColour', 'what'].forEach(k => { out[k] = M[k]; });
      if (out.fits) break;
    }
    return out;
  }
  function reduce(M, opt, maxBytes, size) {
    const W = M.w, H = M.h, w = Math.ceil(W / F3), h = Math.ceil(H / F3), L = 'abcdefg', nc = M.pal.length, N = w * h;
    const m = (x, y) => x < 0 || y < 0 || x >= W || y >= H ? -1 : L.indexOf(M.rows[y][x]);            // -1 nothing, 0 line, 1.. colour
    const fill = new Int8Array(N).fill(-1), lineN = new Uint8Array(N), cnt = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = new Array(nc).fill(0); let e = 0;
      for (let j = 0; j < F3; j++) for (let i = 0; i < F3; i++) { const v = m(x * F3 + i, y * F3 + j); if (v < 0) e++; else c[v]++; }
      cnt.push(c); if (e >= 5) continue;
      let b = 0; for (let k = 1; k < nc; k++) if (c[k] > c[b] || b === 0) { if (c[k] > 0 && (b === 0 || c[k] > c[b])) b = k; }
      fill[y * w + x] = b; lineN[y * w + x] = c[0];                                                    // b = 0: nothing but line here
    }
    // parts of the master, colour by colour (touching squares); one that won no block takes the block most of it lies in
    const seen = new Uint8Array(W * H), win = new Int32Array(N).fill(-1);
    for (let s0 = 0; s0 < W * H; s0++) {
      const v0 = m(s0 % W, (s0 - s0 % W) / W); if (seen[s0] || v0 < 1) continue;
      const st = [s0], got = [s0]; seen[s0] = 1;
      while (st.length) { const i = st.pop(), x = i % W, y = (i - x) / W; [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([a, b]) => { const X = x + a, Y = y + b, q = Y * W + X; if (m(X, Y) === v0 && !seen[q]) { seen[q] = 1; st.push(q); got.push(q); } }); }
      if (got.length < 4) continue;
      const per = {}; let has = false;
      got.forEach(i => { const x = i % W, y = (i - x) / W, q = ((y / F3) | 0) * w + ((x / F3) | 0); per[q] = (per[q] || 0) + 1; });
      for (const q in per) if (fill[q] === v0) { has = true; break; }
      if (has) continue;
      let best = -1; for (const q in per) if (fill[q] >= 0 && (best < 0 || per[q] > per[best])) best = +q;
      if (best >= 0 && per[best] >= 3 && (win[best] < 0 || per[best] > win[best])) { win[best] = per[best]; fill[best] = v0; }
    }
    // lines of the master, piece by piece: a small piece touching nothing outside is a lone mark
    const ls = new Uint8Array(W * H), mark = new Int32Array(N), markSize = [0], markFlat = [false];          // mark[block] = which lone mark (1..), 0 none
    for (let s0 = 0; s0 < W * H; s0++) {
      if (ls[s0] || m(s0 % W, (s0 - s0 % W) / W) !== 0) continue;
      const st = [s0], got = [s0]; ls[s0] = 1; let x0 = W, x1 = -1, y0 = H, y1 = -1, open = false;
      while (st.length) { const i = st.pop(), x = i % W, y = (i - x) / W; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b, q = Y * W + X, v = m(X, Y); if (v < 0) open = true; else if (v === 0 && !ls[q]) { ls[q] = 1; st.push(q); got.push(q); } } }
      got.forEach(i => { const x = i % W, y = (i - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; });
      if (open || got.length > 48 || Math.max(x1 - x0, y1 - y0) > 9) continue;
      // the mark at the card's size: as many squares as its width and height come to (an eye one by two, a mouth three by one),
      // set where its middle is, so that two eyes drawn alike come out alike
      let sx = 0, sy = 0; got.forEach(i => { sx += i % W; sy += (i - i % W) / W; });
      const nx = Math.max(1, Math.round((x1 - x0 + 1) / 3.5)), ny = Math.max(1, Math.round((y1 - y0 + 1) / 3.5)), bx = Math.round((sx / got.length + 0.5) / F3 - nx / 2), by = Math.round((sy / got.length + 0.5) / F3 - ny / 2);
      markSize.push(got.length); markFlat.push(y1 - y0 + 1 <= 4 && x1 - x0 > y1 - y0);
      for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) { const X = bx + a, Y = by + b, q = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && fill[q] >= 0 && markSize[mark[q]] < got.length) mark[q] = markSize.length - 1; }
    }
    // a flat mark sitting just above one that is not flat is a brow over an eye: there is room for the eye only
    for (let i = 0; i < N; i++) { if (!mark[i]) continue; const x = i % w, y = (i - x) / w; let brow = false;
      for (let b = 1; b <= 2 && !brow; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b; if (X >= 0 && X < w && Y < h) { const o = mark[Y * w + X]; if (o > 0 && o !== mark[i] && markFlat[mark[i]] && !markFlat[o]) { brow = true; break; } } }
      if (brow) mark[i] = -mark[i]; }
    for (let i = 0; i < N; i++) if (mark[i] < 0) mark[i] = 0;
    const f = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? -1 : fill[y * w + x], ln = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : lineN[y * w + x];
    // each block a line runs through: what kind of line it is there. 1 inside one colour, 2 between colours, 0 at the outside (dropped)
    const kind = new Uint8Array(N), isL = new Uint8Array(N);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (fill[i] < 0) continue;
      if (fill[i] === 0) { isL[i] = 1; kind[i] = 9; continue; }                                        // all line: stays whatever happens
      if (mark[i]) { isL[i] = 1; kind[i] = 9; continue; }
      const v = lineN[i]; if (v < 3) continue;
      if (!((v >= ln(x - 1, y) && v > ln(x + 1, y)) || (v >= ln(x, y - 1) && v > ln(x, y + 1)))) continue;        // one square thick
      let outside = false, two = false;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = f(x + a, y + b); if (q < 0) outside = true; else if (q > 0 && q !== fill[i]) two = true; }
      if (outside) { if (v >= 7) { isL[i] = 1; kind[i] = 9; } continue; }
      isL[i] = 1; kind[i] = two ? 2 : 1;
    }
    // the pieces of kept line, for ranking
    const piece = new Int32Array(N).fill(-1), pieces = [];
    for (let s0 = 0; s0 < N; s0++) {
      if (!isL[s0] || kind[s0] === 9 || piece[s0] >= 0) continue;
      const st = [s0], got = [s0], id = pieces.length; piece[s0] = id; let k1 = 0;
      while (st.length) { const i = st.pop(), x = i % w, y = (i - x) / w; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b, q = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && isL[q] && kind[q] !== 9 && piece[q] < 0) { piece[q] = id; st.push(q); got.push(q); } } }
      got.forEach(i => { if (kind[i] === 1) k1++; });
      pieces.push({ cells: got, inner: k1 / got.length >= 0.5, n: got.length });
    }
    // least important first: short lines between colours, long ones, then short lines inside a colour, long ones
    const order = pieces.map((p, i) => i).sort((a, b) => (pieces[a].inner - pieces[b].inner) || (pieces[a].n - pieces[b].n));
    const minLine = opt.minLine == null ? 2 : opt.minLine; let from = 0;
    while (from < order.length && !pieces[order[from]].inner && pieces[order[from]].n < minLine) from++;
    const offAll = new Uint8Array(pieces.length); pieces.forEach((p, i) => { if (p.n < minLine) offAll[i] = 1; });
    const build = cut => {
      const off = Uint8Array.from(offAll); for (let i = 0; i < cut; i++) off[order[i]] = 1;
      let grid = []; for (let y = 0; y < h; y++) { const row = []; for (let x = 0; x < w; x++) { const i = y * w + x; row.push(fill[i] < 0 ? '.' : fill[i] === 0 || (isL[i] && (kind[i] === 9 || !off[piece[i]])) ? 'a' : L[fill[i]]); } grid.push(row); }
      const used = M.pal.map((c, j) => j === 0 || grid.some(r => r.includes(L[j]))), keep = M.pal.map((c, j) => j).filter(j => used[j]), to = {};
      keep.forEach((j, i) => { to[L[j]] = L[i]; });
      return { rows: grid.map(r => r.map(c => to[c] || '.').join('')), pal: keep.map(j => M.pal[j]), kept: pieces.length - off.reduce((p, q) => p + q, 0) };
    };
    // opt.lines (0 to 1, default 1): the share of the inner lines to keep at most, best first. A drawing full of folds reads better with fewer.
    const least = Math.round((1 - Math.max(0, Math.min(1, opt.lines == null ? 1 : opt.lines))) * order.length);
    let cut = least, r = build(least);
    if (size && maxBytes) { let lo = least, hi = order.length; if (size(r.rows, r.pal) > maxBytes) { while (lo < hi) { const mid = (lo + hi) >> 1; if (size(build(mid).rows, build(mid).pal) <= maxBytes) hi = mid; else lo = mid + 1; } cut = lo; r = build(cut); } }
    r.fits = !size || !maxBytes || size(r.rows, r.pal) <= maxBytes; r.w = w; r.h = h; r.lines = pieces.length; r.headRows = Math.round((M.headRows || 0) / F3);
    return r;
  }

  // ---------- a monster for a standee: a clean shape with an unbroken outline ----------
  // A standee figure is cut out along its own edge, so what matters is a tidy silhouette, an outline one square thick all
  // the way round, and flat colours inside. The other converters decide each square from the pen line that happens to fall
  // in it, which leaves a thick marker outline broken wherever it straddles two squares. Here the shape is settled first:
  //   1. a square belongs to the figure if at least half of it is drawing (line or colour);
  //   2. its colour is the colour most of its coloured pixels have; a square that is mostly pen is line;
  //   3. if the drawing has an outline round it, every square on the edge of the figure is line: unbroken by construction;
  //   4. a coloured part too small to win a square (a heart, an eye's glint) still gets the square it mostly lies in;
  //   5. a lone square that matches none of its neighbours takes theirs.
  // opt: maxH (squares high), capW, colours (the line colour and up to that many in all), cover (default 0.5).
  function convertFigure(img, opt) {
    opt = opt || {};
    const A = analyse(img, opt), K = Math.max(1, Math.min(6, (opt.colours || 4) - 1)), iw = img.w, n = img.w * img.h;
    let x0 = iw, y0 = img.h, x1 = -1, y1 = -1; for (let i = 0; i < n; i++) if (!A.out[i]) { const x = i % iw, y = (i - x) / iw; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return { rows: ['.'], pal: ['#000000'], w: 1, h: 1, empty: true, an: A };
    const cw = x1 - x0 + 1, chh = y1 - y0 + 1, maxH = Math.max(4, opt.maxH || 24), maxW = Math.max(4, opt.capW || maxH), sc = Math.min(maxW / cw, maxH / chh), w = Math.max(1, Math.round(cw * sc)), h = Math.max(1, Math.round(chh * sc));
    // the colours: those that cover the most are kept as they are; the rest take the nearest of them
    let kinds = []; A.col.forEach((c, id) => { let k = kinds.find(q => d2(q.c, c) < SAME); if (!k) kinds.push(k = { c, area: 0 }); k.area += A.area[id]; });
    kinds.sort((p, q) => q.area - p.area);
    if (A.photo) { const w8 = k => k.area * (Math.hypot(k.c[0] - k.c[1], (k.c[0] + k.c[1]) / 2 - k.c[2]) > 40 ? 6 : 1); kinds.sort((p, q) => w8(q) - w8(p)); }      // a small red heart outranks a larger patch of grey
    // in a photograph, a little grey is not a colour of the drawing: it is where pen and colour ran together, or a glint
    const allArea = kinds.reduce((p, q) => p + q.area, 0) || 1, satOf = c => Math.hypot(c[0] - c[1], (c[0] + c[1]) / 2 - c[2]);
    if (A.photo && kinds.length > 1) { const real = kinds.filter(k => !(satOf(k.c) <= 30 && k.area < allArea * 0.12)); if (real.length) kinds = real; }
    const P = kinds.length ? kinds.slice(0, K).map(k => k.c) : [[255, 255, 255]], rare = P.map((c, j) => kinds[j] && kinds[j].area < allArea * 0.08);
    // A part in a grey that is not one of the kept colours is the soft edge of the pen (the camera and the marker's grain
    // leave a grey rim on every line): it counts as line. It must not go to "the nearest colour", which made the heart's red
    // spread along the outline.
    const pi = A.col.map(c => { if (A.photo && satOf(c) <= 30 && lum(c) < 215 && !P.some(q => d2(q, c) < SAME)) return -9; let b = 0; for (let j = 1; j < P.length; j++) if (d2(c, P[j]) < d2(c, P[b])) b = j; return b; });
    const N = w * h, fill = new Int8Array(N).fill(-1), ink = new Float32Array(N), votes = [], cover = opt.cover == null ? 0.5 : opt.cover;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px0 = x0 + Math.floor(x * cw / w), px1 = Math.max(px0 + 1, x0 + Math.floor((x + 1) * cw / w)), py0 = y0 + Math.floor(y * chh / h), py1 = Math.max(py0 + 1, y0 + Math.floor((y + 1) * chh / h));
      let tot = 0, on = 0, k = 0; const v = P.map(() => 0);
      for (let j = py0; j < py1; j++) for (let i = px0; i < px1; i++) { const p = j * iw + i; tot++; if (A.out[p]) continue; on++; if (A.ink[p]) k++; else if (A.owner[p] >= 0) { const j = pi[A.owner[p]]; if (j === -9) k++; else v[j]++; } }
      const q = y * w + x; votes.push(v); ink[q] = k / tot;
      if (on / tot < cover) continue;
      let b = 0; for (let j = 1; j < v.length; j++) if (v[j] > v[b]) b = j;
      // a small part of the drawing (a heart, a gem) is easily swallowed by the line drawn round it: where a rare colour
      // has a fair share of a square, the square is that colour
      let r = -1; for (let j = 0; j < v.length; j++) if (rare[j] && v[j] / tot >= 0.22 && (r < 0 || v[j] > v[r])) r = j;
      fill[q] = r >= 0 ? r : k / tot >= 0.5 || !v[b] ? -2 : b;        // -2: line
    }
    // The figure is one thing. Scraps that stand apart from it (the edge of a shadow, a mark on the paper, the table beyond
    // the sheet) are taken away: the largest piece is kept, and any other at least a fifth of its size.
    { const lab = new Int32Array(N).fill(-1), sizes = []; for (let q0 = 0; q0 < N; q0++) { if (fill[q0] === -1 || lab[q0] >= 0) continue; const id = sizes.length, st = [q0]; lab[q0] = id; let cnt = 0;
        while (st.length) { const q = st.pop(), x = q % w, y = (q - x) / w; cnt++; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, p = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && fill[p] !== -1 && lab[p] < 0) { lab[p] = id; st.push(p); } } }
        sizes.push(cnt); }
      const big = Math.max(0, ...sizes); for (let q = 0; q < N; q++) if (lab[q] >= 0 && sizes[lab[q]] < big * 0.2) fill[q] = -1; }
    const at = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? -1 : fill[y * w + x], edge = (x, y) => at(x - 1, y) === -1 || at(x + 1, y) === -1 || at(x, y - 1) === -1 || at(x, y + 1) === -1;
    // has the drawing an outline? Then the squares on the figure's edge are, on the whole, a good part pen.
    let eN = 0, eInk = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y) !== -1 && edge(x, y)) { eN++; eInk += ink[y * w + x]; }
    const outlined = opt.outline != null ? !!opt.outline : eN > 0 && eInk / eN > 0.22;
    if (outlined) { const mark = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y) !== -1 && edge(x, y)) mark.push(y * w + x); mark.forEach(q => { fill[q] = -2; }); }
    // The colours shown are the drawing's own. Dividing the paper's colour out, channel by channel, made the paper white but
    // also bent every hue (cream paper turns a marker blue toward green): for the palette the bend is undone, and the
    // colour is only brightened by as much as the paper was short of white.
    const shown = P.map(c => c);
    if (A.photo && A.paper0) { const mx = Math.max(A.paper0[0], A.paper0[1], A.paper0[2], 1); P.forEach((c, j) => { const top = Math.max(c[0], c[1], c[2]);          // and a marker's colour, which the camera washes out, is made a little stronger
        shown[j] = c.map((v, q) => Math.max(0, Math.min(255, (top - (top - v) * 1.25) * A.paper0[q] / mx))); }); }
    // a small coloured part keeps one square: the inside square (not the outline) where most of it lies
    P.forEach((c, j) => { if (fill.includes(j)) return; let best = -1, top = 0; for (let q = 0; q < N; q++) { if (fill[q] === -1) continue; const x = q % w, y = (q - x) / w; if (outlined && edge(x, y)) continue; if (votes[q][j] > top) { top = votes[q][j]; best = q; } }
      const cellPx = (cw / w) * (chh / h); if (best >= 0 && top >= cellPx * 0.2) fill[best] = j; });
    // lone squares of colour take their neighbours' (marker shading and scanner grain); line squares and guaranteed parts are left
    for (let pass = 0; pass < 2; pass++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = at(x, y); if (c < 0) continue;
      const nb = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].filter(v => v >= 0); if (nb.includes(c) || nb.length < 2) continue;
      let cnt = 0; fill.forEach(v => { if (v === c) cnt++; }); if (cnt <= 2) continue;                       // it is all there is of that colour: keep it
      const m = {}; let bestC = c, top = 0; nb.forEach(v => { m[v] = (m[v] || 0) + 1; if (m[v] > top) { top = m[v]; bestC = v; } }); if (top >= 2) fill[y * w + x] = bestC; }
    const usedCols = P.map((c, j) => fill.includes(j)), keep = P.map((c, j) => j).filter(j => usedCols[j]), L = 'bcdefg', to = {}; keep.forEach((j, i) => { to[j] = L[i]; });
    const rows = []; for (let y = 0; y < h; y++) { let r = ''; for (let x = 0; x < w; x++) { const v = fill[y * w + x]; r += v === -1 ? '.' : v === -2 ? 'a' : to[v]; } rows.push(r); }
    return { rows, pal: [hex(A.inkCol)].concat(keep.map(j => hex(shown[j]))), w, h, an: A, outlined, photo: A.photo };
  }

  // ---------- as fine as the card's bytes allow ----------
  // With the tight packing (tools/nfc_cards/pack_art.js) a card holds a picture finer than the puck's 46 x 56 squares. This
  // tries the finest first: three times finer (cell 2: a square is 2 screen pixels where a coarse one is 6), then twice
  // (cell 3), then one and a half (cell 4), and takes the first whose bytes fit; failing all, the 46 x 56 picture of
  // convertDetailed(). size(rows, pal) gives the packed bytes. The result carries .cell.
  // A fine picture is the "master" itself, lightly tidied: a lone square that matches none of its neighbours costs bytes
  // and is scanner grain more often than drawing.
  function tidy(rows) {
    const h = rows.length, w = rows[0].length, g = rows.map(r => r.split(''));
    for (let pass = 0; pass < 2; pass++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = g[y][x], nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => (g[y + b] || [])[x + a] || '.'), same = nb.filter(q => q === c).length;
      if (same > 1 || (same === 1 && c === 'a')) continue;
      const n = {}; let best = c, top = 0; nb.forEach(q => { n[q] = (n[q] || 0) + 1; if (n[q] > top) { top = n[q]; best = q; } });
      if (top >= 3 || (same === 0 && top >= 2)) g[y][x] = best;
    }
    return g.map(r => r.join(''));
  }
  function convertFine(img, opt, maxBytes, size) {
    opt = opt || {};
    const capW = opt.capW || 44, capH = opt.capH || 54, tryH = Math.max(4, Math.min(capH, opt.maxH || capH)), cells = opt.cells || [2, 3, 4];
    // at each fineness the lines are first tried thin (a square is line if half of it is pen: small things such as a buckle
    // stay open), then heavier (a third: fewer bytes)
    for (const cell of cells) for (const lt of opt.masterLine == null ? [0.5, 0.34] : [opt.masterLine]) {
      const F = 6 / cell, M = convertRegions(img, Object.assign({}, opt, { capW: Math.floor(capW * F), capH: Math.floor(capH * F), maxH: Math.floor(tryH * F), maxW: Math.floor((opt.maxW || capW) * F), lineT: lt, featT: 0.2, minLine: 1, despeckle: false }));
      if (M.empty) return Object.assign(M, { cell: 6 });
      M.rows = tidy(M.rows);
      if (size(M.rows, M.pal) <= maxBytes) { M.cell = cell; M.fits = true; return M; }
    }
    const r = convertDetailed(img, opt, maxBytes, size); r.cell = 6;
    return r;
  }

  return { convertFigure, convertFine, tidy, convertDetailed, convert, convertToFit, convertRegions, figure, guessParts, ROLES, trim, despeckle, paperMask, bounds, someColours };
});
