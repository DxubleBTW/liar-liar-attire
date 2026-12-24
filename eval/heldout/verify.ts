import assert from "node:assert/strict";
import { heldOutCases, type HeldOutCase, type Truth } from "./generate";

const counts = new Map<string, Record<Truth, number>>();
const scenes = new Map<string, number>();
const ids = new Set<string>();
const singles = new Set<string>();
const combinations = new Set<string>();
let honest = 0;
let blocks = 0;
const replay = heldOutCases({ seed: 1, scenes: 1 })[Symbol.iterator]();

function check(c: HeldOutCase) {
  assert(!ids.has(c.id));
  ids.add(c.id);
  scenes.set(c.scene, (scenes.get(c.scene) ?? 0) + 1);
  if (scenes.size === 1) assert.deepEqual(c, replay.next().value);
  const { width, height, data } = c.image;
  assert(height >= 640 && height <= 1280);
  assert.equal(data.length, width * height * 4);
  assert.equal(new Set(c.markTruth.map(m => m.id)).size, c.designId === "blocks" ? 28 : 60);
  if (c.designId === "blocks") blocks++;
  for (const { center, state } of c.markTruth) {
    assert.equal(center === null, ["hidden", "unreadable", "missing"].includes(state));
    if (center) assert(center.x >= 0 && center.x < width && center.y >= 0 && center.y < height);
    if (!c.fibs.length) assert(["present", "hidden", "unreadable"].includes(state));
  }
  if (!c.fibs.length) honest++;
  for (const f of c.fibs) (c.fibs.length === 1 ? singles : combinations).add(f.kind);
  for (const [key, value] of Object.entries(c.truth)) {
    if (!c.fibs.length) assert.notEqual(value, "changed");
    if (c.harmless.includes("unreadable thumbnail")) assert.equal(value, "ambiguous");
    const bucket = counts.get(key) ?? { ok: 0, changed: 0, ambiguous: 0 };
    bucket[value]++;
    counts.set(key, bucket);
  }
}

for (const c of heldOutCases({ seed: 1, scenes: 40 })) check(c);
assert.deepEqual(singles, combinations);
assert.equal(scenes.size, 40);
assert.equal(honest, scenes.size);
assert([...scenes.values()].every(n => n === 6));
console.log(`${ids.size} cases, ${scenes.size} scenes, ${honest} honest, ${blocks} blocks, ${ids.size-blocks} grid`);
console.log(`${singles.size} fib kinds both singly and in combinations. First scene replay identical.`);
console.table(Object.fromEntries(counts));
