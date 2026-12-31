// wall.js — a brick wall as a procedure a robot can execute.
//
// An original homage to Gramazio Kohler's Programmed Wall (ETH Zurich,
// 2006), a wall of bricks laid by an industrial robot in which each brick's
// rotation followed a rule, and to the practice's later robotic brickwork
// (the Gantenbein winery façade with Bearth & Deplazes, Fläsch, 2006).
// None of their geometry, rules or code is reproduced. What is carried is
// the idea: the wall is not drawn, it is a procedure, and the drawing is a
// record of what the procedure did.
//
// The model is DOM-free. Coordinates are millimetres: x along the wall,
// y across it (the wall's centreline is y = 0), z up. Rotations are degrees
// about the vertical axis. Nothing here is random except through the seed.

// ---------------------------------------------------------------- PRNG
// A 32-bit xorshift generator, seeded through a hash so that near seeds
// give unrelated streams. Returns a function giving floats in [0, 1).
export function prng(seed) {
  let s = seed >>> 0;
  s ^= s >>> 16; s = Math.imul(s, 0x45d9f3b) >>> 0;
  s ^= s >>> 16; s = Math.imul(s, 0x45d9f3b) >>> 0;
  s ^= s >>> 16;
  if (s === 0) s = 0x9e3779b9;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------- fields
// A field is a function (x, z) -> value in [-1, 1] over the elevation of the
// wall. The generator reads one for rotation and one for the offset.

// Value noise: a lattice of seeded values, smoothstep-interpolated, summed
// over `octaves` with halving amplitude. `cell` is the lattice spacing in mm.
export function noiseField(seed, { cell = 400, octaves = 3 } = {}) {
  const rng = prng(seed);
  const table = new Float64Array(256);
  for (let i = 0; i < 256; i++) table[i] = rng() * 2 - 1;
  const perm = new Uint8Array(256);
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  const lattice = (ix, iy) => table[(perm[ix & 255] + iy) & 255];
  const smooth = (t) => t * t * (3 - 2 * t);
  function sample(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = smooth(x - ix), fy = smooth(y - iy);
    const a = lattice(ix, iy), b = lattice(ix + 1, iy), c = lattice(ix, iy + 1), d = lattice(ix + 1, iy + 1);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  }
  return function (x, z) {
    let v = 0, amp = 1, f = 1 / cell, norm = 0;
    for (let o = 0; o < octaves; o++) { v += amp * sample(x * f, z * f); norm += amp; amp *= 0.5; f *= 2; }
    return v / norm;
  };
}

// A coarse painted bitmap over the elevation: `cells` is a Float32Array of
// cols * rows values in [-1, 1], NaN where nothing was painted. Unpainted
// cells fall through to `fallback`. Nearest cell, no interpolation: the
// bitmap is coarse on purpose and the wall shows its cells.
export function bitmapField(cells, cols, rows, length, height, fallback = () => 0) {
  return function (x, z) {
    const i = Math.min(cols - 1, Math.max(0, Math.floor((x / length) * cols)));
    const j = Math.min(rows - 1, Math.max(0, Math.floor((z / height) * rows)));
    const v = cells[j * cols + i];
    return Number.isNaN(v) ? fallback(x, z) : v;
  };
}

// ---------------------------------------------------------------- geometry
// Convex polygons in plan as arrays of [x, y]. Bricks are rectangles rotated
// about their centre, so every footprint is convex and the clipping below is
// exact.
export function footprint(cx, cy, length, width, rotationDeg) {
  const r = (rotationDeg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), hl = length / 2, hw = width / 2;
  return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}

export function polygonArea(poly) {
  let a = 0;
  for (let i = 0, n = poly.length; i < n; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % n]; a += x1 * y2 - x2 * y1; }
  return Math.abs(a) / 2;
}

// Sutherland–Hodgman: clip a convex `subject` by a convex `clip` (both
// given counter-clockwise or both clockwise; footprint() gives the same
// winding for every brick, which is what matters).
export function clipPolygon(subject, clip) {
  let output = subject;
  const n = clip.length;
  const orient = polygonSigned(clip) >= 0 ? 1 : -1;
  for (let i = 0; i < n && output.length; i++) {
    const [ax, ay] = clip[i], [bx, by] = clip[(i + 1) % n];
    const input = output; output = [];
    const inside = ([px, py]) => orient * ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) >= 0;
    for (let j = 0; j < input.length; j++) {
      const cur = input[j], prev = input[(j + input.length - 1) % input.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci) { if (!pi) output.push(intersect(prev, cur, [ax, ay], [bx, by])); output.push(cur); }
      else if (pi) output.push(intersect(prev, cur, [ax, ay], [bx, by]));
    }
  }
  return output;
}
function polygonSigned(poly) {
  let a = 0;
  for (let i = 0, n = poly.length; i < n; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % n]; a += x1 * y2 - x2 * y1; }
  return a;
}
function intersect([x1, y1], [x2, y2], [x3, y3], [x4, y4]) {
  const d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(d) < 1e-12) return [x2, y2];
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / d;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}

export function overlapArea(a, b) {
  const c = clipPolygon(a, b);
  return c.length < 3 ? 0 : polygonArea(c);
}

// ---------------------------------------------------------------- parameters
export function defaultParams() {
  return {
    seed: 1,
    // UK standard brick, work size 215 x 102.5 x 65 mm (BS EN 771-1 /
    // PD 6697); with a 10 mm joint the coordinating size is 225 x 112.5 x 75.
    brick: { length: 215, width: 102.5, height: 65 },
    joint: 10,
    bricksPerCourse: 10,
    courses: 12,
    maxRotation: 45,   // degrees, either way, about the vertical axis
    maxOffset: 25,     // mm, either way, across the wall
    minBearing: 0.5,   // fraction of a brick's footprint that must rest on the course below
    minGap: 2,         // mm, the least distance kept between neighbours in a course, in plan
    field: null,       // (x, z) -> [-1, 1] for rotation; null: seeded value noise
    offsetField: null, // (x, z) -> [-1, 1] for the offset; null: a second seeded noise
    fieldCell: 400,    // mm, lattice spacing of the default noise
    clampSteps: 24,    // how finely the clamp searches between the requested pose and the straight one
    robot: {
      home: { x: -700, y: 600, z: 800 },  // TCP at rest, mm
      pick: { x: -600, y: 420 },          // the feed station: a brick waits here, on the ground, unrotated
      clearance: 50,                      // mm between the carried brick's underside and the highest laid brick
      approach: 120,                      // mm above the pick and place poses for the vertical LIN moves
    },
  };
}

function merge(base, over) {
  const out = { ...base };
  for (const k of Object.keys(over || {})) {
    const v = over[k];
    out[k] = v && typeof v === "object" && !Array.isArray(v) && typeof v !== "function" && base[k] && typeof base[k] === "object" ? merge(base[k], v) : v;
  }
  return out;
}

// ---------------------------------------------------------------- the wall
// The course pitch. A brick rotated about its centre is longer in plan
// along the wall than it is straight: its extent is L cos t + W sin t, which
// peaks at t = atan(W / L). So that neighbours never touch at any permitted
// rotation, the pitch is that longest extent plus the joint and the minimum
// gap; a wall whose bricks may turn is a perforated wall, with daylight
// between them, which is what the precedent's walls show.
export function coursePitch(p) {
  const { length: L, width: W } = p.brick, tmax = (p.maxRotation * Math.PI) / 180;
  const tpeak = Math.min(tmax, Math.atan2(W, L));
  const extent = Math.max(L, L * Math.cos(tpeak) + W * Math.sin(tpeak), L * Math.cos(tmax) + W * Math.sin(tmax));
  return extent + p.joint + p.minGap;
}

// The wall's dimensions for a set of parameters, without building it (the
// page sizes its painted bitmap from these).
export function dimensions(params) {
  const p = merge(defaultParams(), params);
  const pitch = coursePitch(p), courseHeight = p.brick.height + p.joint;
  return { pitch, courseHeight, length: (p.bricksPerCourse - 1) * pitch + p.brick.length, height: p.courses * courseHeight - p.joint };
}

// Stretcher (running) bond on that pitch: even courses are full bricks; odd
// courses are shifted by half a pitch and start and end with a half bat so
// the bond is kept and the ends are flush.
function courseLayout(c, p, pitch) {
  const { length: L } = p.brick, J = p.joint, n = p.bricksPerCourse;
  const half = (L - J) / 2, wall = (n - 1) * pitch + L;
  const out = [];
  if (c % 2 === 0) {
    for (let i = 0; i < n; i++) out.push({ x: i * pitch + L / 2, length: L, half: false });
  } else {
    out.push({ x: half / 2, length: half, half: true });
    for (let i = 0; i < n - 1; i++) out.push({ x: L / 2 + pitch / 2 + i * pitch, length: L, half: false });
    out.push({ x: wall - half / 2, length: half, half: true });
  }
  return out;
}

// The bearing of a candidate footprint on the course below: the area of its
// plan overlap with every brick of that course, which is exact because the
// bricks of one course never overlap each other (the gap rule).
function bearingOn(poly, below) {
  let area = 0; const on = [];
  for (const b of below) {
    const a = overlapArea(poly, b.poly);
    if (a > 1e-9) { area += a; if (b.id !== undefined) on.push(b.id); }
  }
  return { area, on };
}

// Build the wall. Returns a state with the bricks laid, the omissions, the
// robot sequence, the measures and a hash. Every brick is a function of the
// seed and the fields.
//
// The support rule has two parts, both enforced at placement:
//  1. bearing: a brick above the ground course must overlap the bricks of
//     the course below, in plan, by at least minBearing of its footprint;
//  2. lookahead: a brick may not turn or shift so far that a straight,
//     centred brick at either slot above it would fall below minBearing
//     (the slots to its right in its own course assumed straight for the
//     check, and checked again with their real poses as they are laid).
// The second part is what makes the first always satisfiable: the straight
// pose at the end of the clamp is then guaranteed to bear, so no brick is
// omitted, whatever the field asks. The top course has nothing above it and
// is clamped by its bearing and the gap alone.
export function build(params) {
  const p = merge(defaultParams(), params);
  const { length: L, width: W, height: Hb } = p.brick, J = p.joint;
  const pitch = coursePitch(p), courseHeight = Hb + J;
  const length = (p.bricksPerCourse - 1) * pitch + L, height = p.courses * courseHeight - J;
  const field = p.field || noiseField(p.seed, { cell: p.fieldCell });
  const offsetField = p.offsetField || noiseField(p.seed + 1000003, { cell: p.fieldCell });
  const bricks = [], omitted = [], courses = [];
  let id = 0;
  for (let c = 0; c < p.courses; c++) {
    const z = c * courseHeight, zc = z + Hb / 2;
    const below = c > 0 ? courses[c - 1] : [];
    const slots = courseLayout(c, p, pitch);
    const above = c < p.courses - 1 ? courseLayout(c + 1, p, pitch) : [];
    const course = [];
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      // Half bats, at the ends of odd courses, are laid straight and centred:
      // they keep the ends flush, and a half bat is square in plan, so turned
      // it would reach into the next slot.
      const requestedRotation = slot.half ? 0 : field(slot.x, zc) * p.maxRotation;
      const requestedOffset = slot.half ? 0 : offsetField(slot.x, zc) * p.maxOffset;
      const left = course[course.length - 1] || null;
      const leftGrown = left ? footprint(left.x, left.y, left.length + p.minGap, W + p.minGap, left.rotation) : null;
      const minArea = p.minBearing * slot.length * W;
      // the slots above that could rest on this one, and the rest of this
      // course assumed straight, for the lookahead
      const watch = above.filter((a) => Math.abs(a.x - slot.x) < pitch).map((a) => ({ poly: footprint(a.x, 0, a.length, W, 0), minArea: p.minBearing * a.length * W }));
      const assumed = slots.slice(i + 1).filter((a) => Math.abs(a.x - slot.x) < 2 * pitch).map((a) => ({ poly: footprint(a.x, 0, a.length, W, 0) }));
      let placed = null;
      // The clamp: walk from the requested pose toward the straight, centred
      // one and take the first pose that keeps the gap, the bearing and the
      // lookahead.
      for (let k = p.clampSteps; k >= 0; k--) {
        const t = k / p.clampSteps;
        const rotation = requestedRotation * t, y = requestedOffset * t;
        const poly = footprint(slot.x, y, slot.length, W, rotation);
        if (leftGrown && overlapArea(poly, leftGrown) > 1e-9) continue;
        const bearing = c === 0 ? { area: slot.length * W, on: [] } : bearingOn(poly, below);
        if (c > 0 && bearing.area + 1e-9 < minArea) continue;
        let ok = true;
        for (const w of watch) {
          const area = bearingOn(w.poly, [...course.filter((b) => Math.abs(b.x - w.poly[0][0]) < 2 * pitch), { poly }, ...assumed]).area;
          if (area + 1e-9 < w.minArea) { ok = false; break; }
        }
        if (!ok) continue;
        placed = {
          id, course: c, index: course.length, x: slot.x, y, z, length: slot.length, width: W, height: Hb, half: slot.half,
          rotation, requestedRotation, requestedOffset, clamped: k < p.clampSteps,
          bearing: bearing.area, bearingFraction: bearing.area / (slot.length * W), restsOn: bearing.on, onGround: c === 0, poly,
        };
        break;
      }
      if (placed) { course.push(placed); bricks.push(placed); id++; }
      else omitted.push({ course: c, index: course.length, x: slot.x, z, length: slot.length, half: slot.half, requestedRotation, requestedOffset });
    }
    courses.push(course);
  }
  const state = { p, pitch, courseHeight, length, height, bricks, omitted, courses };
  state.sequence = sequence(state);
  state.measures = measures(state);
  state.hash = hashState(state);
  return state;
}

// A short hash of the laid bricks, for determinism checks and the record.
export function hashState(state) {
  let h = 0x811c9dc5;
  const mix = (v) => { const s = v.toFixed(3); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } };
  for (const b of state.bricks) { mix(b.x); mix(b.y); mix(b.z); mix(b.rotation); mix(b.length); }
  mix(state.omitted.length);
  return (h >>> 0).toString(16).padStart(8, "0");
}

// ---------------------------------------------------------------- the robot
// Pick-and-place order: course by course from the ground, and within a
// course a sweep that alternates direction (even courses left to right, odd
// courses right to left) so that the first brick of a course is next to the
// last of the one below. For each brick the TCP (holding the brick by its
// top face) goes: pick approach (PTP, at travel height) -> pick (LIN, down)
// -> pick retreat (LIN, up to travel height) -> place approach (PTP, over
// the place pose at travel height) -> place (LIN, down) -> place retreat
// (LIN, up). The travel height is computed at each placement from the
// bricks actually laid at that moment, including the one being laid: the
// carried brick's underside must clear the highest laid top by `clearance`.
export function sequence(state) {
  const { p, bricks } = state, r = p.robot, Hb = p.brick.height;
  const order = [];
  for (const course of state.courses) {
    const c = course[0] ? course[0].course : 0;
    order.push(...(c % 2 === 0 ? course : [...course].reverse()));
  }
  const wps = [];
  const push = (wp) => { wp.i = wps.length; wps.push(wp); return wp; };
  push({ brick: null, kind: "home", motion: "PTP", x: r.home.x, y: r.home.y, z: r.home.z, a: 0, gripper: "open", travelZ: null });
  let maxTop = 0;
  const laid = [];
  for (const b of order) {
    const top = b.z + b.height;
    maxTop = Math.max(maxTop, top);                 // includes this brick: its retreat must clear it too
    const travelZ = maxTop + Hb + r.clearance;      // TCP height: carried brick's underside is travelZ - Hb
    const pickZ = Hb;                               // the waiting brick sits on the ground, TCP at its top
    const placeZ = top;
    push({ brick: b.id, kind: "pick-approach", motion: "PTP", x: r.pick.x, y: r.pick.y, z: travelZ, a: 0, gripper: "open", travelZ });
    push({ brick: b.id, kind: "pick", motion: "LIN", x: r.pick.x, y: r.pick.y, z: pickZ, a: 0, gripper: "close", travelZ });
    push({ brick: b.id, kind: "pick-retreat", motion: "LIN", x: r.pick.x, y: r.pick.y, z: travelZ, a: 0, gripper: "closed", travelZ });
    push({ brick: b.id, kind: "place-approach", motion: "PTP", x: b.x, y: b.y, z: travelZ, a: b.rotation, gripper: "closed", travelZ });
    push({ brick: b.id, kind: "place", motion: "LIN", x: b.x, y: b.y, z: placeZ, a: b.rotation, gripper: "open", travelZ });
    push({ brick: b.id, kind: "place-retreat", motion: "LIN", x: b.x, y: b.y, z: travelZ, a: b.rotation, gripper: "open", travelZ });
    laid.push(b.id);
  }
  push({ brick: null, kind: "home", motion: "PTP", x: r.home.x, y: r.home.y, z: r.home.z, a: 0, gripper: "open", travelZ: null });
  let travel = 0;
  for (let i = 1; i < wps.length; i++) travel += Math.hypot(wps[i].x - wps[i - 1].x, wps[i].y - wps[i - 1].y, wps[i].z - wps[i - 1].z);
  return { order: order.map((b) => b.id), waypoints: wps, travel, rule: "course by course from the ground; even courses left to right, odd courses right to left" };
}

// ---------------------------------------------------------------- measures
export function measures(state) {
  const laid = state.bricks, above = laid.filter((b) => !b.onGround);
  const bins = 10, histogram = new Array(bins).fill(0);
  for (const b of above) histogram[Math.min(bins - 1, Math.floor(b.bearingFraction * bins))]++;
  let maxRotation = 0, sumRot = 0, clamped = 0;
  for (const b of laid) { maxRotation = Math.max(maxRotation, Math.abs(b.rotation)); sumRot += Math.abs(b.rotation); if (b.clamped) clamped++; }
  return {
    bricks: laid.length, halfBats: laid.filter((b) => b.half).length, omitted: state.omitted.length, courses: state.p.courses,
    onGround: laid.length - above.length, maxRotation, meanRotation: laid.length ? sumRot / laid.length : 0, clamped,
    minBearingFraction: above.length ? Math.min(...above.map((b) => b.bearingFraction)) : 1,
    meanBearingFraction: above.length ? above.reduce((s, b) => s + b.bearingFraction, 0) / above.length : 1,
    bearingHistogram: histogram, bearingBinWidth: 1 / bins,
    travel: state.sequence.travel, waypoints: state.sequence.waypoints.length,
    maxTravelZ: Math.max(...state.sequence.waypoints.map((w) => w.z)),
  };
}

// ---------------------------------------------------------------- checks
// The support rule, re-derived from the laid bricks rather than read back
// from the generator: each brick's plan polygon is rebuilt here from its
// pose (x, y, length, width, rotation), not taken from the polygon the
// generator stored, and every brick above the ground course must overlap the
// course below by at least minBearing of its footprint, with no two bricks
// of one course overlapping. Returns a list of violations (empty when it holds).
export function checkSupport(state) {
  const out = [], p = state.p;
  const poly = (b) => footprint(b.x, b.y, b.length, b.width, b.rotation);
  for (const b of state.bricks) {
    if (b.onGround) continue;
    const below = state.courses[b.course - 1], pb = poly(b);
    let area = 0;
    for (const u of below) area += overlapArea(pb, poly(u));
    if (area + 1e-6 < p.minBearing * b.length * b.width) out.push({ brick: b.id, bearing: area / (b.length * b.width) });
  }
  for (const course of state.courses) for (let i = 0; i < course.length; i++) for (let j = i + 1; j < course.length; j++) {
    if (overlapArea(poly(course[i]), poly(course[j])) > 1e-6) out.push({ brick: course[i].id, overlaps: course[j].id });
  }
  return out;
}

// ---------------------------------------------------------------- exports
// JSON. The schema, stated here and in the README:
//   schema            "programmed-wall/sequence/1"
//   units             { length: "mm", angle: "deg" }
//   wall              { seed, brick: {length, width, height}, joint, bricksPerCourse, courses, length, height, maxRotation, maxOffset, minBearing, minGap, hash }
//   bricks[]          { id, course, index, x, y, z, length, width, height, half, rotation, bearingFraction, restsOn[] }
//   omitted[]         { course, index, x, z, length }
//   robot             { home, pick, clearance, approach, rule }
//   waypoints[]       { i, brick (id or null), kind, motion ("PTP"|"LIN"), x, y, z, a, gripper, travelZ }
//   measures          as measures()
export const SCHEMA = "programmed-wall/sequence/1";

export function toJSON(state) {
  const { p } = state;
  return JSON.stringify({
    schema: SCHEMA, units: { length: "mm", angle: "deg" },
    wall: { seed: p.seed, brick: p.brick, joint: p.joint, bricksPerCourse: p.bricksPerCourse, courses: p.courses, length: state.length, height: state.height,
      maxRotation: p.maxRotation, maxOffset: p.maxOffset, minBearing: p.minBearing, minGap: p.minGap, hash: state.hash },
    bricks: state.bricks.map((b) => ({ id: b.id, course: b.course, index: b.index, x: round(b.x), y: round(b.y), z: round(b.z), length: b.length, width: b.width, height: b.height, half: b.half,
      rotation: round(b.rotation), bearingFraction: round(b.bearingFraction, 4), restsOn: b.restsOn })),
    omitted: state.omitted.map((o) => ({ course: o.course, index: o.index, x: round(o.x), z: round(o.z), length: o.length })),
    robot: { home: p.robot.home, pick: p.robot.pick, clearance: p.robot.clearance, approach: p.robot.approach, rule: state.sequence.rule },
    waypoints: state.sequence.waypoints.map((w) => ({ i: w.i, brick: w.brick, kind: w.kind, motion: w.motion, x: round(w.x), y: round(w.y), z: round(w.z), a: round(w.a), gripper: w.gripper, travelZ: w.travelZ === null ? null : round(w.travelZ) })),
    measures: state.measures,
  }, null, 1);
}
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

// Validate a parsed export against the schema above. Returns a list of
// problems; empty means it conforms.
export function validateSequence(doc) {
  const errs = [];
  const need = (obj, key, type, where) => {
    if (obj === null || typeof obj !== "object" || !(key in obj)) { errs.push(`${where}: missing ${key}`); return false; }
    const v = obj[key];
    const ok = type === "array" ? Array.isArray(v) : type === "number" ? typeof v === "number" && Number.isFinite(v) : type === "object" ? v !== null && typeof v === "object" : typeof v === type;
    if (!ok) errs.push(`${where}: ${key} is not ${type}`);
    return ok;
  };
  if (!doc || doc.schema !== SCHEMA) errs.push(`schema is not ${SCHEMA}`);
  need(doc, "units", "object", "doc"); need(doc, "wall", "object", "doc"); need(doc, "robot", "object", "doc"); need(doc, "measures", "object", "doc");
  if (need(doc, "bricks", "array", "doc")) doc.bricks.forEach((b, i) => {
    for (const k of ["id", "course", "index", "x", "y", "z", "length", "width", "height", "rotation", "bearingFraction"]) need(b, k, "number", `bricks[${i}]`);
    need(b, "half", "boolean", `bricks[${i}]`); need(b, "restsOn", "array", `bricks[${i}]`);
  });
  need(doc, "omitted", "array", "doc");
  if (need(doc, "waypoints", "array", "doc")) doc.waypoints.forEach((w, i) => {
    for (const k of ["i", "x", "y", "z", "a"]) need(w, k, "number", `waypoints[${i}]`);
    for (const k of ["kind", "motion", "gripper"]) need(w, k, "string", `waypoints[${i}]`);
    if (w.motion !== "PTP" && w.motion !== "LIN") errs.push(`waypoints[${i}]: motion ${w.motion}`);
    if (!(w.brick === null || typeof w.brick === "number")) errs.push(`waypoints[${i}]: brick`);
    if (!(w.travelZ === null || typeof w.travelZ === "number")) errs.push(`waypoints[${i}]: travelZ`);
  });
  return errs;
}

// A plain-text program in the style of a KUKA KRL sketch: one PTP or LIN
// line per waypoint, frames in mm and degrees. It is an untested sketch
// for illustration. It has not run on a robot, no robot or controller was
// involved in writing it, and $BASE, $TOOL, velocities, approximation,
// I/O and gripper timing are deliberately not set up.
export function toKRL(state) {
  const { p } = state, f = (v) => (Math.round(v * 100) / 100).toFixed(2);
  const frame = (w) => `{X ${f(w.x)}, Y ${f(w.y)}, Z ${f(w.z)}, A ${f(w.a)}, B 0.00, C 180.00}`;
  const lines = [
    "&ACCESS RVP", "&REL 1",
    "DEF programmed_wall ( )",
    "; programmed-wall — robotic brickwork sketch, written by docs/wall.js",
    "; UNTESTED SKETCH FOR ILLUSTRATION ONLY. This text has never run on a robot",
    "; or a controller and is not a program that did. $BASE, $TOOL, velocities,",
    "; approximation, I/O and gripper timing are not set up.",
    `; seed ${p.seed} / ${state.bricks.length} bricks in ${p.courses} courses / wall ${f(state.length)} x ${f(state.height)} mm / hash ${state.hash}`,
    `; brick ${p.brick.length} x ${p.brick.width} x ${p.brick.height} mm, joint ${p.joint} mm; frames X Y Z in mm, A B C in deg;`,
    "; A is the brick's rotation about the vertical axis, tool Z points down (B 0, C 180).",
    `; order: ${state.sequence.rule}; travel height computed per placement from the bricks laid.`,
    "",
  ];
  for (const w of state.sequence.waypoints) {
    const b = w.brick === null ? null : state.bricks[w.brick];
    if (w.kind === "pick-approach") lines.push(`; brick ${b.id} / course ${b.course} index ${b.index} / rotation ${f(b.rotation)} / bearing ${(b.bearingFraction * 100).toFixed(0)}% / travel Z ${f(w.travelZ)}`);
    lines.push(`${w.motion} ${frame(w)} ; ${w.kind}`);
    if (w.kind === "pick") lines.push("; gripper close");
    if (w.kind === "place") lines.push("; gripper open");
  }
  lines.push("", "END", "");
  return lines.join("\n");
}
