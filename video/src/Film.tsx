import { AbsoluteFill, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Audio } from "@remotion/media";
import { useMemo } from "react";
import { Times, type Spoken } from "./lib/time";
import { build } from "./scenes";
import { World } from "./World";

export interface FilmProps extends Record<string, unknown> { spoken: Spoken; samples: number; captions: boolean }

export const Film: React.FC<FilmProps> = ({ spoken, samples, captions }) => {
  const { fps } = useVideoConfig(), now = useCurrentFrame() / fps;
  const T = useMemo(() => new Times(spoken), [spoken]), rows = useMemo(() => T.captions(), [T]);
  const said = captions ? rows.find((r) => now >= r.from - 0.06 && now < r.to) : undefined;
  return (
    <AbsoluteFill style={{ background: "#bcd3ff" }}>
      <World times={T} build={build} samples={samples} />
      <Audio src={staticFile("sound/film.wav")} />
      {said && (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 40, display: "flex", justifyContent: "center" }}>
          <span style={{ background: "#fff", color: "#18225a", font: "650 38px/1.2 Gabarito", padding: "12px 24px", borderRadius: 12, boxShadow: "0 5px 18px rgba(24,34,90,.16)" }}>{said.text}</span>
        </div>
      )}
    </AbsoluteFill>
  );
};
