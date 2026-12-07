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
  function location(L) {
    const r = rng(4), HO = [548, 655];
    // [name, width, [points], extend the first / last end by this much]
    const map = [
      ['Street 598', 24, [[206, -200], [206, 1255]], [0, 0]],
      ['Street 317', 22, [[236, 890], [1002, 0]], [0, 900]],
      ['St 315', 22, [[276, 1055], [1169, 0]], [900, 900]],
      ['Street 313', 22, [[470, 1020], [1344, 0]], [900, 900]],
      ['Street 592', 18, [[430, -80], [700, 350], [790, 468], [960, 552], [1290, 695], [1500, 790]], [200, 400]],
      ['Street 594', 12, [[350, -20], [640, 425]], [300, 0]],
      ['St 596', 10, [[313, -300], [313, 1255]], [0, 0]],
      ['Street 307', 14, [[1440, 170], [1310, 450], [1205, 700], [1197, 960]], [300, 300]],
      ['Street 608', 14, [[560, 1052], [1441, 950]], [0, 500]],
      ['St 606', 10, [[545, 968], [1441, 872]], [0, 500]],
      ['Street 604', 10, [[630, 857], [1441, 768]], [0, 500]],
      ['Street 602', 10, [[705, 750], [1045, 705]], [0, 0]],
      ['Street 311', 10, [[851, 615], [851, 1055]], [0, 300]],
      ['St 600', 10, [[830, 612], [1441, 862]], [0, 500]],
      ['St 580', 10, [[1140, 243], [1441, 364]], [0, 500]],
      ['St 584', 10, [[1080, 310], [1441, 454]], [0, 500]],
      ['St 588', 10, [[1022, 375], [1441, 543]], [0, 500]],
      ['St 590', 10, [[970, 438], [1441, 626]], [0, 500]],
      ['St 329', 10, [[313, 128], [420, 128]], [0, 0]],
      ['St 327', 10, [[195, 232], [497, 217], [582, 167]], [0, 0]],
      ['St 325', 10, [[313, 334], [575, 326]], [0, 0]],
      ['St 323', 10, [[313, 445], [630, 436]], [0, 0]],
      ['St 321', 10, [[313, 545], [546, 538]], [0, 0]],
      ['St 319', 10, [[313, 637], [462, 633]], [0, 0]],
      ['Street 1986', 12, [[-300, 604], [222, 576]], [400, 0]]
    ];
    const pw = W - VX, fy = 0.56;
    const s = Math.max(0.9, (1 - fy) * H / 400, fy * H / 655, pw / 1441);
    const fx = Math.min(548 * s / pw, Math.max(1 - 893 * s / pw, 0.5));
    let ox = VX + pw * fx;
    const oy = H * fy;
    // the north to south streets run exactly parallel to the text column's edge line; the nearest one is slid so its edge sits right on that line (never a few px off it)
    let near = null;
    for (const [xr, hw] of [[206, 12], [313, 5], [851, 5]]) { const d = ox + (xr - HO[0]) * s - hw - VX; if (d >= -2 * hw && d <= 40 && (near === null || d < near)) near = d; }
    if (near !== null) ox -= near;
    const T = p => [ox + (p[0] - HO[0]) * s, oy + (p[1] - HO[1]) * s];
    const roads = map.map(([name, w, pts, ext]) => {
      let q = pts.map(T);
      const grow = (a, b, d) => { const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + (a[0] - b[0]) / l * d, a[1] + (a[1] - b[1]) / l * d]; };
      if (ext[0]) q = [grow(q[0], q[1], ext[0] * s), ...q];
      if (ext[1]) q = [...q, grow(q[q.length - 1], q[q.length - 2], ext[1] * s)];
      return { name, w, hw: w / 2, pts: q, ext };
    });
    // every street end that stops short of another street (as wide or wider) is taken on to that street's centre line, so the edges meet and nothing stops a few px short
    for (const rd of roads) for (const i of [0, 1]) {
      if (rd.ext[i]) continue;                                     // these run off the drawing
      const P = rd.pts, e = i ? P[P.length - 1] : P[0], n = i ? P[P.length - 2] : P[1], l = Math.hypot(e[0] - n[0], e[1] - n[1]) || 1, d = [(e[0] - n[0]) / l, (e[1] - n[1]) / l];
      const onStreet = roads.some(q => {                           // the end is already on a street at least as wide: nothing to join (without this it would run on through that street to the next one)
        if (q === rd || q.hw < rd.hw - 0.01) return false;
        for (let k = 1; k < q.pts.length; k++) {
          const a = q.pts[k - 1], b = q.pts[k], sx = b[0] - a[0], sy = b[1] - a[1], l2 = sx * sx + sy * sy;
          let u = l2 ? ((e[0] - a[0]) * sx + (e[1] - a[1]) * sy) / l2 : 0; u = u < 0 ? 0 : u > 1 ? 1 : u;
          if (Math.hypot(a[0] + u * sx - e[0], a[1] + u * sy - e[1]) < q.hw + 2) return true;
        }
        return false;
      });
      if (onStreet) continue;
      let best = null;
      for (const q of roads) {
        if (q === rd || q.hw < rd.hw - 0.01) continue;
        for (let k = 1; k < q.pts.length; k++) {
          const a = q.pts[k - 1], b = q.pts[k], sx = b[0] - a[0], sy = b[1] - a[1], den = d[0] * sy - d[1] * sx;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((a[0] - e[0]) * sy - (a[1] - e[1]) * sx) / den, u = ((a[0] - e[0]) * d[1] - (a[1] - e[1]) * d[0]) / den;
          if (t >= 0 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
        }
      }
      if (best !== null && best < 160 * s) { const f = [e[0] + d[0] * best, e[1] + d[1] * best]; if (i) P.push(f); else P.unshift(f); }
    }
    const dist = (rd, x, y) => {                                   // distance to a street's centre line, and the way it runs there
      let best = 1e9, ang = 0;
      for (let i = 1; i < rd.pts.length; i++) {
        const a = rd.pts[i - 1], b = rd.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
        if (d < best) { best = d; ang = Math.atan2(dy, dx); }
      }
      return [best, ang];
    };
    const inView = (x, y, m) => x > VX - m && x < W + m && y > -m && y < H + m;
    // the two edges and the dashed centre line of each street; the narrower street stops where it meets a wider one (equal ones open up)
    let e = '', c = '';
    const walk = (rd, off, cut, pad) => {
      let d = '', pen = false;
      const P = rd.pts, n = P.length, nm = [];
      for (let i = 0; i < n; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        nm.push([-(b[1] - a[1]) / l, (b[0] - a[0]) / l]);
      }
      for (let i = 1; i < n; i++) {
        const len = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]), st = Math.max(1, Math.ceil(len / 2));
        for (let k = 0; k <= st; k++) {
          const f = k / st, nx = nm[i - 1][0] + (nm[i][0] - nm[i - 1][0]) * f, ny = nm[i - 1][1] + (nm[i][1] - nm[i - 1][1]) * f, nl = Math.hypot(nx, ny) || 1;
          const x = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f + nx / nl * off, y = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f + ny / nl * off;
          let ok = inView(x, y, 30);
          if (ok) for (const q of roads) if (q !== rd && q.hw >= (cut ? 0 : rd.hw - 0.01) && dist(q, x, y)[0] < q.hw + pad) { ok = false; break; }
          // open the junction: a main road's edge line is left out where a narrower street joins or crosses it, so the two merge into one
          if (ok && off) for (const q of roads) if (q !== rd && q.hw < rd.hw - 0.01 && dist(q, x, y)[0] < q.hw - 0.3) { ok = false; break; }
          if (ok) { d += (pen ? 'L' : 'M') + r1(x) + ' ' + r1(y); pen = true; } else pen = false;
        }
      }
      return d;
    };
    for (const rd of roads) {
      e += walk(rd, rd.hw, false, -0.3) + walk(rd, -rd.hw, false, -0.3);
      if (rd.w >= 18) c += walk(rd, 0, false, 4);
    }
    const art = el('g', { class: 'ink' }, L.art);
    el('path', { d: e, 'stroke-opacity': 0.3 }, art);
    el('path', { d: c, 'stroke-opacity': 0.14, 'stroke-dasharray': '6 6' }, art);

    // the head office: a plot on the Street 315 frontage, turned to face it
    const st315 = roads[2], bs = Math.max(1, s), pc = [ox, oy], ang315 = dist(st315, ox, oy)[1];
    const box = (cx, cy, a, lw, ld) => {
      const ca = Math.cos(a), sa = Math.sin(a), pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cx + u * lw / 2 * ca - v * ld / 2 * sa, cy + u * lw / 2 * sa + v * ld / 2 * ca]);
      return { cx, cy, pts, r: Math.hypot(lw, ld) / 2 };
    };
    const pin = box(pc[0], pc[1], ang315, 60 * bs, 34 * bs);
    const poly = b => 'M' + b.pts.map(p => r1(p[0]) + ' ' + r1(p[1])).join('L') + 'Z';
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
    // buildings between the streets: each turns to face the nearest street, and stays clear of every street
    const blds = [pin], G = 50 * bs;
    for (let gy = -G; gy < H + G; gy += G) for (let gx = VX - G; gx < W + G; gx += G) {
      const jx = gx + (r() - 0.5) * 14, jy = gy + (r() - 0.5) * 14;
      let nd = 1e9, na = 0;
      for (const q of roads) { const [d, a] = dist(q, jx, jy); if (d - q.hw < nd) { nd = d - q.hw; na = a; } }
      const lw = (22 + r() * 20) * bs, ld = (16 + r() * 12) * bs, skip = r() < (nd > 160 ? 0.7 : 0.22);
      if (skip || nd > 260) continue;
      const b = box(jx, jy, na, lw, ld);
      if (b.pts.some(p => roads.some(q => dist(q, p[0], p[1])[0] < q.hw + 6))) continue;
      if (roads.some(q => dist(q, jx, jy)[0] < q.hw + 6)) continue;
      if (blds.some(o => hit(b, o))) continue;
      blds.push(b);
    }
    let bd = '';
    for (const b of blds) if (b !== pin && b.cx > VX - 40 && b.cx < W + 40) bd += poly(b);
    el('path', { d: bd, 'stroke-opacity': 0.28 }, art);

    // street names, along the streets, where there is room (not near a crossing or the pin)
    const fs = Math.max(10, Math.min(12, 10 * s)), tags = el('g', { 'fill-opacity': 0.5, 'font-size': r1(fs), 'letter-spacing': 0.4 }, L.mid), nameSegs = [];
    for (const rd of roads) {
      const tl = rd.name.length * fs * 0.6, run = [];
      for (let i = 1; i < rd.pts.length; i++) {
        const a = rd.pts[i - 1], b = rd.pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let u = 0; u < len; u += 8) run.push([a[0] + (b[0] - a[0]) * u / len, a[1] + (b[1] - a[1]) * u / len, Math.atan2(b[1] - a[1], b[0] - a[0])]);
      }
      const spots = run.filter(p => inView(p[0], p[1], -tl / 2 - 6) && p[1] > 110 && Math.hypot(p[0] - pc[0], p[1] - pc[1]) > 120 &&
        roads.every(q => q === rd || dist(q, p[0], p[1])[0] > q.hw + tl * 0.55));
      const want = rd.w >= 18 ? 2 : 1, got = [];
      for (let i = 0; i < spots.length && got.length < want; i += 1) {
        const p = spots[Math.floor((i * 0.5 + (got.length ? 0.5 : 0.28) * spots.length) % spots.length)];
        if (got.every(g => Math.hypot(g[0] - p[0], g[1] - p[1]) > 260)) got.push(p);
        if (want === 1) break;
      }
      for (const p of got) {
        let a = p[2] * 180 / Math.PI; if (a > 90) a -= 180; if (a <= -90) a += 180;
        const t = el('text', { x: 0, y: rd.w >= 18 ? r1(rd.hw * 0.5) : -1.2, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'st', transform: `translate(${r1(p[0])} ${r1(p[1])}) rotate(${r1(a)})` }, tags);
        t.textContent = rd.name;
        const ca = Math.cos(a * Math.PI / 180) * tl / 2, sa = Math.sin(a * Math.PI / 180) * tl / 2;
        nameSegs.push([p[0] - ca, p[1] - sa, p[0] + ca, p[1] + sa]);
      }
    }

    // Traffic. Cars come in from the edge of the drawing, drive along the right-hand lane of a street and, at each crossing, either carry straight on or turn into the crossing street,
    // as they please (more often straight on, more often right than left). They leave at the edge again. Nothing is forced into view: turns happen wherever a crossing is in a car's way.
    const LO = rd => rd.w >= 18 ? 5.5 : Math.max(2.2, rd.hw * 0.5);                 // how far a lane's middle is from the street's middle line
    const vis = (x, y) => x > VX + 24 && x < W - 6 && y > 100 && y < H - 6;          // on the part of the drawing that can be seen (clear of the header and the fade by the text column)
    const lanes = [];
    for (const rd of roads) for (const dir of [1, -1]) {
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
      for (const j of A.junc) { const g = A.groups[A.groups.length - 1]; if (g && g.rd === j.B.rd && j.sA - g.sA < 24) g.ent.push(j); else A.groups.push({ rd: j.B.rd, sA: j.sA, ent: [j] }); }
    }
    const inside = (x, y) => roads.some(q => dist(q, x, y)[0] <= q.hw - 1.4);       // the whole car body (2px either side of its middle) stays inside the road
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
    // cars
    const totalV = lanes.reduce((a, l) => a + l.vlen, 0);
    const nCars = Math.max(11, Math.min(22, Math.round(totalV / 230)));
    const spawnLanes = lanes.filter(l => l.spawn && l.vlen > 150);
    const choose = (set, w) => { let t = set.reduce((a, l) => a + w(l), 0) * r(), k = 0; for (; k < set.length - 1; k++) { t -= w(set[k]); if (t <= 0) break; } return set[k]; };
    const cars = [];
    const arm = (c, Ln, sl0, rt, s) => { c.lane = Ln; c.sl0 = sl0; c.rt = rt; c.s = s; c.gi = 0; c.dec = null; c.pend = null; };
    const clearAt = (c, x, y, d) => cars.every(o => o === c || o.x === undefined || Math.hypot(o.x - x, o.y - y) > d);
    for (let n = 0; n < nCars; n++) {
      const v0 = 0.02 + r() * 0.025;                                                 // px per millisecond (20 to 45 px a second)
      const c = { id: n, rt: null, s: 0, v0, v: v0, free: 0, wait: 0, n: el('rect', { x: -4.5, y: -2, width: 9, height: 4, class: 'solid-ink car' }, L.mid), b: lights(L, 18, 4.5, 0, 4.5) };
      for (let tries = 0; tries < 80; tries++) {                                     // start anywhere along a lane, in proportion to how much of it can be seen, and never on top of another car
        const Ln = choose(lanes.filter(l => l.vlen > 150), l => l.vlen), sl = r() * Ln.len, q = Ln.pts[at(Ln, sl)];
        if (clearAt(c, q[0], q[1], 40)) { arm(c, Ln, 0, Ln.rt, 0); c.sl0 = sl; c.rt = route(Ln.pts.slice(at(Ln, sl)), 0, true); break; }
      }
      if (!c.rt) { const Ln = lanes[0]; arm(c, Ln, 0, Ln.rt, 0); }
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
        const M = j.B; if (!(M.exit || M.groups.some(g => g.sA > j.sB + 60))) continue;      // never into a street that comes to a dead end in sight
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
      for (const off of rd.w >= 18 ? [-rd.hw, 0, rd.hw] : [-rd.hw, rd.hw]) {
        let prev = null;
        for (let i = 0; i < n; i++) {
          const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, q = [P[i][0] - (b[1] - a[1]) / l * off, P[i][1] + (b[0] - a[0]) / l * off];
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
    return {
      spotR: Math.min(250, (W - VX) * 0.45),
      idle: tm => [(VX + W) / 2 + (W - VX) * 0.3 * Math.sin(tm * 0.00035), H / 2 + H * 0.2 * Math.sin(tm * 0.0005 + 1)],
      ring: tm => { if (!reduce) setRing(tm); },                   // called every frame, so the pulse is as smooth as the CSS ones
      update(sx, sy, tm, dt) { if (!reduce) { drive(cars, dt, gap, place); cars.forEach(steer); } }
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
    ['Roads', 'Bridges', 'Buildings', 'Water works'].forEach((n, i) => {
      const t = el('text', { x: VX + 16, y: r1(bandY(i) + 20), 'fill-opacity': 0.55, class: 'lbl', 'font-size': 11, 'letter-spacing': '0.14em' }, L.top);
      t.textContent = `0${i + 1}  ${n.toUpperCase()}`;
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
