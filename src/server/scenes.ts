/** The photos our own simulator dresses: each with its shirt taken off and a map of where that shirt was. */
import { SAMPLE_PEOPLE } from "@/core/people";
import { readPlate } from "@/sim/plate";
import type { Scene } from "@/sim/wear";
import { readAsset } from "./assets";
import { decodeRaster } from "./images/prepare";

const scenes = new Map<string, Promise<Scene>>();

/** Null for anyone who is not in the sample set. */
export async function sceneOf(personId: string): Promise<Scene | null> {
  if (!SAMPLE_PEOPLE.some((p) => p.id === personId)) return null;
  let scene = scenes.get(personId);
  if (!scene) {
    scene = Promise.all([readAsset(`plates/${personId}.plate`).then(readPlate), readAsset(`plates/${personId}.jpg`).then((bytes) => decodeRaster(bytes))]).then(([plate, behind]) => ({ plate, behind }));
    scenes.set(personId, scene);
    scene.catch(() => scenes.delete(personId));
  }
  return scene;
}
