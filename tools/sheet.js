// Draw the wall sheet for a seed:  node tools/sheet.js [seed]
// Writes media/sheet.svg. The sheet is a drawing of the model's output; no
// robot, no brick and no wall exist behind it.
import { writeFileSync, mkdirSync } from "node:fs";
import { build } from "../docs/wall.js";
import { wallSheet } from "../docs/sheet.js";
const seed = Number(process.argv[2] || 1);
const state = build({ seed });
mkdirSync("media", { recursive: true });
writeFileSync("media/sheet.svg", wallSheet(state));
const m = state.measures;
console.error(`wrote media/sheet.svg — seed ${seed}, ${m.bricks} bricks, max rotation ${m.maxRotation.toFixed(1)} deg, travel ${(m.travel / 1000).toFixed(1)} m, hash ${state.hash}`);
