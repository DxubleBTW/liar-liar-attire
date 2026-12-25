import { Group } from "three";
import type { Scenes } from "../World";
import { stand } from "../world/act";
import { Shirt, type Cloth } from "../world/cloth";
import { moon } from "../world/looks";
import { Room, type Studio } from "../world/studio";
import { as, Word } from "../world/words";

const POSES: Cloth[] = ["worn-a", "worn-c", "worn-b", "worn-d"];
/** The picture for the video page: eight shirts in a line-up, and one of them has the wrong moon. It is not in the film. */
export const thumb = (s: Studio): Scenes => {
  const room = new Room("#2646dc", s.env), title = new Word(as("title", "#ffffff", { align: "center", size: 184 }), "One of these is lying");
  title.put(960, 206); title.receiveShadow = false; room.scene.add(title);
  for (let i = 0; i < 8; i++) { const g = new Group(), t = new Shirt(moon(i === 6, "#fbf6ec", "#ff4b2e")); t.pose(POSES[i % 4]!); g.add(t); stand(g, 288 + (i % 4) * 448, 284 + Math.floor(i / 4) * 392, 4); g.scale.setScalar(0.553); room.scene.add(g); }
  return { ready: () => undefined, draw: (_t, samples) => s.draw(room, { t: 0, samples, seed: 1 }) };
};
