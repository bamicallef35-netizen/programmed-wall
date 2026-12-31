// Tests of this code's own properties, under node --test. They make no
// claim about Gramazio Kohler's walls, their robot or their code.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  prng, noiseField, bitmapField, footprint, polygonArea, overlapArea, clipPolygon,
  defaultParams, coursePitch, dimensions, build, checkSupport, sequence, measures,
  toJSON, toKRL, validateSequence, SCHEMA, hashState,
} from "../docs/wall.js";
import { wallSheet, layout, wrap } from "../docs/sheet.js";

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const FIELDS = {
  "all +1": { field: () => 1, offsetField: () => 1 },
  "all -1": { field: () => -1, offsetField: () => -1 },
  checker: { field: (x, z) => ((Math.floor(x / 250) + Math.floor(z / 75)) % 2 ? 1 : -1), offsetField: (x) => (Math.floor(x / 250) % 2 ? 1 : -1) },
  "alternate courses": { field: (x, z) => (Math.floor(z / 75) % 2 ? 1 : -1), offsetField: (x, z) => (Math.floor(z / 75) % 2 ? -1 : 1) },
};

// ----------------------------------------------------------- geometry
test("prng is deterministic, in [0, 1), and seeds differ", () => {
  const a = prng(7), b = prng(7), c = prng(8);
  const xs = Array.from({ length: 1000 }, () => a());
  assert.deepEqual(xs, Array.from({ length: 1000 }, () => b()));
  assert.ok(xs.every((v) => v >= 0 && v < 1));
  assert.notDeepEqual(xs.slice(0, 10), Array.from({ length: 10 }, () => c()));
  assert.ok(new Set(xs).size > 990);
});

test("noise is deterministic, bounded and smooth; a bitmap returns its cells and falls through", () => {
  const f = noiseField(3), g = noiseField(3), h = noiseField(4);
  let maxStep = 0;
  for (let i = 0; i < 2000; i++) {
    const x = i * 1.7, z = (i * 0.3) % 900;
    const v = f(x, z);
    assert.equal(v, g(x, z));
    assert.ok(v >= -1 && v <= 1);
    maxStep = Math.max(maxStep, Math.abs(f(x + 1, z) - v));
  }
  assert.ok(maxStep < 0.05, `noise jumps ${maxStep} per mm`);
  assert.notEqual(f(100, 100), h(100, 100));
  const cells = new Float32Array(4 * 2).fill(NaN); cells[0] = 0.5; cells[7] = -1;
  const b = bitmapField(cells, 4, 2, 400, 200, () => 0.25);
  assert.equal(b(10, 10), 0.5); assert.equal(b(390, 190), -1); assert.equal(b(150, 10), 0.25);
  assert.equal(b(-50, -50), 0.5, "outside clamps to the edge cell");
});

test("footprint area and overlap of convex rectangles are exact", () => {
  const a = footprint(0, 0, 215, 102.5, 0);
  assert.ok(Math.abs(polygonArea(a) - 215 * 102.5) < 1e-9);
  assert.ok(Math.abs(overlapArea(a, a) - 215 * 102.5) < 1e-9, "a polygon overlaps itself fully");
  assert.equal(overlapArea(a, footprint(225, 0, 215, 102.5, 0)), 0, "disjoint neighbours");
  assert.ok(Math.abs(overlapArea(a, footprint(107.5, 0, 215, 102.5, 0)) - 107.5 * 102.5) < 1e-9, "half shifted");
  assert.ok(Math.abs(overlapArea(a, footprint(0, 0, 215, 102.5, 90)) - 102.5 * 102.5) < 1e-9, "a square where a brick crosses itself turned 90 degrees");
  const r = footprint(0, 0, 215, 102.5, 37);
  assert.ok(Math.abs(polygonArea(r) - 215 * 102.5) < 1e-9, "rotation keeps the area");
  assert.ok(Math.abs(overlapArea(a, r) - overlapArea(r, a)) < 1e-6, "overlap is symmetric");
  assert.equal(clipPolygon(a, footprint(1000, 1000, 10, 10, 0)).length, 0);
});

test("the course pitch is the longest plan extent of a turned brick plus the joint and gap", () => {
  const p = defaultParams();
  const pitch = coursePitch(p);
  let longest = 0;
  for (let t = 0; t <= p.maxRotation; t += 0.01) {
    const r = (t * Math.PI) / 180;
    longest = Math.max(longest, p.brick.length * Math.cos(r) + p.brick.width * Math.sin(r));
  }
  assert.ok(Math.abs(pitch - (longest + p.joint + p.minGap)) < 0.01);
  assert.ok(Math.abs(coursePitch({ ...p, maxRotation: 0 }) - (215 + 10 + 2)) < 1e-9, "a straight wall keeps the 225 mm coordinating pitch plus the gap");
  const d = dimensions({});
  assert.equal(d.length, 9 * pitch + 215); assert.equal(d.height, 12 * 75 - 10);
});

// ----------------------------------------------------------- the support rule
test("every brick in every seed bears at least minBearing of its footprint on the course below, or on the ground; no course overlaps itself; nothing is omitted", () => {
  for (const seed of SEEDS) {
    const s = build({ seed });
    assert.deepEqual(checkSupport(s), [], `seed ${seed}`);
    assert.equal(s.omitted.length, 0, `seed ${seed} omitted`);
    assert.equal(s.bricks.length, 10 * 6 + 11 * 6);
    for (const b of s.bricks) {
      if (b.onGround) { assert.equal(b.course, 0); continue; }
      assert.ok(b.bearingFraction + 1e-9 >= s.p.minBearing, `seed ${seed} brick ${b.id} bears ${b.bearingFraction}`);
      assert.ok(b.restsOn.length >= 1 && b.restsOn.every((id) => s.bricks[id].course === b.course - 1));
      assert.ok(Math.abs(b.rotation) <= s.p.maxRotation + 1e-9 && Math.abs(b.y) <= s.p.maxOffset + 1e-9);
    }
  }
});

test("the rule holds, and nothing is omitted, under fields that ask every brick for the full rotation", () => {
  for (const [name, fields] of Object.entries(FIELDS)) {
    const s = build({ seed: 2, ...fields });
    assert.deepEqual(checkSupport(s), [], name);
    assert.equal(s.omitted.length, 0, `${name} omitted`);
    assert.ok(s.measures.clamped > 0, `${name}: the clamp bit`);
    assert.ok(s.measures.maxRotation > 0, `${name}: some brick still turned`);
  }
  const straight = build({ seed: 2, field: () => 0, offsetField: () => 0 });
  assert.equal(straight.measures.maxRotation, 0); assert.equal(straight.measures.clamped, 0);
  assert.ok(straight.measures.minBearingFraction > 0.8, "a straight stretcher-bond wall bears most of each brick");
});

test("the clamp only ever walks toward straight, and half bats are laid straight and centred", () => {
  for (const seed of SEEDS.slice(0, 10)) {
    const s = build({ seed });
    for (const b of s.bricks) {
      if (b.half) { assert.equal(b.rotation, 0); assert.equal(b.y, 0); continue; }
      assert.ok(Math.abs(b.rotation) <= Math.abs(b.requestedRotation) + 1e-9);
      assert.ok(Math.sign(b.rotation) === Math.sign(b.requestedRotation) || b.rotation === 0);
      assert.ok(Math.abs(b.y) <= Math.abs(b.requestedOffset) + 1e-9);
      if (!b.clamped) { assert.equal(b.rotation, b.requestedRotation); assert.equal(b.y, b.requestedOffset); }
    }
  }
});

test("a stricter bearing clamps more and a looser one less", () => {
  const strict = build({ seed: 1, minBearing: 0.7 }), loose = build({ seed: 1, minBearing: 0.3 }), base = build({ seed: 1 });
  assert.ok(strict.measures.clamped > base.measures.clamped);
  assert.ok(loose.measures.clamped <= base.measures.clamped);
  assert.ok(strict.measures.meanRotation < loose.measures.meanRotation);
  assert.deepEqual(checkSupport(strict), []); assert.deepEqual(checkSupport(loose), []);
});

// ----------------------------------------------------------- the robot sequence
test("the sequence places every brick exactly once, never before the bricks it rests on, course by course in the stated sweep", () => {
  for (const seed of SEEDS.slice(0, 12)) {
    const s = build({ seed }), seq = s.sequence;
    const places = seq.waypoints.filter((w) => w.kind === "place");
    assert.equal(places.length, s.bricks.length);
    assert.deepEqual([...new Set(places.map((w) => w.brick))].sort((a, b) => a - b), s.bricks.map((b) => b.id));
    assert.deepEqual(places.map((w) => w.brick), seq.order);
    const pos = new Map(seq.order.map((id, i) => [id, i]));
    for (const b of s.bricks) for (const u of b.restsOn) assert.ok(pos.get(u) < pos.get(b.id), `brick ${b.id} before its support ${u}`);
    let lastCourse = -1;
    for (const id of seq.order) { const c = s.bricks[id].course; assert.ok(c >= lastCourse); lastCourse = c; }
    for (const course of s.courses) {
      const xs = course.map((b) => b.x), order = course.map((b) => pos.get(b.id));
      const sorted = [...order].sort((a, b) => a - b);
      const byPos = sorted.map((p) => xs[order.indexOf(p)]);
      const asc = byPos.every((x, i) => i === 0 || x > byPos[i - 1]), desc = byPos.every((x, i) => i === 0 || x < byPos[i - 1]);
      assert.ok(course[0].course % 2 === 0 ? asc : desc, `course ${course[0].course} sweep`);
    }
    for (const w of seq.waypoints) {
      if (w.kind === "place") { const b = s.bricks[w.brick]; assert.equal(w.x, b.x); assert.equal(w.y, b.y); assert.equal(w.z, b.z + b.height); assert.equal(w.a, b.rotation); }
      if (w.kind === "pick") { assert.equal(w.x, s.p.robot.pick.x); assert.equal(w.z, s.p.brick.height); assert.equal(w.a, 0); }
    }
    assert.equal(seq.waypoints[0].kind, "home"); assert.equal(seq.waypoints.at(-1).kind, "home");
    assert.equal(seq.waypoints.length, 2 + 6 * s.bricks.length);
  }
});

test("the travel height clears every brick laid at the moment of each move, and rises with the wall rather than being assumed", () => {
  for (const seed of SEEDS.slice(0, 12)) {
    const s = build({ seed }), { waypoints } = s.sequence, Hb = s.p.brick.height, clr = s.p.robot.clearance;
    const laidTop = []; // tops of bricks laid so far, in order
    let maxTop = 0, firstZ = null, lastZ = null;
    for (const w of waypoints) {
      if (w.kind === "place") { const b = s.bricks[w.brick]; laidTop.push(b.z + b.height); maxTop = Math.max(maxTop, b.z + b.height); continue; }
      if (w.kind === "pick" || w.kind === "home") continue;
      // a transit waypoint: the carried brick's underside (z - Hb) must clear
      // every brick laid so far, including the one just placed
      const need = maxTop + clr;
      assert.ok(w.z - Hb + 1e-9 >= need, `seed ${seed} waypoint ${w.i} ${w.kind} at z ${w.z} over tops to ${maxTop}`);
      // and the retreat after a place must clear that brick too
      if (w.kind === "place-retreat") assert.ok(w.z - Hb + 1e-9 >= s.bricks[w.brick].z + Hb + clr);
      assert.equal(w.z, w.travelZ);
      if (firstZ === null) firstZ = w.z; lastZ = w.z;
    }
    assert.ok(lastZ > firstZ, "travel height rose");
    assert.equal(lastZ, s.height + Hb + clr);
    assert.equal(firstZ, Hb + Hb + clr);
    assert.ok(s.sequence.travel > 0 && Math.abs(s.measures.travel - s.sequence.travel) < 1e-9);
  }
});

test("travel distance is the sum of the segments between consecutive waypoints", () => {
  const s = build({ seed: 5 }), w = s.sequence.waypoints;
  let d = 0;
  for (let i = 1; i < w.length; i++) d += Math.hypot(w[i].x - w[i - 1].x, w[i].y - w[i - 1].y, w[i].z - w[i - 1].z);
  assert.ok(Math.abs(d - s.sequence.travel) < 1e-6);
});

// ----------------------------------------------------------- determinism and measures
test("determinism: the same seed gives the same wall, exports and hash; another seed does not", () => {
  const a = build({ seed: 11 }), b = build({ seed: 11 }), c = build({ seed: 12 });
  assert.equal(a.hash, b.hash); assert.equal(toJSON(a), toJSON(b)); assert.equal(toKRL(a), toKRL(b));
  assert.equal(wallSheet(a), wallSheet(b));
  assert.notEqual(a.hash, c.hash);
  assert.equal(hashState(a), a.hash);
  assert.deepEqual(sequence(a).order, a.sequence.order);
  assert.deepEqual(measures(a), a.measures);
});

test("measures: counts, maximum rotation within the limit, histogram sums to the bricks above ground", () => {
  for (const seed of SEEDS.slice(0, 10)) {
    const s = build({ seed }), m = s.measures;
    assert.equal(m.bricks, s.bricks.length); assert.equal(m.halfBats, 12); assert.equal(m.onGround, 10); assert.equal(m.omitted, 0);
    assert.ok(m.maxRotation <= s.p.maxRotation && m.maxRotation === Math.max(...s.bricks.map((b) => Math.abs(b.rotation))));
    assert.equal(m.bearingHistogram.length, 10);
    assert.equal(m.bearingHistogram.reduce((x, y) => x + y, 0), m.bricks - m.onGround);
    for (let i = 0; i < Math.floor(s.p.minBearing * 10); i++) assert.equal(m.bearingHistogram[i], 0, "no bin below the minimum is occupied");
    assert.ok(m.minBearingFraction + 1e-9 >= s.p.minBearing && m.meanBearingFraction >= m.minBearingFraction);
    assert.equal(m.waypoints, s.sequence.waypoints.length);
  }
});

// ----------------------------------------------------------- exports
test("the JSON export parses, conforms to the schema, and carries every brick and waypoint", () => {
  const s = build({ seed: 3 });
  const doc = JSON.parse(toJSON(s));
  assert.equal(doc.schema, SCHEMA);
  assert.deepEqual(validateSequence(doc), []);
  assert.equal(doc.bricks.length, s.bricks.length); assert.equal(doc.waypoints.length, s.sequence.waypoints.length);
  assert.equal(doc.wall.hash, s.hash); assert.equal(doc.wall.brick.length, 215);
  assert.deepEqual(doc.measures.bearingHistogram, s.measures.bearingHistogram);
  // the validator catches a broken document
  const broken = JSON.parse(toJSON(s)); broken.waypoints[3].motion = "SPL"; delete broken.bricks[0].rotation;
  assert.ok(validateSequence(broken).length >= 2);
  assert.ok(validateSequence({}).length > 0);
  // null is not an object here: a document with "measures": null is reported, not passed
  const nulled = JSON.parse(toJSON(s)); nulled.measures = null;
  assert.ok(validateSequence(nulled).some((e) => e.includes("measures")));
});

test("the KRL sketch has one PTP or LIN line per waypoint, in order, and is marked untested in its header", () => {
  const s = build({ seed: 3 }), krl = toKRL(s), lines = krl.split("\n");
  const motion = lines.filter((l) => /^(PTP|LIN) \{/.test(l));
  assert.equal(motion.length, s.sequence.waypoints.length);
  motion.forEach((l, i) => assert.ok(l.startsWith(s.sequence.waypoints[i].motion), `line ${i}`));
  assert.ok(lines.slice(0, 8).some((l) => /UNTESTED SKETCH/.test(l)));
  assert.ok(lines[0].startsWith("&ACCESS") && lines.includes("DEF programmed_wall ( )") && lines.includes("END"));
  const place = s.sequence.waypoints.find((w) => w.kind === "place"), b = s.bricks[place.brick];
  assert.ok(krl.includes(`LIN {X ${b.x.toFixed(2)}, Y ${b.y.toFixed(2)}, Z ${(b.z + b.height).toFixed(2)}, A ${b.rotation.toFixed(2)}, B 0.00, C 180.00} ; place`));
});

test("the sheet is an SVG with the elevation, the plan, the path, a metre scale bar and the title block; the live mode and layout work", () => {
  const s = build({ seed: 1 }), svg = wallSheet(s);
  assert.ok(svg.startsWith("<svg") && svg.trimEnd().endsWith("</svg>"));
  assert.ok(svg.includes("1000 mm") && svg.includes("elevation") && svg.includes("plan / top course"));
  for (const k of ["project", "programme", "area", "procedure", "record"]) assert.ok(svg.includes(`>${k}<`), k);
  assert.ok(svg.includes("<polyline"), "the robot path");
  assert.equal((svg.match(/<polygon /g) || []).length, s.courses.at(-1).length, "one plan polygon per top-course brick");
  assert.equal((svg.match(/<rect /g) || []).length >= s.bricks.length, true);
  assert.ok(svg.includes(s.hash));
  const live = wallSheet(s, { block: false, laid: 20, robot: { x: 0, y: 0, z: 500 }, robotIndex: 100 });
  assert.ok(!live.includes("1000 mm") && live.length < svg.length);
  const lay = layout(s);
  assert.ok(Math.abs((lay.X(1000) - lay.X(0)) - 1000 * lay.scale) < 1e-9 && lay.Z(0) > lay.Z(100));
  assert.deepEqual(wrap("a b c d", 3), ["a b", "c d"]);
});
