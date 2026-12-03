(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.getElementById('bg');
  const kind = document.body.dataset.bg;       // city | blueprint | siteplan | location
  // still drawing for reduced motion, and for phones in data-saver mode
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches || saveData;

  const el = (tag, attrs, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const r1 = n => Math.round(n * 10) / 10;
  const rng = seed => { let s = seed; return () => (s = s * 16807 % 2147483647) / 2147483647; };
  // the same cell always gets the same number, whatever the screen size
  const hash = (a, b, s) => {
    let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const seg = (x1, y1, x2, y2) => `M${r1(x1)} ${r1(y1)}L${r1(x2)} ${r1(y2)}`;
  // dark mode: every car gets a warm glow and a headlight beam (hidden by CSS in light mode)
  const lights = (L, len, hw, rad) => {
    const g = el('g', { class: 'beam' }, L.mid);
    if (rad) el('circle', { r: rad, fill: 'url(#halog)' }, g);
    el('path', { d: `M0 0L${len} ${-hw}L${len} ${hw}Z`, fill: 'url(#beamg)' }, g);
    return g;
  };
  const aim = (g, x, y, deg, hidden) => {
    g.setAttribute('transform', `translate(${r1(x)} ${r1(y)}) rotate(${deg})`);
    g.style.visibility = hidden ? 'hidden' : '';
  };

  let W = 0, H = 0, VX = 0, scene = null, spot = null;
  // VX: where the drawing starts. About, Services and Contact keep their text in a solid
  // left column (min(60rem, 64vw), see style.css), so the drawing lives to its right.

  // ---- the four drawings ----
  // Every scene draws its lines once. update() only touches what moves.
  // L.art: still lines (copied in orange under a spotlight that follows the pointer)
  // L.mid: lines that move, faded like the rest   L.top: details drawn at full strength

  // Home: isometric wireframe city
  function city(L) {
    const TW = Math.max(52, Math.min(100, W / 17)), TH = TW / 2, S = TW / 56, R = 6, M = 0.16;
    const ox = W / 2, oy = H / 2;
    const P = (x, y, z) => [ox + (x - y) * TW / 2, oy + (x + y) * TH / 2 - z];
    const pt = (x, y, z) => { const q = P(x, y, z); return r1(q[0]) + ' ' + r1(q[1]); };
    const K = Math.ceil((W / TW + (H + 200) / TH) / 2) + 3;
    const mod = a => ((a % R) + R) % R;
    let edges = '', dash = '';
    const cells = [];
    for (let i = -K; i < K; i++) for (let j = -K; j < K; j++) {
      const c = P(i + 0.5, j + 0.5, 0);
      if (c[0] < -70 || c[0] > W + 70 || c[1] < -30 || c[1] > H + 210) continue;
      const ri = mod(i) === 0, rj = mod(j) === 0;
      if (ri && rj) continue;
      if (ri) {
        edges += seg(...P(i, j, 0), ...P(i, j + 1, 0)) + seg(...P(i + 1, j, 0), ...P(i + 1, j + 1, 0));
        dash += seg(...P(i + 0.5, j + 0.2, 0), ...P(i + 0.5, j + 0.8, 0));
      } else if (rj) {
        edges += seg(...P(i, j, 0), ...P(i + 1, j, 0)) + seg(...P(i, j + 1, 0), ...P(i + 1, j + 1, 0));
        dash += seg(...P(i + 0.2, j + 0.5, 0), ...P(i + 0.8, j + 0.5, 0));
      } else {
        const u = hash(i, j, 1);
        if (u < 0.46) continue;                                   // empty plot
        if (u < 0.48) cells.push({ i, j, lot: true });            // empty lot with a crane
        else cells.push({ i, j, b: (u < 0.97 ? 12 + hash(i, j, 2) * 38 : 80 + hash(i, j, 2) * 50) * S });
      }
    }
    cells.sort((a, b) => (a.i + a.j) - (b.i + b.j));              // back to front
    const roads = el('g', { class: 'ink' }, L.art);
    el('path', { d: edges, 'stroke-opacity': 0.26 }, roads);
    el('path', { d: dash, 'stroke-opacity': 0.14, 'stroke-dasharray': '3 5' }, roads);

    // a few small cars on the roads that cross the screen
    const r = rng(7), range = (ax, strip) => {
      let lo = null, hi = null;
      for (let p = -K; p <= K; p += 0.5) {
        const q = ax ? P(strip + 0.5, p, 0) : P(p, strip + 0.5, 0);
        if (q[0] > 0 && q[0] < W && q[1] > 0 && q[1] < H) { if (lo === null) lo = p; hi = p; }
      }
      return lo === null || hi - lo < 4 ? null : { ax, strip, lo, hi };
    };
    const roadsOn = [];
    for (let s = Math.ceil(-K / R) * R; s <= K; s += R) for (const ax of [0, 1]) { const q = range(ax, s); if (q) roadsOn.push(q); }
    const cars = [];
    for (let k = 0; k < Math.min(6, roadsOn.length); k++) {
      const q = roadsOn.splice(Math.floor(r() * roadsOn.length), 1)[0], dir = r() < 0.5 ? 1 : -1;
      cars.push({ ...q, lane: dir > 0 ? 0.32 : 0.68, p: q.lo + r() * (q.hi - q.lo), v: dir * (0.012 + r() * 0.015) / 16.7,
        n: el('circle', { r: 1.6 * Math.max(1, S), 'fill-opacity': 0.6, class: 'solid-ink' }, L.mid), b: lights(L, 13 * Math.max(1, S), 3.5 * Math.max(1, S), 0) });
    }
    const place = c => {
      const q = c.ax ? P(c.strip + c.lane, c.p, 0) : P(c.p, c.strip + c.lane, 0);
      c.n.setAttribute('cx', r1(q[0])); c.n.setAttribute('cy', r1(q[1] - 1));
      // the beam points the way the car drives (along the isometric road)
      aim(c.b, q[0], q[1] - 1, Math.atan2(TH / 2, c.ax ? -TW / 2 : TW / 2) * 180 / Math.PI + (c.v < 0 ? 180 : 0));
    };
    cars.forEach(place);

    const faces = (c, h) => {
      const x0 = c.i + M, x1 = c.i + 1 - M, y0 = c.j + M, y1 = c.j + 1 - M;
      return `M${pt(x1, y0, 0)}L${pt(x1, y1, 0)}L${pt(x1, y1, h)}L${pt(x1, y0, h)}Z` +
             `M${pt(x0, y1, 0)}L${pt(x1, y1, 0)}L${pt(x1, y1, h)}L${pt(x0, y1, h)}Z` +
             `M${pt(x1, y0, h)}L${pt(x1, y1, h)}L${pt(x0, y1, h)}L${pt(x0, y0, h)}Z`;
    };
    // a tower crane standing in the middle of an empty lot (the dashed square)
    const crane = (c, h) => {
      const x = c.i + 0.5, y = c.j + 0.5, A = 0.85, B = 0.35, m = 0.06, apex = h + 24 * S, step = 9 * S;
      const dx = Math.cos(c.th), dy = Math.sin(c.th);                   // which way the jib points (grid direction)
      const tip = P(x + A * dx, y + A * dy, h), tail = P(x - B * dx, y - B * dy, h), hook = P(x + A * 0.8 * dx, y + A * 0.8 * dy, h);
      // lattice mast: two rails with cross bracing
      let d = seg(...P(x, y - m, 0), ...P(x, y - m, apex)) + seg(...P(x, y + m, 0), ...P(x, y + m, apex));
      for (let z = 0, k = 0; z + step <= apex + 0.1; z += step, k++) d += k % 2 ? seg(...P(x, y + m, z), ...P(x, y - m, z + step)) : seg(...P(x, y - m, z), ...P(x, y + m, z + step));
      const top = P(x, y, apex);
      return d + seg(...tail, ...tip) +                                  // jib and counter-jib
             seg(...top, ...tip) + seg(...top, ...tail) +
             seg(hook[0], hook[1], hook[0], hook[1] + c.hk);             // hook line
    };
    const site = c => `M${pt(c.i + M, c.j + M, 0)}L${pt(c.i + 1 - M, c.j + M, 0)}L${pt(c.i + 1 - M, c.j + 1 - M, 0)}L${pt(c.i + M, c.j + 1 - M, 0)}Z`;
    const bg = el('g', { class: 'ink' }, L.mid);
    const lg = el('g', { class: 'acc' }, L.mid);
    for (const c of cells) {
      if (c.lot) {
        c.sn = el('path', { d: site(c), 'stroke-opacity': 0.35, 'stroke-dasharray': '3 4' }, lg);
        c.h = 48 * S; c.g = 0; c.th = 0; c.hk = 20 * S; c.ph = hash(c.i, c.j, 5) * 6.28; c.n = el('path', { d: crane(c, c.h), 'stroke-opacity': 0.6 }, lg);
      }
      else { c.cur = c.h = c.b; c.g = 0; c.n = el('path', { d: faces(c, c.b), class: 'bld', 'stroke-opacity': 0.26 }, bg); }
    }

    // Tap or click an empty lot: a building rises there floor by floor in orange, then settles to the normal line colour
    // and behaves like the others. A second tap on it takes it away and the lot is empty again.
    const FH = 7 * S, RISE = 2800;
    const stack = (c, h) => {
      let d = faces(c, h);
      const x0 = c.i + M, x1 = c.i + 1 - M, y0 = c.j + M, y1 = c.j + 1 - M;
      for (let z = FH; z < h - 0.5; z += FH) d += `M${pt(x1, y0, z)}L${pt(x1, y1, z)}L${pt(x0, y1, z)}`;
      return d;
    };
    const mount = c => {                                              // put the new building in its place in the back-to-front order
      const nxt = cells.find(o => (o.bn || (!o.lot && o.n)) && (o.i + o.j) > (c.i + c.j));
      c.bn = el('path', { d: 'M0 0', class: 'bld lit grown', 'stroke-opacity': 0.85 }, null);
      bg.insertBefore(c.bn, nxt ? (nxt.bn || nxt.n) : null);
    };
    const tap = (px, py, t) => {
      const a = (px - ox) / (TW / 2), b = (py - oy) / (TH / 2), cx = Math.floor((a + b) / 2), cy = Math.floor((b - a) / 2);
      const c = cells.find(o => o.lot && o.i === cx && o.j === cy);
      if (!c) return false;
      if (c.mode) {                                                   // clear it
        c.mode = 0; c.bn.remove(); c.bn = null; c.sn.style.visibility = ''; c.n.style.visibility = '';
        return true;
      }
      c.mode = 1; c.t0 = t; c.nf = 3 + Math.floor(hash(c.i, c.j, 9) * 5); c.bh = c.nf * FH; c.bc = 0; c.bg = 0;
      c.sn.style.visibility = 'hidden'; mount(c);
      return true;
    };

    return {
      tap,
      spotR: TW * 3.4,
      idle: t => { const q = P(6 * Math.sin(t * 0.00035), -2 + 5 * Math.sin(t * 0.0005 + 1.3), 0); return q; },
      update(sx, sy, t, dt, on) {
        const a = (sx - ox) / (TW / 2), b = (sy - oy) / (TH / 2), px = (a + b) / 2, py = (b - a) / 2;
        const k = 1 - Math.pow(0.92, dt / 16.7);
        for (const c of cells) {
          const g = on ? Math.exp(-((c.i + 0.5 - px) ** 2 + (c.j + 0.5 - py) ** 2) / 9) : 0;
          if (c.mode) {
            if (c.mode === 1) {
              if (c.t0 === null) c.t0 = t;
              const p = Math.min(1, (t - c.t0) / RISE), f = p * c.nf, fl = Math.floor(f), fr = f - fl;
              c.bc = Math.min(c.bh, (fl + fr * fr * (3 - 2 * fr)) * FH);          // each floor eases up, one after the other
              c.n.style.visibility = p > 0.5 ? 'hidden' : '';                    // the crane steps aside while it is built
              c.bn.setAttribute('d', stack(c, c.bc));
              if (p >= 1) {
                c.mode = 2; c.cur = c.h2 = c.bh; c.g2 = 0; c.n.style.visibility = 'hidden';
                c.bn.setAttribute('d', faces(c, c.bh)); c.bn.classList.remove('lit'); c.bn.setAttribute('stroke-opacity', 0.26);
              }
              continue;
            }
            const tgt = c.bh + 60 * S * g;
            c.cur += reduce ? tgt - c.cur : (tgt - c.cur) * k;
            if (Math.abs(c.cur - c.h2) > 0.1) { c.h2 = c.cur; c.bn.setAttribute('d', faces(c, c.cur)); }
            if (Math.abs(g - c.g2) > 0.02 || (g === 0 && c.g2 !== 0)) {
              c.g2 = g; c.bn.setAttribute('stroke-opacity', Math.min(1, (0.26 + 0.55 * g) * (g > 0.35 ? 1.15 : 1))); c.bn.classList.toggle('lit', g > 0.35);
            }
            continue;
          }
          if (c.lot) {
            const h = (48 + 16 * g) * S;
            // the jib turns slowly toward the pointer when it is near, with a faint sway of its own; the hook bobs
            const cx = c.i + 0.5, cy = c.j + 0.5, sway = reduce ? 0 : 0.18 * Math.sin(t * 0.0004 + c.ph);
            let tgt = sway;
            if (on) {
              const ex = px - cx, ey = py - cy, w = Math.exp(-(ex * ex + ey * ey) / 30);
              if (w > 0.05) { const df = Math.atan2(Math.sin(Math.atan2(ey, ex) - sway), Math.cos(Math.atan2(ey, ex) - sway)); tgt = sway + df * w * 0.8; }
            }
            const th = reduce ? tgt : c.th + (tgt - c.th) * (1 - Math.pow(0.96, dt / 16.7));
            const hk = (20 + (reduce ? 0 : 3 * Math.sin(t * 0.0007 + c.ph))) * S;
            if (Math.abs(h - c.h) > 0.1 || Math.abs(th - c.th) > 0.004 || Math.abs(hk - c.hk) > 0.15) { c.h = h; c.th = th; c.hk = hk; c.n.setAttribute('d', crane(c, h)); }
            if (Math.abs(g - c.g) > 0.02 || (g === 0 && c.g !== 0)) { c.g = g; c.n.setAttribute('stroke-opacity', 0.6 + 0.3 * g); }
            continue;
          }
          const tgt = c.b + 60 * S * g;
          c.cur += reduce ? tgt - c.cur : (tgt - c.cur) * k;
          const moved = Math.abs(c.cur - c.h) > 0.1, tint = Math.abs(g - c.g) > 0.02 || (g === 0 && c.g !== 0);
          if (moved) { c.h = c.cur; c.n.setAttribute('d', faces(c, c.cur)); }
          if (tint) {
            c.g = g;
            c.n.setAttribute('stroke-opacity', Math.min(1, (0.26 + 0.55 * g) * (g > 0.35 ? 1.15 : 1)));
            c.n.classList.toggle('lit', g > 0.35);
          }
        }
        for (const c of cars) {
          if (!reduce) { c.p += c.v * dt; if (c.p > c.hi) c.p = c.lo; else if (c.p < c.lo) c.p = c.hi; }
          place(c);
        }
      }
    };
  }

  // About: blueprint elevation with a section line that follows the pointer
  function blueprint(L) {
    const gy = H - 46, r = rng(5), sc = Math.max(0.55, Math.min(1, (W - VX) / 700));
    const maxH = Math.min(gy - 120, H * 0.7);
    const bs = [];
    for (let x = VX + 24; ;) {
      const w = (58 + r() * 56) * sc;
      if (x + w > W - 40) break;
      bs.push({ x, w, h: 60 + r() * (maxH - 60) });
      x += w + (30 + r() * 40) * sc;
    }
    if (bs.length >= 3) { const c = bs[bs.length - 2]; c.con = true; c.h = maxH * 0.8; }
    // faint grid
    let grid = '';
    for (let x = 0; x <= W; x += 40) grid += seg(x + 0.5, 0, x + 0.5, H);
    for (let y = 0; y <= H; y += 40) grid += seg(0, y + 0.5, W, y + 0.5);
    el('path', { d: grid, class: 'ink', 'stroke-opacity': 0.06 }, L.back);
    const art = el('g', { class: 'ink' }, L.art);
    el('path', { d: seg(0, gy, W, gy), 'stroke-opacity': 0.3 }, art);
    let tall = null, con = null;
    for (const b of bs) {
      const top = gy - b.h;
      if (b.con) { con = b; continue; }
      if (!tall || b.h > tall.h) tall = b;
      let d = `M${r1(b.x)} ${r1(top)}h${r1(b.w)}v${r1(b.h)}h${-r1(b.w)}Z`;
      for (let y = gy - 20; y > top + 8; y -= 20) d += seg(b.x, y, b.x + b.w, y);
      el('path', { d, 'stroke-opacity': 0.3 }, art);
    }
    let hook = null, hookBox = null, cx0 = 0, mt = 0;
    if (con) {
      const built = gy - con.h * 0.5, top = gy - con.h;
      let d = '';
      for (let k = 0; k <= 3; k++) { const x = con.x + k * con.w / 3; d += seg(x, gy, x, built); }
      for (let y = gy - 20; y >= built - 0.1; y -= 20) d += seg(con.x, y, con.x + con.w, y);
      el('path', { d, 'stroke-opacity': 0.3 }, art);
      el('path', { d: `M${r1(con.x)} ${r1(top)}h${r1(con.w)}v${r1(con.h * 0.5)}h${-r1(con.w)}Z`, 'stroke-opacity': 0.15, 'stroke-dasharray': '3 5' }, art);
      // crane, always orange
      cx0 = con.x + con.w * 0.7; mt = top - 22;
      const g = el('g', { class: 'acc', 'stroke-opacity': 0.75 }, L.top);
      el('path', { d: seg(cx0, gy, cx0, mt - 12) + seg(cx0 - 36, mt, cx0 + 90, mt) + seg(cx0, mt - 12, cx0 - 36, mt) + seg(cx0, mt - 12, cx0 + 90, mt) }, g);
      hook = el('path', {}, g);
      hookBox = el('rect', { width: 8, height: 6, x: r1(cx0 + 60) }, g);
    }
    if (tall) {
      const dx = tall.x + tall.w + 10;
      el('path', { d: seg(dx, gy, dx, gy - tall.h) + seg(dx - 3, gy + 3, dx + 3, gy - 3) + seg(dx - 3, gy - tall.h + 3, dx + 3, gy - tall.h - 3), 'stroke-opacity': 0.35 }, art);
    }
    // dashed section line "A"
    const y0 = 96, y1 = gy + 18, sect = el('g', {}, L.top);
    el('path', { d: seg(0, y0, 0, y1), class: 'acc', 'stroke-opacity': 0.55, 'stroke-dasharray': '10 4 2 4' }, sect);
    for (const y of [y0, y1]) {
      el('circle', { cx: 0, cy: y, r: 8, class: 'bld acc', 'stroke-opacity': 0.8 }, sect);
      const t = el('text', { x: 0, y, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 11 }, sect);
      t.textContent = 'A';
    }
    const setHook = t => {
      if (!con) return;
      const hy = mt + 36 + 14 * Math.sin(t * 0.001);
      hook.setAttribute('d', seg(cx0 + 64, mt, cx0 + 64, hy));
      hookBox.setAttribute('y', r1(hy));
    };
    setHook(0);
    return {
      spotR: 130, band: true,
      idle: t => [(VX + W) / 2 + (W - VX) * 0.4 * Math.sin(t * 0.0003), 0],
      update(sx, sy, t) { sect.setAttribute('transform', `translate(${r1(sx)} 0)`); if (!reduce) setHook(t); }
    };
  }

  // Services and Contact: site plan seen from above
  function plan(L, o) {
    const r = rng(o.seed), y1 = Math.round(H * o.y), xs = o.xs.map(f => Math.round(VX + (W - VX) * f)), rr = 30;
    const rx = o.round ? xs[xs.length - 1] : null;
    // blocks between the roads
    const edge = [VX, ...xs.flatMap(x => [x - 12, x + 12]), W], cols = [];
    for (let i = 0; i < edge.length; i += 2) cols.push([edge[i], edge[i + 1]]);
    const bl = [];
    for (const [a, b] of cols) for (const [c, d] of [[0, y1 - 12], [y1 + 12, H]]) {
      const x0 = a + 18, x1 = b - 18, ya = c + (c === 0 ? 96 : 18), yb = d - (d >= H ? 10 : 18);
      if (x1 - x0 < 40 || yb - ya < 30) continue;
      const nx = Math.max(1, Math.round((x1 - x0) / o.plot)), ny = Math.max(1, Math.round((yb - ya) / (o.plot * 0.8)));
      const pw = (x1 - x0) / nx, ph = (yb - ya) / ny;
      for (let p = 0; p < nx; p++) for (let q = 0; q < ny; q++) {
        const m = 7 + r() * 8, skip = r() < o.empty, jy = r() * 8, jw = r() * 16, jh = r() * 12;
        if (!skip) bl.push({ bx: x0 + p * pw + m, by: ya + q * ph + m * 0.6 + jy, bw: pw - 2 * m - jw, bh: ph - 2 * m - jh });
      }
    }
    let hatch = null, pin = null, hatchLines = null, plotFx = null;
    if (o.hatch && bl.length > 3) hatch = bl[Math.floor(bl.length / 2)];
    if (o.pin) {
      const tx = xs[0] + 130 < W ? xs[0] + 70 : xs[0] - 70, ty = y1 + 60;      // just off the crossroads, the focal point of the drawing
      let bd = 1e9;
      for (const b of bl) { const d = Math.hypot(b.bx + b.bw / 2 - tx, b.by + b.bh / 2 - ty); if (d < bd) { bd = d; pin = b; } }
    }
    // roads: edges, dashed centre lines, roundabout, zebra crossings
    const k = Math.sqrt(rr * rr - 144);
    const cE = xs.map(x => x === rx ? [x - k, x + k] : [x - 12, x + 12]);
    const cC = xs.map(x => x === rx ? [x - rr - 6, x + rr + 6] : [x - 30, x + 30]);
    const run = (cuts, y) => { let d = '', s = VX; for (const [a, b] of cuts) { d += seg(s, y, a, y); s = b; } return d + seg(s, y, W, y); };
    let e = run(cE, y1 - 12) + run(cE, y1 + 12), c = run(cC, y1);
    for (const x of xs) {
      const ee = x === rx ? k : 12, cc = x === rx ? rr + 6 : 30;
      for (const xx of [x - 12, x + 12]) e += seg(xx, 0, xx, y1 - ee) + seg(xx, y1 + ee, xx, H);
      c += seg(x, 0, x, y1 - cc) + seg(x, y1 + cc, x, H);
    }
    if (rx !== null) {
      const q0 = Math.asin(12 / rr), pc = a => [rx + rr * Math.cos(a), y1 + rr * Math.sin(a)];
      for (let q = 0; q < 4; q++) {
        const a = pc(q * Math.PI / 2 + q0), b = pc((q + 1) * Math.PI / 2 - q0);
        e += `M${r1(a[0])} ${r1(a[1])}A${rr} ${rr} 0 0 1 ${r1(b[0])} ${r1(b[1])}`;
      }
      e += `M${rx - 11} ${y1}a11 11 0 1 0 22 0a11 11 0 1 0 -22 0`;
    }
    let z = '';
    if (o.zebra) {
      const x1 = xs[0];
      for (let q = 0; q < 5; q++) {
        const d = -9 + q * 4.5;
        z += seg(x1 - 27, y1 + d, x1 - 17, y1 + d) + seg(x1 + 17, y1 + d, x1 + 27, y1 + d) +
             seg(x1 + d, y1 - 27, x1 + d, y1 - 17) + seg(x1 + d, y1 + 17, x1 + d, y1 + 27);
      }
    }
    const art = el('g', { class: 'ink' }, L.art);
    el('path', { d: e, 'stroke-opacity': 0.3 }, art);
    el('path', { d: c, 'stroke-opacity': 0.14, 'stroke-dasharray': '6 6' }, art);
    el('path', { d: z, 'stroke-opacity': 0.22 }, art);
    let bd = '';
    for (const b of bl) if (b !== pin) bd += `M${r1(b.bx)} ${r1(b.by)}h${r1(b.bw)}v${r1(b.bh)}h${-r1(b.bw)}Z`;
    el('path', { d: bd, 'stroke-opacity': 0.28 }, art);
    if (hatch) {
      let d = '';
      for (let t = -hatch.bh; t < hatch.bw; t += 8) {
        let xa = hatch.bx + t, ya = hatch.by + hatch.bh, xb = xa + hatch.bh, yb = hatch.by;
        if (xa < hatch.bx) { ya -= hatch.bx - xa; xa = hatch.bx; }
        if (xb > hatch.bx + hatch.bw) { yb += xb - (hatch.bx + hatch.bw); xb = hatch.bx + hatch.bw; }
        if (xa < xb) d += seg(xa, ya, xb, yb);
      }
      hatchLines = el('path', { d, class: 'acc hatchln', 'stroke-opacity': 0.45 }, L.mid);
      // the pointer over the plot: a thin orange outline and a very light tint (drawn under the hatch)
      plotFx = el('g', { class: 'plotfx' }, L.mid);
      plotFx.appendChild(el('rect', { x: r1(hatch.bx), y: r1(hatch.by), width: r1(hatch.bw), height: r1(hatch.bh), fill: 'var(--accent)', 'fill-opacity': 0.1, stroke: 'none' }, null));
      plotFx.appendChild(el('rect', { x: r1(hatch.bx), y: r1(hatch.by), width: r1(hatch.bw), height: r1(hatch.bh), class: 'acc', 'stroke-width': 1.2, 'stroke-opacity': 0.8 }, null));
      L.mid.insertBefore(plotFx, hatchLines);
    }
    // a few cars
    const cars = [];
    for (let n = 0; n < o.cars; n++) {
      const ax = n % (xs.length + 1), v = (r() < 0.5 ? -1 : 1) * (0.0007 + r() * 0.001) / 16.7;
      cars.push({ ax, v, p: r(), n: el('rect', { width: ax ? 3 : 8, height: ax ? 8 : 3, 'fill-opacity': 0.6, class: 'solid-ink' }, L.mid), b: lights(L, 16, 4, 0) });
    }
    const place = c => {
      let x, y;
      if (c.ax === 0) { x = VX + c.p * (W - VX); y = y1 + (c.v > 0 ? 6 : -6); }
      else { x = xs[c.ax - 1] + (c.v > 0 ? -6 : 6); y = c.p * H; }
      c.n.setAttribute('x', r1(c.ax ? x - 1.5 : x - 4)); c.n.setAttribute('y', r1(c.ax ? y - 4 : y - 1.5));
      c.n.style.visibility = rx !== null && Math.hypot(x - rx, y - y1) < rr + 4 ? 'hidden' : '';
      aim(c.b, x, y, c.ax ? (c.v > 0 ? 90 : 270) : (c.v > 0 ? 0 : 180), c.n.style.visibility === 'hidden');
    };
    cars.forEach(place);
    // head office pin with a slow pulse (drawn larger on big screens)
    let rings = null, plotOn = false;
    if (pin) {
      const ps = Math.max(1.15, Math.min(2.4, W / 800));
      const cm = pin.bx + pin.bw / 2, cy = pin.by + pin.bh / 2;
      const mapUrl = document.querySelector('a[data-map]');          // the pin opens the same map link as the text link
      const g = mapUrl
        ? el('a', { href: mapUrl.href, target: '_blank', rel: 'noopener', 'aria-label': 'Head office on Google Maps' }, L.top)
        : el('g', {}, L.top);
      el('rect', { x: r1(pin.bx), y: r1(pin.by), width: r1(pin.bw), height: r1(pin.bh), class: 'ink bld', 'stroke-opacity': 0.8 }, g);
      const m = el('g', { transform: `translate(${r1(cm)} ${r1(cy)}) scale(${r1(ps)}) translate(${-r1(cm)} ${-r1(cy)})` }, g);
      const left = cm > W - 130 * ps;
      // an invisible box over the pin and its label makes the whole thing easy to click
      el('rect', { x: r1(left ? cm - 90 : cm - 14), y: r1(cy - 34), width: 104, height: 52, class: 'hit' }, m);
      el('path', { d: `M${r1(cm)} ${r1(cy - 2)}L${r1(cm - 4.9)} ${r1(cy - 11.5)}A5.5 5.5 0 1 1 ${r1(cm + 4.9)} ${r1(cy - 11.5)}Z`, class: 'solid' }, m);
      el('circle', { cx: r1(cm), cy: r1(cy - 14), r: 2, class: 'hole' }, m);
      const t = el('text', { x: r1(left ? cm - 12 : cm + 12), y: r1(cy - 14), 'text-anchor': left ? 'end' : 'start', 'dominant-baseline': 'central', 'fill-opacity': 0.85, class: 'lbl' }, m);
      t.textContent = 'Head office';
      // the ring is drawn last so the label's halo does not cut into the pulse
      rings = [el('circle', { cx: r1(cm), cy: r1(cy), class: 'acc ring' }, m)];
      // one slow, soft ring (about 5 seconds a cycle); with reduced motion it stands still
      var setRing = t => {
        const ph = reduce ? 0.45 : (t * 0.0002) % 1;
        rings[0].setAttribute('r', (6 + 24 * ph).toFixed(2));   // two decimals: no visible steps at 60 fps
        rings[0].setAttribute('stroke-opacity', r1(0.5 * Math.pow(1 - ph, 1.5) * 100) / 100);
      };
      setRing(0);
    }
    return {
      spotR: Math.min(250, (W - VX) * 0.45),
      idle: t => [(VX + W) / 2 + (W - VX) * 0.3 * Math.sin(t * 0.00035), H / 2 + H * 0.2 * Math.sin(t * 0.0005 + 1)],
      ring: t => { if (rings && !reduce) setRing(t); },   // called every frame, so the pulse is as smooth as the CSS ones
      update(sx, sy, t, dt) {
        if (!reduce) for (const c of cars) { c.p = (c.p + c.v * dt + 1) % 1; place(c); }
        if (plotFx) {
          const on = ptr.on && ptr.x > hatch.bx - 6 && ptr.x < hatch.bx + hatch.bw + 6 && ptr.y > hatch.by - 6 && ptr.y < hatch.by + hatch.bh + 6;
          if (on !== plotOn) { plotOn = on; plotFx.classList.toggle('on', on); hatchLines.classList.toggle('on', on); }
        }
      }
    };
  }

  // ---- put a drawing on the page ----
  function build() {
    W = window.innerWidth; H = window.innerHeight;
    VX = kind === 'city' || W < 721 ? 0 : Math.min(960, W * 0.64);
    scene = null; spot = null;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    if (kind !== 'city' && W < 721) return;       // phones: a plain solid page, no drawing
    const defs = el('defs', {}, svg);
    const bm = el('linearGradient', { id: 'beamg', x1: 0, x2: 1, y1: 0, y2: 0 }, defs);
    el('stop', { offset: 0, 'stop-color': '#f2f4f8', 'stop-opacity': 0.3 }, bm);
    el('stop', { offset: 1, 'stop-color': '#f2f4f8', 'stop-opacity': 0 }, bm);
    const hl = el('radialGradient', { id: 'halog' }, defs);
    el('stop', { offset: 0, 'stop-color': '#ffe6a8', 'stop-opacity': 0.75 }, hl);
    el('stop', { offset: 1, 'stop-color': '#ffe6a8', 'stop-opacity': 0 }, hl);
    const L = {};
    for (const n of ['back', 'art']) L[n] = el('g', {}, svg);
    const hotG = el('g', { class: 'hot', mask: 'url(#spot)' }, svg);
    for (const n of ['mid']) L[n] = el('g', {}, svg);
    const scrimG = el('g', {}, svg);
    L.top = el('g', {}, svg);

    scene = ({ city, blueprint, siteplan: l => plan(l, { seed: 9, xs: [0.3, 0.7], y: 0.46, round: true, zebra: true, empty: 0.15, plot: 85, cars: 6, hatch: true }),
      location: l => plan(l, { seed: 4, xs: [0.6], y: 0.56, zebra: true, empty: 0.3, plot: 95, cars: 4, pin: true }) })[kind](L);
    hotG.append(...[...L.art.cloneNode(true).childNodes]);

    // spotlight: shows the orange copy only near the pointer
    const m = el('mask', { id: 'spot', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H }, defs);
    const sg = el('radialGradient', { id: 'sg' }, defs);
    el('stop', { offset: 0, 'stop-color': '#fff' }, sg);
    el('stop', { offset: 0.5, 'stop-color': '#fff', 'stop-opacity': 0.55 }, sg);
    el('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 }, sg);
    if (scene.band) {
      const bgd = el('linearGradient', { id: 'bandg', x1: 0, x2: 1, y1: 0, y2: 0 }, defs);
      el('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0 }, bgd);
      el('stop', { offset: 0.5, 'stop-color': '#fff' }, bgd);
      el('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 }, bgd);
      spot = el('rect', { y: 0, width: scene.spotR * 2, height: H, fill: 'url(#bandg)' }, m);
    } else {
      spot = el('circle', { r: scene.spotR, fill: 'url(#sg)' }, m);
    }

    // Home only: a soft fade in the page colour behind the header and the headline
    if (kind === 'city') {
      const stop = (g, o, a) => el('stop', { offset: o, class: 'sc', 'stop-opacity': a }, g);
      let f;
      if (W >= 721) {
        f = el('radialGradient', { id: 'f1', cx: 0, cy: 1, r: 1 }, defs);       // headline sits bottom left
        stop(f, 0, 0.82); stop(f, 0.4, 0.75); stop(f, 1, 0);
      } else {
        f = el('linearGradient', { id: 'f1', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
        stop(f, 0, 0.2); stop(f, 0.5, 0.7); stop(f, 1, 0.82);
      }
      el('rect', { width: W, height: H, fill: 'url(#f1)' }, scrimG);
      const tg = el('linearGradient', { id: 'f2', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
      stop(tg, 0, 0.85); stop(tg, 1, 0);
      el('rect', { width: W, height: Math.max(90, Math.round(W * 0.075)), fill: 'url(#f2)' }, scrimG);
    }
  }

  // ---- pointer ----
  let lastInput = performance.now();
  const ptr = { x: 0, y: 0, on: false };
  const point = e => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true; lastInput = performance.now(); };
  if (!reduce) {
    window.addEventListener('pointermove', point, { passive: true });
    window.addEventListener('pointerdown', point, { passive: true });
    window.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') ptr.on = false; });
    window.addEventListener('pointercancel', () => { ptr.on = false; });
    document.addEventListener('mouseleave', () => { ptr.on = false; });
  }

  // Home: a tap or click on an empty lot grows a building there (not over the text, the header or any link or button)
  if (!reduce && kind === 'city') {
    document.addEventListener('click', e => {
      if (!scene || !scene.tap || e.target.closest('a, button, input, select, textarea, label, header, h1, p')) return;
      if (String(window.getSelection && window.getSelection()).length) return;
      scene.tap(e.clientX, e.clientY, null);
    });
  }

  const moveSpot = (x, y) => {
    if (scene.band) spot.setAttribute('x', r1(x - scene.spotR));
    else { spot.setAttribute('cx', r1(x)); spot.setAttribute('cy', r1(y)); }
  };

  // ---- light / dark switch, remembered on this device ----
  const themeBtn = document.getElementById('theme');
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const isDark = () => document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === 'dark' : darkQuery.matches;
  const themeMetas = document.querySelectorAll('meta[name="theme-color"]');
  function applyTheme() {
    const dark = isDark();
    themeBtn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    themeMetas.forEach(m => m.setAttribute('content', dark ? '#0b1530' : '#ffffff'));
  }
  themeBtn.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) {}
    applyTheme();
  });
  darkQuery.addEventListener('change', applyTheme);

  // ---- menu: on phones the links open as a full-screen list ----
  const bar = document.querySelector('.bar');
  const menuBtn = document.getElementById('menu-btn');
  const page = document.querySelector('main');
  const phone = window.matchMedia('(max-width: 720px)');
  function setMenu(open, focusBack = true) {
    bar.classList.toggle('open', open);
    document.documentElement.classList.toggle('locked', open);
    page.inert = open;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (open) bar.querySelector('nav a').focus();
    else if (focusBack) menuBtn.focus();
  }
  menuBtn.addEventListener('click', () => setMenu(!bar.classList.contains('open')));
  phone.addEventListener('change', () => { if (!phone.matches) setMenu(false, false); });
  document.addEventListener('keydown', e => {
    if (!bar.classList.contains('open')) return;
    if (e.key === 'Escape') { setMenu(false); return; }
    if (e.key !== 'Tab') return;
    // keep Tab inside the open menu
    const items = [...bar.querySelectorAll('a, button')];
    const first = items[0], last = items[items.length - 1];
    if (!bar.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  // the bar gets a background once the page scrolls under it
  const onScroll = () => bar.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();


  build();
  let sx = 0, sy = 0;
  if (scene) [sx, sy] = scene.idle(0);
  const still = () => {
    if (!scene) return;
    svg.querySelector('.hot').style.display = 'none';
    scene.update(sx, sy, 0, 0, false);
  };
  if (reduce) still();
  // phone toolbars change the height while scrolling: only rebuild for real size changes
  window.addEventListener('resize', () => {
    const w = window.innerWidth, h = window.innerHeight;
    if (w === W && h <= H && H - h < 200) return;
    build();
    if (scene) [sx, sy] = scene.idle(0);
    if (reduce) still();
  });
  if (reduce) return;

  // Runs at the display's own refresh rate (60, 90, 120, 144 Hz and so on). Movement uses the real time
  // between frames, so it is equally fast at any rate. If a slow device starts missing frames, it draws every
  // second frame instead (and tries full rate again later), which looks steadier than stuttering.
  let last = 0, prev = 0, count = 0, late = 0, skip = 1, parity = 0, retryAt = 0, wait = 8000, refresh = 1000 / 60;
  const gaps = [];
  function frame(now) {
    requestAnimationFrame(frame);
    const iv = now - prev; prev = now;
    if (iv > 0 && iv < 100) {
      if (gaps.length < 40) {
        gaps.push(iv);
        if (gaps.length === 40) refresh = Math.max(6, gaps.slice().sort((a, b) => a - b)[10]);   // typical gap = the refresh interval
      } else {
        count++; if (iv > refresh * 1.6) late++;
        if (count === 90) {
          if (skip === 1 && late > 25) { skip = 2; retryAt = now + wait; }
          else if (skip === 2 && now >= retryAt) { skip = 1; wait = Math.min(wait * 2, 120000); }
          count = 0; late = 0;
        }
      }
    }
    if (!scene) return;
    if (scene.ring) scene.ring(now);
    if (skip === 2 && (parity ^= 1)) return;
    // after a minute untouched, about 30 fps is enough and saves battery
    if (now - last < (now - lastInput > 60000 ? 30 : 0)) return;
    const dt = Math.min(100, now - last || 16.7);
    last = now;
    const [tx, ty] = ptr.on ? [ptr.x, ptr.y] : scene.idle(now);
    const k = 1 - Math.pow(0.85, dt / 33);
    sx += (tx - sx) * k; sy += (ty - sy) * k;
    moveSpot(sx, sy);
    scene.update(sx, sy, now, dt, true);
  }
  requestAnimationFrame(frame);
})();

// small line drawings at the foot of the text column: every animation runs on the page clock (same start,
// same 10 s loop, the pin pulse is half of it), and stops while the drawing is off screen or the tab is hidden
(() => {
  const art = document.querySelector('.art');
  if (!art) return;
  // keep the lines about 1 screen pixel wide whatever size the drawing is shown at (small phones, large screens)
  const svg = art.querySelector('svg'), vb = svg.viewBox.baseVal;
  const fit = () => {
    const r = svg.getBoundingClientRect(), scale = Math.min(r.width / vb.width, r.height / vb.height);
    if (scale > 0) art.style.setProperty('--sw', Math.min(3, Math.max(1.2, 1.1 / scale)).toFixed(2));
  };
  fit();
  if ('ResizeObserver' in window) new ResizeObserver(fit).observe(svg); else window.addEventListener('resize', fit);
  const lock = () => document.getAnimations().forEach((a) => { if (/^art-/.test(a.animationName || '')) a.startTime = 0; });
  lock();

  // Contact: the surveyor's sight line. It draws out to the staff, then sways up and down a little while the staff
  // tick it points at lights up. Near the pointer (or a finger) it stays drawn and follows it, like the section
  // line on About. The timing comes from the page clock (10 s loop), so it stays in step with the other drawings.
  let run = () => {};
  const sight = art.querySelector('.sight'), tick = art.querySelector('.tick');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || !!(navigator.connection && navigator.connection.saveData);
  if (sight && tick && !still) {
    const X0 = 160, X1 = 420, Y0 = 84;
    const ease = (u) => u * u * (3 - 2 * u), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    let w = 0, near = false, wasNear = false, py = Y0, sy = Y0, curY = Y0, raf = 0, prev = 0;   // w: how much the pointer has taken over, 0 to 1
    const toSvg = (e) => { const m = svg.getScreenCTM(); return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null; };
    window.addEventListener('pointermove', (e) => {
      const p = toSvg(e);
      near = !!p && p.x > 100 && p.x < 470 && p.y > 30 && p.y < 196;      // the instrument, the sight line and the staff
      if (near) py = clamp(p.y, 76, 174);                                   // stay on the staff
    }, { passive: true });
    window.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') near = false; });
    window.addEventListener('pointercancel', () => { near = false; });
    document.documentElement.addEventListener('pointerleave', () => { near = false; });
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(100, now - prev || 16.7); prev = now;
      const u = (now % 10000) / 10000;
      const drawn = u < 0.45 ? ease(u / 0.45) : 1;
      const sway = ease(clamp((u - 0.45) / 0.1, 0, 1));
      const fade = u < 0.88 ? 1 : u > 0.97 ? 0 : 1 - ease((u - 0.88) / 0.09);
      const lit = u < 0.5 ? 0 : u < 0.56 ? ease((u - 0.5) / 0.06) : u < 0.7 ? 1 : u < 0.78 ? 1 - ease((u - 0.7) / 0.08) : 0;
      const idleY = Y0 + 6 * Math.sin(now * Math.PI / 2500) * sway;
      if (near && !wasNear) sy = curY;
      wasNear = near;
      sy += (py - sy) * (1 - Math.exp(-dt / 110));
      w += ((near ? 1 : 0) - w) * (1 - Math.exp(-dt / 140));
      const y = curY = idleY + (sy - idleY) * w;
      const P = drawn + (1 - drawn) * w, op = fade + (1 - fade) * w, tk = lit + (1 - lit) * w;
      sight.setAttribute('d', `M${X0} ${Y0}L${(X0 + (X1 - X0) * P).toFixed(1)} ${(Y0 + (y - Y0) * P).toFixed(1)}`);
      sight.style.strokeOpacity = (0.85 * op).toFixed(3);
      const i = Math.round((clamp(y, 80, 170) - 80) / 10);                  // the staff tick nearest to where the line points
      tick.setAttribute('d', `M420 ${80 + i * 10}h${i % 2 ? 5 : 8}`);
      tick.style.strokeOpacity = tk.toFixed(3);
    };
    run = (on) => {
      if (on && !raf) { prev = 0; raf = requestAnimationFrame(frame); }
      else if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
    };
    run(true);
  }
  // Pointer reactions (a mouse, or a finger dragged across the drawing). Nothing here is needed to read the page,
  // and it is all off for reduced motion and data saver.
  if (!still) {
    const NS = 'http://www.w3.org/2000/svg';
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const mk = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.appendChild(e); return e; };
    const pt = (e) => { const m = svg.getScreenCTM(); return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null; };
    const watch = (onMove, onLeave) => {
      art.addEventListener('pointermove', (e) => { const p = pt(e); if (p) onMove(p); }, { passive: true });
      art.addEventListener('pointerleave', onLeave);
      art.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') onLeave(); });
      art.addEventListener('pointercancel', onLeave);
    };
    const ov = mk('g', { class: 'ov' }, svg);

    if (art.querySelector('.hang')) {
      // Services: each drawing is a group (.obj). Over one, the pointer makes it grow a little and turn orange, marks its
      // service name, and shows a small reaction: the bridge deck gets a dot and its nearest hanger lights, the building
      // fills up to the pointer's height, the canal ripples, the embankment shows a level line. A service name lights
      // its drawing the same way (hover, or a tap on touch), and a tap on a drawing marks its service name.
      const objs = {}; art.querySelectorAll('.obj').forEach((g) => { objs[g.dataset.k] = g; });
      const floors = [...art.querySelectorAll('.fl')], hangs = [...art.querySelectorAll('.hang')];
      const items = [...document.querySelectorAll('.rows > li')], keys = ['road', 'bridge', 'bld', 'canal'];
      const dot = mk('circle', { cx: 300, cy: 146, r: 3.2, class: 'solidov', opacity: 0 }, objs.bridge);
      const lvl = mk('path', { d: 'M0 0', class: 'ovl dash', opacity: 0 }, objs.road);
      const cw = mk('path', { d: 'M0 0', class: 'ovl', opacity: 0 }, art.querySelector('g[clip-path]'));
      const on = { b: false, f: false, e: false }, cs = { on: false, px: 700, amp: 0, raf: 0 };
      const canalFrame = (now) => {
        cs.raf = requestAnimationFrame(canalFrame);
        cs.amp += ((cs.on ? 1 : 0) - cs.amp) * 0.08;
        const ph = (now / 1000 * 3.6) % 36;
        let d = '';
        for (let x = 632; x <= 768; x += 2) {
          const dx = x - cs.px;
          const y = 194 - 3 * Math.sin(2 * Math.PI * (x - 584 - ph) / 36) + cs.amp * 2.5 * Math.exp(-dx * dx / 700) * Math.sin(dx / 3 - now / 140);
          d += `${x === 632 ? 'M' : 'L'}${x} ${y.toFixed(1)}`;
        }
        cw.setAttribute('d', d);
        if (!cs.on && cs.amp < 0.02) { cancelAnimationFrame(cs.raf); cs.raf = 0; art.classList.remove('aim-canal'); cw.setAttribute('opacity', 0); lock(); }
      };
      const bridgeOff = () => { if (!on.b) return; on.b = false; art.classList.remove('aim-bridge'); hangs.forEach((h) => { h.style.strokeOpacity = ''; }); dot.setAttribute('opacity', 0); lock(); };
      const floorsOff = () => { if (!on.f) return; on.f = false; art.classList.remove('aim-bld'); floors.forEach((f) => { f.style.fillOpacity = ''; }); lock(); };
      const embOff = () => { on.e = false; lvl.setAttribute('opacity', 0); };
      const allOff = () => { bridgeOff(); floorsOff(); embOff(); cs.on = false; };
      let hotK = null, cur = null, last = 'mouse';
      const hot = (k) => { if (k === hotK) return; hotK = k; keys.forEach((n) => objs[n].classList.toggle('hot', n === k)); };
      const mark = (k) => items.forEach((li, i) => li.classList.toggle('on', keys[i] === k));
      const link = (k) => { cur = k; keys.forEach((n) => art.classList.toggle('l-' + n, n === k)); mark(k); hot(k); lock(); };
      const zone = (p) => (p.x > 35 && p.x < 165 && p.y > 88 && p.y < 184 ? 'road' : p.x > 200 && p.x < 400 && p.y > 95 && p.y < 176 ? 'bridge'
        : p.x > 430 && p.x < 550 && p.y > 40 && p.y < 190 ? 'bld' : p.x > 620 && p.x < 780 && p.y > 150 && p.y < 215 ? 'canal' : null);
      items.forEach((li, i) => {
        li.addEventListener('pointerdown', (e) => { last = e.pointerType; });
        li.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') link(keys[i]); });
        li.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') link(null); });
        li.addEventListener('click', () => { if (last !== 'mouse') link(cur === keys[i] ? null : keys[i]); });
      });
      watch((p) => {
        const z = zone(p);
        if (z === 'bridge') {
          on.b = true; art.classList.add('aim-bridge');
          const bx = clamp(p.x, 212, 388), ni = Math.abs(bx - 260) < Math.abs(bx - 300) ? 0 : Math.abs(bx - 340) < Math.abs(bx - 300) ? 2 : 1;
          dot.setAttribute('cx', bx.toFixed(1)); dot.setAttribute('opacity', 1);
          hangs.forEach((h, i) => { h.style.strokeOpacity = i === ni ? 1 : 0.2; });
        } else bridgeOff();
        if (z === 'bld') {
          on.f = true; art.classList.add('aim-bld');
          const n = clamp(Math.ceil((180 - p.y) / 24), 0, 5);
          floors.forEach((f, i) => { f.style.fillOpacity = i < n ? 0.24 : 0; });
        } else floorsOff();
        if (z === 'canal') {
          cs.on = true; cs.px = clamp(p.x, 640, 760); art.classList.add('aim-canal'); cw.setAttribute('opacity', 1);
          if (!cs.raf) cs.raf = requestAnimationFrame(canalFrame);
        } else cs.on = false;
        if (z === 'road') {
          const y = clamp(p.y, 98, 176), xl = 50 + (180 - y) / 2, xr = 150 - (180 - y) / 2;
          lvl.setAttribute('d', `M${xl.toFixed(1)} ${y.toFixed(1)}H${xr.toFixed(1)}M${xl.toFixed(1)} ${(y - 4).toFixed(1)}V${(y + 4).toFixed(1)}M${xr.toFixed(1)} ${(y - 4).toFixed(1)}V${(y + 4).toFixed(1)}`);
          lvl.setAttribute('opacity', 1);
        } else embOff();
        if (!cur) { mark(z); hot(z); }
      }, () => { allOff(); if (!cur) { mark(null); hot(null); } });
      art.addEventListener('pointerup', (e) => {       // a tap on a drawing marks its service, and brings the text into view on a small screen
        if (e.pointerType === 'mouse') return;
        const p = pt(e), z = p && zone(p); if (!z) return;
        link(cur === z ? null : z);
        const li = items[keys.indexOf(z)], r = li.getBoundingClientRect();
        if (cur && (r.top < 0 || r.bottom > innerHeight)) li.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }

    if (art.querySelector('.cable')) {
      // About: the crane trolley slides to the pointer and the hook follows its height. Each building and the excavator
      // grows a little and turns orange under the pointer; over a building the nearest floor line lights with a level
      // marker, and over the excavator its arm reaches for the pointer.
      const hook = art.querySelector('.hook'), cable = art.querySelector('.cable'), boom = art.querySelector('.boom'), stick = art.querySelector('.stick');
      const objs = {}; art.querySelectorAll('.obj').forEach((g) => { objs[g.dataset.k] = g; });
      const trolley = mk('rect', { x: 368, y: 13.5, width: 8, height: 5, class: 'solidov', opacity: 0 }, ov);
      const cr = { on: false, x: 372, y: 78, tx: 372, ty: 78, raf: 0, last: 0 };
      const craneFrame = (now) => {
        cr.raf = requestAnimationFrame(craneFrame);
        const dt = Math.min(100, now - cr.last || 16.7); cr.last = now;
        const k = 1 - Math.exp(-dt / 110);
        cr.x += (cr.tx - cr.x) * k; cr.y += (cr.ty - cr.y) * k;
        cable.setAttribute('d', `M${cr.x.toFixed(1)} 16V${cr.y.toFixed(1)}`);
        hook.setAttribute('x', (cr.x - 4).toFixed(1)); hook.setAttribute('y', cr.y.toFixed(1)); trolley.setAttribute('x', (cr.x - 4).toFixed(1));
        if (!cr.on && Math.abs(cr.x - 372) < 0.3 && Math.abs(cr.y - 78) < 0.3) {
          cancelAnimationFrame(cr.raf); cr.raf = 0;
          cable.setAttribute('d', 'M372 16V78'); hook.setAttribute('x', 368); hook.setAttribute('y', 78); trolley.setAttribute('opacity', 0);
          art.classList.remove('aim-crane'); lock();
        }
      };
      const lnl = mk('path', { d: 'M0 0', class: 'ovl', opacity: 0 }, objs.tall), tri = mk('path', { d: 'M0 0', class: 'solidov', opacity: 0 }, objs.tall);
      const lines = { tall: [[180, 158, 136, 114, 92, 70], 40, 110], frame: [[180, 158, 136, 114, 90, 70, 50], 150, 270], small1: [[180, 150, 120], 430, 520], small2: [[180, 148, 122, 96], 545, 610] };
      const lvOff = () => { lnl.setAttribute('opacity', 0); tri.setAttribute('opacity', 0); };
      const zone = (p) => (p.x > 30 && p.x < 120 && p.y > 55 && p.y < 186 ? 'tall' : p.x > 140 && p.x < 280 && p.y > 38 && p.y < 186 ? 'frame'
        : p.x > 420 && p.x < 530 && p.y > 105 && p.y < 186 ? 'small1' : p.x > 535 && p.x < 620 && p.y > 85 && p.y < 186 ? 'small2'
        : p.x > 640 && p.x < 790 && p.y > 80 && p.y < 186 ? 'exc' : null);
      let hotK = null, digT = 0;
      const hot = (k) => { if (k === hotK) return; hotK = k; Object.keys(objs).forEach((n) => objs[n].classList.toggle('hot', n === k)); };
      // the excavator arm: two links, the boom from its pivot to the elbow and the stick from the elbow to the pointer
      const BX = 690, BY = 150, L1 = 51.2, L2 = 35.6, R1 = Math.atan2(-32, 40), R2 = Math.atan2(28, 22), deg = 180 / Math.PI;
      const digTo = (p) => {
        let dx = p.x - BX, dy = Math.min(p.y, 168) - BY; const d = Math.hypot(dx, dy) || 1, dd = clamp(d, 18, L1 + L2 - 1);
        dx *= dd / d; dy *= dd / d;
        const phi = Math.atan2(dy, dx), al = Math.acos(clamp((L1 * L1 + dd * dd - L2 * L2) / (2 * L1 * dd), -1, 1)), t1 = phi - al;
        const t2 = Math.atan2(BY + dy - (BY + L1 * Math.sin(t1)), BX + dx - (BX + L1 * Math.cos(t1)));
        boom.style.transform = `rotate(${((t1 - R1) * deg).toFixed(1)}deg)`;
        stick.style.transform = `rotate(${(((t2 - t1) - (R2 - R1)) * deg).toFixed(1)}deg)`;
      };
      const digOff = () => {
        if (!art.classList.contains('aim-dig')) return;
        boom.style.transform = ''; stick.style.transform = '';
        clearTimeout(digT); digT = setTimeout(() => { art.classList.remove('aim-dig'); lock(); }, 200);
      };
      const allOff = () => { cr.on = false; cr.tx = 372; cr.ty = 78; lvOff(); hot(null); digOff(); };
      watch((p) => {
        if (p.x > 290 && p.x < 420 && p.y > 0 && p.y < 182) {
          cr.on = true; cr.tx = clamp(p.x, 312, 402); cr.ty = clamp(p.y - 4, 40, 172);
          art.classList.add('aim-crane'); trolley.setAttribute('opacity', 1);
          if (!cr.raf) { cr.last = 0; cr.raf = requestAnimationFrame(craneFrame); }
        } else { cr.on = false; cr.tx = 372; cr.ty = 78; }
        const z = zone(p); hot(z);
        if (z && z !== 'exc') {
          const [ys, x1, x2] = lines[z];
          const y = ys.reduce((a, b) => (Math.abs(b - p.y) < Math.abs(a - p.y) ? b : a));
          if (lnl.parentNode !== objs[z]) { objs[z].appendChild(lnl); objs[z].appendChild(tri); }
          lnl.setAttribute('d', `M${x1} ${y}H${x2}`); lnl.setAttribute('opacity', 1);
          tri.setAttribute('d', `M${x2 + 3} ${y}l7 -4v8z`); tri.setAttribute('opacity', 1);
        } else lvOff();
        if (z === 'exc') { clearTimeout(digT); art.classList.add('aim-dig'); digTo(p); } else digOff();
      }, allOff);
    }
    if (art.querySelector('.pin')) {
      // Contact: over the site plot it grows a little and turns orange, and four survey pegs pop up in turn at the corners of the dashed boundary. The pin pulse is untouched.
      const plot = art.querySelector('.obj[data-k="plot"]');
      [[540, 80], [700, 80], [740, 160], [540, 160]].forEach((c, i) => {
        mk('path', { d: `M${c[0] - 4} ${c[1] + 5}L${c[0]} ${c[1] - 4}L${c[0] + 4} ${c[1] + 5}Z`, class: 'peg solidov', style: `--pd:${i * 90}ms` }, plot);
      });
      watch((p) => plot.classList.toggle('hot', p.x > 505 && p.x < 775 && p.y > 48 && p.y < 192), () => plot.classList.remove('hot'));
    }
  }
  if (!('IntersectionObserver' in window)) return;
  let seen = true;
  const apply = () => {
    const off = !seen || document.hidden;
    art.classList.toggle('off', off);
    run(!off);
    if (!off) lock();      // after a pause, line up with the page clock again
  };
  new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; apply(); }).observe(art);
  document.addEventListener('visibilitychange', apply);
})();
