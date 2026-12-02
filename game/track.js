// track.js — the Ember Circuit: a closed loop built from a Catmull-Rom spline
// through hand-picked control points. One clear job: describe the road, answer
// "where am I on it?" and draw the asphalt, curbs and grass.
//
// The circuit's shape is the memory hook: a long main straight, a tight
// hairpin at the far end, then a fast S-curve and a sweeping top corner that
// rewards braking early and carrying speed out.

const Track = (() => {
  'use strict';

  // Control points of the loop, in world units (world is about 2600 x 1750).
  // Start/finish sits on the long bottom straight, heading east.
  const CONTROL_POINTS = [
    [300, 1420], [900, 1460], [1500, 1430], [2050, 1370],
    [2330, 1180], [2310, 880], [2060, 660], [1700, 590],
    [1330, 740], [1120, 480], [820, 350], [470, 430],
    [260, 760], [230, 1140],
  ];

  const TRACK_WIDTH = 96;
  const RUNOFF = 150;
  const SAMPLE_STEP = 4; // world units between samples along the spline

  // ---- Catmull-Rom sampling -------------------------------------------------
  function catmullRom(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return [
      0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
      0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    ];
  }

  function buildSamples() {
    const n = CONTROL_POINTS.length;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const p0 = CONTROL_POINTS[(i - 1 + n) % n];
      const p1 = CONTROL_POINTS[i];
      const p2 = CONTROL_POINTS[(i + 1) % n];
      const p3 = CONTROL_POINTS[(i + 2) % n];
      // Subdivide each span by its chord length so samples stay ~SAMPLE_STEP apart.
      const chord = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const steps = Math.max(4, Math.round(chord / SAMPLE_STEP));
      for (let s = 0; s < steps; s++) {
        pts.push(catmullRom(p0, p1, p2, p3, s / steps));
      }
    }
    // Cumulative distance, tangent and curvature per sample.
    let dist = 0;
    const samples = pts.map((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const seg = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const out = { x: p[0], y: p[1], d: dist, angle: 0, curve: 0 };
      dist += seg;
      return out;
    });
    const total = dist;
    for (let i = 0; i < samples.length; i++) {
      const a = samples[(i - 1 + samples.length) % samples.length];
      const b = samples[(i + 1) % samples.length];
      samples[i].angle = Math.atan2(b.y - a.y, b.x - a.x);
      // Curvature: heading change over a 12-sample look, signed.
      const ahead = samples[(i + 12) % samples.length];
      const behind = samples[(i - 12 + samples.length) % samples.length];
      let turn = ahead.angle - behind.angle;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      samples[i].curve = turn;
    }
    // Rotate the loop so the start/finish line sits mid-way along the long
    // main straight: the grid forms up on straight road, and the first
    // corner (the hairpin) is a full straight away, so a driver holding the
    // throttle from the lights stays on the road.
    const anchorPt = [900, 1460];
    let anchor = 0, anchorD = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const dx = samples[i].x - anchorPt[0], dy = samples[i].y - anchorPt[1];
      const d2 = dx * dx + dy * dy;
      if (d2 < anchorD) { anchorD = d2; anchor = i; }
    }
    const rotated = samples.slice(anchor).concat(samples.slice(0, anchor));
    let dist2 = 0;
    for (let i = 0; i < rotated.length; i++) {
      const q = rotated[(i + 1) % rotated.length];
      rotated[i].d = dist2;
      dist2 += Math.hypot(q.x - rotated[i].x, q.y - rotated[i].y);
    }
    return { samples: rotated, total: dist2 };
  }

  const { samples, total: length } = buildSamples();
  const COUNT = samples.length;

  // Checkpoint fractions of a lap (start line is 0). A lap only counts when
  // the car has passed all three in order, so cutting a corner cannot cheat.
  const CHECKPOINTS = [0.25, 0.5, 0.75].map((f) => Math.floor(f * COUNT));

  // World bounds, for the camera and the minimap.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  }
  const bounds = { minX: minX - 220, minY: minY - 220, maxX: maxX + 220, maxY: maxY + 220 };

  // ---- queries ---------------------------------------------------------------
  // Nearest sample to (x, y), searching a window around a previous index.
  // Cars move a few samples per frame, so a small window is exact and cheap.
  function nearestIndex(x, y, hint) {
    const WINDOW = 60;
    let best = hint, bestD = Infinity;
    for (let k = -WINDOW; k <= WINDOW; k++) {
      const i = (((hint + k) % COUNT) + COUNT) % COUNT;
      const s = samples[i];
      const dx = s.x - x, dy = s.y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    // If the window found nothing close (teleport / first frame), scan all.
    if (bestD > 400 * 400) {
      for (let i = 0; i < COUNT; i++) {
        const s = samples[i];
        const dx = s.x - x, dy = s.y - y;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return best;
  }

  // Signed lateral offset from the centreline: + is to the left of travel.
  // The index is wrapped, so a caller may pass any integer.
  function lateralOffset(x, y, index) {
    const s = samples[(((index % COUNT) + COUNT) % COUNT)];
    const dx = x - s.x, dy = y - s.y;
    const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
    return dx * nx + dy * ny;
  }

  function sampleAt(index) {
    return samples[(((index % COUNT) + COUNT) % COUNT)];
  }

  function pointAt(distance) {
    const d = (((distance % length) + length) % length);
    // Binary search on cumulative distance.
    let lo = 0, hi = COUNT - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (samples[mid].d <= d) lo = mid; else hi = mid - 1;
    }
    return samples[lo];
  }

  // Average absolute curvature over the next `ahead` samples: how hard the
  // road ahead bends. The AI brakes on this; the HUD's corner warning uses it.
  function curvatureAhead(index, ahead) {
    let sum = 0;
    for (let k = 0; k < ahead; k += 4) sum += Math.abs(sampleAt(index + k).curve);
    return sum / Math.max(1, Math.ceil(ahead / 4));
  }

  // ---- drawing ---------------------------------------------------------------
  // Pre-render the static ground (grass + asphalt + curbs + start line) once
  // to an offscreen canvas; each frame blits the visible window of it.
  let groundCanvas = null;
  function buildGround() {
    const w = Math.ceil(bounds.maxX - bounds.minX);
    const h = Math.ceil(bounds.maxY - bounds.minY);
    const ox = -bounds.minX, oy = -bounds.minY;
    groundCanvas = document.createElement('canvas');
    groundCanvas.width = w;
    groundCanvas.height = h;
    const g = groundCanvas.getContext('2d');
    g.translate(ox, oy);

    // Grass: deep green with seeded mottling so the infield is not flat.
    g.fillStyle = '#2c5a2e';
    g.fillRect(bounds.minX, bounds.minY, w, h);
    let seed = 1234567;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 2600; i++) {
      const x = bounds.minX + rand() * w, y = bounds.minY + rand() * h;
      const r = 4 + rand() * 22;
      g.fillStyle = rand() < 0.5 ? 'rgba(38, 92, 40, 0.55)' : 'rgba(58, 112, 52, 0.5)';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // Mown infield stripes, diagonal, faint.
    g.save();
    g.beginPath();
    g.moveTo(samples[0].x, samples[0].y);
    for (let i = 1; i < COUNT; i++) g.lineTo(samples[i].x, samples[i].y);
    g.closePath();
    g.clip();
    g.fillStyle = 'rgba(255, 255, 255, 0.035)';
    for (let x = bounds.minX - h; x < bounds.maxX; x += 90) {
      g.beginPath();
      g.moveTo(x, bounds.minY); g.lineTo(x + h, bounds.maxY);
      g.lineTo(x + h + 45, bounds.maxY); g.lineTo(x + 45, bounds.minY);
      g.closePath(); g.fill();
    }
    g.restore();

    // Dirt runoff ring just outside the asphalt.
    strokePath(g, 0, TRACK_WIDTH + RUNOFF * 2, '#7a5c38');
    strokePath(g, 0, TRACK_WIDTH + 8, '#3a3f46');
    // Asphalt.
    strokePath(g, 0, TRACK_WIDTH, '#33373d');
    strokePath(g, 0, TRACK_WIDTH - 14, '#3b4048');
    // Edge lines: two thin white lines offset to each side of the road
    // (a centred wide stroke would paint the whole road white).
    strokeOffsetPath(g, TRACK_WIDTH / 2 - 3, 3, '#e8e8e8');
    strokeOffsetPath(g, -(TRACK_WIDTH / 2 - 3), 3, '#e8e8e8');
    // Centre dashed line.
    g.setLineDash([26, 30]);
    strokePath(g, 0, 2, '#c8b45a');
    g.setLineDash([]);

    // Red/white curbs where the road bends hard.
    for (let i = 0; i < COUNT; i += 2) {
      if (Math.abs(samples[i].curve) < 0.08) continue;
      const s = samples[i];
      const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
      const side = samples[i].curve > 0 ? 1 : -1;
      const cx = s.x + nx * side * (TRACK_WIDTH / 2 + 4);
      const cy = s.y + ny * side * (TRACK_WIDTH / 2 + 4);
      g.fillStyle = (Math.floor(i / 2) % 2 === 0) ? '#d33a2c' : '#f2ede2';
      g.beginPath(); g.arc(cx, cy, 7, 0, Math.PI * 2); g.fill();
    }

    // Start/finish line: checkers across the road at sample 0.
    const s0 = samples[0];
    const nx = -Math.sin(s0.angle), ny = Math.cos(s0.angle);
    const cell = 12;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < TRACK_WIDTH / cell; col++) {
        const px = s0.x + nx * (-TRACK_WIDTH / 2 + col * cell) - Math.cos(s0.angle) * (row - 0.5) * cell * 2;
        const py = s0.y + ny * (-TRACK_WIDTH / 2 + col * cell) - Math.sin(s0.angle) * (row - 0.5) * cell * 2;
        g.fillStyle = (row + col) % 2 === 0 ? '#f5f2e8' : '#151515';
        g.save();
        g.translate(px, py); g.rotate(s0.angle);
        g.fillRect(-cell, -cell / 2, cell * 2, cell);
        g.restore();
      }
    }
    return groundCanvas;
  }

  // Stroke the centreline path shifted sideways by `lateral` world units:
  // how the edge lines and any offset marking are drawn.
  function strokeOffsetPath(g, lateral, width, style) {
    const g2 = g;
    g2.strokeStyle = style;
    g2.lineWidth = width;
    g2.lineJoin = 'round';
    g2.lineCap = 'round';
    g2.beginPath();
    for (let i = 0; i <= COUNT; i++) {
      const s = samples[i % COUNT];
      const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
      const x = s.x + nx * lateral, y = s.y + ny * lateral;
      if (i === 0) g2.moveTo(x, y); else g2.lineTo(x, y);
    }
    g2.closePath();
    g2.stroke();
  }

  function strokePath(g, offset, width, style) {
    g.strokeStyle = style;
    g.lineWidth = width;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(samples[0].x, samples[0].y);
    for (let i = 1; i < COUNT; i++) g.lineTo(samples[i].x, samples[i].y);
    g.closePath();
    g.stroke();
  }

  function drawGround(ctx, camX, camY, viewW, viewH) {
    if (!groundCanvas) buildGround();
    ctx.drawImage(groundCanvas, bounds.minX, bounds.minY);
  }

  return {
    samples, length, COUNT, TRACK_WIDTH, RUNOFF, CHECKPOINTS, bounds,
    nearestIndex, lateralOffset, sampleAt, pointAt, curvatureAhead,
    drawGround, buildGround,
  };
})();
