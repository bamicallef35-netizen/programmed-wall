# programmed-wall

A brick wall as a procedure a robot can execute. An original homage to Gramazio Kohler's *Programmed Wall* (ETH Zurich, 2006), the brick walls laid by an industrial robot in which each brick's rotation followed a rule written in code, and to the practice's later robotic brickwork, the Gantenbein winery façade with Bearth & Deplazes (Fläsch, 2006).

**[▶ Live](https://bamicallef35-netizen.github.io/programmed-wall/)**: paint a field on the elevation and the wall rebuilds to it; *play* runs the robot through its placements; the exports are a drawing, a JSON record and an untested KRL sketch. Plain HTML and native ES modules, zero dependencies.

## The premise

In 2006 Gramazio Kohler (Fabio Gramazio and Matthias Kohler, Chair of Architecture and Digital Fabrication, ETH Zurich) installed an industrial robot in the department and set it to lay brick walls whose every brick was positioned by a program: *Programmed Wall* was an elective course in which students wrote the rule and the robot laid the wall. The same year the practice took the method to a building, the façade of the Gantenbein winery in Fläsch designed with Bearth & Deplazes: some 20,000 bricks, each turned by a small angle so that the façade reads as an image of grapes from a distance and lets daylight through between the bricks, prefabricated as panels by the robot. The practice's argument, set out in *Digital Materiality in Architecture* (2008) and *The Robotic Touch* (2014), is that when the wall is a procedure the design is in the rule, and the robot makes an articulation possible that a bricklayer could not keep up for 20,000 bricks.

## The model

A wall of courses of bricks in stretcher bond ([`docs/wall.js`](docs/wall.js)). Each brick has a position along its course, a rotation about its vertical axis and an offset across the wall. Coordinates are millimetres: *x* along the wall, *y* across it, *z* up.

- **The brick** is the UK standard brick, work size 215 × 102.5 × 65 mm (BS EN 771-1 / PD 6697), with a 10 mm joint; the dimensions are parameters. Odd courses start and end with a half bat so the bond is kept and the ends are flush. Half bats are laid straight and centred.
- **The pitch.** A brick turned about its centre is longer in plan along the wall than it is straight, by up to 23 mm at 25°. So that neighbours never touch at any permitted rotation, the course pitch is the longest extent any permitted rotation reaches, plus the joint and a minimum gap of 2 mm: 250.2 mm for a maximum rotation of 45°, against the 225 mm coordinating pitch of plain brickwork. A wall whose bricks may turn is a perforated wall.
- **The field.** A function of position over the elevation, in [−1, 1], gives each brick's requested rotation (± 45° at most) and a second one its requested offset (± 25 mm at most). By default both are seeded value noise; on the live page the rotation field is a coarse bitmap the viewer paints, falling through to the noise where nothing is painted.
- **The support rule** has two parts, both enforced as each brick is placed. *Bearing:* a brick above the ground course must rest on the course below with at least half its footprint, computed as the area of overlap, in plan, between its rotated rectangle and the rectangles of the bricks beneath it (Sutherland–Hodgman clipping of convex polygons; exact, since the bricks of a course never overlap each other). *Lookahead:* a brick may not turn or shift so far that a straight, centred brick at either slot above it would fall below that bearing, the rest of its own course assumed straight for the check and checked again with their real poses as they are laid. A pose that fails either part, or the gap to its left neighbour, is walked back toward straight in 24 steps until one passes. The lookahead is what makes the straight pose always pass, so no brick is ever omitted, whatever the field asks: the tests build walls under fields that request the full 45° everywhere and find none. (The generator keeps an `omitted` list for parameters under which that guarantee does not hold, such as a minimum bearing above what plain stretcher bond gives.)
- **The robot sequence.** Pick-and-place order is course by course from the ground, and within a course a sweep that alternates direction, even courses left to right and odd courses right to left, so the first brick of a course is next to the last of the one below. For each brick the tool, holding the brick by its top face, goes to an approach point above the feed station, down to the pick, up to the travel height, across to a point above the place pose, down to the place and up again. The travel height is computed at every placement from the bricks actually laid at that moment, the one being laid included: the carried brick's underside clears the highest laid top by 50 mm. It rises with the wall and is never assumed.
- **Measures.** The number of bricks, the robot's total travel (the sum of the straight segments between consecutive waypoints, from home and back to it), the largest and mean rotation, how many bricks the clamp touched, and a histogram of bearing by tenths of the footprint for the bricks above the ground course.
- **Determinism.** Every brick is a function of the seed and the fields. The same seed gives the same wall, the same sequence, the same exports and the same hash.

The output is a drawing. **Export sheet** on the live page, and `node tools/sheet.js [seed]`, draw an elevation with every brick's rotation shown as a tilted tick, a plan of the top course, the robot's path as a faint polyline in both views, a scale bar of one metre and a title block in the scenario format (project, programme, area, procedure, record) with the bearing histogram beside it.

![Wall sheet, seed 1](media/sheet.svg)

## The exports

**JSON** (`toJSON`), schema `programmed-wall/sequence/1`, millimetres and degrees:

| key | contents |
| --- | --- |
| `wall` | seed, brick dimensions, joint, bricks per course, courses, wall length and height, the rotation, offset, bearing and gap limits, and the wall's hash |
| `bricks[]` | `id, course, index, x, y, z, length, width, height, half, rotation, bearingFraction, restsOn[]`; `z` is the underside, `restsOn` the ids in the course below it bears on |
| `omitted[]` | bricks the rule could not place (empty at the default parameters) |
| `robot` | home, pick station, clearance, approach and the order rule |
| `waypoints[]` | `i, brick, kind, motion, x, y, z, a, gripper, travelZ`; `kind` is one of home, pick-approach, pick, pick-retreat, place-approach, place, place-retreat; `motion` is PTP or LIN; `a` is the rotation about the vertical axis |
| `measures` | as above |

`validateSequence(doc)` checks a parsed document against that shape and returns the problems it finds.

**KRL sketch** (`toKRL`): a plain-text program in the style of a KUKA KRL source, one `PTP` or `LIN` line per waypoint with a frame `{X, Y, Z, A, B, C}`, the gripper actions as comments. Its header says, and this README says, that it is an **untested sketch for illustration**: it has never run on a robot or a controller, no robot was involved in writing it, and `$BASE`, `$TOOL`, velocities, approximation, I/O and gripper timing are deliberately not set up. The live page downloads it with `UNTESTED-SKETCH` in the file name.

## Tests

```bash
npm test   # node --test, zero dependencies
```

[`test/wall.test.js`](test/wall.test.js) pins properties of this code, never claims about the 2006 walls: the geometry (areas, overlaps, the pitch); **the support rule for every brick across forty seeds**, re-derived from the laid bricks, not read back from the generator, with no course overlapping itself and nothing omitted; the same under four fields that ask every brick for the full rotation; that the clamp only walks toward straight and half bats stay straight; that a stricter bearing clamps more; **the sequence places every brick exactly once, never before the bricks it rests on, course by course in the stated sweep**; **the travel height clears every brick laid at the moment of each move** and rises from the first placement to the last and is never a constant; the travel distance; determinism of the wall, the exports, the sheet and the hash; the measures; the JSON export against the schema, and that the validator catches a broken document; the KRL text, one PTP or LIN per waypoint in order, marked untested in its header; and the sheet.

## What it is not

Not Gramazio Kohler's walls, their rule, their robot or their code. The Gantenbein rotations came from an image; the bricks were bonded by the robot and the façade was prefabricated in panels lifted into the building's frame; the structural checking was theirs. None of that is reproduced. The field, the bearing rule, the lookahead, the pitch, the sequence and the drawing are mine. No robot, controller, brick or wall exists behind this repository; the sheet is a drawing of what the model did, and the KRL text is a sketch that never ran. "Programmed Wall" is the practice's own title, used here with that attribution.

## Why this sits with the rest

In [random-mode](https://github.com/bamicallef35-netizen/random-mode) a robot re-stacks rods for years under a support rule; in [humours](https://github.com/bamicallef35-netizen/humours) a plan grows from its inhabitants' states. Here the rule is the whole design: once the wall is a procedure, what the architect draws is the field and the constraint, and the wall is what comes out. That is the Gramazio Kohler position, and the cybernetic question the rest of these repositories ask of small machines.

## Sources

- Fabio Gramazio and Matthias Kohler, *Digital Materiality in Architecture*, Lars Müller Publishers, Baden, 2008.
- Fabio Gramazio, Matthias Kohler and Jan Willmann, *The Robotic Touch: How Robots Change Architecture*, Park Books, Zurich, 2014.
- Gramazio Kohler Research, ETH Zurich, project pages for *Programmed Wall* (2006) and *Gantenbein Vineyard Facade* (with Bearth & Deplazes, Fläsch, 2006) at gramaziokohler.arch.ethz.ch.
- British Standards Institution, BS EN 771-1 *Specification for masonry units*, Part 1: *Clay masonry units*, and PD 6697, for the 215 × 102.5 × 65 mm work size and the 10 mm joint.

## License

MIT. See [`LICENSE`](LICENSE).
