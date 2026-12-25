// The captions as a file for YouTube. node --experimental-transform-types --no-warnings captions.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Times } from "./src/lib/time.ts";

const at = (t: number) => { const ms = Math.round(t * 1000), two = (n: number) => String(n).padStart(2, "0"); return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, "0")}`; };
const rows = new Times(JSON.parse(readFileSync("public/voice/words.json", "utf8"))).captions();
mkdirSync("out", { recursive: true });
writeFileSync("out/captions.srt", rows.map((r, i) => `${i + 1}\n${at(r.from)} --> ${at(r.to)}\n${r.text}\n`).join("\n"));
console.log(rows.length, "captions");
