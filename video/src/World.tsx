import { useLayoutEffect, useRef, useState } from "react";
import { continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig, getRemotionEnvironment } from "remotion";
import { Studio, W, H } from "./world/studio";
import { loadCloth } from "./world/cloth";
import { get } from "./lib/get";
import type { Times } from "./lib/time";

export type Scenes = { ready: (t: number) => Promise<void> | undefined; draw: (t: number, samples: number) => void };
let ready: Promise<Studio> | undefined;
async function load() {
  const face = async (name: string, file: string, weight: string) => { const f = new FontFace(name, await (await get(staticFile(`fonts/${file}`))).arrayBuffer(), { weight }); await f.load(); document.fonts.add(f); };
  await Promise.all([loadCloth(staticFile), face("Gabarito", "gabarito-latin-wght-normal.woff2", "400 900"), face("Limelight", "limelight-latin-400-normal.woff2", "400")]);
  return new Studio();
}
/** The 3D world as one picture, made again for each frame. */
export function World({ times, build, samples }: { times: Times; build: (s: Studio, t: Times) => Scenes; samples: number }) {
  const { fps } = useVideoConfig(), frame = useCurrentFrame(), ref = useRef<HTMLCanvasElement>(null), [scenes, set] = useState<Scenes | null>(null), [studio, setStudio] = useState<Studio | null>(null);
  useLayoutEffect(() => { const h = delayRender("the 3D world", { timeoutInMilliseconds: 120000 }); (ready ??= load()).then((s) => { setStudio(s); set(build(s, times)); continueRender(h); }).catch((e) => { throw e; }); }, [build, times]);
  useLayoutEffect(() => {
    if (!scenes || !studio || !ref.current) return;
    const paint = () => { scenes.draw(frame / fps, getRemotionEnvironment().isRendering ? samples : 6); ref.current?.getContext("2d")!.drawImage(studio.canvas, 0, 0); }, wait = scenes.ready(frame / fps);
    if (!wait) return paint();
    const h = delayRender("a picture for this frame"); let old = false; wait.then(() => { if (!old) paint(); }).finally(() => continueRender(h)); return () => { old = true; };
  }, [scenes, studio, frame, fps, samples]);
  return <canvas ref={ref} width={W} height={H} style={{ width: "100%", height: "100%" }} />;
}
