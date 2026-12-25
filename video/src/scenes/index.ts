import type { Scenes } from "../World";
import type { Times } from "../lib/time";
import type { Act, Make } from "../world/act";
import type { Studio } from "../world/studio";
import { s1 } from "./s1";
import { s2 } from "./s2";
import { s3 } from "./s3";
import { s4 } from "./s4";
import { s5 } from "./s5";
import { s6 } from "./s6";
import { s7 } from "./s7";
import { s8 } from "./s8";
import { s9 } from "./s9";

const MAKE: (Make | undefined)[] = [s1, s2, s3, s4, s5, s6, s7, s8, s9];
export function build(s: Studio, T: Times): Scenes {
  const made: (Act | undefined)[] = [];
  const now = (t: number) => { let i = T.parts.findIndex((p) => t < p.end); if (i < 0) i = T.parts.length - 1; return [(made[i] ??= MAKE[i]!(s, T)), T.parts[i]!] as const; };
  return {
    ready: (t) => now(t)[0].ready?.(t),
    // Inside one frame nothing may cross into the next scene.
    draw(t, samples) { const [act, p] = now(t), at = (q: number) => Math.min(p.end - 1e-4, Math.max(p.start, q)); act.update(at(t)); s.draw(act.room, { t, shutter: 1 / 75, samples, seed: Math.round(t * 60), move: (q) => act.update(at(q)) }); },
  };
}
