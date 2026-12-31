// sheet.js — the wall as an SVG drawing sheet: an elevation with every
// brick's rotation shown as a tilted tick, a plan of the top course, the
// robot's path as a faint polyline in both views, a scale bar in
// millimetres and a title block in the scenario format (project, programme,
// area, procedure, record). DOM-free: the live page, its "export sheet"
// button and the Node tool all draw through this one function.

const INK = "#111111", INK2 = "#6b6b6b", INK3 = "#a3a3a3", RULE = "#d4d4d4", PAPER = "#ffffff", PAPER2 = "#f4f4f4", ACCENT = "#0000ee";
const FONT = "IBM Plex Mono, ui-monospace, Menlo, monospace";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const text = (x, y, s, size = 11, fill = INK, anchor = "start") =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="${FONT}" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
const f1 = (v) => v.toFixed(1);

// Break a string into lines of at most `max` characters, on spaces.
export function wrap(s, max) {
  const lines = []; let cur = "";
  for (const w of String(s).split(" ")) {
    if (cur && (cur + " " + w).length > max) { lines.push(cur); cur = w; } else cur = cur ? cur + " " + w : w;
  }
  if (cur) lines.push(cur);
  return lines;
}

// The sheet's geometry, in SVG units, so that the page can map a pointer
// back to a point on the wall. `scale` is SVG units per millimetre.
export function layout(state, opts = {}) {
  const scale = opts.scale || 0.3, pad = 48, gap = 36;
  const r = state.p.robot, W = state.p.brick.width;
  const xmin = Math.min(0, r.home.x, r.pick.x) - 60, xmax = state.length + 60;
  const zmax = Math.max(state.height, r.home.z, state.measures.maxTravelZ) + 40;
  const ymin = -(W / 2 + state.p.maxOffset) - 60, ymax = Math.max(W / 2 + state.p.maxOffset, r.home.y, r.pick.y) + 60;
  const ew = (xmax - xmin) * scale, eh = zmax * scale, ph = (ymax - ymin) * scale;
  const ex = pad, ey = pad + 16, px = pad, py = ey + eh + gap;
  const X = (x) => ex + (x - xmin) * scale, Z = (z) => ey + eh - z * scale, Y = (y) => py + (ymax - y) * scale;
  return { scale, pad, xmin, xmax, zmax, ymin, ymax, ex, ey, ew, eh, px, py, ph, X, Z, Y, sheetW: ew + pad * 2 };
}

export function wallSheet(state, opts = {}) {
  const { p, bricks, omitted, courses, sequence: seq, measures: m } = state;
  const withBlock = opts.block !== false;
  const lay = layout(state, opts), { scale: s, pad, X, Z, Y, ex, ey, ew, eh, px, py, ph } = lay;
  const { length: L, width: W, height: Hb } = p.brick;
  const laidCount = opts.laid === undefined ? bricks.length : opts.laid;
  const seqPos = new Map(seq.order.map((id, i) => [id, i]));
  const isLaid = (b) => seqPos.get(b.id) < laidCount;
  // title block, sized first so the sheet height is known
  const maxChars = Math.floor((ew - 90 - 140) / 6);
  const rows = withBlock ? [
    ["project", "programmed-wall — a brick wall as a procedure a robot can execute"],
    ["programme", `${p.bricksPerCourse} bricks per course, ${p.courses} courses in stretcher bond, half bats at the ends laid straight; each brick turned about its vertical axis and shifted across the wall by a field; a robot lays them course by course`],
    ["area", `wall ${f1(state.length)} x ${f1(state.height)} x ${f1(W)} mm; brick ${L} x ${W} x ${Hb} mm (UK standard), joint ${p.joint} mm, pitch ${f1(state.pitch)} mm so that neighbours never touch at any permitted rotation`],
    ["procedure", `rotation up to ${p.maxRotation} deg and offset up to ${p.maxOffset} mm either way, clamped toward straight until the brick bears at least ${Math.round(p.minBearing * 100)}% of its footprint on the course below and leaves every slot above it buildable (${m.clamped} clamped); ${seq.rule}; pick at (${p.robot.pick.x}, ${p.robot.pick.y}); travel height per placement = highest laid top + brick height + ${p.robot.clearance} mm`],
    ["record", `seed ${p.seed} / ${m.bricks} bricks (${m.halfBats} half bats, ${m.omitted} omitted) / max rotation ${f1(m.maxRotation)} deg, mean ${f1(m.meanRotation)} / bearing min ${Math.round(m.minBearingFraction * 100)}%, mean ${Math.round(m.meanBearingFraction * 100)}% / ${m.waypoints} waypoints, travel ${(m.travel / 1000).toFixed(1)} m / wall ${state.hash}`],
  ].map(([k, v]) => [k, wrap(v, maxChars)]) : [];
  const textH = rows.reduce((h, [, lines]) => h + lines.length * 13 + 5, 0);
  const blockH = withBlock ? 40 + Math.max(textH, 90) : 0;
  const Wd = lay.sheetW, Hd = py + ph + (withBlock ? 30 : 0) + blockH + pad / 2;

  let body = "";
  body += text(ex, ey - 6, `elevation / seed ${p.seed} / ${laidCount} of ${bricks.length} bricks laid`, 10, INK2);
  body += text(ex + ew, ey - 6, "benmicallef / programmed-wall / drawn by the model", 10, INK2, "end");
  // the painted field, when the page passes it, as a faint tint on the elevation
  if (opts.paint) {
    const { cells, cols, rows: prow } = opts.paint, cw = (state.length / cols) * s, ch = (state.height / prow) * s;
    for (let j = 0; j < prow; j++) for (let i = 0; i < cols; i++) {
      const v = cells[j * cols + i]; if (Number.isNaN(v) || v === 0) continue;
      body += `<rect x="${f1(X(i * state.length / cols))}" y="${f1(Z((j + 1) * state.height / prow))}" width="${f1(cw)}" height="${f1(ch)}" fill="${v > 0 ? ACCENT : INK}" fill-opacity="${(Math.abs(v) * 0.14).toFixed(3)}"/>`;
    }
  }
  // ground line and the wall's nominal outline
  body += `<line x1="${f1(X(lay.xmin))}" y1="${f1(Z(0))}" x2="${f1(X(lay.xmax))}" y2="${f1(Z(0))}" stroke="${INK}" stroke-width="1"/>`;
  body += `<rect x="${f1(X(0))}" y="${f1(Z(state.height))}" width="${f1(state.length * s)}" height="${f1(state.height * s)}" fill="none" stroke="${RULE}" stroke-dasharray="2 3"/>`;
  // the robot's path in elevation (x, z), faint
  const upto = opts.robotIndex === undefined ? seq.waypoints.length : opts.robotIndex + 1;
  const pathE = seq.waypoints.slice(0, upto).map((w) => `${f1(X(w.x))},${f1(Z(w.z))}`).join(" ");
  if (pathE) body += `<polyline points="${pathE}" fill="none" stroke="${ACCENT}" stroke-opacity="0.22" stroke-width="0.6"/>`;
  // bricks in elevation: the projected length of a turned brick, and a tick
  // tilted by its rotation (vertical when straight)
  for (const b of bricks) {
    const r = (b.rotation * Math.PI) / 180, pl = b.length * Math.abs(Math.cos(r)) + b.width * Math.abs(Math.sin(r));
    const laid = isLaid(b), cx = X(b.x), cz = Z(b.z + b.height / 2), tl = b.height * 0.32 * s;
    body += `<rect x="${f1(X(b.x - pl / 2))}" y="${f1(Z(b.z + b.height))}" width="${f1(pl * s)}" height="${f1(b.height * s)}" fill="${laid ? PAPER2 : "none"}" stroke="${laid ? INK : RULE}" stroke-width="${laid ? 0.8 : 0.5}"/>`;
    if (laid) body += `<line x1="${f1(cx)}" y1="${f1(cz - tl)}" x2="${f1(cx)}" y2="${f1(cz + tl)}" stroke="${Math.abs(b.rotation) > 0.5 ? ACCENT : INK3}" stroke-width="1" transform="rotate(${f1(-b.rotation)} ${f1(cx)} ${f1(cz)})"/>`;
  }
  for (const o of omitted) {
    body += `<rect x="${f1(X(o.x - o.length / 2))}" y="${f1(Z(o.z + Hb))}" width="${f1(o.length * s)}" height="${f1(Hb * s)}" fill="none" stroke="${INK3}" stroke-dasharray="2 2"/>`;
  }
  // the feed station and home in elevation
  body += text(X(p.robot.pick.x), Z(0) + 11, "pick", 8, INK2, "middle");
  body += text(X(p.robot.home.x), Z(p.robot.home.z) - 5, "home", 8, INK2, "middle");
  body += `<rect x="${f1(X(p.robot.pick.x) - L / 2 * s)}" y="${f1(Z(Hb))}" width="${f1(L * s)}" height="${f1(Hb * s)}" fill="none" stroke="${INK3}" stroke-dasharray="1 2"/>`;

  // plan of the top course (the highest course with a brick), the wall's
  // outline, the robot's path in plan and the feed station
  body += text(px, py - 6, "plan / top course", 10, INK2);
  body += `<rect x="${f1(X(0))}" y="${f1(Y(W / 2))}" width="${f1(state.length * s)}" height="${f1(W * s)}" fill="none" stroke="${RULE}" stroke-dasharray="2 3"/>`;
  body += `<line x1="${f1(X(lay.xmin))}" y1="${f1(Y(0))}" x2="${f1(X(lay.xmax))}" y2="${f1(Y(0))}" stroke="${RULE}" stroke-dasharray="6 4"/>`;
  const pathP = seq.waypoints.slice(0, upto).map((w) => `${f1(X(w.x))},${f1(Y(w.y))}`).join(" ");
  if (pathP) body += `<polyline points="${pathP}" fill="none" stroke="${ACCENT}" stroke-opacity="0.22" stroke-width="0.6"/>`;
  const top = [...courses].reverse().find((c) => c.some(isLaid)) || [];
  for (const b of top) {
    if (!isLaid(b)) continue;
    body += `<polygon points="${b.poly.map(([x, y]) => `${f1(X(x))},${f1(Y(y))}`).join(" ")}" fill="${PAPER2}" stroke="${INK}" stroke-width="0.8"/>`;
  }
  body += `<rect x="${f1(X(p.robot.pick.x) - L / 2 * s)}" y="${f1(Y(p.robot.pick.y + W / 2))}" width="${f1(L * s)}" height="${f1(W * s)}" fill="none" stroke="${INK3}" stroke-dasharray="1 2"/>`;
  body += text(X(p.robot.pick.x), Y(p.robot.pick.y) - W / 2 * s - 4, "pick", 8, INK2, "middle");
  body += text(X(p.robot.home.x), Y(p.robot.home.y) - 5, "home", 8, INK2, "middle");
  // the robot's TCP, when the page animates it
  if (opts.robot) {
    const q = opts.robot, r = 3.5;
    body += `<rect x="${f1(X(q.x) - r)}" y="${f1(Z(q.z) - r)}" width="${r * 2}" height="${r * 2}" fill="${ACCENT}"/>`;
    body += `<rect x="${f1(X(q.x) - r)}" y="${f1(Y(q.y) - r)}" width="${r * 2}" height="${r * 2}" fill="${ACCENT}"/>`;
  }
  // scale bar: one metre
  if (withBlock) {
    const sbY = py + ph + 18;
    body += `<line x1="${pad}" y1="${sbY}" x2="${f1(pad + 1000 * s)}" y2="${sbY}" stroke="${INK}" stroke-width="2"/>`;
    body += text(pad + 1000 * s + 8, sbY + 4, "1000 mm", 10, INK2);
    const ty = py + ph + 54;
    body += `<line x1="${pad}" y1="${ty - 14}" x2="${f1(pad + ew)}" y2="${ty - 14}" stroke="${RULE}"/>`;
    let y = ty;
    for (const [k, lines] of rows) {
      body += text(pad, y, k, 10, INK2);
      lines.forEach((line, i) => { body += text(pad + 90, y + i * 13, line, 10, INK); });
      y += lines.length * 13 + 5;
    }
    // bearing histogram, bricks above the ground course by tenths of their footprint
    const hx = pad + ew - 120, bw = 11, hh = 48, hmax = Math.max(1, ...m.bearingHistogram);
    body += text(hx + 120, ty, "bearing", 8, INK2, "end");
    m.bearingHistogram.forEach((n, i) => {
      const h = (n / hmax) * hh;
      body += `<rect x="${f1(hx + i * bw)}" y="${f1(ty + 8 + hh - h)}" width="${bw - 1}" height="${f1(h)}" fill="${i * 0.1 < p.minBearing ? INK3 : INK}"/>`;
    });
    body += `<line x1="${f1(hx + p.minBearing * 10 * bw - 0.5)}" y1="${f1(ty + 6)}" x2="${f1(hx + p.minBearing * 10 * bw - 0.5)}" y2="${f1(ty + 10 + hh)}" stroke="${ACCENT}" stroke-width="1"/>`;
    body += text(hx, ty + hh + 20, "0", 7, INK3); body += text(hx + 10 * bw, ty + hh + 20, "1", 7, INK3, "end");
    body += text(hx + 5 * bw, ty + hh + 30, `${m.bricks - m.onGround} bricks above ground`, 7, INK3, "middle");
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(Wd)} ${f1(Hd)}" width="${f1(Wd)}" height="${f1(Hd)}" role="img" aria-label="wall sheet, seed ${p.seed}, ${bricks.length} bricks">
<rect width="${f1(Wd)}" height="${f1(Hd)}" fill="${PAPER}"/>
<rect x="0.5" y="0.5" width="${f1(Wd - 1)}" height="${f1(Hd - 1)}" fill="none" stroke="${RULE}"/>
${body}
</svg>
`;
}
