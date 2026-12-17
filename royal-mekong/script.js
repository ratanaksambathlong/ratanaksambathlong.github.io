(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.getElementById('bg');
  const kind = document.body.dataset.bg;       // city | blueprint | zones | location | worksite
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
  const r2 = n => Math.round(n * 100) / 100;
  const rng = seed => { let s = seed; return () => (s = s * 16807 % 2147483647) / 2147483647; };
  // the same cell always gets the same number, whatever the screen size
  const hash = (a, b, s) => {
    let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const seg = (x1, y1, x2, y2) => `M${r1(x1)} ${r1(y1)}L${r1(x2)} ${r1(y2)}`;
  // dark mode: every car gets a warm glow and a headlight beam (hidden by CSS in light mode)
  const lights = (L, len, hw, rad, x0 = 0) => {                  // x0: how far in front of the vehicle's centre the beam starts (the front of the vehicle)
    const g = el('g', { class: 'beam' }, L.mid);
    if (rad) el('circle', { r: rad, fill: 'url(#halog)' }, g);
    el('path', { d: `M${r1(x0)} 0L${r1(x0 + len)} ${-hw}L${r1(x0 + len)} ${hw}Z`, fill: 'url(#beamg)' }, g);
    return g;
  };
  const aim = (g, x, y, deg, hidden) => {
    g.setAttribute('transform', `translate(${r1(x)} ${r1(y)}) rotate(${deg})`);
    g.style.visibility = hidden ? 'hidden' : '';
  };

  // Smooth motion for anything that follows the pointer or hands back to its idle loop: the speed builds up and dies
  // down (no jumps or snaps), is capped, and never overshoots. o[k] is the value, tg where it should go, h the time in ms.
  const glide = (o, k, tg, h, vmax, acc, gain) => {
    const vk = '_v' + k;
    for (let r = h; r > 0; r -= 25) {
      const st = Math.min(r, 25), d = tg - o[k], a = Math.abs(d);
      const vd = Math.sign(d) * Math.min(vmax, gain * a, Math.sqrt(2 * acc * a) * 0.9), v = o[vk] || 0;
      o[vk] = v + Math.max(-acc * st, Math.min(acc * st, vd - v));
      o[k] += o[vk] * st;
    }
  };

  // ---- traffic (Home, Services, Contact) ----
  // A car follows a route (a smooth line it drives along, round the roundabout where there is one) and never
  // disappears. It keeps its distance: behind another car on the same line it slows down; where two roads cross,
  // the car with the lower number goes first and the other waits a moment. Cars only reappear at the edge of the screen.
  const route = (pts, soft, turns) => {
    pts = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-6);   // a repeated point would give a zero-length piece with no heading
    if (soft) {                                                   // round the corners: each point moves to the average of its neighbours
      pts = pts.map((p, i) => {
        const w = Math.min(soft, i, pts.length - 1 - i);
        let sx = 0, sy = 0;
        for (let j = i - w; j <= i + w; j++) { sx += pts[j][0]; sy += pts[j][1]; }
        return [sx / (2 * w + 1), sy / (2 * w + 1)];
      });
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = cum[cum.length - 1];
    // turns: the speed a car may keep on each stretch of this route so that it never swings round faster than about 70 degrees a second
    const hv = pts.map((p, i) => {                                 // heading at each point: the average direction of the pieces on either side
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      return Math.atan2(b[1] - a[1], b[0] - a[0]);
    });
    let vm = null;
    if (turns) {
      const hd = (i) => Math.atan2(pts[Math.min(i + 1, pts.length - 1)][1] - pts[i][1], pts[Math.min(i + 1, pts.length - 1)][0] - pts[i][0]);
      const cap = pts.map((_, i) => {
        const a = Math.max(0, i - 4), b = Math.min(pts.length - 2, i + 4);
        let d = Math.abs(hd(b) - hd(a)); if (d > Math.PI) d = 2 * Math.PI - d;
        const l = cum[b] - cum[a] || 1;
        return d < 0.02 ? 1 : Math.min(1, 0.0012 * l / d);         // radians a millisecond: 0.0012 is about 70 degrees a second; px/ms = rate / curvature
      });
      vm = s => {                                                  // slowest allowed speed over the next 32 px
        let m = 1;
        for (let i = Math.floor(Math.min(Math.max(s, 0), len) / (len / (pts.length - 1 || 1))); i < pts.length && cum[i] < s + 32; i++) m = Math.min(m, cap[i]);
        return m;
      };
    }
    return {
      len, vmax: vm,
      at(s) {
        s = Math.min(Math.max(s, 0), len - 1e-6);
        let a = 0, b = cum.length - 1;
        while (b - a > 1) { const m = (a + b) >> 1; if (cum[m] <= s) a = m; else b = m; }
        const f = (s - cum[a]) / ((cum[b] - cum[a]) || 1), p = pts[a], q = pts[b];
        let dh = hv[b] - hv[a]; if (dh > Math.PI) dh -= 2 * Math.PI; else if (dh < -Math.PI) dh += 2 * Math.PI;
        return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, hv[a] + dh * f];   // the heading eases from one point's heading to the next, so the nose swings smoothly
      }
    };
  };
  // points every 2 px along a straight line or an arc (the angle goes down: round the roundabout the way the traffic drives)
  const dots = (out, x0, y0, x1, y1) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2)); for (let i = 0; i <= n; i++) out.push([x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]); };
  const arcDots = (out, cx, cy, rad, a0, a1) => { const n = Math.max(2, Math.ceil(rad * Math.abs(a1 - a0) / 2)); for (let i = 1; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]); } };
  // cars: { rt, s, v0, v, id, n, b }. o: { stop, slow, half } in px. place(c, x, y, rad) draws one.
  // Optional in o: acc / dec (px per ms per ms the car may speed up / slow down by, default 0.0001 / 0.0004), ease (1 / ms: eases the speed towards its target instead of changing at the full rate),
  // look / lead / ramp (ms: how far ahead a crossing car is looked for, and when a car starts to give way and has stopped), smooth (continuous version of the give-way rules: no flicker between go and wait).
  const drive = (cars, dt, o, place) => {
    while (dt > 0) {
      const h = Math.min(dt, 33); dt -= h;
      for (const c of cars) { const q = c.rt.at(c.s); c.x = q[0]; c.y = q[1]; c.a = q[2]; c.cx = Math.cos(q[2]); c.cy = Math.sin(q[2]); }
      for (const c of cars) {
        let tgt = c.rt.vmax ? Math.max(0.005, Math.min(c.v0, c.rt.vmax(c.s))) : c.v0;
        for (const d of cars) {
          if (d === c) continue;
          const dx = d.x - c.x, dy = d.y - c.y;
          if (o.smooth && d.rt === c.rt) {                                        // two cars on the same route (a circuit): the one behind keeps its distance along the route, round the corners too
            let ds = d.s - c.s; if (ds < 0) ds += c.rt.len;
            if (ds <= o.slow) tgt = Math.min(tgt, c.v0 * Math.min(1, Math.max(0, (ds - o.stop) / (o.slow - o.stop))));
            continue;
          }
          if (c.cx * d.cx + c.cy * d.cy > o.same) {                               // roughly the same direction: wait for the car in front
            const along = dx * c.cx + dy * c.cy, side = Math.abs(dx * c.cy - dy * c.cx);
            const back = -(dx * d.cx + dy * d.cy);                                // would the other car also count me as ahead of it (two lanes meeting at a shallow angle)? then only one of us waits
            if (o.smooth) {                                                       // smooth: the wish to slow down grows and fades gradually, so a car never flickers between 'go' and 'wait'
              if (along > 0 && !(back > 0 && d.id > c.id)) {
                const f = Math.min(1, Math.max(0, (along - o.stop) / (o.slow - o.stop))), sw = Math.min(1, Math.max(0, (o.half * 1.5 - side) / (o.half * 0.5)));
                tgt = Math.min(tgt, c.v0 * (1 - sw * (1 - f)));
              }
            } else if (along > 0 && along <= o.slow && side <= o.half && !(back > 0 && d.id > c.id)) tgt = Math.min(tgt, c.v0 * Math.min(1, Math.max(0, (along - o.stop) / (o.slow - o.stop))));
          } else if (d.id < c.id && !(c.free > 0) && o.smooth) {                  // crossing (smooth): where do the two lines cross, and who is there when?
            const den = c.cx * d.cy - c.cy * d.cx;
            if (Math.abs(den) > 0.15) {
              const u = (dx * d.cy - dy * d.cx) / den, wd = (dx * c.cy - dy * c.cx) / den;   // u: my distance to the crossing; wd: the other car's (negative once it has gone past)
              if (u > -2) {
                const ta = Math.max(0, wd) / Math.max(d.v, 0.004), tb = Math.max(0, u) / c.v0;      // the other car's real speed counts: a car creeping round a corner is in the junction for longer
                const together = Math.min(1, Math.max(0, 1 - (Math.abs(ta - tb) - 1800) / 1500)), inside = Math.min(1, Math.max(0, (18 - Math.abs(wd)) / 5));   // together: 1 when we'd be there at about the same time; inside: the other car is in the junction right now
                const w = Math.max(together, inside) * Math.min(1, Math.max(0, (wd + 14) / 10));   // fades out smoothly once it has gone by
                // give way by stopping a car's length before the crossing, at a speed that still lets the car brake gently to rest there
                const room = Math.max(0, u - o.clear * 1.1 - c.v * 350), vs = Math.sqrt(2 * 0.6 * (o.dec || 0.0004) * room);
                if (!(c.v > 0.012 && room < c.v * c.v / (2 * (o.dec || 0.0004)) * 0.5 && ta > 400)) tgt = Math.min(tgt, tgt + w * (Math.min(tgt, vs) - tgt));   // too close to stop gently: keep going and clear the junction, unless the other car is already in it
              }
            }
          } else if (d.id < c.id && !(c.free > 0)) {                              // crossing: the lower number goes first. Look 1.5 s ahead for a meeting.
            for (let t = 0; t <= (o.look || 1500); t += 250) {
              const ex = dx + (d.cx * d.v0 - c.cx * c.v0) * t, ey = dy + (d.cy * d.v0 - c.cy * c.v0) * t;
              if (ex * ex + ey * ey < o.clear * o.clear) { tgt = Math.min(tgt, c.v0 * Math.min(1, Math.max(0, (t - (o.lead || 500)) / (o.ramp || 1000)))); break; }
            }
          }
        }
        c.v += Math.max(-(o.dec || 0.0004) * h, Math.min((o.acc || 0.0001) * h, o.ease ? (tgt - c.v) * Math.min(1, o.ease * h) : tgt - c.v));
        c.wait = c.v < c.v0 * 0.1 ? c.wait + h : 0;
        if (c.wait > 8000) { c.free = 60; c.wait = 0; }                              // never stuck for good
        if (c.free > 0) c.free = Math.max(0, c.free - c.v * h);
        c.s += c.v * h;
        if (c.s >= c.rt.len) { if (o.end) o.end(c); else c.s -= c.rt.len; }
      }
    }
    for (const c of cars) { const q = c.rt.at(c.s); place(c, q[0], q[1], q[2]); }
  };
  // starting places: no two cars closer than 'gap' (checked along the roads where they are drawn)
  const spread = (cars, gap, r) => {
    for (const c of cars) {
      for (let tries = 0; tries < 60; tries++) {
        c.s = r() * c.rt.len;
        const q = c.rt.at(c.s); c.x = q[0]; c.y = q[1];
        if (cars.every(d => d === c || d.x === undefined || Math.hypot(d.x - c.x, d.y - c.y) > gap)) break;
      }
    }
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
    const cars = [], U = Math.max(1, S), unit = Math.hypot(TW / 2, TH / 2);
    for (let k = 0; k < Math.min(6, roadsOn.length); k++) {
      const q = roadsOn.splice(Math.floor(r() * roadsOn.length), 1)[0], dir = r() < 0.5 ? 1 : -1, lane = dir > 0 ? 0.32 : 0.68;
      const v = (0.012 + r() * 0.015) / 16.7, p0 = q.lo + r() * (q.hi - q.lo);
      // the road is driven from one end to the other, a little beyond the screen, so cars appear and leave out of sight
      const a = q.lo - 1, b = q.hi + 1, ends = dir > 0 ? [a, b] : [b, a];
      const at = p => q.ax ? P(q.strip + lane, p, 0) : P(p, q.strip + lane, 0);
      const pts = []; dots(pts, ...at(ends[0]), ...at(ends[1]));
      const v0 = v * unit;                                     // px per millisecond
      cars.push({ id: k, rt: route(pts), s: Math.abs(p0 - ends[0]) * unit, v0, v: v0, free: 0, wait: 0,
        n: el('circle', { r: 1.6 * U, 'fill-opacity': 0.6, class: 'solid-ink' }, L.mid), b: lights(L, 13 * U, 3.5 * U, 0) });
    }
    const place = (c, x, y, a) => {
      c.n.setAttribute('cx', r1(x)); c.n.setAttribute('cy', r1(y - 1));
      aim(c.b, x, y - 1, a * 180 / Math.PI);                 // the beam points the way the car drives
    };
    const gap = { stop: 9 * U, slow: 26 * U, half: 0.22 * TH, same: 0.8, clear: 8 * U };
    spread(cars, 16 * U, r);
    drive(cars, 0, gap, place);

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
        c.h = 48 * S; c.g = 0; c.th = 0; c.thd = 0; c.hk = 20 * S; c.ph = hash(c.i, c.j, 5) * 6.28; c.n = el('path', { d: crane(c, c.h), 'stroke-opacity': 0.6 }, lg);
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
            if (reduce) c.th = tgt; else glide(c, 'th', tgt, dt, 0.0012, 0.000004, 0.004);
            const th = c.th;
            const hk = (20 + (reduce ? 0 : 3 * Math.sin(t * 0.0007 + c.ph))) * S;
            if (Math.abs(h - c.h) > 0.1 || Math.abs(th - c.thd) > 0.002 || Math.abs(hk - c.hk) > 0.15) { c.h = h; c.thd = th; c.hk = hk; c.n.setAttribute('d', crane(c, h)); }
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
        if (!reduce) drive(cars, dt, gap, place);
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

  // Contact: the real streets around the head office (No. 81, Street 315, Toul Kork), drawn by hand as a schematic, not to scale.
  // Street numbers: the map's own names. Street 317, St 315 and Street 313 run side by side at a diagonal, Street 592 crosses them,
  // Street 598 runs north to south on the left. Units below are px of a reference view with the head office at 548, 655.
  function location(L0) {
    const r = rng(4), HO = [548, 672];
    // everything is drawn into groups that zoom and pan together (see view below)
    const L = {};
    for (const n of ['back', 'art', 'mid', 'top']) L[n] = el('g', { class: 'zm' }, L0[n]);
    // Traced from the Google Maps screenshot of the area (1441 x 1055 px, the head office pin tip at HO): each street was fitted to the road pixels
    // of the screenshot, and every end that meets another street stops exactly on that street's middle line.
    // [name ('' for the unnamed lanes), width in the screenshot (one per stretch when it changes), [points], how far an end runs on past the drawing's edge (-1: a dead end)]
    const map = [
      ['Street 598', 24, [[181.7, -41.8], [190.8, 147.8], [201.3, 337.3], [211.2, 526.9], [220.5, 716.5], [229.1, 906.1], [239.2, 1095.6]], [400, 400]],
      ['St 596', 9.5, [[288.8, -40.7], [333.2, 788.5]], [400, 0]],
      ['Street 317', 13.5, [[229.4, 911.1], [1036.1, -41.4]], [0, 400]],
      ['St 315', 13.5, [[237.7, 1098.8], [1209, -39.7]], [0, 400]],
      ['', 13.5, [[1079, -40.7], [1119.2, 9.2], [1128.1, 22.5], [1138.7, 42.7]], [400, 0]],
      ['', 9.5, [[1009.9, 193.7], [1052.2, 188.9]], [0, -1]],
      ['', 9.5, [[1076.9, 115.2], [1085.7, 141.7]], [0, -1]],
      ['', 9.5, [[1013.8, 189.1], [1065.3, 235.3], [1073.1, 244], [1076.2, 249.8], [1076.8, 255.7], [1073.1, 264.5], [1050.1, 287.7], [1044.4, 295.1]], [0, -1]],
      ['Street 313', [9.5, 13.5], [[436.4, 1073.7], [902.6, 522.8], [1382.9, -44.9]], [0, 400]],
      ['Street 592', 13.5, [[450.1, -40.1], [485.9, 5.9], [526.3, 71], [632.8, 237.3], [661.5, 284.8], [705.8, 361.2], [727.2, 395.4], [741, 415], [753.5, 430.2], [767.1, 444.2], [781.8, 456.8], [803.9, 472.7], [827.5, 486.8], [855.7, 501.3], [892, 518.1], [968.9, 552.1], [1153, 630.7], [1482.5, 773.9]], [400, 400]],
      ['Street 594', 13.5, [[339.1, -39.2], [636.7, 430.1]], [400, 0]],
      ['St 329', 13.5, [[297.9, 129.3], [442.5, 123.9]], [0, 0]],
      ['St 327', 13.5, [[195.6, 235], [496.7, 217.6], [586.7, 165.3]], [0, 0]],
      ['St 325', 13.5, [[309, 336.8], [568.9, 323.2]], [0, 0]],
      ['St 323', 9.5, [[314.9, 446.7], [635.6, 431.4]], [0, 0]],
      ['St 321', 9.5, [[320, 542.4], [550.8, 531.6]], [0, 0]],
      ['St 319', 9.5, [[325.1, 637], [463.9, 634.1]], [0, 0]],
      ['Street 1986', 22, [[-42.2, 604.5], [213.5, 573.2]], [400, 0]],
      ['Street 1984', 7.5, [[-40.5, 504.5], [58.4, 499.7]], [400, 0]],
      ['', 9.5, [[53.1, 444.1], [59.2, 507.7], [70.9, 590.7]], [-1, 0]],
      ['', 7.5, [[60.2, 514.5], [118, 508.4]], [0, -1]],
      ['', 9.5, [[-41.3, 422.1], [62, 408]], [400, -1]],
      ['', 9.5, [[11.2, 598], [17.7, 684.6], [19.9, 740]], [0, -1]],
      ['', 9.5, [[16.9, 674.5], [113.1, 669.9]], [0, -1]],
      ['', 9.5, [[-40.7, 2.2], [36.7, 7.9], [66.1, 8.4], [78, 10.2], [85, 12.6], [93.3, 18.5], [97.9, 27.4], [99, 39.1], [97.1, 52.9], [98.4, 66.7]], [400, 0]],
      ['', 9.5, [[-41.2, 71.5], [186.8, 63.7]], [400, 0]],
      ['', 9.5, [[-41.7, 142.7], [70.7, 138.4], [87.2, 138.5], [98.3, 140.2], [106.9, 144.8], [112.4, 153.3], [116.2, 168.9], [118.4, 195.2], [117.8, 207.2], [114.8, 217.4], [108.4, 224.8], [98.9, 228.9], [87.7, 230.7], [55.3, 232.8], [22.9, 237.8], [-41.4, 241.1]], [400, 400]],
      ['', 9.5, [[-41.3, 328.2], [200.7, 326.5]], [400, 0]],
      ['', 7.5, [[573.4, -41.1], [632.9, 45.4]], [400, -1]],
      ['St 574', 13.5, [[671.9, -41.8], [828.1, 204.2]], [400, 0]],
      ['St 572', 9.5, [[770.4, -41.2], [886.4, 135.3]], [400, 0]],
      ['St 570', 9.5, [[873.7, -40.1], [944.7, 66.6]], [400, 0]],
      ['St 566', 13.5, [[1141.6, 39.2], [1482, 189.6]], [0, 400]],
      ['St 554', 9.5, [[1335.4, 11.3], [1481.7, 73.3]], [0, 400]],
      ['', 9.5, [[1198.7, 172.8], [1391.1, 257.8]], [0, 0]],
      ['', 9.5, [[1390.6, 258.9], [1419.6, 268.1], [1482.2, 282.9]], [0, 400]],
      ['St 580', 9.5, [[1140.7, 241.4], [1356.2, 335.2]], [0, 0]],
      ['St 584', 9.5, [[1084.9, 307.2], [1415, 450.3]], [0, 0]],
      ['St 301', 9.5, [[1392.6, 254.5], [1442.3, 386.3], [1398.5, 489.1], [1387.4, 517.4], [1480.3, 558.8]], [0, 400]],
      ['St 303', 9.5, [[1258.9, 567.5], [1387, 517.2]], [0, 0]],
      ['St 588', 9.5, [[1026.9, 375.9], [1290.2, 490.1]], [0, 0]],
      ['St 590', 9.5, [[970.9, 442], [1480.8, 665.5]], [0, 400]],
      ['Street 307', 9.5, [[1481.6, 64.5], [1406.6, 223.4], [1343.9, 362.5], [1300.4, 464.8], [1245.4, 600.8], [1205.3, 690.3], [1191.5, 728.1], [1186.6, 747], [1183.3, 766.1], [1181.7, 785.2], [1181.8, 808.3], [1185.1, 839.3], [1197.9, 917.8], [1201.8, 957.8], [1204.7, 976.6]], [400, 0]],
      ['St 600', 9.5, [[827, 612], [1393.7, 857.2]], [0, 0]],
      ['', 9.5, [[864.9, 567.3], [1197.1, 712.8]], [0, 0]],
      ['Street 602', 9.5, [[712.9, 747], [745.3, 748.2], [770, 745.2], [990, 717], [1036.1, 702.5]], [0, 0]],
      ['Street 311', 9.5, [[828.2, 610.7], [878.3, 1017.8]], [0, 0]],
      ['Street 604', 9.5, [[626.9, 848.6], [645, 851.8], [662, 852.6], [690, 851.1], [1150, 793.1], [1181.7, 789.2]], [0, 0]],
      ['St 606', 9.5, [[526.9, 966.7], [1482.6, 846]], [0, 400]],
      ['Street 608', 13.5, [[239.4, 1098.6], [1481.6, 941.6]], [0, 400]]
    ];
    // the edges of all the streets above joined into one outline, so every edge line meets the next one and dead ends are closed
    // (worked out ahead of time from the list above, so a change there needs it worked out again); one line per run, [x, y, x, y, ...] in screenshot units
    const outline = [
      [-30,75.9,175,68.9,178.8,148.5,188.4,321.8,-30,323.4],
      [-30,332.9,189,331.3,199.2,527.5,201,563.6,74.1,579.2,65.4,517.7,118.4,512.1,117.6,504.7,64.4,510.3,63.9,507.1,57.8,443.6,48.4,444.6,53.3,496.2,-30,500.2],
      [-30,507.7,54,503.7,54.5,508.4,64.6,580.3,-30,591.9],
      [-30,614.1,7.3,609.5,13,684.9,15.2,740.2,24.6,739.8,22.4,684.4,22,679,113.3,674.6,112.9,665.2,21.3,669.5,16.7,608.4,202.1,585.7,208.5,717.1,217.1,906.6,226.6,1085],
      [258.3,1085,785.1,467.5,800.4,478.5,824.4,492.8,852.9,507.4,893.5,526.2,435.9,1067,293.2,1085],
      [1471,936.1,1208.4,969.3,1206.5,957.2,1202.6,917.3,1197.7,886.8,1471,852.3],
      [1471,842.7,1394.4,852.3,1188.6,763.3,1191.2,748,1196,729.5,1209.7,692.1,1220.7,667.5,1471,776.3],
      [1471,761.5,1226.2,655.2,1249.7,602.7,1261.2,574.4,1471,666.4],
      [1471,656,1270.4,568.1,1386.9,522.4,1471,559.9],
      [1471,549.5,1393.5,514.9,1402.9,490.9,1446.7,388.2,1446.9,387.3,1447,386.4,1447,385.5,1446.7,384.6,1402.7,267.7,1418.5,272.7,1471,285.1],
      [1471,275.4,1420.9,263.5,1398.4,256.4,1397.7,254.6,1410.9,225.4,1434.3,175.9,1471,192.1],
      [1471,177.4,1440,163.7,1471,98.1],
      [1471,75.8,1431.3,159.8,1276.4,91.4,1338.7,17.8,1471,73.9],
      [1471,63.6,1345.1,10.2,1379.1,-30],
      [1361.5,-30,1263.6,85.7,1152.7,36.7,1209.6,-30],
      [1191.9,-30,1140,30.7,1133.7,18.7,1124.8,5.4,1096.3,-30],
      [1079,-30,1113.8,13.2,1122.3,26,1130.6,41.8,783.1,449.1,771.7,439.3,758.5,425.7,746.4,410.9,732.8,391.7,711.6,357.7,709.7,354.4,1035.3,-30],
      [1017.6,-30,944,56.9,886.1,-30],
      [874.7,-30,937.6,64.5,885.8,125.7,783.4,-30],
      [772.1,-30,879.4,133.2,828.9,192.8,687.4,-30],
      [671.4,-30,819.7,203.6,702.5,342.1,667.3,281.4,638.5,233.7,532,67.4,491.6,2.3,466.5,-30],
      [449.4,-30,480.4,9.8,520.6,74.6,577.2,163,502.8,206.3,352.9,-30],
      [336.9,-30,430.5,117.6,302.3,122.4,294.1,-30],
      [284.6,-30,298.1,222.3,207.2,227.6,202.8,147.2,194.3,-30],
      [170.3,-30,174.5,59.4,102.7,61.8,101.9,53,103.7,39.2,102.6,27,102.3,25.6,97.5,16.3,97,15.6,96.4,14.9,87.4,8.5,79.5,5.7,66.2,3.7,36.9,3.2,-30,-1.8],
      [-30,7.8,36.4,12.6,65.7,13.1,76.9,14.8,82.8,16.9,89.6,21.7,93.3,28.8,94.2,39,92.4,52.8,93.2,62.1,-30,66.4],
      [700.4,365.4,721.5,399,735.8,419.3,748.7,434.9,762.3,448.9,774.4,459.3,250.1,1073.9,241.2,907.6,700.4,365.4],
      [966.2,558.3,1150.3,636.9,1212,663.7,1201,688.4,1194.4,706.4,872.7,565.5,902.6,530.2,966.2,558.3],
      [1155.7,624.5,971.6,545.9,913.6,520.3,974.2,448.6,1252.5,570.6,1241,598.9,1217.5,651.4,1155.7,624.5],
      [858.7,495.2,830.8,480.9,807.6,467.1,793.9,457.2,1015.2,197.9,1016.3,197.8,1061.9,238.7,1069.2,246.7,1071.6,251.2,1072,255,1069.1,261.8,1046.7,284.4,1040.6,292.2,1048.2,298,1053.7,290.8,1076.8,267.5,1077.5,266.3,1081.2,257.5,1081.5,256.6,1081.5,255.7,1080.9,249.3,1080.7,248.4,1080.4,247.6,1077,241.3,1068.5,231.8,1029,196.3,1052.7,193.6,1051.7,184.2,1024.2,187.3,1075.8,126.9,1081.2,143.2,1090.2,140.2,1083,118.4,1143.5,47.4,1254.5,96.4,900.7,514.6,894.8,511.9,858.7,495.2],
      [240.3,887.8,232.5,715.9,223.2,526.3,213.3,336.7,208,241,298.8,235.8,328.2,784,240.3,887.8],
      [337.1,773.4,330.1,641.6,450.9,639.1,337.1,773.4],
      [497.7,224.3,498.1,224.2,557,317.1,313.4,329.8,308.3,235.2,497.7,224.3],
      [319.4,441.7,314.1,343.3,565.3,330.1,626.8,427.1,319.4,441.7],
      [324.5,537.4,319.9,451.2,622.3,436.8,545.8,527.1,324.5,537.4],
      [329.6,632.2,325,546.9,537.4,537,459.1,629.4,329.6,632.2],
      [627.1,240.9,655.7,288.2,693.2,353,637.5,418.8,510,217.7,584.5,174.4,627.1,240.9],
      [307.6,221.8,303,135.9,438.9,130.8,489.9,211.2,307.6,221.8],
      [872.8,1011.7,449.8,1065.2,529.4,971.2,862.6,929.1,872.8,1011.7],
      [644.8,856.5,662.3,857.3,690.6,855.8,851.1,835.6,861.4,919.7,538.5,960.5,628.8,853.8,644.8,856.5],
      [1193.2,918.4,1197.1,958.3,1199,970.5,882.2,1010.6,872,927.9,1188.2,888,1193.2,918.4],
      [1177,794.6,1177.1,808.8,1180.4,839.8,1186.7,878.6,870.9,918.5,860.5,834.4,1177,794.6],
      [859.4,825,848.9,739.9,990.6,721.7,1035.9,707.6,1178.3,769.2,1177,785,859.4,825],
      [834.2,620.3,1022.5,701.8,989,712.3,847.7,730.4,834.2,620.3],
      [1187,726.5,1182,745.8,1179.6,759.4,834.8,610.2,866.3,573.1,1191.1,715.4,1187,726.5],
      [1256,561.8,980.6,441.1,1030.2,382.5,1284,492.6,1256,561.8],
      [1296,462.9,1287.6,483.8,1036.6,374.9,1088.2,313.8,1317.2,413.1,1296,462.9],
      [1339.6,360.5,1320.9,404.3,1094.7,306.3,1143.9,248,1349.9,337.6,1339.6,360.5],
      [1353.8,329,1150.3,240.4,1201.9,179.4,1384.8,260.2,1353.8,329],
      [1402.3,221.4,1388.7,251.5,1208.3,171.9,1267.3,102.1,1425.6,172.1,1402.3,221.4],
      [689.6,846.4,662,847.8,645.5,847.1,635.9,845.4,715,751.8,745.9,752.9,770.6,749.9,839.5,741.1,849.9,826.1,689.6,846.4],
      [824.8,622.1,838.3,731.7,769.4,740.5,745.1,743.4,722.8,742.6,824.8,622.1],
      [1187.5,773.1,1375.9,854.7,1196.1,877.4,1189.8,838.7,1186.5,808,1186.5,785.4,1187.5,773.1],
      [1394.1,487.2,1383.9,513.3,1267.4,559.1,1304.8,466.6,1325.9,416.9,1408.8,452.8,1394.1,487.2],
      [1437.2,386.2,1412.5,444.1,1329.7,408.1,1348.3,364.4,1392.2,266.9,1437.2,386.2],
      [-30,245.3,23.1,242.5,55.8,237.5,88,235.4,100.4,233.4,110.3,229.2,111.4,228.5,118.4,220.5,119,219.7,119.4,218.7,122.5,208,123.1,195.4,120.9,168.1,116.9,151.7,116.4,150.7,110.9,142.2,110.3,141.5,109.1,140.6,100.1,135.8,99,135.5,87.2,133.8,70.7,133.7,-30,137.5],
      [-30,147,70.8,143.2,86.8,143.2,96.8,144.8,103.6,148.4,108,155.2,111.5,169.7,113.6,195.3,113.1,206.4,110.5,215.1,105.5,220.9,97.6,224.3,87.2,226,54.6,228.1,22.4,233.1,-30,235.8],
      [-30,425.4,62.6,412.7,61.4,403.3,-30,415.8],
      [576.5,-30,629.8,47.5,636,43.3,585.6,-30]
    ];
    // the screenshot's buildings, each simplified to a box turned to its nearest street: [x, y, turn in degrees, length, depth]
    const houses = [
      [989.7,522.5,23,49.6,33],[1013.9,118.5,-50,33.1,44.9],[924.8,145.1,-50,29.6,48.7],[260.6,678.2,87,45.3,31.5],[1365.6,97.7,24,39.3,36.1],[691.9,643,-50,39.4,32.3],[393.3,777,-50,36.6,34.7],[1060,58.7,-50,31.2,39.6],[585.5,840,-50,30.6,39.7],[656.4,544.3,-50,29.8,40.7],
      [603.3,57.4,55,24.1,49.5],[860.9,233,-50,43.2,27.5],[265.2,831.2,-50,42.8,27.7],[436.5,1015.2,-50,30.9,38],[72.5,774,88,18.1,61.2],[1194.9,126.5,-50,25.7,43.1],[242.3,211.3,-3,48.6,22.4],[1358.1,286.6,114,60.5,17.8],[1296.2,649.8,23,47.7,22],[250.3,473.3,87,44.3,23.5],
      [1032.8,83.6,-50,33.4,30.4],[189.5,740.8,87,30.6,32.7],[922.9,423,-50,68.8,14.4],[1227.5,810.3,23,39.8,24.6],[419.1,749.7,-50,28.7,33.6],[505.6,866.5,-50,19.7,48],[955.4,119.7,-50,32.9,27.6],[765.2,139.5,58,67.2,13.5],[1176,679.6,24,31.9,28.3],[512.7,649.2,-50,36.1,24.3],
      [1313.1,77.3,-50,31.1,28.1],[289.8,966.1,-50,26.6,32.5],[403.5,838.9,-50,25.4,33.2],[187.4,706.6,87,27.8,30.1],[1323.3,288.1,24,35.9,23.3],[1131,768.5,23,33.4,25],[995.5,156.9,-50,32.4,25.6],[243.2,431.4,87,22.9,36],[627.9,71.4,55,13.5,60.6],[491.3,764.2,-50,31.6,25.7],
      [321.7,196.7,87,34.3,23.3],[236.5,182.6,87,21.8,36.6],[167.5,346.4,0,33.5,23.8],[944.2,24.9,56,25.1,30],[253.1,535.3,87,20.4,36.8],[235.6,156.7,87,20.2,36.4],[179.4,503,87,25.8,28.3],[1090,27.5,51,20.4,35.7],[520.6,685.5,-50,30,23.5],[532,11.5,58,20.9,33.4],
      [599.5,243.5,57,20.4,34.2],[330.5,62.9,87,18,38.4],[1367.5,765,23,22.5,30.7],[183.7,625.4,87,27.7,24.9],[1227.8,584.9,112,33,20.9],[1340.1,260.8,24,29,23.7],[320.8,34.3,87,21.6,31.8],[938,355.1,-50,23.6,29],[572.4,17.2,55,20.9,32.5],[1064.6,775.9,-7,21,32.2],
      [798.3,995.5,-7,30.8,21.9],[479.8,904.2,-50,31.1,21.6],[823.1,763.7,83,34.2,19.6],[1146.6,813.6,-7,40,16.5],[1182.7,951,84,30.1,21.8],[1169.4,84.8,24,32.1,20.4],[778.8,609.3,-50,19.5,33.5],[1027.9,317.5,128,19.6,33.3],[1249.5,535.6,112,29.3,22.1],[866,441.8,-50,17.7,36.3],
      [743.3,155.6,58,28.8,22.1],[1050.4,413.1,23,25.6,24.8],[1437.6,463.1,113,42.4,14.9],[237.4,132.2,87,20.3,31.1],[731.2,488.7,-50,29.2,21.6],[565.9,75,57,27.4,22.6],[988,359.3,-50,20.1,30.6],[1226,525.5,24,21,28.9],[1136.6,125.5,-50,20.1,29.9],[1075.2,684.6,24,19.6,30.6],
      [57.5,720.5,88,11.1,53.4],[162.3,217.8,87,29,20.4],[249.4,406.9,87,17.8,33.2],[966.3,179.6,-50,24.6,23.8],[794.5,767.4,-7,20.9,28],[1342.5,987.9,-7,17.9,32.4],[49.6,819.5,88,18.2,31.8],[1011.3,431.6,-50,22,26.1],[840.2,454.2,31,20.7,27.7],[780.4,410.6,46,19.9,28.7],
      [553.5,366.3,58,18.7,30.3],[999,743.3,-17,15.8,35.7],[239.8,254,-3,34.3,16.3],[744.6,965.1,-7,19.3,28.9],[347.5,195.5,-3,20.6,27],[1138.5,358,23,22.8,24],[963.4,846.8,-7,22.4,24.4],[816.1,900.3,-7,18.7,29.2],[149,13.9,87,15.7,34.7],[403.7,566,-3,20,27.2],
      [1418.5,709,23,18.1,29.9],[1149.3,589.6,23,20.3,26.6],[254.4,560.9,87,18.2,29.3],[432.7,600.5,-1,19.6,27.2],[719,970.8,-7,17.5,30.4],[965.7,332.1,-50,30.3,17.5],[450.4,75.1,58,18.3,28.8],[423.9,373.6,-3,20.9,25.2],[762.8,905.7,-7,21.1,24.8],[1156.2,839.1,84,19.7,26.3],
      [873,5.3,56,20.7,24.9],[916.9,66.5,-50,21.4,24],[1116,346.6,23,20.3,25.3],[974.4,141.1,-50,33.8,15.1],[1069.5,517.2,24,21.5,23.7],[545.7,896.9,-50,12.4,40.9],[226.4,78.8,87,16.8,30.1],[687.5,38,58,20.7,24.3],[786.7,30.6,57,20.1,25],[300.2,739.7,87,19.3,25.8],
      [701.7,428.2,55,21.3,23],[406,661.4,-1,20.8,23.5],[1430.7,925.4,-7,19.1,25.4],[1020.1,874.4,-7,19.3,25.1],[790.5,908.7,-7,16.6,29.1],[959.2,785.5,-7,19.5,24.7],[1213.6,616.7,114,25,19.2],[479.8,55.8,58,20.3,23.6],[1194.2,33.4,24,26.9,17.8],[1166.9,370.8,23,19.7,24.3],
      [1264.3,445.9,23,26,18.4],[21.9,279.3,177,17.7,27],[281.7,209.3,-3,21.9,21.8],[485.2,950.2,-50,20.8,22.8],[735.3,909.4,-7,18.3,25.9],[370.1,79.2,58,26,18.2],[983.3,307.3,-50,21,22.4],[473.1,748.1,-50,31.2,15],[434.6,570.3,-3,18.5,25.2],[1267.8,899.7,-7,16,29.1],
      [1222.8,945.2,84,24.3,19.1],[239.3,303.9,87,17.5,26.4],[511.6,933.7,-50,21.3,21.6],[577.1,639.6,-50,19,24.2],[611.1,811.5,-50,18.3,25.1],[894.4,981.6,83,21.6,21.2],[1175.6,507.1,24,20.7,22.1],[1075.7,863.5,-7,22.5,20.3],[900,49.1,56,16.3,28],[1382,921.9,-7,16.6,27.4],
      [804.7,803.7,-7,17.5,25.8],[929.3,787.8,-7,18.8,24],[169.4,410,87,12.7,35.5],[254,511.1,87,19,23.7],[693.2,474.4,-50,23.8,18.9],[738.5,774.5,2,14.3,31.4],[522.9,1036.2,-7,16.8,26.7],[991.4,841.5,-7,18.5,24.2],[1020.6,1029.6,-7,14.3,31.3],[1288.1,609.8,24,16.2,27.6],
      [886.8,888,83,24,18.6],[422.3,31.5,58,13.9,32.1],[343.6,494.9,87,21.4,20.8],[362.1,261.7,-3,16.3,27.3],[1414,786.7,23,16.8,26.4],[607.7,922.4,-50,21.1,21],[186.5,669.5,87,13.1,33.7],[849.9,21.9,57,19.1,23.1],[927.7,205,-50,24.5,18],[181.3,554.8,-7,26.7,16.5],
      [643.1,885.8,3,20.6,21.3],[543.6,38.8,58,19.5,22.5],[1398.9,884,-7,17.2,25.5],[937.4,856.3,-7,17.9,24.5],[1425.5,500.2,111,20.3,21.6],[493.6,719.4,-50,19.3,22.7],[596.5,1022.4,-7,16.9,25.9],[554.7,873.2,-50,16.5,26.4],[872.3,478.1,25,16,27.1],[1405.7,666.2,24,17.4,24.9],
      [183,650.9,87,14,30.8],[1387.9,704.7,23,20.9,20.6],[388.6,264.7,-3,20.4,21.1],[370.2,196.7,-3,17,25.3],[907.1,853.2,-7,17.9,23.9],[1036.1,783.1,-7,17.5,24.4],[753.5,1002.3,-7,17.7,24.1],[243.6,382,87,19.2,22.2],[837.5,864.9,83,21.3,20],[153.2,882.9,87,13,32.7],
      [325.8,157.4,87,29.9,14.2],[450,505,-3,19.2,22.1],[1298.1,528.1,112,24.8,17.1],[1263,599.8,112,26.3,16.1],[262,78.7,87,18.4,23],[1340.9,756.6,23,19.3,21.9],[973,697.6,23,20.8,20.3],[57.5,700.5,-3,45.4,9.3],[474.8,375.4,-3,19.2,21.8],[452.6,474.8,-3,18.5,22.6],
      [383.2,603,-1,18.7,22.2],[1258.3,826.4,23,21.2,19.5],[424.5,954.4,-50,17.5,23.6],[273.1,382.4,87,18.1,22.8],[1037.8,443.4,24,17.7,23.3],[1260.1,752.7,23,20.7,19.9],[545.1,1029,-7,18.5,22.2],[747.3,809.9,-7,17.7,23.2],[450.1,181.3,58,18.9,21.7],[365.8,297.6,-3,16.4,25],
      [1270,936.2,-7,16.4,25],[516.1,120.2,57,18.2,22.5],[1223.6,36,24,17.6,23.1],[1152.4,956.9,-7,19.8,20.5],[1172.4,597.7,23,16.6,24.4],[286.8,508.1,87,18.9,21.4],[356.1,836,-50,16.3,24.8],[505,501.5,-3,17.2,23.4],[856.1,134.7,-50,22.7,17.7],[1289.5,173.8,24,19.5,20.6],
      [1097.3,567.1,23,18.5,21.7],[1374.9,178.4,24,17.8,22.5],[482.8,565.2,-3,18.8,21.3],[376.5,503.8,-3,21.4,18.7],[63,302.5,0,18.6,21.5],[524.7,396.5,-3,16.9,23.6],[1252,997.1,-7,12.4,32.1],[711.5,910.9,-7,17.1,23.2],[1435.3,202.8,115,22.9,17.3],[1385,73.3,23,24.6,16.1],
      [1199.2,390.3,23,19.9,19.9],[590.6,403.6,58,23.8,16.6],[526.8,468.9,-3,17.2,22.9],[809.2,348.7,-50,17.8,22.1],[534.8,806.9,-50,18.3,21.4],[673,453.4,-50,18.6,21],[480.1,115.6,58,16.9,23.1],[771.5,965.3,-7,18.5,21.1],[580.4,287.7,58,17.1,22.8],[784,869.6,-7,17.7,22],
      [172.4,480.8,87,11.5,33.8],[442.4,290,-3,18.4,21.1],[810.1,868.4,-7,16,24.2],[1055.3,740.1,23,20.7,18.7],[635.1,918,-7,18.6,20.8],[539.6,219.1,-30,22.8,16.9],[685.9,887.8,-3,17.6,21.7],[172.4,465.4,87,11.4,33.5],[1232.5,854.5,-7,23.7,16.1],[372.3,373.5,-3,19.8,19.2],
      [733.1,366.8,58,35.8,10.6],[1142.7,393.6,23,21.3,17.8],[516.6,289.1,58,22.7,16.7],[283.2,430.1,87,17.7,21.4],[986.3,938,-7,20.8,18.2],[1122.5,1015,-7,12.4,30.4],[1325.5,475.9,112,12,31.4],[572.5,1030.6,-7,16.8,22.4],[401.4,507,-3,19.7,19],[1150.4,913.8,-7,17.7,21.1],
      [1296.2,428,113,21.7,17.2],[1425.5,886.1,-7,18.1,20.6],[777.9,803.8,-7,18,20.7],[198.9,1042.4,87,9.2,40.4],[975.2,747.4,-7,16.3,22.8],[887.5,592.4,24,27.9,13.3],[75,86.5,-2,17,21.8],[453.1,933.9,-50,17.3,21.4],[1246.2,939.4,-7,20.9,17.7],[814.7,75.1,57,16.5,22.4],
      [288.7,637.4,87,19.8,18.6],[1207.9,294.5,24,15.5,23.7],[1375.3,802,23,20.4,18],[1101.5,692.2,24,16.6,22.1],[332.4,466.6,87,21.2,17.3],[285,560.4,87,19.1,19.2],[627.7,348.4,58,21.5,17],[828.7,265.3,-50,18.4,19.8],[1090.7,331,-50,18.3,19.9],[398.9,153,-2,12.6,28.9],
      [171.5,450.6,87,10.8,33.7],[288.3,532.8,87,16.2,22.4],[426.4,193.6,-3,19.4,18.7],[356.6,588,87,19.6,18.5],[169.3,384.1,87,10.8,33.4],[734,4.4,58,18,20],[852.9,987.3,83,21.4,16.8],[639.4,780.8,-50,21.5,16.7],[597.4,305.7,58,17.4,20.5],[292.3,660.2,87,17.9,19.9],
      [651.5,336.6,60,17.6,20.2],[286.5,403.5,87,16.2,21.9],[789.1,91,58,16.8,21.1],[1120.7,574.9,23,17.7,20],[838.7,3.1,57,17,20.8],[156.5,173.9,87,9.9,35.7],[476,500.4,-3,17.8,19.8],[403.3,100.9,58,27.1,13],[531.3,908.1,-50,9.9,35.4],[735.5,876,-7,14.6,24],
      [747.8,353.1,-50,10.9,32.1],[180.3,599.1,-7,23.2,15],[251,612,87,15.2,22.8],[460.6,31.3,58,14.4,23.9],[1158.1,281.8,24,19.7,17.4],[1184.6,233.9,24,18,19],[949.3,751.9,-7,16.6,20.5],[831.7,152.8,-50,21.4,15.9],[1281.1,266.6,24,18.9,18],[650.4,31.9,55,12.8,26.5],
      [401.2,193.6,-3,15.1,22.4],[46.1,426.4,-8,22.7,14.9],[648,1014.3,-7,15.5,21.8],[122.5,35.7,85,15.2,22.2],[770.8,11,57,16.6,20.3],[1200.4,519.7,24,19.5,17.2],[1040.9,503.3,24,17.3,19.3],[1327.3,784.8,23,14.1,23.6],[838.5,119.6,57,17.6,18.8],[285.9,483.1,87,17.3,19.1],
      [872.4,788.7,83,17.3,19.1],[452.9,13.2,52,16.9,19.5],[417.8,290.5,-3,16.3,20.2],[1261.3,504.9,112,21.9,15],[415.2,262.1,-3,15.2,21.6],[1276.8,16.6,-50,17.1,19.2],[229.5,60.4,-2,35.6,9.2],[981.3,777.8,-7,12.4,26.4],[1405.9,370.1,69,10,32.7],[1039.7,837.1,-7,17,19.2],
      [978.5,596.5,24,18,18.1],[774.4,68.8,58,17.4,18.7],[370.3,417.3,-3,14.9,21.8],[580.3,452,-3,21.5,15.1],[20.5,344,0,37.5,8.6],[119,303,0,10.5,30.5],[1079,644.5,24,23.5,13.6],[356.9,611.5,-1,18.5,17.2],[1376,891.7,-7,16.3,19.5],[396.6,405,-3,12.8,24.8],
      [1024.3,538.1,23,15.3,20.7],[1137.7,714,24,17.2,18.4],[912.6,882.9,-7,15.3,20.6],[776.8,695.7,-50,19.2,16.4],[50.5,623.5,-7,13.9,22.6],[294.1,713.8,87,16.7,18.8],[97,425,-8,16.1,19.5],[764.3,537,-50,17.4,18],[626.2,518.1,-50,26.9,11.6],[377.2,694.4,-50,19.5,16],
      [701.3,714.7,-50,7.1,43.9],[358.6,1044.5,-7,18,17.3],[798.7,971.3,-7,19.3,16.1],[1370.8,500.7,111,15,20.7],[261.5,53.2,87,15.5,20],[1423.9,821.9,-7,16.1,19.2],[377,168.8,-2,18.6,16.6],[1349.7,505.3,-21,14.6,21.1],[149,32.3,-2,22.7,13.5],[609.1,325,58,13.9,22],
      [1063.3,959.9,-7,16.3,18.7],[31.8,627.1,86,25.1,12.1],[372.5,473.8,-3,14.6,20.8],[254.6,355.6,87,21.5,14.1],[891.7,952.6,83,17.2,17.6],[491.4,77.1,58,16.1,18.8],[634.2,584.6,-50,16.7,18.1],[173.5,427.3,87,8.5,35.5],[1177.9,569.6,24,15.3,19.7],[267.4,129.8,87,19.6,15.3],
      [835.5,894.6,83,22.2,13.5],[1413,13.6,23,18.6,16.1],[827.6,1000.5,-7,12.5,23.9],[1349.5,799.3,23,15.7,19],[186,841.8,87,6.7,44.5],[428,510.5,-3,17,17.5],[465.1,93.4,58,16.2,18.3],[885.1,861.6,83,15.6,19],[439.4,261.1,-3,16.9,17.5],[812.2,663.2,83,15.5,18.9],
      [1046.7,877.7,-7,15.5,18.8],[1388,539.6,24,13.8,21.1],[1234.5,402.6,23,17,17.1],[194,816.5,87,9.5,30.6],[932.4,563,24,17.3,16.8],[1434,972.1,-7,12.9,22.5],[1139.7,1015.4,-7,9.4,30.8],[702.2,691,-50,14.1,20.5],[1436.2,93.4,115,20.2,14.3],[1026.4,29.9,-50,16.5,17.5],
      [553.6,468.2,-3,17.8,16.2],[633.8,311.7,60,15.8,18.2],[185.5,684.3,87,9.1,31.6],[767.9,381,55,21.3,13.5],[800.8,55.5,57,16.8,17.1],[751,727.8,-50,19.1,15],[1092.6,371.3,23,13.6,21],[1071.2,429.5,23,17.1,16.7],[633.5,731.9,-50,26.9,10.6],[804,390.9,-50,17.7,16.1],
      [1167.6,138.1,-50,13,21.9],[622.7,281.4,59,9.8,29],[1255.6,707.2,23,20,14.2],[204.9,1011.8,87,12.5,22.7],[1419.5,979.9,-7,7.6,37.2],[948,643.7,23,18.7,15.1],[200.9,997.8,87,8.2,34.4],[874.7,664.6,23,14,20.1],[569.9,266.7,58,14.1,19.9],[1232.2,706.6,110,22.8,12.3],
      [102,718.5,-3,26.7,10.5],[1430.6,137,115,18.9,14.8],[1095.9,1018.3,-7,8.5,32.9],[1328.1,742.4,23,7.7,36.3],[1016.1,330.9,-50,10.9,25.5],[1077.1,367.3,23,11.2,24.8],[1239.7,163.9,24,16.6,16.7],[503.6,98.4,57,13.6,20.3],[1262.4,135.9,-50,17,16.2],[471.8,597.2,-50,37.7,7.3],
      [348,418.5,-3,17,16.1],[664.9,101.4,55,16,17.1],[1314.1,845.6,-7,17.2,15.9],[729.6,194.5,58,12.2,22.4],[1189.3,322,23,10.8,25.3],[406,595.2,-1,18.7,14.6],[228,8.5,87,10.2,26.7],[10.5,815.9,88,17,16],[1083.3,741.1,23,20.6,13.2],[390.3,291.3,-3,15,18.1],
      [1430.7,565.4,24,8.4,32.3],[827.6,798,83,14.5,18.7],[341,249.5,-3,10.5,25.8],[1333.1,894.9,-7,13.4,20.2],[355.8,565,-3,18.5,14.6],[163.5,293,0,21.6,12.5],[1119.5,861.4,-7,13.8,19.5],[247.5,278,-3,14.2,18.9],[471.5,264.4,-3,25.8,10.4],[953,515.1,24,15.3,17.5],
      [1238.4,438.3,23,10.2,26.2],[286.9,585.5,87,14.2,18.8],[1099.2,44.6,-50,23.4,11.4],[958.3,625,24,21,12.7],[478.5,410.9,-3,19.9,13.4],[952.9,415,-50,19.3,13.8],[425.3,807.7,-50,19.3,13.8],[555.6,240.6,58,12.4,21.4],[1105,954.6,-7,13.5,19.6],[568.7,993.8,-7,16.9,15.6],
      [1260.5,324.9,24,14.4,18.3],[985.3,636.1,24,19.5,13.5],[1314.5,378.9,113,18,14.6],[1393.6,337,69,7.6,34.5],[100.5,699.4,-3,25.7,10.2],[671.2,1007.2,-7,17.7,14.8],[849.8,959,83,21.6,12.1],[500.9,393.2,-3,17.9,14.6],[365.4,817.3,-50,13.6,19.2],[748.2,25.1,58,16.7,15.6],
      [1133.5,476.8,24,16.7,15.6],[466.5,248.2,-3,17.6,14.8],[192.5,829.8,87,8.2,31.7],[292.4,887.5,-50,15.5,16.7],[431.1,475.5,-3,11.2,23.1],[1354.5,169.7,24,18.6,13.9],[181.6,881.4,87,13,19.8],[821.3,514,27,13.1,19.6],[338.4,1027.1,-50,18.6,13.8],[920.4,689,23,15.5,16.4],
      [950.1,975.7,-7,10.2,24.9],[535.8,988.1,-50,18.5,13.7],[603.6,269.7,59,19.8,12.8],[1397,347.7,69,7.5,33.7],[1284.6,826.8,23,19.1,13.2],[261.3,5.5,87,10.6,23.7],[1256.4,411,23,11.4,22],[1359.1,936,-7,15.2,16.5],[490.3,137.2,58,12.4,20.2],[771.7,773.1,-7,12.9,19.4],
      [161.4,187.8,87,9.1,27.5],[595.3,993.2,-7,16.9,14.8],[1307.7,772.5,23,15.9,15.7],[1240.1,495.9,23,12.8,19.5],[293.6,765,87,17.2,14.5],[392.7,877.9,-50,23,10.8],[1114,658.7,24,15.3,16.1],[1357.4,888.5,-7,8.3,29.6],[1214.7,234.8,24,19.8,12.3],[243.5,324,87,13.5,18],
      [925.9,756.9,-7,21.3,11.4],[905.9,166.8,-50,12.9,18.8],[248.5,643.5,87,12.2,19.8],[243.9,738.8,87,16.4,14.7],[1161.3,159.1,-50,11.5,20.9],[889.5,692.7,-7,17.1,14],[83.9,304,0,8.4,28.5],[1413.4,558.2,24,7.5,31.8],[1086.4,779,-7,14.1,16.9],[922.9,949.5,-7,12.8,18.6],
      [836.6,1047.7,-7,18.6,12.8],[973.3,985.3,-7,14,17],[1109.6,927.2,-7,10.9,21.8],[1176.4,316.1,23,9.9,24],[989.5,493.1,24,21.5,11],[267.7,908.5,-50,13.8,17.1],[617,1020.1,-7,8.8,26.8],[592.1,628,-50,8.1,29.1],[1407.5,982.5,-7,5.9,39.8],[448.2,975.2,-50,22.2,10.5],
      [1201.6,753.2,100,14.4,16.1],[96.5,300,0,7.6,30.5],[1030.7,660.6,24,12,19.3],[179.9,524.2,87,8.7,26.6],[1230.3,751.9,23,15,15.4],[968,880.1,-7,17.9,12.9],[696.7,974,-7,14.6,15.8],[171.1,368.7,87,10.2,22.6],[969.4,1041.8,-7,9.8,23.5],[302.5,866.9,-50,13.7,16.7],
      [1277.9,994.5,-7,7.4,30.9],[235,29.2,87,13.5,16.9],[1244.8,343.6,23,16.5,13.8],[1230.8,247.2,24,11,20.7],[598.6,612.8,-50,14.5,15.7],[202.3,951.8,87,8.3,27.4],[1158.6,404.3,23,8.7,26.1],[52.5,84.7,-2,13.1,17.3],[546.9,400.4,-3,16.3,13.9],[1307.2,504,112,15.1,15],
      [816.3,695.6,83,12.1,18.6],[1191.3,477.8,23,14.8,15.2],[945,950,-7,16.3,13.8],[1221.5,917.5,84,15.6,14.4],[1013.3,941.6,-7,14.4,15.6],[416.8,146.5,-2,12.6,17.8],[257.6,582.7,87,12.8,17.5],[1251.8,723.6,23,19.3,11.6],[1295.6,742.7,23,18.6,12],[1256.1,255,24,11.2,19.9],
      [520.3,187,-30,23.2,9.6],[402.1,482.1,-3,18.7,11.9],[89.5,111.8,0,25.5,8.7],[1362.4,637.9,24,17.6,12.6],[628.7,986.7,-7,9.8,22.6],[178.5,538.6,87,8.6,25.7],[82.8,619.5,-7,9.2,23.8],[572.8,782.5,-50,25.7,8.5],[556.7,625.8,-50,21.4,10.2],[927.2,632.9,23,16.9,12.9],
      [479.4,869.6,-50,9.6,22.7],[1403,913.8,-7,14,15.5],[497.3,369.5,-3,12.1,17.9],[167.3,154.1,87,13.5,16],[693.4,918.2,-7,7.8,27.6],[319.8,11,87,13.2,16.3],[1109.3,1018,-7,7.1,30.3],[1375.4,677.6,23,21.5,10],[423.1,165.1,58,14.3,15],[1212.2,423.7,23,10.5,20.4],
      [1203.6,1000.6,-7,7.7,27.8],[252.4,770.4,87,13.8,15.5],[1261.4,232.5,24,17.2,12.4],[1030.4,239.4,42,16.4,13],[478.7,1048,-50,14.8,14.4],[933.4,1038.5,-7,7.1,30],[1398,687.3,23,18.2,11.7],[292.2,688.8,87,16.8,12.6],[77.2,557.3,82,33.6,6.3],[783,282.5,-50,16.4,12.9],
      [907.7,549.8,-50,16.9,12.5],[1196.9,580.2,24,11.8,17.9],[808.4,138.3,58,17.6,12],[592,791.7,-50,25.7,8.2],[442.9,399.4,-3,24.4,8.6],[472.4,968.2,-50,10.8,19.3],[1174.7,408.8,23,9,23],[858.4,695.6,83,12.3,16.8],[279.8,455.8,87,13.4,15.4],[56.1,278.3,171,14,14.7],
      [68.5,732.6,88,6.5,31.6],[1003.1,649.5,24,11.6,17.7],[1299,280.5,24,7.1,28.9],[962.9,940.1,-7,10,20.5],[1226,335.1,23,12.2,16.8],[1207.1,738.3,105,12.4,16.5],[1015.5,618.3,24,17.1,11.9],[539.6,600.6,-50,18.6,10.9],[352.1,150.9,-2,18.6,10.8],[661.1,837.5,3,16.6,12.1],
      [889.8,484.6,25,8.7,23],[893.7,565.8,24,19.2,10.4],[680.7,732.2,-50,12.2,16.3],[616.3,570.5,-50,17.7,11.2],[1201.6,326.2,23,7.8,25.4],[603.2,539.4,-50,12.3,16.1],[899.9,189.4,-50,15.9,12.4],[14,151.8,-2,26.6,7.4],[375.6,868.6,-50,12.3,16],[886.9,769.4,-7,16.5,11.9],
      [641.4,397.9,-50,15.3,12.8],[36.3,86,-2,11.7,16.7],[1314.3,987.5,-7,8.5,22.9],[1260.1,849.1,-7,13.8,14.1],[753.2,622.8,-50,14.2,13.7],[1190.5,609.1,23,11.4,17],[563.5,572.8,-50,13.6,14.2],[1006,1034.5,-7,8.5,22.7],[1217.6,998.6,-7,7,27.5],[1034.3,938.6,-7,12.9,14.9],
      [21.7,256.9,177,19.4,9.9],[1190.8,285.7,24,15,12.8],[1401.2,411.9,113,6,31.9],[1346.9,62.7,-50,9.5,20.1],[777.4,719.6,-7,14.3,13.3],[567.3,975.5,-7,19.4,9.8],[1235.8,734.5,110,10.9,17.4],[1312.9,188,24,8.3,22.8],[41,208.7,171,14,13.5],[1168.4,1011.3,-7,7.2,26.2],
      [1312.8,250.6,24,8,23.5],[614.5,990.2,-7,8.3,22.6],[977.6,91.2,-50,17.2,10.9],[1334.2,455.6,113,6,31.2],[730.2,817.8,-7,10.5,17.8],[385.7,1024,-7,12.8,14.6],[544.5,161.2,-30,15.3,12.2],[981.7,1032.2,-7,5.4,34.5],[164.4,256.4,87,6.7,27.8],[491.9,288.8,-3,11.1,16.7],
      [1276,418.5,23,8.5,21.7],[91.5,554.2,82,29.2,6.3],[199.5,975.5,87,7.1,25.8],[267.4,21.5,87,8.5,21.5],[1289,248.2,24,16.9,10.8],[1053.5,931,-7,7.1,25.7],[349.1,396,87,11.2,16.2],[401.8,995,-50,17.1,10.6],[1396.6,319.1,69,9.3,19.4],[862.3,1049.2,-7,18,10],
      [709.8,879,-7,13.4,13.4],[1086.1,931.8,-7,9.3,19.3],[1004.4,274.3,128,14.7,12.2],[169,396.5,87,6.7,26.7],[1389.6,302.3,114,13.3,13.4],[1301.7,571.6,24,13.5,13.2],[816.3,547,-50,12.9,13.8],[620.8,602.3,-50,10.4,17.1],[1276.2,717.6,23,14.5,12.2],[1187.6,414.1,23,7.5,23.5],
      [294.3,809,-50,12.4,14.2],[455.4,570.7,-3,12.3,14.3],[3.5,481,-3,6.6,26.6],[199,965.6,87,5.4,32.5],[773.2,997.1,-7,8.8,19.8],[339.9,2.6,58,11,15.8],[167,241.4,87,8.3,20.8],[386,194.9,-3,7.6,22.6],[1125.4,644.2,23,14.8,11.6],[1213.4,724.5,110,9.8,17.5],
      [1337.6,585.1,24,15.4,11.1],[1071.2,1022.5,-7,7.2,23.7],[1238.4,303.2,24,13.1,13],[1332.8,442.4,113,9.4,18.1],[964.1,289.6,-50,18.1,9.4],[574.1,470.9,-50,11.8,14.4],[805.2,528.9,31,11.8,14.4],[651.1,8.4,55,8.8,19.3],[419,399.5,-3,9.7,17.5],[797.4,188.5,58,14.6,11.6],
      [1011.4,777,-7,8.1,20.8],[1426.2,674.7,24,8.2,20.5],[1310.6,897.4,-7,11.5,14.6],[720.3,1001.1,-7,13,12.9],[1431.6,804.6,-7,15,11.1],[1358.9,914.9,-7,14.6,11.4],[1167.4,914.1,-7,6.4,26],[681.4,829.7,-3,15.4,10.8],[1367.1,553.8,-21,7.6,21.8],[781.3,499.8,-50,12.5,13.2],
      [50.4,568.1,82,21.7,7.6],[718.7,652.2,-50,20.1,8.2],[1392.3,6.9,23,10.1,16.3],[628.7,1018.2,-7,7,23.5],[190,764.5,87,8.7,18.9],[1273.1,166.9,24,8.4,19.5],[790.5,319.8,-50,8.9,18.4],[902.8,1039.8,-7,13.3,12.3],[115.6,623.7,-7,7.3,22.4],[1098.5,652.2,24,10.3,15.8],
      [617.2,256.6,59,10.3,15.8],[383.6,660,-1,7.2,22.6],[1079.7,413,23,18.4,8.8],[1191.9,153.6,-50,10.3,15.7],[527.8,583.5,-50,19,8.5],[761.9,655.1,-50,10.2,15.7],[577.6,582,-50,17.2,9.3],[356.6,692,87,13.1,12.2],[781.7,367.3,-50,9,17.7],[1396.9,187.2,115,7.6,20.9],
      [852.2,202.1,-50,12.7,12.5],[579.3,231.8,57,13,12.2],[1089.2,955.5,-7,8.7,18.2],[1149.8,96.3,-50,11.8,13.4],[909.1,771.9,-7,7.7,20.5],[708.9,500.4,-50,8,19.7],[568.1,413.3,-3,10.3,15.3],[627.9,291.6,59,5.7,27.5],[522.7,507.1,-3,6.9,22.7],[136.3,519.9,-6,8.2,19.1],
      [89.5,371.5,0,13.6,11.5],[279.5,162.7,87,7.2,21.7],[475.6,394.4,-3,19.5,8],[991.6,1028.3,-7,6.5,24],[1284.2,364.3,23,9,17.3],[234,111.4,87,7.5,20.7],[502.4,1040.5,-7,13.5,11.5],[1434.6,34,23,11.4,13.6],[1005.3,593.3,23,9.8,15.8],[743.4,664.4,-50,6.8,22.7],
      [550.3,613.3,-50,23.7,6.5],[164.2,125.9,87,7.3,21.1],[1182.6,381.7,23,9.8,15.7],[753.3,397,55,20.4,7.5],[888.7,936.7,-7,20.1,7.6],[243.1,99,87,9.2,16.6],[1361.2,381.6,113,6.3,24.1],[748.3,44.9,58,9.2,16.5],[26.5,48.1,-2,11.9,12.7],[680.1,349.1,60,17.3,8.7],
      [847.7,671.2,83,18.1,8.3],[1034.4,1022.5,-7,7.4,20.2],[373.9,151,-2,16.6,9],[1033.3,753.7,-17,14.5,10.3],[844.8,566.9,-50,13.2,11.3],[1278.4,143.6,24,10.5,14.2],[531.4,302.4,58,13.3,11.2],[22.6,30.5,4,12.3,12.1],[670.6,1026.5,-7,12.4,12],[894.9,1000.6,-7,17.5,8.5],
      [56,28.5,1,12.6,11.8],[104.3,206.9,106,19.8,7.5],[889.4,407.1,-50,7.5,19.8],[1046.1,1021.1,-7,5.6,26.5],[253.7,967.5,87,10.9,13.6],[1357.2,558,-21,6.7,22.1],[1110.8,379.8,23,7.7,19.2],[12,752.5,88,13.4,11],[122.2,524.8,-6,8.4,17.5],[1437.7,721.2,23,9.3,15.8],
      [505.5,460,-3,6.5,22.6],[549.7,791.3,-50,6,24.4],[1010.1,502,24,15.4,9.5],[1087.3,884.5,-7,20.3,7.2],[256,921.3,87,9.8,14.9],[1308.1,343,24,7.3,20],[995.2,609.7,24,12,12.1],[831.6,559.1,-50,14.2,10.2],[1158.1,1009.4,-7,5.2,27.8],[1065.5,840.9,-7,14.9,9.7],
      [1091.1,272,-50,13.5,10.7],[501.3,154.7,58,7.5,19.2],[1391.6,604,24,7.4,19.3],[683.7,19.6,58,7.1,20.1],[1154.6,856.9,-7,19.2,7.4],[1178.2,917.2,81,17.5,8.1],[244.5,755.5,87,9.2,15.4],[1384.6,421.5,23,11.7,12.1],[1142.4,453.9,23,11.4,12.4],[135.9,610.5,-7,5.4,26.1],
      [956.7,1042.8,-7,8.1,17.4],[443.9,822.2,-50,16.5,8.5],[793.7,519.1,31,9.6,14.6],[56.4,47,-2,11.3,12.4],[64.1,155.1,-2,8.2,16.9],[1430.2,290.7,13,11.9,11.6],[922.7,1041.2,-7,5.6,24.6],[1227,434.9,23,5.8,23.7],[36.5,305,0,5.6,24.5],[1228.7,314.9,24,16.3,8.4],
      [132.1,498.5,-6,8.4,16.3],[500.7,613.1,-50,14.4,9.5],[533.5,138.3,57,12.4,11],[572.6,756.6,-50,11.6,11.7],[1019.6,982.3,-7,11.8,11.5],[940.2,1.7,56,10.5,12.9],[196,805,87,5.5,24.6],[451.7,896.3,-50,9,15],[1112.4,475.9,24,8.7,15.5],[1105.7,542.6,24,14.8,9.1],
      [1323,192.1,24,5.8,23.2],[599.2,563.9,-50,15.1,8.9],[93.9,619.1,-7,5.4,24.8],[1391.3,196.7,115,7.5,17.8],[1273.2,733,23,16,8.3],[890.8,753.9,-7,12.4,10.6],[1410.4,177.9,115,12.4,10.6],[462.8,706.6,-50,8.3,15.8],[963.9,481.8,-50,10.8,12.1],[488.9,922.6,-50,16.5,7.9],
      [888.9,1045.3,-7,7.9,16.5],[274.1,189.1,87,5.8,22.4],[1404,429.6,23,11.9,10.9],[1383.2,591.6,24,6.7,19.3],[1131.6,299.2,23,10.1,12.8],[886.6,461.1,25,12.4,10.4],[167.6,268.9,87,5.5,23.4],[1334.1,513.8,-21,6.7,19.2],[1384.8,472.5,113,7.6,16.9],[147.9,153.2,76,10.7,12],
      [265.5,34.4,87,7.2,17.8],[967,649.7,23,10.5,12.2],[1321.5,0.7,-50,10.5,12.2],[240.4,355,87,18.8,6.8],[1026.9,271,128,13.4,9.5],[733.6,608.4,-50,15.7,8.1],[437,768.9,-50,22.7,5.6],[947.7,878.8,-7,9.6,13.2],[1102.8,633.5,23,9.1,13.9],[868,406,-50,8.9,14.2],
      [1115.4,451.8,23,8.7,14.5],[243.8,720.5,87,11.9,10.6],[1373,2.9,23,12.7,9.9],[589.6,555.6,-50,15.3,8.2],[1176.6,171.4,-50,11.6,10.8],[1057.8,450.6,24,7.5,16.7],[1126,948.9,-7,9,13.9],[1392.8,454.7,23,17.6,7.1],[762.2,881.7,-7,20.8,6],[846.2,425.6,-50,17.4,7.1],
      [997.9,776.8,-7,7.1,17.4],[807.3,107.6,58,17.1,7.2],[969.9,469.7,-50,10.6,11.6],[409.1,612.5,-1,10.5,11.7],[310.5,908.6,-50,19.8,6.2],[1363.8,413.1,23,10.4,11.8],[104,624.1,-7,6.5,18.8],[1342.8,405.3,23,13,9.4],[1386,827.6,23,7.3,16.7],[5.4,692.2,88,12.5,9.7],
      [676.6,10.4,58,6.5,18.6],[1295.3,337.3,24,5.7,21.2],[360.3,723.8,-50,10.6,11.4],[1246.3,956,-7,18.3,6.6],[1132,100.9,-50,7.1,17],[933.9,616.4,24,12.7,9.5],[909.6,951.2,-7,6.4,18.8],[1195.4,10.2,-50,15.6,7.7],[1241.7,645.7,114,14.3,8.4],[96.9,478.9,-6,7.6,15.8],
      [271.5,714.5,87,17.4,6.9],[441.9,720.6,-50,11,10.9],[294.3,790.6,-50,9.4,12.7],[112.1,604,-7,14.9,8],[1366.6,64.1,23,8.7,13.7],[1034.8,604.8,23,7.3,16.3],[1277.2,845.5,-7,10.7,11.1],[267.5,175.8,87,8.6,13.8],[28.5,571.6,-7,8.1,14.6],[1057.2,665,24,11.7,10.1],
      [921.6,740.1,-7,13.9,8.5],[604.2,583.1,-50,8.2,14.4],[824.7,100.3,57,10.6,11.1],[204.5,865.5,87,7.4,15.8],[204.1,879,87,10.9,10.7],[1107.9,115.2,-50,13.1,8.9],[699.6,1012,-7,8.7,13.4],[302.6,902.3,-50,18.8,6.2],[864.6,750.1,-7,12.1,9.6],[997.6,702.3,-17,14.7,7.9],
      [38,733.5,88,6.2,18.6],[532.3,657.7,-50,12,9.6],[746.6,648.5,-50,14.2,8.1],[1073.7,546.4,23,17.9,6.4],[71.8,481.7,85,9.2,12.4],[238,47.7,87,7.7,14.8],[853.3,651.1,83,11.5,9.8],[189.5,1027.5,87,5.2,21.6],[1317.6,922,-7,16.7,6.7],[638.5,699.5,-50,11.3,9.9],
      [267.5,937.5,87,8.1,13.8],[561.9,770.2,-50,10.8,10.3],[567,807.9,-50,9.1,12.2],[990.1,961.5,-7,15,7.4],[384.6,62.3,58,17.9,6.2],[1060.6,637.3,24,8.1,13.7],[501.2,888.3,-50,8.2,13.5],[1017.1,960.1,-7,11.5,9.6],[497,255.3,58,15.1,7.3],[1277,236.3,24,6.7,16.4],
      [169,277.8,87,5.3,20.7],[1016.1,283.1,128,11.9,9.2],[665,880.2,-3,5.7,19.2],[103.5,344.5,0,5.6,19.5],[1363,989.1,-7,8.2,13.3],[7.5,182.6,-2,13.8,7.9],[348.8,369,-3,15.1,7.2],[844,635.5,83,11.2,9.7],[763.2,322,-50,10.3,10.5],[68.2,459,85,9.4,11.5],
      [801.6,501.1,31,9.9,10.9],[1334.1,630,24,5.2,20.7],[1025.1,600.5,23,6.6,16.3],[927.7,768.9,-7,19.8,5.4],[726,1017.5,-7,8.4,12.7],[1177.6,899.3,-7,9.7,10.9],[1045.9,630.8,24,7.6,13.9],[1396,784.2,23,8,13.2],[628.7,800.4,-50,6.5,16.2],[609.8,892.7,-50,7.7,13.6],
      [212,1027.1,87,7.1,14.7],[705.6,777,-50,13.9,7.5],[40.7,106.5,-2,7.6,13.7],[948.5,490.7,-50,11.4,9.1],[881.3,29.5,56,12.2,8.5],[107.9,458.5,-6,15.2,6.8],[192.4,777,87,5.3,19.5],[23,302.2,0,8.5,12.1],[120.7,476.6,-6,6.5,15.8],[723.8,137.1,58,9,11.4],
      [1345.3,1046.3,-7,7,14.5],[981.3,657,23,6.9,14.7],[926.3,989.1,-7,5.2,19.5],[698.5,793.5,-50,9.9,10.2],[24.4,534,-3,17.6,5.7],[451.3,728.9,-50,13.5,7.4],[778.9,639.6,-50,11.1,9],[338.2,867.5,-50,10.4,9.6],[835.4,976.9,83,13.3,7.5],[862.1,313.7,-50,7.5,13.3],
      [125,437.7,-8,16.9,5.9],[1310.5,11,-50,6.1,16.3],[1236.1,914.8,-7,7.1,14],[1315.6,911.4,-7,17.1,5.8],[23.5,85.9,-2,6,16.5],[141,114.5,28,10.6,9.3],[430,695.8,-50,11.7,8.4],[906.5,469.2,-50,8.1,12.1],[1247.8,896.3,-7,6.2,15.8],[949.7,567.1,24,6.4,15.1],
      [131.9,474.5,-6,6.3,15.2],[569.1,217.6,-30,8.3,11.5],[817.4,965,-7,8,11.9],[1135.2,274.8,-50,8.5,11.2],[505.5,480.5,-3,15.6,6.1],[866.3,529.5,25,14.4,6.6],[1221.3,394.2,23,5.9,16.1],[209,100.1,87,8.7,10.8],[1255.6,172.1,24,6.1,15.3],[1389.5,463.8,113,5,18.6],
      [1431.2,236.4,114,11.9,7.8],[162,307,0,14.5,6.4],[920.7,179.1,-50,11.3,8.2],[7.1,88,-2,6.3,14.7],[1242.5,38,24,7.9,11.7],[1299.3,153.4,24,7.7,12],[370,796.5,-50,9.6,9.6],[352.3,743.1,-50,10,9.2],[1318.3,357,113,8.2,11.2],[69.7,657,-3,6.3,14.5],
      [951,305,-50,6,15.2],[1294.7,937.2,-7,8.5,10.7],[1203.5,16.6,-50,15.6,5.8],[915.6,575,24,8.2,11],[202.4,934.4,87,9.8,9.2],[88,353,0,10.6,8.5],[207.9,986.5,87,6.2,14.5],[41,126.7,-2,8.8,10.2],[1396.2,172.1,24,8.8,10.2],[1327.3,1003.9,-7,5.2,17.2],
      [1396.5,96.9,24,8.8,10.1],[874.1,395.2,-50,8,11.1],[910.5,707.9,-7,8.7,10.2],[1034.6,961.6,-7,12.3,7.2],[1432.5,302.5,69,5.2,17],[471.5,694.5,-50,5.6,15.7],[187,987,87,5.3,16.5],[1266.9,348.7,23,9.9,8.8],[1374.3,48.8,23,6.8,12.8],[625,486.9,-50,5.8,15],
      [873.8,694.3,83,13.3,6.5],[273,608.5,87,8,10.8],[1128,452.6,23,5.6,15.3],[281.5,251.1,-3,8,10.7],[634,384.3,58,8.9,9.6],[1343.3,432.8,23,9,9.4],[883.5,90.7,57,6.8,12.4],[1011,481.9,24,7.1,11.8],[440.4,966.1,-50,15.3,5.4],[211.5,47.4,87,6,13.7],
      [5.8,712.3,88,7.5,10.4],[147.7,312.9,0,6,12.4],[99.5,498.3,-6,6.8,10.5],[1332.5,427.6,23,7.5,9.5]
    ];
    const pw = W - VX, fy = 0.56;
    // the drawing never shows more than the screenshot holds: 0 to 1441 across, 289 above the pin tip to 383 below it at least
    const s = Math.max(0.9, (1 - fy) * H / 383, fy * H / 672, pw / 1441);
    const fx = Math.min(548 * s / pw, Math.max(1 - 893 * s / pw, 0.5));
    const ox = VX + pw * fx, oy = H * fy;
    const T = p => [ox + (p[0] - HO[0]) * s, oy + (p[1] - HO[1]) * s];
    const roads = map.map(([name, mw, pts, ext]) => {
      let q = pts.map(T);
      const grow = (a, b, d) => { const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + (a[0] - b[0]) / l * d, a[1] + (a[1] - b[1]) / l * d]; };
      let ws = Array.isArray(mw) ? mw.slice() : pts.slice(1).map(() => mw);
      if (ext[0] > 0) { q = [grow(q[0], q[1], ext[0] * s), ...q]; ws = [ws[0], ...ws]; }
      if (ext[1] > 0) { q = [...q, grow(q[q.length - 1], q[q.length - 2], ext[1] * s)]; ws = [...ws, ws[ws.length - 1]]; }
      const hws = ws.map(w => w * s / 2), mn = Math.min(...ws);
      return { name, mw: mn, main: mn >= 13, w: mn * s, hw: mn * s / 2, hws, pts: q, ext, dead: ext[0] < 0 || ext[1] < 0 };
    });
    const dist = (rd, x, y) => {                                   // distance to a street's middle line, the way it runs there, and its half width there
      let best = 1e9, ang = 0, hw = rd.hw;
      for (let i = 1; i < rd.pts.length; i++) {
        const a = rd.pts[i - 1], b = rd.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
        if (d < best) { best = d; ang = Math.atan2(dy, dx); hw = rd.hws[i - 1]; }
      }
      return [best, ang, hw];
    };
    const inView = (x, y, m) => x > VX - m && x < W + m && y > -m && y < H + m;
    // the street edges come from the joined outline; the dashed middle line of each main street stops short of every street it meets
    let e = '', c = '';
    const walk = (rd, sg, mid, pad) => {
      let d = '', pen = false;
      const P = rd.pts, n = P.length, nm = [];
      for (let i = 0; i < n; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        nm.push([-(b[1] - a[1]) / l, (b[0] - a[0]) / l]);
      }
      for (let i = 1; i < n; i++) {
        const own = rd.hws[i - 1], off = mid ? 0 : sg * own;
        const len = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]), st = Math.max(1, Math.ceil(len / 2));
        for (let k = 0; k <= st; k++) {
          const f = k / st, nx = nm[i - 1][0] + (nm[i][0] - nm[i - 1][0]) * f, ny = nm[i - 1][1] + (nm[i][1] - nm[i - 1][1]) * f, nl = Math.hypot(nx, ny) || 1;
          const x = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f + nx / nl * off, y = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f + ny / nl * off;
          let ok = inView(x, y, 30);
          if (ok) for (const q of roads) { if (q === rd) continue; const [dq, , qh] = dist(q, x, y); if (qh >= own - 0.01 && dq < qh + pad) { ok = false; break; } }
          if (ok) { d += (pen ? 'L' : 'M') + r2(x) + ' ' + r2(y); pen = true; } else pen = false;
        }
      }
      return d;
    };
    // The outline is a polyline traced from pixels, so its long straight edges have tiny bends and its curves show as flat facets once the
    // map is zoomed. Each run is drawn as a smooth curve through the same points; a real corner (more than 25 degrees) stays sharp,
    // so dead ends, junction corners and building-like turns keep their shape and every line still meets the next one.
    const smooth = L => {
      const P = [];
      for (let i = 0; i < L.length; i += 2) { const q = T([L[i], L[i + 1]]); if (!P.length || Math.hypot(q[0] - P[P.length - 1][0], q[1] - P[P.length - 1][1]) > 0.01) P.push(q); }
      const n = P.length, t = [];
      for (let i = 0; i < n; i++) {
        if (i === 0 || i === n - 1) { t.push(null); continue; }
        const ax = P[i][0] - P[i - 1][0], ay = P[i][1] - P[i - 1][1], bx = P[i + 1][0] - P[i][0], by = P[i + 1][1] - P[i][1];
        const turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
        if (turn > 0.44) { t.push(null); continue; }
        const dx = P[i + 1][0] - P[i - 1][0], dy = P[i + 1][1] - P[i - 1][1], l = Math.hypot(dx, dy) || 1;
        t.push([dx / l, dy / l]);
      }
      let d = 'M' + r2(P[0][0]) + ' ' + r2(P[0][1]);
      for (let i = 1; i < n; i++) {
        const a = P[i - 1], b = P[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!t[i - 1] && !t[i]) { d += 'L' + r2(b[0]) + ' ' + r2(b[1]); continue; }
        const ux = (b[0] - a[0]) / (len || 1), uy = (b[1] - a[1]) / (len || 1), ta = t[i - 1] || [ux, uy], tb = t[i] || [ux, uy], k = len / 3;
        d += 'C' + r2(a[0] + ta[0] * k) + ' ' + r2(a[1] + ta[1] * k) + ' ' + r2(b[0] - tb[0] * k) + ' ' + r2(b[1] - tb[1] * k) + ' ' + r2(b[0]) + ' ' + r2(b[1]);
      }
      return d;
    };
    for (const L of outline) e += smooth(L);
    for (const rd of roads) if (rd.main) c += walk(rd, 0, true, 4);

    // the head office: a plot on the Street 315 frontage, turned to face it
    const st315 = roads.find(q => q.name === 'St 315'), bs = Math.max(1, s), pc = [ox, oy], ang315 = dist(st315, ox, oy)[1];
    const box = (cx, cy, a, lw, ld) => {
      const ca = Math.cos(a), sa = Math.sin(a), pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cx + u * lw / 2 * ca - v * ld / 2 * sa, cy + u * lw / 2 * sa + v * ld / 2 * ca]);
      return { cx, cy, pts, r: Math.hypot(lw, ld) / 2 };
    };
    const pin = box(pc[0], pc[1], ang315, 60 * bs, 34 * bs);
    const poly = b => 'M' + b.pts.map(p => r2(p[0]) + ' ' + r2(p[1])).join('L') + 'Z';
    const hit = (a, b) => {                                         // two turned boxes overlap (or nearly)
      if (Math.hypot(a.cx - b.cx, a.cy - b.cy) > a.r + b.r) return false;
      for (const [A, B] of [[a, b], [b, a]]) for (let i = 0; i < 4; i++) {
        const p = A.pts[i], q = A.pts[(i + 1) % 4], nx = q[1] - p[1], ny = p[0] - q[0];
        let lo = 1e9, hi = -1e9, lo2 = 1e9, hi2 = -1e9;
        for (const v of A.pts) { const d = v[0] * nx + v[1] * ny; lo = Math.min(lo, d); hi = Math.max(hi, d); }
        for (const v of B.pts) { const d = v[0] * nx + v[1] * ny; lo2 = Math.min(lo2, d); hi2 = Math.max(hi2, d); }
        if (hi2 < lo - 6 * Math.hypot(nx, ny) || hi < lo2 - 6 * Math.hypot(nx, ny)) return false;
      }
      return true;
    };
    // buildings from the map, kept clear of the head office plot
    const near = (q, x, y, m) => { const [d, , h] = dist(q, x, y); return d < h + m; };   // within m of a street's edge
    const blds = [pin];
    for (const [x, y, a, lw, ld] of houses) {
      const [cx, cy] = T([x, y]);
      if (!inView(cx, cy, 40)) continue;
      const b = box(cx, cy, a * Math.PI / 180, lw * s, ld * s);
      if (!hit(b, pin)) blds.push(b);
    }
    let bd = '';
    for (const b of blds) if (b !== pin && b.cx > VX - 40 && b.cx < W + 40) bd += poly(b);
    // The street edges, the dashed middle lines and the buildings are the thin lines of this map. On many screens a 1 px line is drawn with only
    // four samples per pixel, which makes it step in brightness along its length. So these lines are drawn on a canvas at double detail and
    // shrunk to the screen (lineLayer, below); the names, the vehicles and the pin stay SVG on top of it.
    const lines = lineLayer({ e, c, bd });

    // street names, along the streets, where there is room (not near a crossing or the pin)
    const fs = Math.max(10, Math.min(12, 10 * s)), tags = el('g', { 'fill-opacity': 0.5, 'font-size': r1(fs), 'letter-spacing': 0.4 }, L.mid), nameSegs = [], names = [];
    for (const rd of roads) {
      if (!rd.name) continue;                                      // the unnamed lanes carry no name
      const tl = rd.name.length * fs * 0.6, run = [];
      for (let i = 1; i < rd.pts.length; i++) {
        const a = rd.pts[i - 1], b = rd.pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let u = 0; u < len; u += 8) run.push([a[0] + (b[0] - a[0]) * u / len, a[1] + (b[1] - a[1]) * u / len, Math.atan2(b[1] - a[1], b[0] - a[0])]);
      }
      const spots = run.filter(p => inView(p[0], p[1], -tl / 2 - 6) && p[1] > 110 && Math.hypot(p[0] - pc[0], p[1] - pc[1]) > 120 &&
        roads.every(q => q === rd || !near(q, p[0], p[1], tl * 0.55)));
      const want = rd.main ? 2 : 1, got = [];
      for (let i = 0; i < spots.length && got.length < want; i += 1) {
        const p = spots[Math.floor((i * 0.5 + (got.length ? 0.5 : 0.28) * spots.length) % spots.length)];
        if (got.every(g => Math.hypot(g[0] - p[0], g[1] - p[1]) > 260)) got.push(p);
        if (want === 1) break;
      }
      for (const p of got) {
        let a = p[2] * 180 / Math.PI; if (a > 90) a -= 180; if (a <= -90) a += 180;
        const t = el('text', { x: 0, y: -1.2, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'st', transform: `translate(${r1(p[0])} ${r1(p[1])}) rotate(${r1(a)})` }, tags);
        t.textContent = rd.name;
        names.push([t, `translate(${r1(p[0])} ${r1(p[1])}) rotate(${r1(a)})`, p[0], p[1], Math.abs(Math.cos(a * Math.PI / 180)) * tl / 2 + 6, Math.abs(Math.sin(a * Math.PI / 180)) * tl / 2 + 6]);
        const ca = Math.cos(a * Math.PI / 180) * tl / 2, sa = Math.sin(a * Math.PI / 180) * tl / 2;
        nameSegs.push([p[0] - ca, p[1] - sa, p[0] + ca, p[1] + sa]);
      }
    }

    // Traffic. Cars come in from the edge of the drawing, drive along the right-hand lane of a street and, at each crossing, either carry straight on or turn into the crossing street,
    // as they please (more often straight on, more often right than left). They leave at the edge again. Nothing is forced into view: turns happen wherever a crossing is in a car's way.
    const LO = rd => Math.max(2.2, rd.hw * 0.5);                                     // how far a lane's middle is from the street's middle line (half way to the edge)
    const vis = (x, y) => x > VX + 24 && x < W - 6 && y > 100 && y < H - 6;          // on the part of the drawing that can be seen (clear of the header and the fade by the text column)
    const lanes = [];
    for (const rd of roads) if (!rd.dead) for (const dir of [1, -1]) {             // no traffic on the dead-end lanes
      const P = dir > 0 ? rd.pts : rd.pts.slice().reverse(), n = P.length, lo = LO(rd);
      const o = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - (b[1] - a[1]) / l * lo, p[1] + (b[0] - a[0]) / l * lo]; });
      const dense = [];
      for (let i = 1; i < n; i++) dots(dense, o[i - 1][0], o[i - 1][1], o[i][0], o[i][1]);
      let best = [], cur = [];
      for (const p of dense) { if (inView(p[0], p[1], 60)) cur.push(p); else { if (cur.length > best.length) best = cur; cur = []; } }
      if (cur.length > best.length) best = cur;
      best = best.filter((p, i) => i === 0 || Math.hypot(p[0] - best[i - 1][0], p[1] - best[i - 1][1]) > 1e-6);
      if (best.length < 60) continue;
      const pts = best.map((p, i) => {                                           // round the bends of the street a little, so a car never changes direction in one step
        const w = Math.min(8, i, best.length - 1 - i); let sx = 0, sy = 0;
        for (let j = i - w; j <= i + w; j++) { sx += best[j][0]; sy += best[j][1]; }
        return [sx / (2 * w + 1), sy / (2 * w + 1)];
      });
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      let vlen = 0; for (const p of pts) if (vis(p[0], p[1])) vlen += 2;
      lanes.push({ rd, dir, vert: o, pts, cum, len: cum[cum.length - 1], vlen, spawn: !vis(pts[0][0], pts[0][1]), exit: !vis(pts[pts.length - 1][0], pts[pts.length - 1][1]), junc: [], groups: [], rt: route(pts, 0, true) });
    }
    const at = (Ln, s) => { let a = 0, b = Ln.cum.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (Ln.cum[m] <= s) a = m; else b = m; } return a; };
    const nearest = (Ln, p) => { let bi = 0, bd = 1e9; for (let i = 0; i < Ln.pts.length; i++) { const d = Math.hypot(Ln.pts[i][0] - p[0], Ln.pts[i][1] - p[1]); if (d < bd) { bd = d; bi = i; } } return [bi, bd]; };
    const crossAt = (A, B) => {                                                      // where two polylines cross (first crossing), or null
      for (let i = 1; i < A.length; i++) for (let j = 1; j < B.length; j++) {
        const a = A[i - 1], b = A[i], c = B[j - 1], d = B[j], r1x = b[0] - a[0], r1y = b[1] - a[1], r2x = d[0] - c[0], r2y = d[1] - c[1], den = r1x * r2y - r1y * r2x;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((c[0] - a[0]) * r2y - (c[1] - a[1]) * r2x) / den, u = ((c[0] - a[0]) * r1y - (c[1] - a[1]) * r1x) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return [a[0] + r1x * t, a[1] + r1y * t];
      }
      return null;
    };
    const head = (Ln, i) => { const a = Ln.pts[Math.max(0, i - 6)], b = Ln.pts[Math.min(Ln.pts.length - 1, i + 6)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    for (const A of lanes) {                                                         // the crossings along each lane
      for (const B of lanes) {
        if (B.rd === A.rd) continue;
        const pt = crossAt(A.vert, B.vert); if (!pt) continue;
        const [iA, dA] = nearest(A, pt), [iB, dB] = nearest(B, pt); if (dA > 3.5 || dB > 3.5) continue;
        const u1 = head(A, iA), u2 = head(B, iB), th = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
        if (th < 0.5 || th > 2.65) continue;                                         // not a turn (a shallow merge or a U-turn)
        A.junc.push({ A, B, iA, iB, sA: A.cum[iA], sB: B.cum[iB], pt, u1, u2, th, sg: u1[0] * u2[1] - u1[1] * u2[0] >= 0 ? 1 : -1, plan: undefined });
      }
      A.junc.sort((p, q) => p.sA - q.sA);
      for (const j of A.junc) { const g = A.groups[A.groups.length - 1]; if (g && j.sA - g.sA < 24) g.ent.push(j); else A.groups.push({ rd: j.B.rd, sA: j.sA, ent: [j] }); }
    }
    const inside = (x, y) => roads.some(q => { const [d, , h] = dist(q, x, y); return d <= h - 1.4; });       // the whole car body (2px either side of its middle) stays inside the road
    const planOf = j => {                                                            // the circular arc of a turn: the biggest radius (up to 16px) that stays inside the roads
      if (j.plan !== undefined) return j.plan;
      j.plan = null;
      const C = j.pt, u1 = j.u1, u2 = j.u2, th = j.th, sg = j.sg, afterB = j.B.len - j.sB;
      for (let R = 16; R >= 3; R--) {
        const T = R * Math.tan(th / 2);
        if (T > j.sA - 12 || T > afterB - 30) continue;
        const P1 = [C[0] - u1[0] * T, C[1] - u1[1] * T], O = [P1[0] - u1[1] * sg * R, P1[1] + u1[0] * sg * R], a1 = Math.atan2(P1[1] - O[1], P1[0] - O[0]), n = Math.max(4, Math.ceil(R * th / 1.5)), arc = [];
        let ok = true;
        for (let k = 0; k <= n; k++) { const an = a1 + sg * th * k / n, x = O[0] + R * Math.cos(an), y = O[1] + R * Math.sin(an); arc.push([x, y]); if (R > 3 && !inside(x, y)) { ok = false; break; } }
        if (ok) { j.plan = { arc, T, sP1: j.sA - T, sP2: j.sB + T }; break; }
      }
      return j.plan;
    };
    // a lane is a way through when it runs off the drawing, or when its last crossing has a turn (with an arc inside the roads) into a lane that is a way through;
    // cars only use lanes that are a way through, so none ever has to stop or vanish at a street end in sight
    const into = j => j.B.exit || (j.B.good && j.B.groups.length > 0 && j.B.groups[j.B.groups.length - 1].sA > j.sB + 60);   // a turn that leads somewhere
    for (const Ln of lanes) Ln.good = Ln.exit;
    for (let k = 0, more = true; more && k < 30; k++) {
      more = false;
      for (const Ln of lanes) if (!Ln.good) { const G = Ln.groups[Ln.groups.length - 1]; if (G && G.ent.some(j => planOf(j) && into(j))) { Ln.good = more = true; } }
    }
    const room = Ln => Ln.exit ? Ln.len : Math.max(0, Ln.groups[Ln.groups.length - 1].sA - 100);   // how much of a lane a car can start on
    // cars
    const totalV = lanes.reduce((a, l) => a + l.vlen, 0);
    const nCars = Math.max(11, Math.min(22, Math.round(totalV / 230)));
    const spawnLanes = lanes.filter(l => l.good && l.spawn && l.vlen > 150);
    const choose = (set, w) => { let t = set.reduce((a, l) => a + w(l), 0) * r(), k = 0; for (; k < set.length - 1; k++) { t -= w(set[k]); if (t <= 0) break; } return set[k]; };
    const cars = [];
    const arm = (c, Ln, sl0, rt, s) => { c.lane = Ln; c.sl0 = sl0; c.rt = rt; c.s = s; c.gi = 0; c.dec = null; c.pend = null; };
    const clearAt = (c, x, y, d) => cars.every(o => o === c || o.x === undefined || Math.hypot(o.x - x, o.y - y) > d);
    for (let n = 0; n < nCars; n++) {
      const v0 = 0.02 + r() * 0.025;                                                 // px per millisecond (20 to 45 px a second)
      const c = { id: n, rt: null, s: 0, v0, v: v0, free: 0, wait: 0, n: el('rect', { x: -4.5, y: -2, width: 9, height: 4, class: 'solid-ink car' }, L.mid), b: lights(L, 18, 4.5, 0, 4.5) };
      for (let tries = 0; tries < 80; tries++) {                                     // start anywhere along a lane, in proportion to how much of it can be seen, and never on top of another car
        const Ln = choose(lanes.filter(l => l.good && l.vlen > 150 && room(l) > 0), l => l.vlen), sl = r() * room(Ln), q = Ln.pts[at(Ln, sl)];
        if (clearAt(c, q[0], q[1], 40)) { arm(c, Ln, 0, Ln.rt, 0); c.sl0 = sl; c.rt = route(Ln.pts.slice(at(Ln, sl)), 0, true); break; }
      }
      if (!c.rt) { const Ln = spawnLanes[0] || lanes[0]; arm(c, Ln, 0, Ln.rt, 0); }
      const q0 = c.rt.at(0); c.x = q0[0]; c.y = q0[1];
      cars.push(c);
    }
    const respawn = c => {                                                           // a car that has left the drawing comes back in at the start of another lane
      const free = spawnLanes.filter(l => clearAt(c, l.pts[0][0], l.pts[0][1], 50));
      if (!free.length) return false;
      const Ln = choose(free, l => l.vlen);
      arm(c, Ln, 0, Ln.rt, 0); c.v = Math.min(c.v, c.v0); c.x = Ln.pts[0][0]; c.y = Ln.pts[0][1]; return true;
    };
    const steer = c => {                                                             // called after every step: finish a turn, or decide at the next crossing
      if (c.pend) { if (c.s >= c.pend.end) { arm(c, c.pend.M, c.pend.sl0, c.rt, c.s); c.gi = 0; while (c.gi < c.lane.groups.length && c.lane.groups[c.gi].sA < c.sl0 + c.s + 3) c.gi++; } return; }
      const Ln = c.lane, sl = c.sl0 + c.s;
      while (c.gi < Ln.groups.length && Ln.groups[c.gi].sA < sl + 3) c.gi++;
      const G = Ln.groups[c.gi]; if (!G || G.sA - sl > 95 || c.dec === G) return;
      c.dec = G;
      const opts = [], last = c.gi === Ln.groups.length - 1;
      for (const j of G.ent) { const pl = planOf(j); if (!pl || pl.sP1 - sl < 4) continue;
        if (!into(j)) continue;      // never into a street that comes to a dead end in sight
        opts.push({ j, pl, w: j.sg > 0 ? 0.45 : 0.3 }); }
      const straight = (!Ln.exit && last && opts.length) ? 0 : 1.7;                  // a street that ends in sight: the car has to turn
      let t = (opts.reduce((a, o) => a + o.w, 0) + straight) * r(), ch = null;
      if (t >= straight) { t -= straight; for (const o of opts) { t -= o.w; if (t <= 0) { ch = o; break; } } if (!ch) ch = opts[opts.length - 1]; }
      if (!ch) return;
      const { j, pl } = ch, M = j.B, q = c.rt.at(c.s), pts = [[q[0], q[1]]];
      for (let i = at(Ln, sl) + 1; i < Ln.pts.length && Ln.cum[i] <= pl.sP1 - 1; i++) pts.push(Ln.pts[i]);
      for (const p of pl.arc) pts.push(p);
      let arcEnd = 0; for (let i = 1; i < pts.length; i++) arcEnd += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const j0 = at(M, pl.sP2 + 1) + 1, last0 = pts[pts.length - 1];
      for (let i = j0; i < M.pts.length; i++) pts.push(M.pts[i]);
      const rt = route(pts, 0, true), d1 = Math.hypot(M.pts[j0][0] - last0[0], M.pts[j0][1] - last0[1]);
      c.rt = rt; c.s = 0; c.pend = { M, end: arcEnd, sl0: M.cum[j0] - (arcEnd + d1) };
    };
    const place = (c, x, y, a) => {
      const deg = a * 180 / Math.PI;
      c.n.setAttribute('transform', `translate(${r1(x)} ${r1(y)}) rotate(${r1(deg)})`);
      aim(c.b, x, y, deg, false);
    };
    const gap = { stop: 18, slow: 42, half: 8, same: 0.7, clear: 12, acc: 0.000018, dec: 0.00003, ease: 0.004, smooth: true, lead: 1500, ramp: 2500,   // gentle: speeds up at 18 px/s per second and brakes at 30, eased at both ends
      end: c => { if (!respawn(c)) c.s = c.rt.len - 0.5; } };
    drive(cars, 0, gap, place);
    cars.forEach(steer);

    // head office pin with a slow pulse (drawn larger on big screens). The tip stands on the middle of the plot, which is also the middle of the pulse.
    const ps = Math.max(1.15, Math.min(2.4, W / 800)), cm = pc[0], cy = pc[1];
    const mapUrl = document.querySelector('a[data-map]');          // the pin opens the same map link as the text link
    const g = mapUrl
      ? el('a', { href: mapUrl.href, target: '_blank', rel: 'noopener', 'aria-label': 'Head office on Google Maps' }, L.top)
      : el('g', {}, L.top);
    el('path', { d: poly(pin), class: 'ink bld', 'stroke-opacity': 0.8 }, g);
    const m = el('g', { transform: `translate(${r1(cm)} ${r1(cy)}) scale(${r1(ps)}) translate(${-r1(cm)} ${-r1(cy)})` }, g);
    const hole = cy - 12;
    const hitBox = el('rect', { class: 'hit' }, m);
    el('path', { d: `M${r1(cm)} ${r1(cy)}L${r1(cm - 4.9)} ${r1(cy - 9.5)}A5.5 5.5 0 1 1 ${r1(cm + 4.9)} ${r1(cy - 9.5)}Z`, class: 'solid' }, m);
    el('circle', { cx: r1(cm), cy: r1(hole), r: 2, class: 'hole' }, m);
    const t = el('text', { 'dominant-baseline': 'central', 'fill-opacity': 0.85 }, m);
    t.textContent = 'Head office';
    // Label placement: the label stays beside its pin, preferably to the upper right. All the linework is gathered as segments and each nearby spot is tested against it:
    // a spot that touches nothing gets no halo; otherwise the least crossed spot gets a slim halo so the text stays readable.
    const segs = nameSegs.slice();
    for (const rd of roads) {
      const P = rd.pts, n = P.length;
      for (const sg of rd.main ? [-1, 0, 1] : [-1, 1]) {
        let prev = null;
        for (let i = 0; i < n; i++) {
          const off = sg * rd.hws[Math.min(i, n - 2)], a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, q = [P[i][0] - (b[1] - a[1]) / l * off, P[i][1] + (b[0] - a[0]) / l * off];
          if (prev) segs.push([prev[0], prev[1], q[0], q[1]]);
          prev = q;
        }
      }
    }
    for (const b of blds.concat([pin])) for (let i = 0; i < b.pts.length; i++) { const a = b.pts[i], c = b.pts[(i + 1) % b.pts.length]; segs.push([a[0], a[1], c[0], c[1]]); }
    const bb = t.getBBox(), lw = bb.width * ps, lh = Math.max(bb.height * 0.75, 12) * ps, hx = cm, hy = cy - 12 * ps, bar = document.querySelector('.bar'), topY = bar ? bar.offsetHeight + 8 : 8;
    const hitsBox = (x0, y0, mg) => {                              // how many segments touch the box (grown by mg)? Liang-Barsky clip of each segment against it
      const X0 = x0 - mg, Y0 = y0 - mg, X1 = x0 + lw + mg, Y1 = y0 + lh + mg;
      let c = 0;
      for (const [ax, ay, bx, by] of segs) {
        let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
        for (const [pp, qq] of [[-dx, ax - X0], [dx, X1 - ax], [-dy, ay - Y0], [dy, Y1 - ay]]) {
          if (Math.abs(pp) < 1e-9) { if (qq < 0) { t0 = 2; break; } }
          else { const r = qq / pp; if (pp < 0) { if (r > t1) { t0 = 2; break; } if (r > t0) t0 = r; } else { if (r < t0) { t0 = 2; break; } if (r < t1) t1 = r; } }
        }
        if (t0 <= t1) c++;
      }
      return c;
    };
    const cand = [];
    for (let r = 0; r <= 24; r += 3) for (const deg of [0, -25, 25, -50, 50, -75, 75, -100, 100, 180, 155, -155, 130, -130, 90, -90]) {
      const th = deg * Math.PI / 180, right = Math.abs(deg) <= 100;
      const x0 = right ? hx + 12 * ps + Math.max(0, r * Math.cos(th)) : hx - 12 * ps - lw + Math.min(0, r * Math.cos(th)), y0 = hy + r * Math.sin(th) - lh / 2;
      if (x0 < VX + 8 || x0 + lw > W - 8 || y0 < topY || y0 + lh > H - 8) continue;
      cand.push({ x0, y0, right, r, hits: hitsBox(x0, y0, 4) });
    }
    cand.sort((u, v) => u.hits - v.hits || u.r - v.r);
    const pick = cand[0] || { x0: hx + 12 * ps, y0: hy - lh / 2, right: true, r: 0, hits: 1 };
    if (pick.hits) { t.setAttribute('class', 'lbl'); t.style.strokeWidth = '2.5px'; }
    const left = !pick.right, lx = left ? pick.x0 + lw : pick.x0, ly = pick.y0 + lh / 2;
    t.setAttribute('x', r1(cm + (lx - cm) / ps)); t.setAttribute('y', r1(cy + (ly - cy) / ps));
    t.setAttribute('text-anchor', left ? 'end' : 'start');
    const hx0 = Math.min(cm - 14, cm + (Math.min(lx, left ? lx - lw : lx) - cm) / ps), hx1 = Math.max(cm + 14, cm + (Math.max(lx + (left ? 0 : lw), lx) - cm) / ps), hy0 = Math.min(cy - 20, cy + (ly - lh / 2 - cy) / ps);
    hitBox.setAttribute('x', r1(hx0)); hitBox.setAttribute('y', r1(hy0)); hitBox.setAttribute('width', r1(hx1 - hx0)); hitBox.setAttribute('height', r1(cy + 6 - hy0));
    // the ring is drawn last so the label's halo does not cut into the pulse
    const ring = el('circle', { cx: r1(cm), cy: r1(cy), class: 'acc ring' }, m);
    // one slow, soft ring (about 5 seconds a cycle); with reduced motion it stands still
    const setRing = tm => {
      const ph = reduce ? 0.45 : (tm * 0.0002) % 1;
      ring.setAttribute('r', (6 + 24 * ph).toFixed(2));            // two decimals: no visible steps at 60 fps
      ring.setAttribute('stroke-opacity', r1(0.5 * Math.pow(1 - ph, 1.5) * 100) / 100);
    };
    setRing(0);
    // Zoom and pan. The drawing above is the whole view at zoom 1; on screen a point p shows at p * z + (x, y). The view never shows
    // more than zoom 1 does, so there is never an empty edge, and it opens a bit closer with the pin in the middle of the open map area.
    // Street names and the pin keep their size; lines keep their width (vector-effect in style.css).
    const zMax = 4.5, top = bar ? bar.offsetHeight : 90;
    const fit = (z, x, y) => { z = Math.min(zMax, Math.max(1, z)); return [z, Math.min(VX * (1 - z), Math.max(W * (1 - z), x)), Math.min(0, Math.max(H * (1 - z), y))]; };
    const home = () => { const z = 1.4; return fit(z, (VX + W) / 2 - cm * z, (top + H) / 2 - cy * z); };
    let [vz, vx, vy] = home(), goal = [vz, vx, vy], anchor = null;
    const show = () => {
      lines.view(vz, vx, vy);
      const groups = svg.querySelectorAll('g.zm');
      const mt = `matrix(${vz.toFixed(4)} 0 0 ${vz.toFixed(4)} ${vx.toFixed(2)} ${vy.toFixed(2)})`, k = (1 / vz).toFixed(4);
      for (const g of groups) g.setAttribute('transform', mt);
      for (const [t, tf, px, py, ex, ey] of names) {                // a name that would be cut by an edge of the map is left out
        const qx = px * vz + vx, qy = py * vz + vy;
        t.setAttribute('transform', `${tf} scale(${k})`);
        t.style.display = qx - ex > VX + 4 && qx + ex < W - 4 && qy - ey > top + 4 && qy + ey < H - 4 ? '' : 'none';
      }
      m.setAttribute('transform', `translate(${r1(cm)} ${r1(cy)}) scale(${(ps / vz).toFixed(4)}) translate(${-r1(cm)} ${-r1(cy)})`);
    };
    const view = {
      // zoom by a factor around a point on screen: eased unless now
      by(f, fx, fy, now) {
        const [z0, x0, y0] = goal, z = Math.min(zMax, Math.max(1, z0 * f)), bx = (fx - x0) / z0, by = (fy - y0) / z0;
        goal = fit(z, fx - bx * z, fy - by * z); anchor = [fx, fy, bx, by];
        if (now || reduce) { [vz, vx, vy] = goal; anchor = null; show(); }
      },
      pan(dx, dy) { [vz, vx, vy] = fit(vz, vx + dx, vy + dy); goal = [vz, vx, vy]; anchor = null; show(); },
      reset(now) { goal = home(); anchor = null; if (now || reduce) { [vz, vx, vy] = goal; show(); } },
      pin() { const b = hitBox.getBoundingClientRect(); return b; },
      url: mapUrl ? mapUrl.href : null,
      // about a quarter of a second to settle, the zoom stays on the point it was asked for
      step(dt) {
        if (Math.abs(goal[0] - vz) < 1e-4 && Math.abs(goal[1] - vx) < 0.05 && Math.abs(goal[2] - vy) < 0.05) { if (vz !== goal[0] || vx !== goal[1] || vy !== goal[2]) { [vz, vx, vy] = goal; show(); } return; }
        const k = 1 - Math.exp(-dt / 70);
        vz = Math.exp(Math.log(vz) + (Math.log(goal[0]) - Math.log(vz)) * k);
        if (anchor) [vz, vx, vy] = fit(vz, anchor[0] - anchor[2] * vz, anchor[1] - anchor[3] * vz);
        else { vx += (goal[1] - vx) * k; vy += (goal[2] - vy) * k; }
        show();
      }
    };
    show();
    return {
      spotR: Math.min(250, (W - VX) * 0.45),
      view,
      spotMove: (x, y) => lines.spot(x, y, Math.min(250, (W - VX) * 0.45)),
      restyle: () => lines.restyle(),
      hot: on => lines.hot(on),
      idle: () => [cm * vz + vx, cy * vz + vy],                     // when the pointer is away, the spotlight rests on the pin
      ring: tm => { if (!reduce) setRing(tm); },                   // called every frame, so the pulse is as smooth as the CSS ones
      update(sx, sy, tm, dt) { view.step(dt); if (!reduce) { drive(cars, dt, gap, place); cars.forEach(steer); } }
    };
  }

  // ---- Services background: four work zones ----
  // shared bits: cars on straight lanes, flowing water lines, hatching
  const zoneCars = (L, lanes, n, r, clear) => {
    const cars = [];
    for (let i = 0; i < n; i++) {
      const v0 = 0.02 + r() * 0.025;
      cars.push({ id: i, rt: lanes[i % lanes.length], s: 0, v0, v: v0, free: 0, wait: 0, n: el('rect', { x: -4, y: -1.5, width: 8, height: 3, 'fill-opacity': 0.6, class: 'solid-ink' }, L.mid), b: lights(L, 16, 4, 0) });
    }
    const place = (c, x, y, a) => { const d = a * 180 / Math.PI; c.n.setAttribute('transform', `translate(${r1(x)} ${r1(y)}) rotate(${r1(d)})`); aim(c.b, x, y, d, false); };
    const gap = { stop: 18, slow: 42, half: 8, same: 0.7, clear: clear || 9 };
    spread(cars, 34, r); drive(cars, 0, gap, place);
    return { step: dt => { if (!reduce) drive(cars, dt, gap, place); } };
  };
  const zoneHatch = (x, y, w, h, step) => {
    let d = '';
    for (let t = -h; t < w; t += step) {
      let xa = x + t, ya = y + h, xb = xa + h, yb = y;
      if (xa < x) { ya -= x - xa; xa = x; }
      if (xb > x + w) { yb += xb - (x + w); xb = x + w; }
      if (xa < xb) d += seg(xa, ya, xb, yb);
    }
    return d;
  };
  const boxD = (x, y, w, h) => `M${r1(x)} ${r1(y)}h${r1(w)}v${r1(h)}h${-r1(w)}Z`;

  // Services: four work zones, one under the other (roads, bridges, buildings, water works), each drawn as it is built
  function zones(L) {
    const pw = W - VX, r = rng(5), X = f => VX + pw * f, art = el('g', { class: 'ink' }, L.art), top = Math.max(100, (document.querySelector('.bar') ? document.querySelector('.bar').offsetHeight : 90) + 10), bh = (H - top - 6) / 4;
    const bandY = i => top + i * bh;
    // separators and small captions
    let sep = '';
    for (let i = 1; i < 4; i++) sep += seg(VX + 12, bandY(i), W - 12, bandY(i));
    el('path', { d: sep, 'stroke-opacity': 0.22, 'stroke-dasharray': '3 5' }, art);
    // hovering a service in the list lights its band: a faint wash, a clearer label (eased by CSS, see .zhl and .zlbl)
    const wash = [], tags = [];
    ['Roads', 'Bridges', 'Buildings', 'Water works'].forEach((n, i) => {
      wash.push(el('rect', { x: VX + 1, y: r1(bandY(i)), width: r1(W - VX - 2), height: r1(bh), class: 'zhl' }, L.back));
      const t = el('text', { x: VX + 16, y: r1(bandY(i) + 20), 'fill-opacity': 0.55, class: 'lbl zlbl', 'font-size': 11, 'letter-spacing': '0.14em' }, L.top);
      t.textContent = `0${i + 1}  ${n.toUpperCase()}`;
      tags.push(t);
    });
    const light = k => { wash.forEach((w, i) => w.classList.toggle('on', i === k)); tags.forEach((t, i) => t.classList.toggle('on', i === k)); };
    const rowsL = [...document.querySelectorAll('.rows > li')];
    let tapped = -1, lastType = 'mouse';
    rowsL.forEach((li, i) => {                                                    // the drawing is rebuilt when the window changes size: drop the old listeners first
      if (li._zoneOff) li._zoneOff();
      const ac = new AbortController(), o = { signal: ac.signal };
      li._zoneOff = () => ac.abort();
      li.addEventListener('pointerdown', e => { lastType = e.pointerType; }, o);
      li.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') light(i); }, o);
      li.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') light(-1); }, o);
      li.addEventListener('click', () => { if (lastType !== 'mouse') { tapped = tapped === i ? -1 : i; light(tapped); } }, o);
    });
    const mid = i => bandY(i) + bh * 0.58;
    // 1 roads: paved to the left of xp (markings), a base course beyond it; a paver and cones at the join
    const c0 = mid(0), xp = X(0.64);
    let d = seg(VX, c0 - 12, xp, c0 - 12) + seg(VX, c0 + 12, xp, c0 + 12);
    el('path', { d, 'stroke-opacity': 0.32 }, art);
    el('path', { d: seg(VX, c0, xp, c0), 'stroke-opacity': 0.16, 'stroke-dasharray': '7 7' }, art);
    el('path', { d: seg(xp, c0 - 12, W, c0 - 12) + seg(xp, c0 + 12, W, c0 + 12), 'stroke-opacity': 0.22, 'stroke-dasharray': '2 5' }, art);
    let layer = '';
    for (let x = xp + 14; x < W - 6; x += 20) layer += seg(x, c0 - 10, x + 8, c0 + 10);
    el('path', { d: layer, 'stroke-opacity': 0.14 }, art);
    el('path', { d: boxD(xp - 38, c0 - 16, 34, 32) + seg(xp - 38, c0 - 6, xp - 4, c0 - 6) + seg(xp - 38, c0 + 6, xp - 4, c0 + 6), class: 'bld', 'stroke-opacity': 0.4 }, art);
    el('path', { d: `M${r1(xp + 6)} ${r1(c0 - 20)}l4 -8l4 8Z` + `M${r1(xp + 6)} ${r1(c0 + 28)}l4 -8l4 8Z`, class: 'acc', 'stroke-opacity': 0.8 }, art);
    const roller = el('g', {}, L.mid);
    for (const dx of [-9, 6]) el('rect', { x: dx - 3, y: -7, width: 6, height: 14, rx: 2, class: 'bld ink', 'stroke-opacity': 0.55 }, roller);
    el('rect', { x: -7, y: -4, width: 14, height: 8, class: 'bld ink', 'stroke-opacity': 0.55 }, roller);
    // 2 bridges: a river running down the band, a road over it
    const c1 = mid(1), rx = X(0.5), hw = 26, dk = 15, y0 = bandY(1) + 6, y1 = bandY(2) - 6;
    const riv = s => { let q = '', pen = false; for (let y = y0; y <= y1; y += 5) { if (Math.abs(y - c1) < dk + 0.5) { pen = false; continue; } q += (pen ? 'L' : 'M') + r1(rx + s + 4 * Math.sin((y - y0) / 40)) + ' ' + r1(y); pen = true; } return q; };
    el('path', { d: riv(-hw) + riv(hw), 'stroke-opacity': 0.34 }, art);
    let tk = '';
    for (let y = y0 + 4; y < y1; y += 11) { if (Math.abs(y - c1) < dk + 6) continue; const len = Math.round((y - y0) / 11) % 2 ? 9 : 5, o = 4 * Math.sin((y - y0) / 40); tk += seg(rx - hw + o, y, rx - hw + o - len, y) + seg(rx + hw + o, y, rx + hw + o + len, y); }
    el('path', { d: tk, 'stroke-opacity': 0.22 }, art);
    el('path', { d: seg(VX, c1 - 11, W, c1 - 11) + seg(VX, c1 + 11, W, c1 + 11), 'stroke-opacity': 0.3 }, art);
    el('path', { d: seg(VX, c1, W, c1), 'stroke-opacity': 0.14, 'stroke-dasharray': '6 6' }, art);
    let br = seg(rx - hw - 14, c1 - dk, rx + hw + 14, c1 - dk) + seg(rx - hw - 14, c1 + dk, rx + hw + 14, c1 + dk);
    for (const s of [-1, 1]) br += seg(rx + s * (hw + 4), c1 - dk, rx + s * (hw + 4), c1 + dk) + seg(rx + s * (hw + 14), c1 - dk, rx + s * (hw + 14), c1 + dk);
    el('path', { d: br, 'stroke-opacity': 0.4 }, art);
    let pr = '';
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) pr += boxD(rx + sx * 14 - 5, sy < 0 ? c1 - dk - 7 : c1 + dk, 10, 7);
    el('path', { d: pr, class: 'bld', 'stroke-opacity': 0.4 }, art);
    const flows = [-12, 0, 12].map(o => { let q = '', pen = false; for (let y = y0; y <= y1; y += 5) { if (Math.abs(y - c1) < dk + 0.5) { pen = false; continue; } q += (pen ? 'L' : 'M') + r1(rx + o + 4 * Math.sin((y - y0) / 40)) + ' ' + r1(y); pen = true; } return el('path', { d: q, class: 'ink', 'stroke-opacity': 0.2, 'stroke-dasharray': '12 24' }, L.mid); });
    // 3 buildings: a frame in progress, bays still to come, a plot next to it
    const b0 = bandY(2) + bh * 0.3, b1 = bandY(3) - bh * 0.12, bx0 = X(0.1), bx1 = X(0.72), nx = Math.max(3, Math.round((bx1 - bx0) / 46)), ny = Math.max(2, Math.round((b1 - b0) / 40)), kb = Math.max(1, Math.round(nx * 0.6)), bxm = bx0 + (bx1 - bx0) * kb / nx;
    let solid = boxD(bx0, b0, bxm - bx0, b1 - b0), grid = '', cols = '', dash = `M${r1(bxm)} ${r1(b0)}H${r1(bx1)}V${r1(b1)}H${r1(bxm)}`, dgrid = '';
    for (let i = 1; i < nx; i++) { const x = bx0 + (bx1 - bx0) * i / nx; if (i < kb) grid += seg(x, b0, x, b1); else dgrid += seg(x, b0, x, b1); }
    for (let j = 1; j < ny; j++) { const y = b0 + (b1 - b0) * j / ny; grid += seg(bx0, y, bxm, y); dgrid += seg(bxm, y, bx1, y); }
    for (let i = 0; i <= kb; i++) for (let j = 0; j <= ny; j++) cols += boxD(bx0 + (bx1 - bx0) * i / nx - 2, b0 + (b1 - b0) * j / ny - 2, 4, 4);
    el('path', { d: solid + cols, 'stroke-opacity': 0.34 }, art);
    el('path', { d: grid, 'stroke-opacity': 0.14 }, art);
    el('path', { d: dash, 'stroke-opacity': 0.3, 'stroke-dasharray': '3 5' }, art);
    el('path', { d: dgrid, 'stroke-opacity': 0.12, 'stroke-dasharray': '3 5' }, art);
    el('path', { d: seg(bxm, b0 - 8, bxm, b1 + 8), class: 'acc', 'stroke-opacity': 0.7 }, art);
    el('path', { d: zoneHatch(X(0.78), b0, pw * 0.16, b1 - b0, 7) + boxD(X(0.78), b0, pw * 0.16, b1 - b0), 'stroke-opacity': 0.24 }, art);
    // 4 water works: a canal with a sluice gate, embankments, a pump house
    const c3 = mid(3), cw = 20;
    el('path', { d: seg(VX, c3 - cw, W, c3 - cw) + seg(VX, c3 + cw, W, c3 + cw), 'stroke-opacity': 0.34 }, art);
    let et = '';
    for (let x = VX + 6; x < W; x += 11) { const len = Math.round((x - VX) / 11) % 2 ? 9 : 5; et += seg(x, c3 - cw, x, c3 - cw - len) + seg(x, c3 + cw, x, c3 + cw + len); }
    el('path', { d: et, 'stroke-opacity': 0.22 }, art);
    const gx = X(0.58);
    el('path', { d: boxD(gx - 4, c3 - cw - 7, 8, 14) + boxD(gx - 4, c3 + cw - 7, 8, 14), class: 'bld', 'stroke-opacity': 0.4 }, art);
    el('path', { d: seg(gx - 2, c3 - cw + 7, gx - 2, c3 + cw - 7) + seg(gx + 2, c3 - cw + 7, gx + 2, c3 + cw - 7), class: 'acc', 'stroke-opacity': 0.8 }, art);
    const pz = { x: X(0.66), y: c3 - cw - 14 - 30, w: 36, h: 26 };
    el('path', { d: boxD(pz.x, pz.y, pz.w, pz.h) + boxD(pz.x + 7, pz.y + 7, 12, 12) + seg(pz.x + 24, pz.y + pz.h, pz.x + 24, c3 - cw) + seg(pz.x + 30, pz.y + pz.h, pz.x + 30, c3 - cw), class: 'bld', 'stroke-opacity': 0.38 }, art);
    el('circle', { cx: r1(X(0.88)), cy: r1(c3 - cw - 30), r: 16, class: 'bld', 'stroke-opacity': 0.34 }, art);
    el('circle', { cx: r1(X(0.88)), cy: r1(c3 - cw - 30), r: 9, 'stroke-opacity': 0.2 }, art);
    const cflow = [-9, 0, 9].map(o => el('path', { d: seg(VX, c3 + o, W, c3 + o), class: 'ink', 'stroke-opacity': 0.2, 'stroke-dasharray': '12 24' }, L.mid));
    const lanes = [1, -1].map(dir => { const pts = []; dots(pts, dir > 0 ? VX : W + 10, c1 + dir * 6, dir > 0 ? W + 10 : VX, c1 + dir * 6); return route(pts, 8); });
    const cars = zoneCars(L, lanes, 4, r, 9);
    const place = t => { const u = reduce ? 0.4 : (t / 6000) % 2, f = 0.5 - 0.5 * Math.cos(Math.PI * (u < 1 ? u : 2 - u)); aim(roller, xp - 60 - f * 120, c0, u < 1 ? 180 : 0); };
    place(0);
    return {
      spotR: Math.min(250, pw * 0.45),
      idle: t => [VX + pw * (0.5 + 0.3 * Math.sin(t * 0.00035)), H / 2 + H * 0.2 * Math.sin(t * 0.0005 + 1)],
      ring: () => {},
      update(sx, sy, t, dt) {
        if (reduce) return;
        cars.step(dt); place(t);
        flows.forEach((f, i) => f.setAttribute('stroke-dashoffset', r1(-t * 0.012 * (1 + i * 0.1))));
        cflow.forEach((f, i) => f.setAttribute('stroke-dashoffset', r1(-t * 0.012 * (1 + i * 0.1))));
      }
    };
  }


  // ==== Plant & Equipment page: construction site seen from above (start) ====
  // Equipment: a construction site seen from above. A haul road loops round a building going up; a tower
  // crane (always orange) swings over it and follows the pointer; dump trucks and a water tanker drive the
  // loop, an excavator swings its arm and a roller works a lane in the yard by the gate.
  function worksite(L) {
    const s = Math.max(0.9, Math.min(1.3, (W - VX) / 520));
    const left = VX + 26, right = W - 26, top = 122, bot = H - 26, aw = right - left;
    const hw = 12 * s, cr = 26 * s, R = cr + hw, ir = cr - hw;
    const OX0 = left + 18, OY0 = top + 18, OX1 = right - 18, OY1 = bot - 118 * s;
    const cx0 = OX0 + hw, cy0 = OY0 + hw, cx1 = OX1 - hw, cy1 = OY1 - hw;       // centre line of the loop
    const gx = left + aw * 0.2;                                                  // gate
    const yy = (OY1 + bot) / 2;                                                  // middle of the yard
    const art = el('g', { class: 'ink' }, L.art);
    const rr = (x0, y0, x1, y1, r) =>
      `M${r1(x0 + r)} ${r1(y0)}H${r1(x1 - r)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x1)} ${r1(y0 + r)}V${r1(y1 - r)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x1 - r)} ${r1(y1)}H${r1(x0 + r)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x0)} ${r1(y1 - r)}V${r1(y0 + r)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x0 + r)} ${r1(y0)}Z`;
    // site boundary with a gate (dashed), gate posts
    el('path', { d: `M${r1(gx - hw)} ${r1(bot)}H${r1(left)}V${r1(top)}H${r1(right)}V${r1(bot)}H${r1(gx + hw)}`, 'stroke-opacity': 0.3, 'stroke-dasharray': '3 5' }, art);
    el('path', { d: seg(gx - hw, bot, gx - hw, bot - 12) + seg(gx + hw, bot, gx + hw, bot - 12), 'stroke-opacity': 0.4 }, art);
    // haul road: outer edge (open at the gate), inner edge, dashed centre line, entry road
    const outer = `M${r1(gx - hw)} ${r1(OY1)}H${r1(OX0 + R)}A${r1(R)} ${r1(R)} 0 0 1 ${r1(OX0)} ${r1(OY1 - R)}V${r1(OY0 + R)}A${r1(R)} ${r1(R)} 0 0 1 ${r1(OX0 + R)} ${r1(OY0)}H${r1(OX1 - R)}A${r1(R)} ${r1(R)} 0 0 1 ${r1(OX1)} ${r1(OY0 + R)}V${r1(OY1 - R)}A${r1(R)} ${r1(R)} 0 0 1 ${r1(OX1 - R)} ${r1(OY1)}H${r1(gx + hw)}`;
    el('path', { d: outer + rr(OX0 + 2 * hw, OY0 + 2 * hw, OX1 - 2 * hw, OY1 - 2 * hw, ir) + seg(gx - hw, bot, gx - hw, OY1) + seg(gx + hw, bot, gx + hw, OY1), 'stroke-opacity': 0.3 }, art);
    el('path', { d: rr(cx0, cy0, cx1, cy1, cr) + seg(gx, bot, gx, cy1), 'stroke-opacity': 0.16, 'stroke-dasharray': '6 6' }, art);
    // the building: columns and floor edges where it is built, dashed where the next bays will go
    const m = 22 * s, bx0 = cx0 + hw + m, by0 = cy0 + hw + m, bx1 = cx1 - hw - m, by1 = cy1 - hw - m;
    const nx = Math.max(3, Math.round((bx1 - bx0) / (56 * s))), ny = Math.max(3, Math.round((by1 - by0) / (56 * s)));
    const kb = Math.max(1, Math.round(nx * 0.6)), bxm = bx0 + (bx1 - bx0) * kb / nx;
    let solid = `M${r1(bx0)} ${r1(by0)}H${r1(bxm)}V${r1(by1)}H${r1(bx0)}Z`, grid = '', cols = '', dash = '', dgrid = '';
    for (let i = 1; i < kb; i++) grid += seg(bx0 + (bx1 - bx0) * i / nx, by0, bx0 + (bx1 - bx0) * i / nx, by1);
    for (let j = 1; j < ny; j++) grid += seg(bx0, by0 + (by1 - by0) * j / ny, bxm, by0 + (by1 - by0) * j / ny);
    for (let i = 0; i <= kb; i++) for (let j = 0; j <= ny; j++) {
      const x = bx0 + (bx1 - bx0) * i / nx, y = by0 + (by1 - by0) * j / ny;
      cols += `M${r1(x - 2)} ${r1(y - 2)}h4v4h-4Z`;
    }
    dash = `M${r1(bxm)} ${r1(by0)}H${r1(bx1)}V${r1(by1)}H${r1(bxm)}`;
    for (let i = kb + 1; i < nx; i++) dgrid += seg(bx0 + (bx1 - bx0) * i / nx, by0, bx0 + (bx1 - bx0) * i / nx, by1);
    for (let j = 1; j < ny; j++) dgrid += seg(bxm, by0 + (by1 - by0) * j / ny, bx1, by0 + (by1 - by0) * j / ny);
    el('path', { d: solid + cols, 'stroke-opacity': 0.34 }, art);
    el('path', { d: grid, 'stroke-opacity': 0.14 }, art);
    el('path', { d: dash, 'stroke-opacity': 0.3, 'stroke-dasharray': '3 5' }, art);
    el('path', { d: dgrid, 'stroke-opacity': 0.12, 'stroke-dasharray': '3 5' }, art);
    // yard left of the gate: two stockpiles
    const w1 = gx - hw - left;
    for (const [fx, fy, rad] of [[0.34, -0.1, 16], [0.7, 0.18, 11]]) {
      const x = left + w1 * fx, y = yy + 59 * s * fy, q = rad * s;
      el('circle', { cx: r1(x), cy: r1(y), r: r1(q), 'stroke-opacity': 0.3 }, art);
      el('circle', { cx: r1(x), cy: r1(y), r: r1(q * 0.5), 'stroke-opacity': 0.2 }, art);
    }
    // yard right of the gate: the excavator's swing circle and tracks, and the roller's lane
    const ex = gx + hw + 74 * s, ey = yy, es = s * 0.9;
    el('circle', { cx: r1(ex), cy: r1(ey), r: r1(56 * es), 'stroke-opacity': 0.16, 'stroke-dasharray': '3 5' }, art);
    for (const dy of [-15, 7]) el('rect', { x: r1(ex - 17 * es), y: r1(ey + dy * es), width: r1(34 * es), height: r1(8 * es), rx: r1(3 * es), class: 'bld', 'stroke-opacity': 0.4 }, art);
    const rl0 = ex + 74 * es, rl1 = right - 22, lh = 15 * s;
    el('path', { d: `M${r1(rl0 - 14)} ${r1(yy - lh)}H${r1(rl1 + 14)}V${r1(yy + lh)}H${r1(rl0 - 14)}Z`, 'stroke-opacity': 0.2, 'stroke-dasharray': '3 5' }, art);
    // ---- moving parts ----
    const cls = { class: 'ink bld', 'stroke-opacity': 0.55 };
    // trucks on the loop (clockwise, keeping to the lane on the right of the centre line)
    const wx = cx1 - cx0 - 2 * cr, wy = cy1 - cy0 - 2 * cr, qa = cr * Math.PI / 2;
    const segs = [
      [wx, u => [cx1 - cr - u, cy1, 180]],
      [qa, u => { const a = 90 + 90 * u / qa; return [cx0 + cr + cr * Math.cos(a * Math.PI / 180), cy1 - cr + cr * Math.sin(a * Math.PI / 180), a + 90]; }],
      [wy, u => [cx0, cy1 - cr - u, 270]],
      [qa, u => { const a = 180 + 90 * u / qa; return [cx0 + cr + cr * Math.cos(a * Math.PI / 180), cy0 + cr + cr * Math.sin(a * Math.PI / 180), a + 90]; }],
      [wx, u => [cx0 + cr + u, cy0, 0]],
      [qa, u => { const a = 270 + 90 * u / qa; return [cx1 - cr + cr * Math.cos(a * Math.PI / 180), cy0 + cr + cr * Math.sin(a * Math.PI / 180), a + 90]; }],
      [wy, u => [cx1, cy0 + cr + u, 90]],
      [qa, u => { const a = 90 * u / qa; return [cx1 - cr + cr * Math.cos(a * Math.PI / 180), cy1 - cr + cr * Math.sin(a * Math.PI / 180), a + 90]; }],
    ];
    const perim = segs.reduce((a, q) => a + q[0], 0);
    const onLoop = d => { d = ((d % perim) + perim) % perim; for (const [len, f] of segs) { if (d <= len) return f(d); d -= len; } return segs[0][1](0); };
    const truck = (tank) => {
      const g = el('g', {}, L.mid), k = s * 1.05;
      el('rect', { x: r1(-15 * k), y: r1(-4.5 * k), width: r1(20 * k), height: r1(9 * k), rx: tank ? r1(4.5 * k) : 0, ...cls }, g);
      el('rect', { x: r1(6 * k), y: r1(-4 * k), width: r1(7 * k), height: r1(8 * k), ...cls }, g);
      return g;
    };
    const veh = [
      { g: truck(false), d: perim * 0.06, v: 0.030 * s, b: lights(L, 26 * s, 5 * s, 0, 13.5 * s * 1.05) },
      { g: truck(false), d: perim * 0.55, v: 0.026 * s, b: lights(L, 26 * s, 5 * s, 0, 13.5 * s * 1.05) },
      { g: truck(true), d: perim * 0.8, v: 0.022 * s, b: lights(L, 26 * s, 5 * s, 0, 13.5 * s * 1.05) },
    ];
    const putVeh = c => { const [x, y, a] = onLoop(c.d); aim(c.g, x, y, a); aim(c.b, x, y, a); };
    veh.forEach(putVeh);
    // excavator: the upper part turns, the arm is orange
    const exg = el('g', {}, L.mid);
    el('rect', { x: r1(-11 * es), y: r1(-9 * es), width: r1(20 * es), height: r1(18 * es), rx: r1(3 * es), ...cls }, exg);
    el('rect', { x: r1(-1 * es), y: r1(-9 * es), width: r1(9 * es), height: r1(8 * es), ...cls }, exg);
    el('rect', { x: r1(-15 * es), y: r1(-8 * es), width: r1(4 * es), height: r1(16 * es), ...cls }, exg);
    el('path', { d: `M${r1(9 * es)} 0H${r1(34 * es)}M${r1(34 * es)} 0H${r1(50 * es)}M${r1(50 * es)} ${r1(-4 * es)}L${r1(56 * es)} ${r1(-6 * es)}V${r1(6 * es)}L${r1(50 * es)} ${r1(4 * es)}Z`, class: 'acc', 'stroke-opacity': 0.85, fill: 'none' }, exg);
    let eA = -0.6, rA = 0;
    // roller working back and forth along its lane
    const rol = el('g', {}, L.mid), k2 = s;
    for (const dx of [-13, 8]) el('rect', { x: r1((dx - 3) * k2), y: r1(-8 * k2), width: r1(6 * k2), height: r1(16 * k2), rx: r1(2 * k2), ...cls }, rol);
    el('rect', { x: r1(-9 * k2), y: r1(-5 * k2), width: r1(18 * k2), height: r1(10 * k2), ...cls }, rol);
    el('rect', { x: r1(-2 * k2), y: r1(-4 * k2), width: r1(7 * k2), height: r1(8 * k2), ...cls }, rol);
    // tower crane: mast in the unbuilt bays; the jib turns slowly, or towards the pointer
    // the mast stands in the dashed bays; the jib has a fixed length that is chosen so that its whole circle (and the
    // counter-jib's) stays inside the dotted site boundary, so it never has to be cut short or bent
    const mx = Math.min(bx1 - 10 * s, Math.max(bxm + 10 * s, (left + right) / 2 + aw * 0.1));
    const J = Math.max(40 * s, Math.min(190 * s, mx - left - 16 * s, right - mx - 16 * s, (bot - top) / 2 - 16 * s));
    const my = Math.max(top + J + 12 * s, Math.min(bot - J - 12 * s, by0 + (by1 - by0) * 0.4));
    const cg = el('g', { class: 'acc', 'stroke-opacity': 0.8, fill: 'none' }, L.top);
    // mast: a square tower section with its diagonals
    el('path', { d: `M${r1(mx - 6 * s)} ${r1(my - 6 * s)}h${r1(12 * s)}v${r1(12 * s)}h${r1(-12 * s)}Z` + seg(mx - 6 * s, my - 6 * s, mx + 6 * s, my + 6 * s) + seg(mx + 6 * s, my - 6 * s, mx - 6 * s, my + 6 * s) }, cg);
    const jib = el('path', {}, cg), cnt = el('path', {}, cg), trol = el('path', {}, cg), cwt = el('path', { class: 'solid' }, cg);
    const Lmax = J / 0.92, CJ = Math.max(24 * s, 0.32 * J);
    let cTh = Math.PI, cQ = 0.6;
    const CR = { a: cTh, q: cQ };
    const reach = (th, ln) => [mx + ln * Math.cos(th), my + ln * Math.sin(th)];
    const setCrane = (t, dt, live) => {
      let th = Math.PI + 0.42 * Math.sin(t * 0.0003), tq = 0.6 + 0.2 * Math.sin(t * 0.0005);
      // only a pointer over the circle the jib can reach (or just beside it) steers it; anywhere else it idles
      if (live && ptr.on && Math.hypot(ptr.x - mx, ptr.y - my) < J + 24 * s) {
        const dd = Math.hypot(ptr.x - mx, ptr.y - my);
        th = Math.atan2(ptr.y - my, ptr.x - mx);
        tq = Math.max(0.3, Math.min(0.95, dd / J));
      }
      if (dt) {
        // eased with a speed limit and a gentle start and stop, so it never snaps (also when the pointer leaves)
        let dth = th - CR.a; dth = Math.atan2(Math.sin(dth), Math.cos(dth));
        glide(CR, 'a', CR.a + dth, dt, 0.0016, 0.000006, 0.006);
        glide(CR, 'q', tq, dt, 0.0008, 0.000004, 0.004);
        cTh = CR.a; cQ = CR.q;
      } else { cTh = CR.a = th; cQ = CR.q = tq; CR._va = CR._vq = 0; }
      const [tx, ty] = reach(cTh, J);
      const [ux, uy] = reach(cTh + Math.PI, CJ);
      // draw the arms as lattice booms: two rails with zig-zag bracing, in the arm's own direction
      const c = Math.cos(cTh), sn = Math.sin(cTh), P = (a, w) => `${r1(mx + a * c - w * sn)} ${r1(my + a * sn + w * c)}`;
      const Lj = Math.hypot(tx - mx, ty - my), Lc = Math.hypot(ux - mx, uy - my), hw = 3 * s, a0 = 7 * s;
      // bracing has a fixed pitch measured from the mast, so a longer arm shows more cells and a shorter one
      // fewer, and the last cell is cut off smoothly at the arm's end (the count never jumps)
      const pitch = 11 * s;
      const boom = (len, w, sg) => {
        let d = `M${P(sg * a0, -w)}L${P(sg * len, -w)}L${P(sg * len, w)}L${P(sg * a0, w)}`;
        for (let i = 0; a0 + i * pitch < len; i++) {
          const a = a0 + i * pitch, b = Math.min(len, a + pitch), w0 = i % 2 ? w : -w, w1 = -w0;
          d += `M${P(sg * a, w0)}L${P(sg * b, w0 + (w1 - w0) * (b - a) / pitch)}`;
        }
        return d;
      };
      jib.setAttribute('d', Lj > a0 + 8 * s ? boom(Lj, hw, 1) : '');
      // the counter-jib is short; its counterweight is a solid block at the end
      const cl = Math.max(a0 + 10 * s, Lc), bk = (a, b, w) => `M${P(-a, -w)}L${P(-b, -w)}L${P(-b, w)}L${P(-a, w)}Z`;
      cnt.setAttribute('d', boom(cl, hw, -1) + `M${P(-3 * s, hw + 3 * s)}L${P(5 * s, hw + 3 * s)}L${P(5 * s, hw + 9 * s)}L${P(-3 * s, hw + 9 * s)}Z`);   // plus the operator's cab
      cwt.setAttribute('d', bk(cl - 9 * s, cl, hw + 2 * s));
      // trolley with its hook, running along the arm
      const q = cQ * Lj, tw = hw + 2 * s;
      trol.setAttribute('d', `M${P(q - 3 * s, -tw)}L${P(q + 3 * s, -tw)}L${P(q + 3 * s, tw)}L${P(q - 3 * s, tw)}Z`);
    };
    setCrane(0, 0, false);
    const EX = { a: -0.6 };
    const place2 = (t, live, dt) => {
      if (live) {
        // excavator: turns slowly, or towards the pointer when it is near
        let a = -0.6 + 0.9 * Math.sin(t * 0.0004);
        if (ptr.on && Math.hypot(ptr.x - ex, ptr.y - ey) < 190) a = Math.atan2(ptr.y - ey, ptr.x - ex);
        let d = a - EX.a; d = Math.atan2(Math.sin(d), Math.cos(d)); glide(EX, 'a', EX.a + d, dt || 16.7, 0.0014, 0.000005, 0.005); eA = EX.a;
      } else eA = EX.a = -0.6;
      exg.setAttribute('transform', `translate(${r1(ex)} ${r1(ey)}) rotate(${r1(eA * 180 / Math.PI)})`);
      const len = rl1 - rl0, u = live ? ((t * 0.02 * s) / len) % 2 : 0.3, f = u < 1 ? u : 2 - u;
      aim(rol, rl0 + f * len, yy, u < 1 ? 0 : 180);
    };
    place2(0, false);
    return {
      spotR: Math.min(240, (W - VX) * 0.5),
      idle: t => [(VX + W) / 2 + (W - VX) * 0.3 * Math.sin(t * 0.00035), H / 2 + H * 0.25 * Math.sin(t * 0.0005 + 1)],
      ring: () => {},
      update(sx, sy, t, dt, live) {
        if (!reduce && dt) for (const c of veh) { c.d += c.v * dt; putVeh(c); }
        if (live === false || reduce) { place2(0, false); setCrane(0, 0, false); } else { place2(t, true, dt); setCrane(t, dt, true); }
      }
    };
  }
  // ==== Plant & Equipment page (end) ====

  // ---- thin map lines on a canvas, drawn at double detail and shrunk ----
  // Two canvases lie under the drawing: the grey lines, and an orange copy that only shows inside the spotlight (the same fade as the SVG mask).
  // The lines are drawn at 2x the screen's pixels and shrunk with smoothing, so a 1 px line is even along its whole length.
  let lineCv = null;
  function lineLayer(d) {
    const dpr = window.devicePixelRatio || 1, left = Math.round(VX * dpr) / dpr;
    const wo = Math.max(1, Math.ceil((W - left) * dpr)), ho = Math.max(1, Math.ceil(H * dpr));
    const ss = wo * ho * 4 > 16e6 ? 1 : 2;                         // very large screens: single detail, so the canvas stays within what browsers allow
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const big = mk(wo * ss, ho * ss), bx = big.getContext('2d'), P = { e: new Path2D(d.e), c: new Path2D(d.c), bd: new Path2D(d.bd) };
    const grey = mk(wo, ho), orange = mk(wo, ho), lit = mk(wo, ho), gx = grey.getContext('2d'), ox = orange.getContext('2d'), lx = lit.getContext('2d');
    for (const c of [grey, lit]) {
      c.setAttribute('aria-hidden', 'true');
      Object.assign(c.style, { position: 'fixed', left: left + 'px', top: '0', width: wo / dpr + 'px', height: ho / dpr + 'px', pointerEvents: 'none' });
      svg.before(c);
    }
    lineCv = [grey, lit];
    const col = {}, st = { z: 1, x: 0, y: 0, sx: null, sy: 0, r: 0, on: true, have: false };
    const style = () => {
      const cs = getComputedStyle(document.documentElement);
      col.ink = 'rgb(' + cs.getPropertyValue('--ink-rgb').trim() + ')'; col.acc = cs.getPropertyValue('--accent').trim() || '#f77b1b';
    };
    const render = (color, a, tx, fast) => {
      const c = fast ? tx : bx, k = dpr * (fast ? 1 : ss);
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height);
      c.setTransform(k * st.z, 0, 0, k * st.z, k * (st.x - left), k * st.y);
      c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 1 / st.z; c.strokeStyle = color;   // a line keeps its width on screen when zoomed
      c.globalAlpha = a[0]; c.stroke(P.e);
      c.globalAlpha = a[1]; c.setLineDash([6 / st.z, 6 / st.z]); c.stroke(P.c); c.setLineDash([]);
      c.globalAlpha = a[2]; c.stroke(P.bd);
      c.globalAlpha = 1;
      if (fast) return;
      tx.setTransform(1, 0, 0, 1, 0, 0); tx.clearRect(0, 0, wo, ho);
      tx.imageSmoothingEnabled = true; tx.imageSmoothingQuality = 'low';       // plain bilinear: at exactly 2:1 it is a plain 2x2 average, the same in every browser
      tx.drawImage(big, 0, 0, wo, ho);
    };
    // the orange copy shows only inside the spotlight: full in the middle, 55% at half way, nothing at the edge
    const light = () => {
      lx.setTransform(1, 0, 0, 1, 0, 0); lx.clearRect(0, 0, wo, ho);
      if (!st.on || st.sx === null) return;
      const cx = (st.sx - left) * dpr, cy = st.sy * dpr, r = st.r * dpr;
      const x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r)), x1 = Math.min(wo, Math.ceil(cx + r)), y1 = Math.min(ho, Math.ceil(cy + r));
      if (x1 <= x0 || y1 <= y0) return;
      lx.globalCompositeOperation = 'source-over';
      lx.drawImage(orange, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
      const g = lx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      lx.globalCompositeOperation = 'destination-in'; lx.fillStyle = g; lx.fillRect(x0, y0, x1 - x0, y1 - y0);
      lx.globalCompositeOperation = 'source-over';
    };
    const paint = fast => { render(col.ink, [0.3, 0.14, 0.28], gx, fast); if (st.on) render(col.acc, [0.85, 0.85, 0.85], ox, fast); light(); };
    // On a device that draws slowly (no graphics acceleration) the double detail is skipped while the map moves and drawn again once it settles.
    let slow = false, late = 0, timer = 0;
    style();
    return {
      view(z, x, y) {
        if (z === st.z && x === st.x && y === st.y && st.have) return;
        st.z = z; st.x = x; st.y = y;
        const t0 = performance.now(), fast = slow && st.have;
        st.have = true; paint(fast);
        if (!slow) { late = performance.now() - t0 > 8 ? late + 1 : 0; if (late >= 4) slow = true; }
        if (slow) { clearTimeout(timer); timer = setTimeout(() => { if (fast || slow) paint(false); }, 160); }
      },
      spot(x, y, r) { if (st.sx !== null && Math.abs(x - st.sx) < 0.02 && Math.abs(y - st.sy) < 0.02 && r === st.r) return; st.sx = x; st.sy = y; st.r = r; light(); },
      restyle() { style(); if (st.have) paint(false); },
      hot(on) { if (on === st.on) return; st.on = on; if (st.have) paint(false); }
    };
  }

  // ---- put a drawing on the page ----
  function build() {
    W = window.innerWidth; H = window.innerHeight;
    VX = kind === 'city' || W < 721 ? 0 : Math.min(960, W * 0.64);
    scene = null; spot = null;
    if (lineCv) { lineCv.forEach(c => c.remove()); lineCv = null; }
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

    scene = ({ city, blueprint, worksite, zones,
      location })[kind](L);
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
    if (scene.spotMove) scene.spotMove(x, y);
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
    if (scene && scene.restyle) scene.restyle();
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


  // Contact map: zoom with the wheel, a pinch, or Ctrl/Cmd with + or -, and drag to move around. A see-through pad over the map area
  // (right of the text column, under the header) takes these, so the text column scrolls and selects as before.
  const pad = kind === 'location' ? document.createElement('div') : null;
  const placePad = () => {
    if (!pad) return;
    const on = !!(scene && scene.view);
    pad.style.display = on ? '' : 'none';
    if (on) { pad.style.left = VX + 'px'; pad.style.top = (bar ? bar.offsetHeight : 90) + 'px'; }
  };
  if (pad) {
    pad.className = 'map-pad'; pad.setAttribute('aria-hidden', 'true');
    document.body.appendChild(pad);
    const V = () => scene && scene.view;
    const onPin = (x, y) => { const v = V(), b = v && v.url && v.pin(); return !!b && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; };
    const touches = new Map();
    let moved = 0, lastTap = 0, pinch = null, over = null;
    pad.addEventListener('wheel', e => {
      const v = V(); if (!v) return;
      e.preventDefault(); lastInput = performance.now();
      const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1);
      v.by(Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY, false);   // a trackpad pinch comes as a wheel with Ctrl held
    }, { passive: false });
    // Safari on a Mac sends a trackpad pinch as gesture events
    let g0 = 1;
    pad.addEventListener('gesturestart', e => { e.preventDefault(); g0 = 1; });
    pad.addEventListener('gesturechange', e => { e.preventDefault(); const v = V(); if (v) { v.by(e.scale / g0, e.clientX, e.clientY, true); g0 = e.scale; lastInput = performance.now(); } });
    pad.addEventListener('gestureend', e => e.preventDefault());
    pad.addEventListener('pointerdown', e => {
      if (!V()) return;
      pad.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.size === 1) moved = 0;
      if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
      pad.classList.add('drag');
    });
    pad.addEventListener('pointermove', e => {
      const v = V(); if (!v) return;
      if (!touches.has(e.pointerId)) { pad.classList.toggle('pin', onPin(e.clientX, e.clientY)); return; }
      const before = [...touches.values()], p0 = touches.get(e.pointerId);
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      lastInput = performance.now();
      if (touches.size === 1) { moved += Math.hypot(e.clientX - p0[0], e.clientY - p0[1]); v.pan(e.clientX - p0[0], e.clientY - p0[1]); }
      else if (touches.size === 2 && pinch) {                       // two fingers: zoom around their middle and move with it
        const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const m0 = [(before[0][0] + before[1][0]) / 2, (before[0][1] + before[1][1]) / 2], m1 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        moved = 99;
        v.pan(m1[0] - m0[0], m1[1] - m0[1]);
        v.by(d / pinch, m1[0], m1[1], true); pinch = d;
      }
    });
    const up = e => {
      if (!touches.has(e.pointerId)) return;
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
      if (touches.size) return;
      pad.classList.remove('drag');
      const v = V(); if (!v || e.type === 'pointercancel' || moved > 6) return;
      // a tap or click that did not move: the pin opens the map link; two quick taps on the map go back to the opening view
      if (onPin(e.clientX, e.clientY)) { window.open(v.url, '_blank', 'noopener'); return; }
      const now = performance.now();
      if (now - lastTap < 350) { v.reset(false); lastTap = 0; } else lastTap = now;
    };
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    pad.addEventListener('pointerenter', e => { over = [e.clientX, e.clientY]; });
    pad.addEventListener('pointerleave', () => { over = null; pad.classList.remove('pin'); });
    pad.addEventListener('pointermove', e => { over = [e.clientX, e.clientY]; });
    // Ctrl/Cmd with + or -: zooms the map while the pointer is over it; anywhere else the browser zooms the page as usual
    document.addEventListener('keydown', e => {
      const v = V();
      if (!v || !over || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key === '+' || e.key === '=' ? 1.3 : e.key === '-' || e.key === '_' ? 1 / 1.3 : 0;
      if (!k) return;
      e.preventDefault(); lastInput = performance.now();
      v.by(k, over[0], over[1], false);
    });
  }

  build();
  placePad();
  let sx = 0, sy = 0;
  if (scene) [sx, sy] = scene.idle(0);
  const still = () => {
    if (!scene) return;
    svg.querySelector('.hot').style.display = 'none';
    if (scene.hot) scene.hot(false);
    scene.update(sx, sy, 0, 0, false);
  };
  if (reduce) still();
  // phone toolbars change the height while scrolling: only rebuild for real size changes
  window.addEventListener('resize', () => {
    const w = window.innerWidth, h = window.innerHeight;
    if (w === W && h <= H && H - h < 200) return;
    build();
    placePad();
    if (scene) [sx, sy] = scene.idle(0);
    if (reduce) still();
  });
  if (reduce) return;

  // Runs at the display's own refresh rate (60, 90, 120, 144 Hz and so on). Movement uses the real time
  // between frames, so it is equally fast at any rate. If a slow device starts missing frames, it draws every
  // second frame instead (and tries full rate again later), which looks steadier than stuttering.
  const sp = {};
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
    // the home page (the front of the house) always runs at the display's full rate; the other pages drop to about 30 fps after a minute untouched, which saves battery
    if (kind !== 'city' && now - last < (now - lastInput > 60000 ? 30 : 0)) return;
    const dt = Math.min(100, now - last || 16.7);
    last = now;
    // the pointer only steers the drawing while it is fully over the drawing: over the text column, the header or the
    // screen edge (where the drawing is cut off) the drawing carries on with its own idle movement, and glides back to the pointer when it returns
    const over = ptr.on && (kind === 'city' || (ptr.x >= VX + 14 && ptr.x <= W - 14 && ptr.y >= bar.offsetHeight));
    const [tx, ty] = over ? [ptr.x, ptr.y] : scene.idle(now);
    sp.x = sx; sp.y = sy;
    glide(sp, 'x', tx, dt, 2.2, 0.01, 0.012); glide(sp, 'y', ty, dt, 2.2, 0.01, 0.012);
    sx = sp.x; sy = sp.y;
    moveSpot(sx, sy);
    scene.update(sx, sy, now, dt, true);
  }
  requestAnimationFrame(frame);
})();

// small line drawings at the foot of the text column: every animation runs on the page clock (same start,
// same 10 s loop, the pin pulse is half of it), and stops while the drawing is off screen or the tab is hidden
(() => {
  // Smooth motion for anything that follows the pointer or hands back to its idle loop: the speed builds up and dies
  // down (no jumps or snaps), is capped, and never overshoots. o[k] is the value, tg where it should go, h the time in ms.
  const glide = (o, k, tg, h, vmax, acc, gain) => {
    const vk = '_v' + k;
    for (let r = h; r > 0; r -= 25) {
      const st = Math.min(r, 25), d = tg - o[k], a = Math.abs(d);
      const vd = Math.sign(d) * Math.min(vmax, gain * a, Math.sqrt(2 * acc * a) * 0.9), v = o[vk] || 0;
      o[vk] = v + Math.max(-acc * st, Math.min(acc * st, vd - v));
      o[k] += o[vk] * st;
    }
  };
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
    const SL = {};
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
      SL.y = sy; SL.w = w;
      glide(SL, 'y', py, dt, 0.35, 0.0015, 0.01); sy = SL.y;
      glide(SL, 'w', near ? 1 : 0, dt, 0.004, 0.000012, 0.008); w = SL.w;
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
        glide(cr, 'x', cr.tx, dt, 0.3, 0.0013, 0.012); glide(cr, 'y', cr.ty, dt, 0.3, 0.0013, 0.012);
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
      let hotK = null;
      const hot = (k) => { if (k === hotK) return; hotK = k; Object.keys(objs).forEach((n) => objs[n].classList.toggle('hot', n === k)); };
      // the excavator arm: boom, stick and bucket, each with its own joint and its own limits. The pointer sets where the tip
      // of the stick should be (kept in front of the cab, above the ground); the joints are solved from that and
      // eased towards it at a limited speed, like hydraulics. Leaving, the arm eases back into the idle loop.
      const bucket = art.querySelector('.bucket');
      const RAD = Math.PI / 180, BX = 690, BY = 150, L1 = 51.2, L2 = 35.6, R1 = Math.atan2(-32, 40), R2 = Math.atan2(28, 22), B0 = Math.PI / 2 - R2, deg = 180 / Math.PI;
      const LIM = [[-75 * RAD, 4 * RAD], [25 * RAD, 150 * RAD], [0, 110 * RAD]];      // boom angle, elbow angle, bucket angle
      const TAU = 110, VMAX = [120, 180, 260];                                          // easing time (ms) and the fastest each joint may turn (degrees a second)
      const solve = (tx, ty, alpha) => {
        tx = clamp(tx, 722, 776); ty = clamp(ty, 112, 160);
        let dx = tx - BX, dy = ty - BY; const d = Math.hypot(dx, dy), dd = Math.min(d, 84);
        dx *= dd / d; dy *= dd / d;
        const phi = Math.atan2(dy, dx), al = Math.acos(clamp((L1 * L1 + dd * dd - L2 * L2) / (2 * L1 * dd), -1, 1));
        const t1 = clamp(phi - al, LIM[0][0], LIM[0][1]);
        const t2 = Math.atan2(BY + dy - (BY + L1 * Math.sin(t1)), BX + dx - (BX + L1 * Math.cos(t1)));
        const psi = clamp(t2 - t1, LIM[1][0], LIM[1][1]);
        return [t1, psi, clamp(alpha - (t1 + psi), LIM[2][0], LIM[2][1])];
      };
      const lerp = (a, b, u) => a + (b - a) * u;
      const target = (p) => solve(p.x, p.y, 90 * RAD);   // the tip of the stick follows the pointer, the bucket hangs level
      // where the idle loop (CSS) is right now, so the arm can hand over to it without a jump
      const kf = (pts, ph) => {
        for (let i = 1; i < pts.length; i++) if (ph <= pts[i][0]) { const u = (ph - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); return lerp(pts[i - 1][1], pts[i][1], u * u * (3 - 2 * u)); }
        return 0;
      };
      const idle = () => {
        const ph = ((document.timeline.currentTime || performance.now()) % 10000) / 100;
        return [R1 + kf([[0, 0], [25, 0], [42, 6], [56, 6], [72, -5], [88, 0], [100, 0]], ph) * RAD,
                (R2 - R1) + kf([[0, 0], [25, 0], [42, -6], [58, 16], [72, 16], [90, 0], [100, 0]], ph) * RAD, B0];
      };
      const D = { cur: [R1, R2 - R1, B0], tg: [R1, R2 - R1, B0], on: false, raf: 0, last: 0 };
      const dig = (now) => {
        D.raf = requestAnimationFrame(dig);
        const dt = Math.min(100, now - D.last || 16.7); D.last = now;
        if (!D.on) D.tg = idle();
        let rest = true;
        for (let i = 0; i < 3; i++) {
          const vm = VMAX[i] * RAD / 1000;
          glide(D.cur, i, D.tg[i], dt, vm, vm / 220, 0.009);
          if (Math.abs(D.tg[i] - D.cur[i]) > 0.5 * RAD) rest = false;
        }
        if (!D.on && rest) {                                  // back in step with the idle loop: hand over
          cancelAnimationFrame(D.raf); D.raf = 0;
          boom.style.transform = stick.style.transform = bucket.style.transform = '';
          art.classList.remove('aim-dig'); lock();
          return;
        }
        boom.style.transform = `rotate(${((D.cur[0] - R1) * deg).toFixed(2)}deg)`;
        stick.style.transform = `rotate(${((D.cur[1] - (R2 - R1)) * deg).toFixed(2)}deg)`;
        bucket.style.transform = `rotate(${((D.cur[2] - B0) * deg).toFixed(2)}deg)`;
      };
      const digTo = (p) => {
        if (!D.on) { D.on = true; if (!art.classList.contains('aim-dig')) D.cur = idle(); art.classList.add('aim-dig'); }
        D.tg = target(p);
        if (!D.raf) { D.last = 0; D.raf = requestAnimationFrame(dig); }
      };
      const digOff = () => {
        if (!D.on) return;
        D.on = false;
        if (!D.raf) { D.last = 0; D.raf = requestAnimationFrame(dig); }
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
        if (z === 'exc') digTo(p); else digOff();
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
